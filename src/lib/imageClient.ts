import type { ImageProcessRequest, ImageProcessResult } from './types';

type Pending = {
  resolve: (res: ImageProcessResult) => void;
  reject: (err: Error) => void;
  onProgress?: (msg: string) => void;
};

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./workers/image.worker.ts', import.meta.url), {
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
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error || 'Gagal memproses gambar.'));
      }
    });
    worker.addEventListener('error', (err) => {
      for (const [, entry] of pending) {
        entry.reject(new Error(err.message || 'Worker gambar mengalami kesalahan.'));
      }
      pending.clear();
      worker?.terminate();
      worker = null;
    });
  }
  return worker;
}

export function processImageInWorker(
  payload: ImageProcessRequest,
  onProgress?: (msg: string) => void
): Promise<ImageProcessResult> {
  const w = getWorker();
  const id = ++seq;
  // Clone buffer so caller retains original file bytes across re-runs
  const copy = payload.buffer.slice(0);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    w.postMessage({ id, payload: { ...payload, buffer: copy } }, [copy]);
  });
}
