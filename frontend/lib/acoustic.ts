/**
 * Port of the research pipeline's acoustic.py (numpy) to TypeScript.
 * Same framing, autocorrelation F0, jitter/shimmer/HNR, syllable rate,
 * centroid and SNR so the browser reports the same descriptive metrics.
 * These metrics are descriptive only — they do NOT feed the risk score.
 */

export interface FeatureItem {
  key: string;
  name: string;
  value: number | null;
  unit: string;
  status: 'in' | 'low' | 'high' | 'info' | 'unknown';
  ref: string;
  hint: string;
}

export interface AcousticResult {
  ok: boolean;
  items: FeatureItem[];
  n_out: number;
  out_keys: string[];
  quality: 'good' | 'fair' | 'poor' | 'unknown';
  note: string;
}

const WIN = 640;
const HOP = 160;
const NFFT = 1024;
const F0_MIN = 70.0;
const F0_MAX = 400.0;
const SR = 16000;

const F0_REF: Record<string, [number, number]> = {
  male: [85.0, 180.0],
  female: [165.0, 255.0],
  unknown: [85.0, 255.0],
};

const INF = 1e9;
const REF: Record<string, [number, number]> = {
  'vowel:f0_std': [0.0, 1.5],
  'vowel:jitter': [0.0, 0.35],
  'vowel:shimmer': [0.0, 2.2],
  'vowel:hnr': [3.5, INF],
  'word:f0_std': [0.0, 3.2],
  'word:jitter': [0.0, 1.5],
  'word:shimmer': [0.0, 8.4],
  'word:hnr': [2.2, INF],
  'word:syl_rate': [2.2, INF],
  'word:pause_mean': [0.0, 0.65],
  'word:snr': [20.0, INF],
  'ddk:syl_rate': [4.5, INF],
  'ddk:pause_mean': [0.0, 0.45],
  'ddk:hnr': [0.2, INF],
};

const HANN = (() => {
  const w = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  return w;
})();

function median(a: ArrayLike<number>): number {
  const arr = Array.from(a).sort((x, y) => x - y);
  const n = arr.length;
  if (n === 0) return NaN;
  return n % 2 === 1 ? arr[(n - 1) / 2] : 0.5 * (arr[n / 2 - 1] + arr[n / 2]);
}

function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
}

function stdPop(a: ArrayLike<number>): number {
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - m;
    s += d * d;
  }
  return Math.sqrt(s / a.length);
}

/** numpy-style linear-interpolation percentile */
function percentile(a: ArrayLike<number>, q: number): number {
  const arr = Array.from(a).sort((x, y) => x - y);
  const n = arr.length;
  if (n === 0) return NaN;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const frac = pos - lo;
  if (lo + 1 >= n) return arr[n - 1];
  return arr[lo] + (arr[lo + 1] - arr[lo]) * frac;
}

function meanRuns(mask: ArrayLike<boolean | number>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let s = -1;
  for (let i = 0; i < mask.length; i++) {
    const on = !!mask[i];
    if (on && s < 0) s = i;
    else if (!on && s >= 0) {
      out.push([s, i - s]);
      s = -1;
    }
  }
  if (s >= 0) out.push([s, mask.length - s]);
  return out;
}

/** numpy.convolve(env, ones(5)/5, mode='same') */
function smooth5(env: Float64Array): Float64Array {
  const n = env.length;
  const out = new Float64Array(n);
  const half = 2;
  for (let k = 0; k < n; k++) {
    let s = 0;
    for (let j = 0; j < 5; j++) {
      const idx = k + j - half;
      if (idx >= 0 && idx < n) s += env[idx];
    }
    out[k] = s / 5;
  }
  return out;
}

// ---------------- radix-2 FFT (power of two, for centroid) ----------------
class FFT {
  n: number;
  private rev: Uint32Array;
  private cos: Float64Array;
  private sin: Float64Array;

  constructor(n: number) {
    this.n = n;
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let j = 0; j < bits; j++) r |= ((i >> j) & 1) << (bits - 1 - j);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
  }

  forward(re: Float64Array, im: Float64Array): void {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = sin[k * step];
          const i0 = start + k;
          const i1 = i0 + half;
          const xr = re[i1] * wr - im[i1] * wi;
          const xi = re[i1] * wi + im[i1] * wr;
          re[i1] = re[i0] - xr;
          im[i1] = im[i0] - xi;
          re[i0] += xr;
          im[i0] += xi;
        }
      }
    }
  }
}

const fft1024 = new FFT(NFFT);

/** |rfft(frame * hann, 1024)| magnitudes */
function magnitudeSpectrum(frame: Float64Array): Float64Array {
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  for (let i = 0; i < WIN && i < NFFT; i++) re[i] = frame[i] * HANN[i];
  fft1024.forward(re, im);
  const mag = new Float64Array(NFFT / 2 + 1);
  for (let i = 0; i <= NFFT / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

// ---------------- feature extraction ----------------

export function extractAcoustic(
  x: Float32Array | Float64Array,
  gender: string,
  task: 'vowel' | 'word' | 'sentence' | 'ddk',
): AcousticResult {
  const n = x.length;
  if (n < 0.6 * SR) {
    return { ok: false, items: [], n_out: 0, out_keys: [], quality: 'unknown', note: '录音过短，无法提取声学特征' };
  }

  const nFrames = 1 + Math.floor((n - WIN) / HOP);
  const f0 = new Float64Array(nFrames);
  const rms = new Float64Array(nFrames);
  const peak = new Float64Array(nFrames);
  const voiced = new Uint8Array(nFrames);
  const lo = Math.floor(SR / F0_MAX); // 40
  const hi = Math.ceil(SR / F0_MIN); // 229

  const xw = new Float64Array(WIN);
  const r = new Float64Array(hi + 3);

  for (let f = 0; f < nFrames; f++) {
    const off = f * HOP;
    let m = 0;
    for (let i = 0; i < WIN; i++) m += x[off + i];
    m /= WIN;
    let ss = 0;
    for (let i = 0; i < WIN; i++) {
      const v = x[off + i] - m;
      xw[i] = v * HANN[i];
      ss += v * v;
    }
    rms[f] = Math.sqrt(ss / WIN + 1e-12);

    const r0 = (() => {
      let s = 0;
      for (let i = 0; i < WIN; i++) s += xw[i] * xw[i];
      return s + 1e-9;
    })();

    // linear autocorrelation for lags needed by F0 search (parabolic uses ±1)
    let bestLag = lo;
    let bestVal = -Infinity;
    for (let lag = lo - 1; lag <= hi + 1; lag++) {
      let s = 0;
      const lim = WIN - lag;
      for (let i = 0; i < lim; i++) s += xw[i] * xw[i + lag];
      r[lag] = s / r0;
      if (lag >= lo && lag <= hi && r[lag] > bestVal) {
        bestVal = r[lag];
        bestLag = lag;
      }
    }

    let lagF = bestLag;
    if (bestLag > lo && bestLag < hi) {
      const a = r[bestLag - 1];
      const b = r[bestLag];
      const c = r[bestLag + 1];
      const denom = a - 2 * b + c;
      const shift = Math.abs(denom) > 1e-9 ? 0.5 * (a - c) / denom : 0;
      lagF = bestLag + shift;
    }
    f0[f] = SR / Math.max(lagF, 1e-6);
    peak[f] = bestVal;
  }

  const thr = Math.max(1e-3, 0.06 * percentile(rms, 0.95));
  for (let f = 0; f < nFrames; f++) {
    voiced[f] =
      peak[f] > 0.3 && rms[f] > thr && f0[f] >= F0_MIN && f0[f] <= F0_MAX ? 1 : 0;
  }

  // octave errors: drop frames whose f0 deviates >35% from median
  const vIdx: number[] = [];
  for (let f = 0; f < nFrames; f++) if (voiced[f]) vIdx.push(f);
  if (vIdx.length >= 5) {
    const med = median(vIdx.map((i) => f0[i]));
    for (const i of vIdx) {
      if (Math.abs(f0[i] - med) / med > 0.35) f0[i] = NaN;
    }
  }

  const hv: boolean[] = [];
  for (let f = 0; f < nFrames; f++) hv.push(!!voiced[f] && !Number.isNaN(f0[f]));

  const f0v = hv.map((on, i) => (on ? f0[i] : NaN)).filter((v) => !Number.isNaN(v));
  const f0Mean = f0v.length >= 5 ? median(f0v) : null;
  const st = (v: number) => 12 * Math.log2(Math.max(v, 1e-6) / 100);
  const f0Std = f0v.length >= 10 ? stdPop(f0v.map(st)) : null;

  const jit: number[] = [];
  const shm: number[] = [];
  for (const [s, len] of meanRuns(hv)) {
    if (len < 4) continue;
    const seg: number[] = [];
    const segR: number[] = [];
    for (let i = s; i < s + len; i++) {
      seg.push(f0[i]);
      segR.push(rms[i]);
    }
    const segMean = mean(seg);
    const segRMean = mean(segR);
    for (let i = 1; i < len; i++) {
      jit.push(Math.abs(seg[i] - seg[i - 1]) / (segMean + 1e-9) * 100);
      shm.push(Math.abs(segR[i] - segR[i - 1]) / (segRMean + 1e-9) * 100);
    }
  }
  const jitter = jit.length ? median(jit) : null;
  const shimmer = shm.length ? median(shm) : null;

  const pv = hv.map((on, i) => (on ? peak[i] : NaN)).filter((v) => !Number.isNaN(v));
  const hnr =
    pv.length >= 5
      ? median(
          pv.map((p) => 10 * Math.log10(Math.min(Math.max(p, 1e-4), 0.999) / Math.min(Math.max(1 - p, 1e-4), 0.999))),
        )
      : null;

  const p95 = percentile(rms, 0.95) + 1e-9;
  const env = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) env[i] = rms[i] / p95;
  const sm = smooth5(env);
  const above: boolean[] = Array.from(sm, (v) => v >= 0.18);
  let onsets = 0;
  let aboveCount = 0;
  for (let i = 0; i < nFrames; i++) if (above[i]) aboveCount++;
  for (const [, len] of meanRuns(above)) if (len >= 3) onsets++;
  const hopSec = HOP / SR;
  const speechSec = Math.max(aboveCount * hopSec, 0.5);
  const sylRate = onsets > 0 ? onsets / speechSec : null;

  const voicedRatio = (hv.filter(Boolean).length / nFrames) * 100;

  const pauses: number[] = [];
  for (const [, len] of meanRuns(above.map((v) => !v))) {
    const dur = len * hopSec;
    if (dur >= 0.15) pauses.push(dur);
  }
  const pauseMean = pauses.length ? mean(pauses) : null;

  let centroid: number | null = null;
  const hvCount = hv.filter(Boolean).length;
  if (hvCount >= 5) {
    const cents: number[] = [];
    for (let f = 0; f < nFrames; f++) {
      if (!hv[f]) continue;
      const off = f * HOP;
      // server uses raw frames here (no per-frame mean removal) — keep it identical
      const fr = new Float64Array(WIN);
      for (let i = 0; i < WIN; i++) fr[i] = x[off + i];
      const mag = magnitudeSpectrum(fr);
      let num = 0;
      let den = 0;
      for (let k = 0; k < mag.length; k++) {
        const freq = (k * SR) / NFFT;
        num += mag[k] * freq;
        den += mag[k];
      }
      if (den > 0) cents.push(num / den);
    }
    centroid = cents.length ? median(cents) : null;
  }

  const speechRms = hvCount >= 5 ? median(hv.map((on, i) => (on ? rms[i] : NaN)).filter((v) => !Number.isNaN(v))) : null;
  const noiseRms = percentile(rms, 0.1);
  const snr =
    speechRms && noiseRms < 0.5 * speechRms ? 20 * Math.log10(speechRms / Math.max(noiseRms, 1e-6)) : null;

  const f0Ref = F0_REF[gender] || F0_REF.unknown;
  const items: FeatureItem[] = [];

  const fmtG = (v: number): string => {
    if (!Number.isFinite(v)) return String(v);
    return parseFloat(v.toPrecision(6)).toString();
  };

  const add = (
    key: string,
    name: string,
    value: number | null,
    unit: string,
    ref: [number, number] | null,
    hint: string,
    digits = 2,
  ) => {
    let refTxt = '—';
    if (ref) {
      const [loV, hiV] = ref;
      if (hiV >= 1e8) refTxt = `≥ ${fmtG(loV)}`;
      else if (loV <= 0) refTxt = `≤ ${fmtG(hiV)}`;
      else refTxt = `${fmtG(loV)}~${fmtG(hiV)}`;
    }
    let status: FeatureItem['status'];
    if (value === null) status = 'unknown';
    else if (!ref) status = 'info';
    else status = value < ref[0] ? 'low' : value > ref[1] ? 'high' : 'in';
    const factor = Math.pow(10, digits);
    items.push({
      key,
      name,
      value: value === null ? null : Math.round(value * factor) / factor,
      unit,
      status,
      ref: refTxt,
      hint,
    });
  };

  add('f0_mean', '音高（基频）', f0Mean, 'Hz', task === 'vowel' ? f0Ref : null,
    '说话声音的高低。男女差异大，参考区间按性别给；朗读时本来就会有起伏，所以只有持续元音这一项才标范围。', 1);
  add('f0_std', '音高稳定性', f0Std, '半音', REF[`${task}:f0_std`] || null,
    '音高上下波动的幅度。数值大 = 调门忽高忽低、声音发颤。');
  add('jitter', '声带周期稳定性', jitter, '%', REF[`${task}:jitter`] || null,
    '相邻声门周期长短的不一致程度，俗称 jitter。');
  add('shimmer', '振幅稳定性', shimmer, '%', REF[`${task}:shimmer`] || null,
    '相邻周期音量大小的不一致程度，俗称 shimmer。');
  add('hnr', '嗓音清晰度（谐噪比）', hnr, 'dB', REF[`${task}:hnr`] || null,
    '谐波成分相对噪声的比例。偏低=声音里沙哑、气声的成分多。', 1);
  add('syl_rate', '语速（音节率）', sylRate, '音节/秒', REF[`${task}:syl_rate`] || null,
    '用能量起伏估算的说话速度。', 1);
  add('pause_mean', '平均停顿', pauseMean, '秒', REF[`${task}:pause_mean`] || null,
    '句子中间停下来的平均时长。');
  add('voiced_ratio', '有效发声占比', voicedRatio, '%', REF[`${task}:voiced_ratio`] || null,
    '录音里真正有声音的部分占比，太低通常是停顿多或离麦克风远。', 1);
  add('centroid', '音色亮度（频谱质心）', centroid, 'Hz', null,
    '声音明亮或沉闷的程度，主要受录音设备和距离影响，仅作参考。', 0);
  add('snr', '录音信噪比', snr, 'dB', REF[`${task}:snr`] || null,
    '人声与底噪的差距，用来判断这次录音够不够干净。', 1);

  const outKeys = items.filter((i) => i.status === 'low' || i.status === 'high').map((i) => i.key);
  const quality: AcousticResult['quality'] = snr === null || snr >= 22 ? 'good' : snr >= 16 ? 'fair' : 'poor';

  return {
    ok: true,
    items,
    n_out: outKeys.length,
    out_keys: outKeys,
    quality,
    note:
      '参考区间为本项目在 107 位受试者健康组上的实测范围（p10~p90），手机麦克风与压缩编码会影响数值；这些指标仅描述发声状态，不参与风险判定。',
  };
}

export const FEATURE_ORDER = [
  'f0_mean', 'f0_std', 'jitter', 'shimmer', 'hnr',
  'syl_rate', 'pause_mean', 'voiced_ratio', 'snr', 'centroid',
];

export interface SessionFeatures {
  items: FeatureItem[];
  n_out: number;
  out_keys: string[];
  quality: AcousticResult['quality'];
  note: string;
}

export function sessionFeatures(
  featWav: { vowel?: Float32Array; word?: Float32Array; sentence?: Float32Array },
  gender: string,
): SessionFeatures {
  let items: FeatureItem[] = [];
  let last: AcousticResult | null = null;
  const read = concatF32([featWav.word, featWav.sentence]);

  if (featWav.vowel && featWav.vowel.length > 0) {
    const fv = extractAcoustic(featWav.vowel, gender, 'vowel');
    const keep = new Set(['f0_mean', 'f0_std', 'jitter', 'shimmer', 'hnr']);
    items = items.concat(fv.items.filter((i) => keep.has(i.key)));
    last = fv;
  }
  if (read && read.length > 0) {
    const fw = extractAcoustic(read, gender, 'word');
    const keep = new Set(['syl_rate', 'pause_mean', 'voiced_ratio', 'snr', 'centroid']);
    if (!featWav.vowel) ['f0_mean', 'f0_std', 'jitter', 'shimmer', 'hnr'].forEach((k) => keep.add(k));
    items = items.concat(fw.items.filter((i) => keep.has(i.key)));
    last = fw;
  }
  if (items.length === 0) {
    return { items: [], n_out: 0, out_keys: [], quality: 'unknown', note: '录音过短，未提取到声学特征' };
  }
  items.sort((a, b) => {
    const ia = FEATURE_ORDER.indexOf(a.key);
    const ib = FEATURE_ORDER.indexOf(b.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const snrIt = items.find((i) => i.key === 'snr');
  const snrV = snrIt ? (snrIt.value as number) : null;
  const outKeys = items.filter((i) => i.status === 'low' || i.status === 'high').map((i) => i.key);
  return {
    items,
    n_out: outKeys.length,
    out_keys: outKeys,
    quality: snrV === null || snrV >= 22 ? 'good' : snrV >= 16 ? 'fair' : 'poor',
    note: last ? last.note : '',
  };
}

export function concatF32(parts: Array<Float32Array | undefined>): Float32Array | null {
  const list = parts.filter((p): p is Float32Array => !!p && p.length > 0);
  if (list.length === 0) return null;
  let n = 0;
  for (const p of list) n += p.length;
  const out = new Float32Array(n);
  let off = 0;
  for (const p of list) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
