/**
 * Session analysis pipeline, ported from pd_pipeline/08_predict.py.
 * The ONNX model produces per-slice logits (supplied by scoreSlices);
 * everything else here — chunking, voiced-slice filtering, Platt
 * calibration, per-task pooling and the advice text — matches the
 * server implementation that produced the validated metrics.
 */
import { sessionFeatures, type FeatureItem, type SessionFeatures } from './acoustic';

export const SR = 16000;
export const WIN_SEC = 2.0;
export const HOP_SEC = 1.0;
export const FIXED_LEN = 32000;
export const MIN_RMS = 5e-3;
export const MIN_VOICED_SEGS = 3;
export const MIN_DURATION_WARN = 10.0;

export const CALIB = { a: 2.1430473091212914, b: 0.6389660454557755, thrProb: 0.5620647005179561 };

export const SCORE_KINDS = ['word', 'sentence', 'ddk'] as const;
export type Kind = 'vowel' | 'word' | 'sentence' | 'ddk';

export const KIND_LABEL: Record<Kind, string> = {
  vowel: '元音发声',
  word: '词表朗读',
  sentence: '短句朗读',
  ddk: '音节重复',
};

export interface Clip {
  kind: Kind;
  pcm: Float32Array;
}

export interface KindScore {
  label: string;
  logit: number;
  percent: number;
  segments: number;
  risk: string;
}

export interface SessionResult {
  probability: number;
  percent: number;
  level: string;
  positive: boolean;
  threshold_prob: number;
  per_kind: Record<string, KindScore>;
  scored_kinds: string[];
  features: FeatureItem[];
  feature_summary: {
    n_out: number;
    out_keys: string[];
    quality: string;
    note: string;
  };
  profile: { gender: string; age: number | null };
  advice: { summary: string; suggestions: string[]; limitations: string[] };
  duration_sec: number;
  clips: number;
  segments: number;
  segments_total: number;
  segments_dropped: number;
  logit_mean: number;
  logit_std: number;
  consistency: string;
  model: string;
  per_arch_logit: Record<string, number>;
  warnings: string[];
  disclaimer: string;
}

export function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export function toProbability(z: number, a = CALIB.a, b = CALIB.b): number {
  return sigmoid(a * z + b);
}

export function levelOf(p: number, thr: number = CALIB.thrProb): string {
  return p >= thr ? '较高风险' : '较低风险';
}

export function chunkify(wav: Float32Array): Float32Array[] {
  const L = Math.round(WIN_SEC * SR);
  const H = Math.round(HOP_SEC * SR);
  const n = wav.length;
  if (n <= L) {
    const out = new Float32Array(L);
    out.set(wav);
    return [out];
  }
  const starts: number[] = [];
  for (let s = 0; s <= n - L; s += H) starts.push(s);
  if (starts[starts.length - 1] + L < n) starts.push(n - L);
  return starts.map((s) => wav.subarray(s, s + L));
}

export function sliceRms(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / x.length);
}

export function concatPcm(parts: Float32Array[]): Float32Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Float32Array(n);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export interface PrepareResult {
  slices: Float32Array[];
  labels: Kind[];
  nAll: number;
  nDropped: number;
  durationSec: number;
  featWav: { vowel?: Float32Array; word?: Float32Array; sentence?: Float32Array };
}

/** Split scored clips into 2 s slices and drop silent ones (>=3 kept). */
export function prepareSession(clips: Clip[]): PrepareResult {
  const kindSlices: Partial<Record<Kind, Float32Array[]>> = {};
  const labels: Kind[] = [];
  const featParts: Partial<Record<Kind, Float32Array[]>> = {};
  let durSamples = 0;
  for (const c of clips) {
    durSamples += c.pcm.length;
    (featParts[c.kind] ||= []).push(c.pcm);
    if ((SCORE_KINDS as readonly string[]).includes(c.kind)) {
      const sg = chunkify(c.pcm);
      (kindSlices[c.kind] ||= []).push(...sg);
      for (const _ of sg) labels.push(c.kind);
    }
  }
  const all: Float32Array[] = [];
  for (const k of Object.keys(kindSlices) as Kind[]) all.push(...kindSlices[k]!);
  if (all.length === 0) throw new Error('没有可打分的录音：word / sentence / ddk 至少要有一段');

  const rms = all.map(sliceRms);
  const keep = rms.map((r) => r >= MIN_RMS);
  const nKeep = keep.filter(Boolean).length;
  let slices: Float32Array[];
  let outLabels: Kind[];
  if (nKeep >= MIN_VOICED_SEGS) {
    slices = all.filter((_, i) => keep[i]);
    outLabels = labels.filter((_, i) => keep[i]);
  } else {
    slices = all;
    outLabels = labels;
  }
  const featWav: PrepareResult['featWav'] = {};
  if (featParts.vowel) featWav.vowel = concatPcm(featParts.vowel);
  if (featParts.word) featWav.word = concatPcm(featParts.word);
  if (featParts.sentence) featWav.sentence = concatPcm(featParts.sentence);
  return {
    slices,
    labels: outLabels,
    nAll: all.length,
    nDropped: all.length - slices.length,
    durationSec: durSamples / SR,
    featWav,
  };
}

function normalizeGender(g: string): string {
  const s = (g || '').toLowerCase();
  return s === 'male' || s === 'm' ? 'male' : s === 'female' || s === 'f' ? 'female' : 'unknown';
}

function rounded(v: number, d: number): number {
  const f = Math.pow(10, d);
  return Math.round(v * f) / f;
}

function mean(a: number[]): number {
  let s = 0;
  for (const v of a) s += v;
  return s / a.length;
}

function stdPop(a: number[]): number {
  const m = mean(a);
  let s = 0;
  for (const v of a) s += (v - m) * (v - m);
  return Math.sqrt(s / a.length);
}

const VOWEL_FLAGS = ['f0_std', 'jitter', 'shimmer', 'hnr'];

function buildAdvice(
  p: number,
  thr: number,
  feats: SessionFeatures,
  profile: { gender: string; age: number | null },
  perKind: Record<string, KindScore>,
): SessionResult['advice'] {
  const high = p >= thr;
  const age = profile.age;
  const sugg: string[] = [];
  const limits: string[] = [];
  const itemMap = new Map(feats.items.map((i) => [i.key, i]));
  const out = (k: string) => {
    const it = itemMap.get(k);
    return !!it && (it.status === 'low' || it.status === 'high');
  };

  let summary: string;
  if (high) {
    summary =
      `本次检测为较高风险（概率 ${(100 * p).toFixed(1)}%，判定阈值 ` +
      `${(100 * thr).toFixed(1)}%）：录音中的整体语音模式与帕金森病相关的` +
      `言语改变有一定吻合。`;
    sugg.push(
      '建议尽早到神经内科就诊，有条件优先选择运动障碍专科（帕金森专病门诊），把这份筛查结果一并给医生看。',
    );
    sugg.push(
      '就诊时主动说明近一年有没有这些变化：动作变慢、手臂摆动减少、手抖、走路拖步、写字变小、系扣子困难、嗅觉减退、便秘、睡眠中喊叫或踢打。',
    );
  } else {
    summary =
      `本次检测为较低风险（概率 ${(100 * p).toFixed(1)}%，判定阈值 ` +
      `${(100 * thr).toFixed(1)}%）：未发现明显的帕金森病相关言语特征。`;
    sugg.push(
      '目前不需要针对帕金森病做特别处理。如果你或家人近期确实感觉说话变慢、声音变小、吐字不清，仍然建议到医院评估——语音筛查只能提示帕金森病相关的改变，不能排除其他原因。',
    );
  }

  const vflags = VOWEL_FLAGS.filter(out);
  if (vflags.length >= 2) {
    sugg.push(
      '客观声学指标里有几项偏离参考范围（音高或音量波动偏大、嗓音清晰度偏低）。这类偏离也常见于年龄增长、长期用嗓、吸烟、近期感冒或咽喉炎症，持续存在的话可以顺便看看耳鼻喉科。',
    );
  }
  if (out('syl_rate') || out('pause_mean')) {
    sugg.push('这次录音的语速偏慢或停顿偏多。如果你自己也觉得近来说话比以前慢、中间容易卡住，值得跟医生提一句。');
  }
  if (feats.quality === 'poor') {
    limits.push('这次录音环境偏吵或离手机较远，声学指标的可靠性下降，建议在安静房间重录一次再参考。');
  }

  const per = Object.values(perKind).map((v) => v.logit);
  if (per.length >= 2 && Math.max(...per) - Math.min(...per) > 1.2) {
    const w = Object.values(perKind).reduce((m, v) => (v.logit > m.logit ? v : m));
    limits.push(
      `各环节结论不完全一致（${w.label}分数明显偏高）。综合分按切片数加权，单环节时长较短、波动大，以综合分为准。`,
    );
  }

  if (high && age) {
    if (age < 50) {
      sugg.push(`你填写的年龄是 ${age} 岁，这个年龄段出现这类语音改变相对少见，更建议做一次专科评估把原因查清楚。`);
    } else if (age >= 70) {
      limits.push('70 岁以上人群的嗓音稳定性本身会随年龄下降，语音特征必须结合面诊解读，不要只看数字。');
    }
  }

  if (high && feats.n_out === 0) {
    limits.push(
      '这次测到的声学指标都落在参考范围内，说明音量与音高的控制目前没有明显退化，这是好现象；模型看的是更底层的语音模式，两者并不矛盾，最终请以面诊为准。',
    );
  }

  limits.push('语音筛查只反映发声运动的部分特征，帕金森病诊断依靠病史、体格检查与影像学检查，本结果不能作为诊断依据。');
  limits.push('模型训练语料来自公开的西班牙语（NeuroVoz、PC-GITA）、意大利语（IPVS）与英语（KCL）语音语料；对其他语言或口音未做验证，结果仅供参考。');
  return { summary, suggestions: sugg, limitations: limits };
}

/** Full session analysis. `scoreSlices` runs the ONNX model in the worker. */
export async function analyzeSession(
  clips: Clip[],
  profile: { gender: string; age: number | null },
  scoreSlices: (slices: Float32Array[], onProgress?: (done: number) => void) => Promise<number[]>,
  onProgress?: (done: number, total: number) => void,
): Promise<SessionResult> {
  const prep = prepareSession(clips);
  const zSeg = await scoreSlices(prep.slices, (d) => onProgress?.(d, prep.slices.length));
  if (zSeg.length !== prep.slices.length) throw new Error('模型输出数量与切片数不一致');
  const labelArr = prep.labels;
  const a = CALIB.a;
  const b = CALIB.b;
  const thr = CALIB.thrProb;
  const toP = (z: number) => toProbability(z, a, b);

  const z = mean(zSeg);
  const p = toP(z);

  const perKind: Record<string, KindScore> = {};
  for (const kind of ['vowel', 'word', 'sentence', 'ddk'] as Kind[]) {
    const zk = zSeg.filter((_, i) => labelArr[i] === kind);
    if (zk.length === 0) continue;
    const pk = toP(mean(zk));
    perKind[kind] = {
      label: KIND_LABEL[kind],
      logit: rounded(mean(zk), 3),
      percent: rounded(100 * pk, 1),
      segments: zk.length,
      risk: levelOf(pk, thr),
    };
  }

  const feats = sessionFeatures(prep.featWav, normalizeGender(profile.gender));
  const age = profile.age && Number.isFinite(profile.age) ? Math.trunc(profile.age) : null;
  const prof = { gender: normalizeGender(profile.gender), age };
  const zStd = stdPop(zSeg);

  const warnings: string[] = [];
  if (prep.durationSec < MIN_DURATION_WARN) {
    warnings.push(`有效语音仅 ${prep.durationSec.toFixed(1)} 秒，建议按提示把每个环节读完整`);
  }
  if (prep.nAll && prep.nDropped > 0.4 * prep.nAll) {
    warnings.push(`检测到 ${prep.nDropped}/${prep.nAll} 段为静音已剔除，建议在安静环境重录`);
  }

  return {
    probability: rounded(p, 4),
    percent: rounded(100 * p, 1),
    level: levelOf(p, thr),
    positive: p >= thr,
    threshold_prob: rounded(thr, 4),
    per_kind: perKind,
    scored_kinds: Object.keys(perKind),
    features: feats.items,
    feature_summary: {
      n_out: feats.n_out,
      out_keys: feats.out_keys,
      quality: feats.quality,
      note: feats.note,
    },
    profile: prof,
    advice: buildAdvice(p, thr, feats, prof, perKind),
    duration_sec: rounded(prep.durationSec, 2),
    clips: clips.length,
    segments: zSeg.length,
    segments_total: prep.nAll,
    segments_dropped: prep.nDropped,
    logit_mean: rounded(z, 4),
    logit_std: rounded(zStd, 4),
    consistency: zStd < 0.5 ? '高' : zStd < 1.5 ? '中' : '低',
    model: 'wavlm-large+exp4',
    per_arch_logit: { wavlm_large: rounded(z, 4) },
    warnings,
    disclaimer:
      '辅助筛查参考，不构成诊断。模型基于多语种公开语料（西班牙语、意大利语、英语）训练，不同语言、口音与录音设备会使得分有偏移，结果仅供参考。',
  };
}
