/// <reference lib="webworker" />

import type {
  ImageCompressStrategy,
  ImageOutputFormat,
  ImageProcessRequest,
  ImageProcessResult,
} from '../types';

type WorkerReq = { id: number; payload: ImageProcessRequest };
type WorkerRes =
  | { id: number; ok: true; result: ImageProcessResult }
  | { id: number; ok: false; error: string }
  | { id: number; progress: string };

// Lazy-loaded WASM codec modules (fetched on demand & cached)
let jpegMod: typeof import('@jsquash/jpeg') | null = null;
let webpMod: typeof import('@jsquash/webp') | null = null;
let oxipngMod: typeof import('@jsquash/oxipng') | null = null;
let upngMod: typeof import('upng-js') | null = null;

async function getJpeg() {
  if (!jpegMod) jpegMod = await import('@jsquash/jpeg');
  return jpegMod;
}
async function getWebp() {
  if (!webpMod) webpMod = await import('@jsquash/webp');
  return webpMod;
}
async function getOxipng() {
  if (!oxipngMod) oxipngMod = await import('@jsquash/oxipng');
  return oxipngMod;
}
async function getUpng() {
  if (!upngMod) upngMod = await import('upng-js');
  return upngMod.default ?? (upngMod as unknown as { encode: typeof import('upng-js').default.encode });
}

function bitmapToImageData(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  fillWhite: boolean
): ImageData {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: !fillWhite });
  if (!ctx) throw new Error('Canvas 2D tidak tersedia di browser ini.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (fillWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

function hasTransparency(imgData: ImageData): boolean {
  const d = imgData.data;
  // Sample every 16th pixel for fast alpha check
  for (let i = 3; i < d.length; i += 64) {
    if (d[i] < 250) return true;
  }
  return false;
}

async function encodeMozJpeg(
  imgData: ImageData,
  quality: number,
  sharpChroma: boolean
): Promise<ArrayBuffer> {
  const { encode } = await getJpeg();
  return encode(imgData, {
    quality,
    progressive: true,
    optimize_coding: true,
    auto_subsample: !sharpChroma,
    chroma_subsample: sharpChroma ? 1 : 2,
  });
}

async function encodeWebp(
  imgData: ImageData,
  quality: number,
  lossless: boolean
): Promise<ArrayBuffer> {
  const { encode } = await getWebp();
  if (lossless) {
    return encode(imgData, {
      lossless: 1,
      quality: 75,
      method: 4,
      exact: 0,
    });
  }
  return encode(imgData, {
    lossless: 0,
    quality,
    method: 4,
    use_sharp_yuv: 1,
  });
}

async function encodeSharpPng(imgData: ImageData, colors: number): Promise<ArrayBuffer> {
  const UPNG = await getUpng();
  const { optimise } = await getOxipng();
  const rgbaCopy = imgData.data.buffer.slice(
    imgData.data.byteOffset,
    imgData.data.byteOffset + imgData.data.byteLength
  );
  const quantized = UPNG.encode([rgbaCopy], imgData.width, imgData.height, colors);
  // Extra lossless squeeze on top of UPNG palette output
  try {
    return await optimise(quantized, { level: 2, optimiseAlpha: true });
  } catch {
    return quantized;
  }
}

async function encodeLosslessPng(imgData: ImageData): Promise<ArrayBuffer> {
  const { optimise } = await getOxipng();
  return optimise(imgData, { level: 3, optimiseAlpha: true });
}

function extFromMime(mime: ImageOutputFormat): 'jpg' | 'png' | 'webp' {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

function normalizeOutputFormat(
  requested: ImageOutputFormat | 'original' | undefined,
  sourceMime: string
): ImageOutputFormat {
  if (requested && requested !== 'original') return requested;
  if (sourceMime === 'image/png') return 'image/png';
  if (sourceMime === 'image/webp') return 'image/webp';
  return 'image/jpeg';
}

async function runProcess(
  req: ImageProcessRequest,
  emit: (msg: string) => void
): Promise<ImageProcessResult> {
  emit('Membaca piksel gambar...');
  const blob = new Blob([req.buffer], { type: req.mimeType || 'image/png' });
  const bitmap = await createImageBitmap(blob);

  try {
    const origW = bitmap.width;
    const origH = bitmap.height;

    if (req.mode === 'resize') {
      const w = Math.max(1, Math.round(req.width || origW));
      const h = Math.max(1, Math.round(req.height || origH));
      const mime = normalizeOutputFormat(req.outputFormat, req.mimeType);
      const quality = Math.round(req.quality ?? 85);
      const imgData = bitmapToImageData(bitmap, w, h, mime === 'image/jpeg');

      emit(`Menyimpan ${w} x ${h} px (${extFromMime(mime).toUpperCase()})...`);
      let out: ArrayBuffer;
      let engineUsed: string;
      if (mime === 'image/png') {
        out = await encodeLosslessPng(imgData);
        engineUsed = 'OxiPNG Lossless';
      } else if (mime === 'image/webp') {
        out = await encodeWebp(imgData, quality, false);
        engineUsed = 'WebP Sharp YUV';
      } else {
        out = await encodeMozJpeg(imgData, quality, true);
        engineUsed = 'MozJPEG 4:4:4';
      }
      return {
        buffer: out,
        mimeType: mime,
        ext: extFromMime(mime),
        width: w,
        height: h,
        engineUsed,
        qualityUsed: mime === 'image/png' ? undefined : quality,
      };
    }

    if (req.mode === 'convert') {
      const mime = normalizeOutputFormat(req.outputFormat, req.mimeType);
      const quality = Math.round(req.quality ?? 85);
      const lossless = Boolean(req.lossless);
      const sharpChroma = req.sharpChroma ?? true;
      const imgData = bitmapToImageData(bitmap, origW, origH, mime === 'image/jpeg');

      emit(`Mengonversi ke ${extFromMime(mime).toUpperCase()}...`);
      let out: ArrayBuffer;
      let engineUsed: string;
      if (mime === 'image/png') {
        out = lossless ? await encodeLosslessPng(imgData) : await encodeSharpPng(imgData, 256);
        engineUsed = lossless ? 'OxiPNG Lossless' : 'UPNG 256 + OxiPNG';
      } else if (mime === 'image/webp') {
        out = await encodeWebp(imgData, quality, lossless);
        engineUsed = lossless ? 'WebP Lossless' : 'WebP Sharp YUV';
      } else {
        out = await encodeMozJpeg(imgData, quality, sharpChroma);
        engineUsed = sharpChroma ? 'MozJPEG 4:4:4' : 'MozJPEG 4:2:0';
      }
      return {
        buffer: out,
        mimeType: mime,
        ext: extFromMime(mime),
        width: origW,
        height: origH,
        engineUsed,
        qualityUsed: lossless || mime === 'image/png' ? undefined : quality,
      };
    }

    // Mode: compress (anti-blur)
    const baseData = bitmapToImageData(bitmap, origW, origH, false);
    const alpha = hasTransparency(baseData);
    const requestedStrategy: ImageCompressStrategy = req.strategy ?? 'auto';
    const sharpChroma = req.sharpChroma ?? true;
    const pngColors = req.pngColors ?? 256;
    const baseQuality = Math.round(req.quality ?? 82);
    const targetBytes = req.targetBytes ?? 0;
    const allowDownscale = Boolean(req.allowDownscale);

    let strategy: Exclude<ImageCompressStrategy, 'auto'>;
    if (requestedStrategy === 'auto') {
      if (req.mimeType === 'image/png' || req.mimeType === 'image/gif' || req.mimeType === 'image/bmp' || alpha) {
        strategy = 'sharp-png';
      } else if (req.mimeType === 'image/webp') {
        strategy = 'sharp-webp';
      } else {
        strategy = 'mozjpeg';
      }
    } else {
      strategy = requestedStrategy;
    }

    const mime: ImageOutputFormat =
      strategy === 'sharp-png' || strategy === 'lossless-png'
        ? 'image/png'
        : strategy === 'sharp-webp' || strategy === 'lossless-webp'
          ? 'image/webp'
          : 'image/jpeg';

    const encodeAt = async (w: number, h: number, q: number, colors = pngColors): Promise<ArrayBuffer> => {
      const data =
        w === origW && h === origH && mime !== 'image/jpeg'
          ? baseData
          : bitmapToImageData(bitmap, w, h, mime === 'image/jpeg');
      if (strategy === 'lossless-png') return encodeLosslessPng(data);
      if (strategy === 'sharp-png') return encodeSharpPng(data, colors);
      if (strategy === 'lossless-webp') return encodeWebp(data, 75, true);
      if (strategy === 'sharp-webp') return encodeWebp(data, q, false);
      return encodeMozJpeg(data, q, sharpChroma);
    };

    const engineLabel =
      strategy === 'lossless-png'
        ? 'OxiPNG Lossless'
        : strategy === 'sharp-png'
          ? `UPNG ${pngColors} + OxiPNG`
          : strategy === 'lossless-webp'
            ? 'WebP Lossless'
            : strategy === 'sharp-webp'
              ? 'WebP Sharp YUV'
              : sharpChroma
                ? 'MozJPEG 4:4:4'
                : 'MozJPEG 4:2:0';

    // Manual compression (no target bytes)
    if (!targetBytes) {
      emit(`Mengompres dengan ${engineLabel}...`);
      const out = await encodeAt(origW, origH, baseQuality);
      return {
        buffer: out,
        mimeType: mime,
        ext: extFromMime(mime),
        width: origW,
        height: origH,
        engineUsed: engineLabel,
        qualityUsed: strategy === 'sharp-webp' || strategy === 'mozjpeg' ? baseQuality : undefined,
      };
    }

    // Target-size search: keep original resolution first!
    emit(`Mencari setelan paling tajam (maks. ${Math.round(targetBytes / 1024)} KB)...`);
    let bestBuf: ArrayBuffer | null = null;
    let bestW = origW;
    let bestH = origH;
    let bestQ: number | undefined = baseQuality;
    let bestEngine = engineLabel;
    let downscaled = false;

    const maxPasses = allowDownscale ? 6 : 1;
    let scale = 1;

    for (let pass = 0; pass < maxPasses; pass++) {
      const w = Math.max(1, Math.round(origW * scale));
      const h = Math.max(1, Math.round(origH * scale));

      if (strategy === 'lossless-png' || strategy === 'lossless-webp') {
        const b = await encodeAt(w, h, 75);
        bestBuf = b;
        bestW = w;
        bestH = h;
        bestQ = undefined;
        if (b.byteLength <= targetBytes) break;
      } else if (strategy === 'sharp-png') {
        const paletteSteps = [256, 128, 64, 32];
        let hit = false;
        for (const c of paletteSteps) {
          const b = await encodeAt(w, h, baseQuality, c);
          bestBuf = b;
          bestW = w;
          bestH = h;
          bestQ = undefined;
          bestEngine = `UPNG ${c} + OxiPNG`;
          if (b.byteLength <= targetBytes) {
            hit = true;
            break;
          }
        }
        if (hit) break;
      } else {
        // Lossy WASM codec: keep quality >= 40 so text never turns mushy
        const minQ = 40;
        const maxQ = 95;
        const low = await encodeAt(w, h, minQ);
        if (low.byteLength <= targetBytes) {
          let lo = minQ;
          let hi = maxQ;
          let best = low;
          let bq = minQ;
          for (let i = 0; i < 6; i++) {
            const mid = Math.round((lo + hi) / 2);
            const b = await encodeAt(w, h, mid);
            if (b.byteLength <= targetBytes) {
              best = b;
              bq = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }
          bestBuf = best;
          bestW = w;
          bestH = h;
          bestQ = bq;
          break;
        } else {
          bestBuf = low;
          bestW = w;
          bestH = h;
          bestQ = minQ;
        }
      }

      if (!allowDownscale) break;
      scale *= 0.84;
      downscaled = true;
    }

    if (!bestBuf) throw new Error('Gagal mengompres gambar.');

    return {
      buffer: bestBuf,
      mimeType: mime,
      ext: extFromMime(mime),
      width: bestW,
      height: bestH,
      engineUsed: bestEngine,
      qualityUsed: bestQ,
      downscaled,
      targetMissed: bestBuf.byteLength > targetBytes,
    };
  } finally {
    bitmap.close();
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerReq>) => {
  const { id, payload } = event.data;
  const emit = (progress: string) => {
    self.postMessage({ id, progress } satisfies WorkerRes);
  };
  try {
    const result = await runProcess(payload, emit);
    self.postMessage({ id, ok: true, result } satisfies WorkerRes, [result.buffer]);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal memproses gambar.';
    self.postMessage({ id, ok: false, error: message } satisfies WorkerRes);
  }
});
