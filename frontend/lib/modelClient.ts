/** Main-thread client for the ONNX worker: model download, cache, scoring. */
import { MODEL_FILES, MODELS_DIR, MODEL_CACHE_NAME, MODEL_BYTES_HINT, MODEL_FILE_BYTES, ORT_DIR } from './modelConfig';

export interface LoadProgress {
  stage: 'download' | 'cached' | 'init';
  loaded: number;
  total: number;
}

interface Pending {
  resolve: (logits: number[]) => void;
  reject: (e: Error) => void;
  onProgress?: (done: number, total: number) => void;
}

let worker: Worker | null = null;
let initSent = false;
let ready = false;
let backend = '';
let initError: string | null = null;
let loadCb: ((p: LoadProgress) => void) | null = null;
let readyResolve: (() => void) | null = null;
let readyReject: ((e: Error) => void) | null = null;
const pending = new Map<number, Pending>();
let seq = 1;

const modelUrls = () => MODEL_FILES.map((f) => new URL(MODELS_DIR + f, document.baseURI).href);

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./inferenceWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent) => {
    const m = ev.data as Record<string, unknown>;
    if (m.type === 'load') {
      loadCb?.({ stage: m.stage as LoadProgress['stage'], loaded: m.loaded as number, total: m.total as number });
    } else if (m.type === 'ready') {
      ready = true;
      backend = String(m.backend);
      loadCb?.({ stage: 'init', loaded: 1, total: 1 });
      readyResolve?.();
      readyResolve = null;
      readyReject = null;
    } else if (m.type === 'progress') {
      const p = pending.get(m.id as number);
      p?.onProgress?.(m.done as number, m.total as number);
    } else if (m.type === 'result') {
      const p = pending.get(m.id as number);
      if (p) {
        pending.delete(m.id as number);
        p.resolve(m.logits as number[]);
      }
    } else if (m.type === 'error') {
      const id = m.id as number | null;
      const err = new Error(String(m.message));
      if (id != null && pending.has(id)) {
        pending.get(id)!.reject(err);
        pending.delete(id);
      } else {
        initError = err.message;
        readyReject?.(err);
        readyResolve = null;
        readyReject = null;
      }
    }
  };
  return worker;
}

export function modelStatus(): { ready: boolean; backend: string; error: string | null } {
  return { ready, backend, error: initError };
}

export async function ensureModel(onProgress?: (p: LoadProgress) => void): Promise<string> {
  if (ready) return backend;
  if (initError) throw new Error(initError);
  if (onProgress) loadCb = onProgress;
  ensureWorker();
  const readyPromise = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  if (!initSent) {
    initSent = true;
    const wasmBase = new URL(ORT_DIR, document.baseURI).href;
    worker!.postMessage({
      type: 'init',
      modelUrls: modelUrls(),
      modelBytes: MODEL_FILES.map((_, i) => MODEL_FILE_BYTES[i] ?? Math.round(MODEL_BYTES_HINT / MODEL_FILES.length)),
      wasmPaths: wasmBase,
      cacheName: MODEL_CACHE_NAME,
    });
  }
  await readyPromise;
  return backend;
}

export function scoreSlices(
  slices: Float32Array[],
  onProgress?: (done: number, total: number) => void,
): Promise<number[]> {
  ensureWorker();
  const id = seq++;
  const bufs = slices.map((s) => s.slice().buffer as ArrayBuffer);
  return new Promise<number[]>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    worker!.postMessage({ type: 'score', id, slices: bufs }, bufs);
  });
}
