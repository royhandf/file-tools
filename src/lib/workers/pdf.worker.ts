/// <reference lib="webworker" />

import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import type { WGhostscriptInstance } from '@wasmedia/wghostscript';
import { parseRangeGroups, parseUniquePages, stripExt } from '../format';
import type {
  PdfCompressRequest,
  PdfFileOutput,
  PdfRenderRequest,
  PdfWatermarkRequest,
} from '../types';

type PdfWorkerReq =
  | { id: number; action: 'compress'; fileName: string; payload: PdfCompressRequest }
  | { id: number; action: 'merge'; files: { name: string; buffer: ArrayBuffer }[] }
  | { id: number; action: 'split'; fileName: string; buffer: ArrayBuffer; ranges: string }
  | { id: number; action: 'remove'; fileName: string; buffer: ArrayBuffer; ranges: string }
  | { id: number; action: 'watermark'; fileName: string; payload: PdfWatermarkRequest }
  | { id: number; action: 'render'; fileName: string; payload: PdfRenderRequest };

type PdfWorkerRes =
  | { id: number; ok: true; files: PdfFileOutput[]; engineUsed: string }
  | { id: number; ok: false; error: string }
  | { id: number; progress: string };

let gsPromise: Promise<WGhostscriptInstance> | null = null;

async function getGhostscript(emit: (msg: string) => void): Promise<WGhostscriptInstance> {
  if (!gsPromise) {
    emit('Memuat mesin kompresi PDF (sekitar 16 MB, sekali saja lalu di-cache)...');
    gsPromise = import('@wasmedia/wghostscript')
      .then(({ initWGhostscript }) => initWGhostscript())
      .catch((err) => {
        gsPromise = null;
        throw err;
      });
  }
  return gsPromise;
}

function collectTransferables(files: PdfFileOutput[]): ArrayBuffer[] {
  const seen = new Set<ArrayBuffer>();
  for (const f of files) {
    const buf = f.bytes.buffer;
    if (buf instanceof ArrayBuffer) seen.add(buf);
  }
  return [...seen];
}

async function handleCompress(
  fileName: string,
  req: PdfCompressRequest,
  emit: (msg: string) => void
): Promise<{ files: PdfFileOutput[]; engineUsed: string }> {
  const base = stripExt(fileName);

  if (req.preset === 'structure') {
    emit('Mengoptimalkan struktur PDF...');
    const doc = await PDFDocument.load(req.buffer);
    const out = await doc.save({ useObjectStreams: true, addDefaultPage: false });
    return {
      files: [{ name: `${base}-optimized.pdf`, bytes: out, mimeType: 'application/pdf' }],
      engineUsed: 'pdf-lib (Lossless struktur)',
    };
  }

  const gs = await getGhostscript(emit);

  const presetMap = {
    sharp: { preset: 'prepress' as const, colorDpi: 250, grayDpi: 250, monoDpi: 300, label: 'Ghostscript (Tajam, 250/300 DPI)' },
    balanced: { preset: 'ebook' as const, colorDpi: 150, grayDpi: 150, monoDpi: 300, label: 'Ghostscript (Seimbang, 150/300 DPI)' },
    extreme: { preset: 'screen' as const, colorDpi: 100, grayDpi: 100, monoDpi: 200, label: 'Ghostscript (Ekstrem, 100/200 DPI)' },
  };

  const cfg = presetMap[req.preset];
  const colorDpi = req.colorDpi ?? cfg.colorDpi;
  const grayDpi = req.grayDpi ?? cfg.grayDpi;
  const monoDpi = req.monoDpi ?? cfg.monoDpi;

  emit('Mengompres PDF (teks asli tetap dijaga tajam)...');
  const inputBytes = new Uint8Array(req.buffer);
  const outBytes = await gs.ops.compressPdf(inputBytes, {
    preset: cfg.preset,
    colorDpi,
    grayDpi,
    monoDpi,
    password: req.password?.trim() || undefined,
  });

  return {
    files: [{ name: `${base}-compressed.pdf`, bytes: outBytes, mimeType: 'application/pdf' }],
    engineUsed: cfg.label,
  };
}

async function handleMerge(
  files: { name: string; buffer: ArrayBuffer }[],
  emit: (msg: string) => void
): Promise<{ files: PdfFileOutput[]; engineUsed: string }> {
  if (files.length < 2) throw new Error('Pilih minimal dua file PDF untuk digabung.');
  const out = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    emit(`Menggabungkan file ${i + 1} dari ${files.length}...`);
    const src = await PDFDocument.load(files[i].buffer);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  const bytes = await out.save({ useObjectStreams: true });
  return {
    files: [{ name: 'merged.pdf', bytes, mimeType: 'application/pdf' }],
    engineUsed: 'pdf-lib lokal',
  };
}

async function handleSplit(
  fileName: string,
  buffer: ArrayBuffer,
  rangesText: string,
  emit: (msg: string) => void
): Promise<{ files: PdfFileOutput[]; engineUsed: string }> {
  emit('Memisahkan halaman PDF...');
  const src = await PDFDocument.load(buffer);
  const groups = parseRangeGroups(rangesText, src.getPageCount());
  const base = stripExt(fileName);
  const outputs: PdfFileOutput[] = [];

  for (const group of groups) {
    const out = await PDFDocument.create();
    const pages = await out.copyPages(src, group);
    pages.forEach((p) => out.addPage(p));
    const bytes = await out.save({ useObjectStreams: true });
    const label = group.length === 1 ? `${group[0] + 1}` : `${group[0] + 1}-${group[group.length - 1] + 1}`;
    outputs.push({
      name: `${base}-hal-${label}.pdf`,
      bytes,
      mimeType: 'application/pdf',
    });
  }
  return { files: outputs, engineUsed: 'pdf-lib lokal' };
}

async function handleRemove(
  fileName: string,
  buffer: ArrayBuffer,
  rangesText: string,
  emit: (msg: string) => void
): Promise<{ files: PdfFileOutput[]; engineUsed: string }> {
  emit('Menghapus halaman yang dipilih...');
  const doc = await PDFDocument.load(buffer);
  const total = doc.getPageCount();
  const ids = parseUniquePages(rangesText, total);
  if (ids.length >= total) throw new Error('Tidak bisa menghapus semua halaman PDF.');
  for (let i = ids.length - 1; i >= 0; i--) {
    doc.removePage(ids[i]);
  }
  const bytes = await doc.save({ useObjectStreams: true });
  return {
    files: [{ name: `${stripExt(fileName)}-cleaned.pdf`, bytes, mimeType: 'application/pdf' }],
    engineUsed: 'pdf-lib lokal',
  };
}

async function handleWatermark(
  fileName: string,
  req: PdfWatermarkRequest,
  emit: (msg: string) => void
): Promise<{ files: PdfFileOutput[]; engineUsed: string }> {
  const text = req.text.trim();
  if (!text) throw new Error('Masukkan teks watermark.');
  emit('Menerapkan watermark teks...');
  const doc = await PDFDocument.load(req.buffer);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const hex = req.color.replace('#', '');
  const color = rgb(
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255
  );
  const opacity = Math.min(1, Math.max(0.05, req.opacity / 100));

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(18, Math.min(width, height) * 0.08);
    const tw = font.widthOfTextAtSize(text, size);
    const y =
      req.position === 'top'
        ? height - size * 2
        : req.position === 'bottom'
          ? size
          : (height - size) / 2;
    page.drawText(text, {
      x: (width - tw) / 2,
      y,
      size,
      font,
      color,
      opacity,
      rotate: req.diagonal ? degrees(-35) : degrees(0),
    });
  }
  const bytes = await doc.save({ useObjectStreams: true });
  return {
    files: [{ name: `${stripExt(fileName)}-watermarked.pdf`, bytes, mimeType: 'application/pdf' }],
    engineUsed: 'pdf-lib lokal',
  };
}

async function handleRender(
  fileName: string,
  req: PdfRenderRequest,
  emit: (msg: string) => void
): Promise<{ files: PdfFileOutput[]; engineUsed: string }> {
  const gs = await getGhostscript(emit);
  emit(`Mengubah halaman PDF ke ${req.format.toUpperCase()} (${req.dpi} DPI)...`);
  const device = req.format === 'jpg' ? 'jpeg' : 'png16m';
  const pages = await gs.ops.renderPdf(new Uint8Array(req.buffer), {
    device,
    dpi: req.dpi,
    quality: req.format === 'jpg' ? 90 : undefined,
    firstPage: req.firstPage,
    lastPage: req.lastPage,
    password: req.password?.trim() || undefined,
  });
  const base = stripExt(fileName);
  const mime = req.format === 'jpg' ? 'image/jpeg' : 'image/png';
  const outputs: PdfFileOutput[] = [];
  for (const [pageName, bytes] of pages) {
    outputs.push({
      name: `${base}-${pageName}`,
      bytes,
      mimeType: mime,
    });
  }
  return {
    files: outputs,
    engineUsed: `Ghostscript WASM (${req.dpi} DPI)`,
  };
}

self.addEventListener('message', async (event: MessageEvent<PdfWorkerReq>) => {
  const req = event.data;
  const emit = (progress: string) => {
    self.postMessage({ id: req.id, progress } satisfies PdfWorkerRes);
  };
  try {
    let res: { files: PdfFileOutput[]; engineUsed: string };
    switch (req.action) {
      case 'compress':
        res = await handleCompress(req.fileName, req.payload, emit);
        break;
      case 'merge':
        res = await handleMerge(req.files, emit);
        break;
      case 'split':
        res = await handleSplit(req.fileName, req.buffer, req.ranges, emit);
        break;
      case 'remove':
        res = await handleRemove(req.fileName, req.buffer, req.ranges, emit);
        break;
      case 'watermark':
        res = await handleWatermark(req.fileName, req.payload, emit);
        break;
      case 'render':
        res = await handleRender(req.fileName, req.payload, emit);
        break;
    }
    self.postMessage(
      { id: req.id, ok: true, files: res.files, engineUsed: res.engineUsed } satisfies PdfWorkerRes,
      collectTransferables(res.files)
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal memproses PDF.';
    self.postMessage({ id: req.id, ok: false, error: message } satisfies PdfWorkerRes);
  }
});
