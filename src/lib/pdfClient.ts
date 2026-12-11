import type {
  PdfCompressRequest,
  PdfFileOutput,
  PdfRenderRequest,
  PdfWatermarkRequest,
} from './types';

export interface PdfWorkerResult {
  files: PdfFileOutput[];
  engineUsed: string;
}

type Pending = {
  resolve: (res: PdfWorkerResult) => void;
  reject: (err: Error) => void;
  onProgress?: (msg: string) => void;
};

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./workers/pdf.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (event: MessageEvent) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      if ('progress' in msg) {
        entry.onProgress?.(msg.progress);
        return;
      }
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve({ files: msg.files, engineUsed: msg.engineUsed });
      } else {
        entry.reject(new Error(msg.error || 'Gagal memproses PDF.'));
      }
    });
    worker.addEventListener('error', (err) => {
      for (const [, entry] of pending) {
        entry.reject(new Error(err.message || 'Worker PDF mengalami kesalahan.'));
      }
      pending.clear();
      worker?.terminate();
      worker = null;
    });
  }
  return worker;
}

function send(message: Record<string, unknown>, transfer: ArrayBuffer[], onProgress?: (msg: string) => void): Promise<PdfWorkerResult> {
  const w = getWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    w.postMessage({ id, ...message }, transfer);
  });
}

export function compressPdfInWorker(
  fileName: string,
  payload: PdfCompressRequest,
  onProgress?: (msg: string) => void
) {
  const copy = payload.buffer.slice(0);
  return send({ action: 'compress', fileName, payload: { ...payload, buffer: copy } }, [copy], onProgress);
}

export function mergePdfsInWorker(
  files: { name: string; buffer: ArrayBuffer }[],
  onProgress?: (msg: string) => void
) {
  const copies = files.map((f) => ({ name: f.name, buffer: f.buffer.slice(0) }));
  return send({ action: 'merge', files: copies }, copies.map((f) => f.buffer), onProgress);
}

export function splitPdfInWorker(
  fileName: string,
  buffer: ArrayBuffer,
  ranges: string,
  onProgress?: (msg: string) => void
) {
  const copy = buffer.slice(0);
  return send({ action: 'split', fileName, buffer: copy, ranges }, [copy], onProgress);
}

export function removePdfPagesInWorker(
  fileName: string,
  buffer: ArrayBuffer,
  ranges: string,
  onProgress?: (msg: string) => void
) {
  const copy = buffer.slice(0);
  return send({ action: 'remove', fileName, buffer: copy, ranges }, [copy], onProgress);
}

export function watermarkPdfInWorker(
  fileName: string,
  payload: PdfWatermarkRequest,
  onProgress?: (msg: string) => void
) {
  const copy = payload.buffer.slice(0);
  return send({ action: 'watermark', fileName, payload: { ...payload, buffer: copy } }, [copy], onProgress);
}

export function renderPdfInWorker(
  fileName: string,
  payload: PdfRenderRequest,
  onProgress?: (msg: string) => void
) {
  const copy = payload.buffer.slice(0);
  return send({ action: 'render', fileName, payload: { ...payload, buffer: copy } }, [copy], onProgress);
}
