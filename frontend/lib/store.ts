import type { Kind } from './analysis';

export interface Recorded {
  kind: Kind;
  blob: Blob;
  pcm: Float32Array;
  url?: string;
}

export interface SampleCase {
  id: 'hc' | 'pd';
  label: string;
  result: string;
  note: string;
  files: Record<Kind, string>;
}

export const SAMPLES: SampleCase[] = [
  {
    id: 'hc',
    label: '示例 A · 健康对照',
    result: '较低风险 23.3%',
    note: '健康对照受试者的四项完整录音，模型判为阴性。',
    files: {
      vowel: 'samples/hc-vowel.flac',
      word: 'samples/hc-word.flac',
      sentence: 'samples/hc-sentence.flac',
      ddk: 'samples/hc-ddk.flac',
    },
  },
  {
    id: 'pd',
    label: '示例 B · 帕金森患者',
    result: '较高风险 95.4%',
    note: '确诊受试者的四项完整录音，模型判为阳性。',
    files: {
      vowel: 'samples/pd-vowel.flac',
      word: 'samples/pd-word.flac',
      sentence: 'samples/pd-sentence.flac',
      ddk: 'samples/pd-ddk.flac',
    },
  },
];

export interface HistoryItem {
  time: number;
  percent: number;
  level: string;
  positive: boolean;
}

export type CloudSaveState =
  | { status: 'guest' }
  | { status: 'saving' }
  | { status: 'saved'; id: number }
  | { status: 'error'; message: string };

const KEY = 'habla_pd_history_v1';

export function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as HistoryItem[];
    return Array.isArray(arr) ? arr.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function pushHistory(item: HistoryItem): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([item, ...loadHistory()].slice(0, 10)));
  } catch {
    // storage may be unavailable in private mode
  }
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

export function formatTime(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
