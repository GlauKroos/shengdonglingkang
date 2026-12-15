/** Audio capture + decoding helpers. All processing stays in the browser. */

export async function decodeTo16k(input: Blob | ArrayBuffer): Promise<Float32Array> {
  const buf = input instanceof Blob ? await input.arrayBuffer() : input;
  const Ctx: typeof AudioContext =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let ac: AudioContext;
  try {
    ac = new Ctx({ sampleRate: 16000 });
  } catch {
    ac = new Ctx();
  }
  let audio: AudioBuffer;
  try {
    audio = await ac.decodeAudioData(buf.slice(0));
  } finally {
    void ac.close();
  }
  if (audio.sampleRate === 16000 && audio.numberOfChannels === 1) {
    return audio.getChannelData(0).slice();
  }
  const length = Math.max(1, Math.ceil(audio.duration * 16000));
  const oc = new OfflineAudioContext(1, length, 16000);
  const src = oc.createBufferSource();
  src.buffer = audio;
  src.connect(oc.destination);
  src.start();
  const rendered = await oc.startRendering();
  return rendered.getChannelData(0).slice();
}

export function pickRecorderMime(): string | undefined {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  if (typeof MediaRecorder === 'undefined') return undefined;
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

export interface RecorderHandle {
  stop: () => Promise<Blob>;
  cancel: () => void;
  mimeType: string;
}

export async function startRecording(): Promise<RecorderHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前浏览器不支持麦克风录音，请换用最新版 Chrome / Edge / Safari');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const mime = pickRecorderMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const done = new Promise<Blob>((resolve, reject) => {
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }));
    };
    rec.onerror = (e) => {
      stream.getTracks().forEach((t) => t.stop());
      reject(new Error(`录音失败：${(e as unknown as { error?: Error }).error?.message || '未知错误'}`));
    };
  });
  rec.start(250);
  return {
    mimeType: rec.mimeType || mime || 'audio/webm',
    stop: () => {
      if (rec.state !== 'inactive') rec.stop();
      return done;
    },
    cancel: () => {
      if (rec.state !== 'inactive') rec.stop();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

/** Record for a fixed duration, resolving with the raw blob. */
export async function recordFor(seconds: number, onTick?: (left: number) => void): Promise<{ blob: Blob; mime: string }> {
  const handle = await startRecording();
  const t0 = performance.now();
  let timer = 0;
  const finished = new Promise<{ blob: Blob; mime: string }>((resolve, reject) => {
    timer = window.setInterval(() => {
      const left = Math.max(0, seconds - (performance.now() - t0) / 1000);
      onTick?.(left);
      if (left <= 0) {
        window.clearInterval(timer);
        handle
          .stop()
          .then((blob) => resolve({ blob, mime: handle.mimeType }))
          .catch(reject);
      }
    }, 100);
  });
  return finished;
}

export function formatSeconds(v: number): string {
  return v >= 10 ? v.toFixed(0) : v.toFixed(1);
}
