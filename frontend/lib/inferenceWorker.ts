/** Worker-side ONNX Runtime Web inference. The model is hosted as two chained
 * ONNX files (hosting limit: 50 MiB per file); part A ends at the layer-5
 * output and part B consumes it, with identical tensor names. */
import * as ort from 'onnxruntime-web';

type InitMsg = {
  type: 'init';
  modelUrls: string[];
  modelBytes: number[];
  wasmPaths: string;
  cacheName: string;
};
type ScoreMsg = { type: 'score'; id: number; slices: ArrayBuffer[] };
type Msg = InitMsg | ScoreMsg;

let sessions: ort.InferenceSession[] = [];
let bInputs: readonly string[] = [];
let bOutput = '';
let backend = '';
let initPromise: Promise<void> | null = null;
let cacheName = 'pd-model-v4';

function post(msg: unknown, transfer: Transferable[] = []) {
  (self as unknown as Worker).postMessage(msg, transfer);
}

async function loadModelBuffer(
  modelUrl: string,
  index: number,
  totals: number[],
  loaded: number[],
): Promise<ArrayBuffer> {
  const report = (stage: 'download' | 'cached') => {
    post({
      type: 'load',
      stage,
      loaded: loaded.reduce((a, b) => a + b, 0),
      total: totals.reduce((a, b) => a + b, 0),
    });
  };
  try {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(modelUrl);
    if (hit) {
      const buf = await hit.arrayBuffer();
      loaded[index] = buf.byteLength;
      report('cached');
      return buf;
    }
    const res = await fetch(modelUrl);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || totals[index] || 0;
    totals[index] = total;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        got += value.byteLength;
        loaded[index] = got;
        report('download');
      }
    }
    const out = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    try {
      await cache.put(modelUrl, new Response(out.slice().buffer, { headers: { 'content-type': 'application/octet-stream' } }));
    } catch {
      // cache quota / private mode — inference still works without cache
    }
    return out.buffer;
  } catch (e) {
    throw new Error(`模型下载失败：${(e as Error).message}`);
  }
}

async function init(msg: InitMsg): Promise<void> {
  ort.env.wasm.wasmPaths = msg.wasmPaths;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  cacheName = msg.cacheName;

  const totals = msg.modelUrls.map((_, i) => msg.modelBytes[i] ?? 0);
  const loaded = msg.modelUrls.map(() => 0);
  const bufs: ArrayBuffer[] = [];
  for (let i = 0; i < msg.modelUrls.length; i++) {
    bufs.push(await loadModelBuffer(msg.modelUrls[i], i, totals, loaded));
  }

  sessions = [];
  for (const buf of bufs) {
    sessions.push(await ort.InferenceSession.create(buf, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    }));
  }
  bInputs = sessions[1].inputNames;
  bOutput = sessions[1].outputNames[0];
  backend = 'wasm';
  post({ type: 'ready', backend });
}

async function score(id: number, bufs: ArrayBuffer[]): Promise<void> {
  if (sessions.length !== 2) throw new Error('模型尚未初始化');
  const out: number[] = [];
  for (let i = 0; i < bufs.length; i++) {
    const t = new ort.Tensor('float32', new Float32Array(bufs[i]), [1, bufs[i].byteLength / 4]);
    const mid = await sessions[0].run({ wav: t });
    const feed: Record<string, ort.Tensor> = {};
    for (const name of bInputs) {
      const v = mid[name];
      if (!v) throw new Error(`中间张量缺失：${name}`);
      feed[name] = v;
    }
    const res = await sessions[1].run(feed);
    const logit = res[bOutput].data as Float32Array;
    out.push(logit[0]);
    post({ type: 'progress', id, done: i + 1, total: bufs.length });
  }
  post({ type: 'result', id, logits: out });
}

self.onmessage = async (ev: MessageEvent<Msg>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      initPromise = init(msg).catch((e: Error) => {
        initPromise = null;
        post({ type: 'error', message: e.message });
        throw e;
      });
      await initPromise;
    } else if (msg.type === 'score') {
      if (!initPromise) throw new Error('模型尚未初始化');
      await initPromise;
      await score(msg.id, msg.slices);
    }
  } catch (e) {
    post({ type: 'error', id: (msg as ScoreMsg).id ?? null, message: (e as Error).message });
  }
};
