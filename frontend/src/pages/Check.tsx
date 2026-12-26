import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Activity, FileAudio, Info, Loader2, Mic, RotateCcw, ShieldCheck, Square, TriangleAlert,
} from 'lucide-react';
import { decodeTo16k, startRecording, type RecorderHandle } from '@/lib/audio';
import { analyzeSession, type Kind, type SessionResult } from '@/lib/analysis';
import { ensureModel, scoreSlices } from '@/lib/modelClient';
import { SAMPLES, type Recorded } from '@/lib/store';

export type TaskDef = {
  kind: Kind;
  sec: number;
  label: string;
  title: string;
  big?: string;
  big2?: string;
  words?: { es: string; zh: string }[];
  sentence?: { es: string; zh: string };
  zh?: string;
  tip: string;
  split?: boolean;
};

export const TASKS: TaskDef[] = [
  {
    kind: 'vowel',
    sec: 4,
    label: '元音',
    title: '持续发音 a —— i',
    big: 'a',
    big2: 'i',
    zh: '啊（2 秒）→ 衣（2 秒）',
    tip: '像医生看嗓子那样自然张开发"啊——"，平稳拖住 2 秒；屏幕切换后改发"衣——"再拖 2 秒。中途别停、别换气、别刻意压低或抬高声音。',
    split: true,
  },
  {
    kind: 'word',
    sec: 6,
    label: '词表',
    title: '朗读这 3 个西班牙语词',
    words: [
      { es: 'patata', zh: '巴 - 塔 - 塔' },
      { es: 'perro', zh: '佩 - 罗（rr 打嘟噜）' },
      { es: 'sombra', zh: '松 - 布拉' },
    ],
    tip: '每个词念一遍，词之间停半秒，念清楚就行，不用念快。这三个词覆盖了重复爆破音、颤音和辅音连缀，是数据集里最吃构音清晰度的几个。',
  },
  {
    kind: 'sentence',
    sec: 6,
    label: '短句',
    title: '朗读这一句话',
    sentence: {
      es: 'El viento del norte y el sol discutían sobre quién era el más fuerte.',
      zh: '埃尔 · 比恩托 · 德尔 · 诺尔特 · 伊 · 埃尔 · 索尔 · 迪斯库蒂安 · 索布雷 · 基恩 · 埃拉 · 埃尔 · 马斯 · 弗埃尔忒',
    },
    tip: '按平时的语速整句读下来，读错、卡住都不要紧，别重来。这句是数据集原句，长度和训练时一致。',
  },
  {
    kind: 'ddk',
    sec: 5,
    label: '音节',
    title: '连续重复 pa-ta-ka',
    big: 'pa · ta · ka',
    zh: '巴 · 塔 · 嘎',
    tip: '三个音一组连着念，越快越均匀越好，中间不要断。这个任务测的是构音的灵活度，是帕金森语音里比较敏感的一项。',
  },
];

type RecState = 'idle' | 'starting' | 'recording';

interface CheckProps {
  query: string;
  onComplete: (r: SessionResult, gender: string, age: number | null) => void;
}

export default function Check({ query, onComplete }: CheckProps) {
  const [step, setStep] = useState(0);
  const [recorded, setRecorded] = useState<Partial<Record<Kind, Recorded>>>({});
  const [gender, setGender] = useState('');
  const [age, setAge] = useState('');
  const [consent, setConsent] = useState(false);
  const [recState, setRecState] = useState<RecState>('idle');
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [stage, setStage] = useState('');
  const [scoreProg, setScoreProg] = useState({ done: 0, total: 0 });
  const [modelPct, setModelPct] = useState<number | null>(null);
  const [modelErr, setModelErr] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);

  const recRef = useRef<RecorderHandle | null>(null);
  const timerRef = useRef(0);
  const stopOnceRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  const demoId = new URLSearchParams(query).get('demo');
  const demo = SAMPLES.find((s) => s.id === demoId) || null;

  useEffect(() => {
    ensureModel((p) => {
      if (p.stage === 'download' && p.total > 0) setModelPct(Math.round((100 * p.loaded) / p.total));
    })
      .then(() => setModelPct(100))
      .catch((e: Error) => setModelErr(e.message));
  }, []);

  useEffect(
    () => () => {
      window.clearInterval(timerRef.current);
      recRef.current?.cancel();
    },
    [],
  );

  const decodeAndStore = useCallback(async (blob: Blob, kind: Kind) => {
    const pcm = await decodeTo16k(blob);
    if (pcm.length < 0.4 * 16000) throw new Error('这段录音太短，请重录');
    const rec: Recorded = { kind, blob, pcm };
    setRecorded((prev) => ({ ...prev, [kind]: rec }));
  }, []);

  const stopRecording = useCallback(async () => {
    if (!recRef.current) return;
    window.clearInterval(timerRef.current);
    const handle = recRef.current;
    recRef.current = null;
    setRecState('idle');
    try {
      const blob = await handle.stop();
      if (blob.size < 2000) throw new Error('几乎没录到声音，请靠近手机麦克风重录');
      await decodeAndStore(blob, TASKS[step - 1].kind);
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [decodeAndStore, step]);

  const startRec = async () => {
    if (recState !== 'idle') return;
    const task = TASKS[step - 1];
    setErr('');
    setRecState('starting');
    try {
      const handle = await startRecording();
      recRef.current = handle;
      stopOnceRef.current = false;
      const t0 = performance.now();
      setLeft(task.sec);
      setRecState('recording');
      timerRef.current = window.setInterval(() => {
        const rest = Math.max(0, task.sec - (performance.now() - t0) / 1000);
        setLeft(rest);
        if (rest <= 0 && !stopOnceRef.current) {
          stopOnceRef.current = true;
          void stopRecording();
        }
      }, 100);
    } catch (e) {
      setRecState('idle');
      setErr(
        (e as Error).name === 'NotAllowedError'
          ? '麦克风权限被拒绝。请允许浏览器使用麦克风，或改用「上传音频文件」。'
          : (e as Error).message,
      );
    }
  };

  const cancelRec = () => {
    window.clearInterval(timerRef.current);
    recRef.current?.cancel();
    recRef.current = null;
    setRecState('idle');
    setLeft(0);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setErr('');
    try {
      await decodeAndStore(file, TASKS[step - 1].kind);
    } catch {
      setErr('无法解码这个音频文件，请换 wav / mp3 / m4a / webm 格式');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runAnalysis = useCallback(
    async (data: Partial<Record<Kind, Recorded>>, g: string, a: number | null, profileKnown: boolean) => {
      setAnalyzing(true);
      setErr('');
      try {
        const all = TASKS.map((t) => data[t.kind]);
        if (all.some((x) => !x)) throw new Error('还有环节没有录音');
        setStage('正在加载端侧模型…');
        await ensureModel((p) => {
          if (p.stage === 'download' && p.total > 0) setModelPct(Math.round((100 * p.loaded) / p.total));
        });
        setModelPct(100);
        setStage('正在分析语音切片…');
        const res = await analyzeSession(
          all.map((x) => ({ kind: x!.kind, pcm: x!.pcm })),
          { gender: profileKnown ? g : 'unknown', age: profileKnown ? a : null },
          scoreSlices,
          (done, total) => setScoreProg({ done, total }),
        );
        onComplete(res, g, a);
      } catch (e) {
        setErr(`分析失败：${(e as Error).message}`);
        setAnalyzing(false);
        setStage('');
      }
    },
    [onComplete],
  );

  // demo mode: load bundled sample clips for both healthy and patient cases
  useEffect(() => {
    if (!demo || demoBusy) return;
    let alive = true;
    setDemoBusy(true);
    setErr('');
    (async () => {
      const entries = await Promise.all(
        TASKS.map(async (t) => {
          const url = new URL(demo.files[t.kind], document.baseURI).href;
          const res = await fetch(url);
          if (!res.ok) throw new Error(`示例音频缺失（HTTP ${res.status}）`);
          const pcm = await decodeTo16k(await res.arrayBuffer());
          return [t.kind, { kind: t.kind, blob: new Blob(), pcm } as Recorded] as const;
        }),
      );
      if (!alive) return;
      setRecorded(Object.fromEntries(entries) as Partial<Record<Kind, Recorded>>);
    })().catch((e: Error) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  const demoReady = !!demo && TASKS.every((t) => !!recorded[t.kind]);

  // when user chooses demo follow-up profile + confirms, or task flow reaches step 5
  useEffect(() => {
    if (step !== 5 || analyzing || doneRef.current) return;
    if (TASKS.some((t) => !recorded[t.kind])) return;
    doneRef.current = true;
    void runAnalysis(recorded, gender, age ? Number(age) : null, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, analyzing, recorded]);

  const task = step >= 1 && step <= 4 ? TASKS[step - 1] : null;
  const curRec = task ? recorded[task.kind] : undefined;
  const canNext = !!(task && recorded[task.kind]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-20 pt-8 sm:px-6">
      <ol className="mb-8 flex items-center gap-1.5 text-xs text-muted-foreground" aria-label="进度">
        {['准备', ...TASKS.map((t) => t.label), '分析'].map((label, i) => (
          <li key={label} className="flex items-center gap-1.5">
            <span
              className={
                'inline-flex h-6 items-center rounded-full px-2.5 ' +
                (i <= step
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground')
              }
            >
              {i + 1}·{label}
            </span>
            {i < 5 && <span className="h-px w-3 bg-border" />}
          </li>
        ))}
      </ol>

      {err && (
        <div className="mb-5 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {step === 0 && (
        <div className="space-y-5">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">开始前，先了解这件事</h1>
            <p className="text-sm leading-6 text-muted-foreground">
              这是一次<strong className="text-foreground">语音辅助筛查</strong>，不是诊断。系统会请你完成 4
              段录音（约 21 秒），在浏览器内提取语音模式并给出风险分级；全程录音不上传、不出设备。
            </p>
          </div>

          {demo && (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="flex items-start gap-3 p-4 text-sm">
                <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                <div>
                  <p className="font-medium">{demo.label}</p>
                  <p className="text-muted-foreground">{demo.note} 已为你载入预置录音，请补全信息后开始分析。</p>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">基本信息</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-3">
                <Label>生理性别（用于音高参考区间）</Label>
                <RadioGroup value={gender} onValueChange={setGender} className="flex gap-6">
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="male" id="g-male" />
                    <Label htmlFor="g-male" className="font-normal">男</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="female" id="g-female" />
                    <Label htmlFor="g-female" className="font-normal">女</Label>
                  </div>
                </RadioGroup>
              </div>
              <div className="space-y-2">
                <Label htmlFor="age">年龄（可选，影响建议措辞）</Label>
                <Input
                  id="age"
                  inputMode="numeric"
                  placeholder="例如 65"
                  value={age}
                  onChange={(e) => setAge(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                  className="max-w-36"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-primary" /> 隐私与用途说明
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm leading-6 text-muted-foreground">
              <p>· 录音只在本机内存中处理，分析完即丢弃，不会上传到任何服务器。</p>
              <p>· 模型分 4 个分段文件、合计约 179 MB，首次使用需下载并缓存，之后离线可用。</p>
              <p>· 本工具仅用于提示与帕金森病相关的言语改变，不能替代医生诊断；结果仅供参考。</p>
              <label className="flex items-start gap-3 pt-1 text-foreground">
                <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
                <span>我已阅读并理解上述说明，自愿进行本次语音筛查。</span>
              </label>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              disabled={!gender || !consent || (!!demo && !demoReady)}
              onClick={() => {
                if (demo) {
                  setStep(5);
                } else {
                  setStep(1);
                }
              }}
            >
              {demo ? '开始分析示例' : '开始录制'} <Mic className="size-4" />
            </Button>
            {!gender && <span className="text-xs text-muted-foreground">请选择生理性别后继续</span>}
            {demo && !demoReady && !err && <span className="text-xs text-muted-foreground">正在载入示例录音…</span>}
          </div>

          {modelPct !== null && modelPct < 100 && (
            <p className="text-xs text-muted-foreground">
              模型正在后台预下载（{modelPct}%，约 179 MB，仅首次需要）…
            </p>
          )}
          {modelPct === 100 && <p className="text-xs text-muted-foreground">端侧模型已就绪，可离线运行。</p>}
          {modelErr && <p className="text-xs text-destructive">模型加载失败：{modelErr}</p>}
        </div>
      )}

      {step === 5 && (
        <div className="space-y-5">
          <h1 className="text-2xl font-semibold tracking-tight">正在分析…</h1>
          <Card>
            <CardContent className="space-y-4 p-6">
              <div className="flex items-center gap-3 text-sm">
                {analyzing ? <Loader2 className="size-4 animate-spin text-primary" /> : <Activity className="size-4" />}
                <span>{stage || (demo ? '准备分析示例…' : '准备中…')}</span>
              </div>
              {modelPct !== null && modelPct < 100 && (
                <div className="space-y-1">
                  <Progress value={modelPct} />
                  <p className="text-xs text-muted-foreground">模型下载 {modelPct}%（仅首次，之后使用本地缓存）</p>
                </div>
              )}
              {scoreProg.total > 0 && (
                <div className="space-y-1">
                  <Progress value={(100 * scoreProg.done) / scoreProg.total} />
                  <p className="text-xs text-muted-foreground">
                    语音切片推理 {scoreProg.done}/{scoreProg.total}
                  </p>
                </div>
              )}
              {!analyzing && !demo && (
                <Button
                  onClick={() => {
                    doneRef.current = false;
                    void runAnalysis(recorded, gender, age ? Number(age) : null, true);
                  }}
                >
                  重试分析
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {task && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-muted-foreground">
                第 {step} / 4 段 · 约 {task.sec} 秒
              </p>
              <h1 className="text-2xl font-semibold tracking-tight">{task.title}</h1>
            </div>
            <Badge variant="outline">{task.label}</Badge>
          </div>

          <Card className="soft-shadow">
            <CardContent className="p-6">
              {task.kind === 'vowel' && (
                <div className="flex min-h-40 items-center justify-center gap-8 text-primary">
                  <span className="text-7xl font-semibold tracking-tight">{task.big}</span>
                  <span className="text-muted-foreground">→</span>
                  <span className="text-7xl font-semibold tracking-tight">{task.big2}</span>
                  <span className="self-end pb-3 text-sm text-muted-foreground">{task.zh}</span>
                </div>
              )}
              {task.kind === 'word' && task.words && (
                <div className="grid min-h-40 gap-3 sm:grid-cols-3">
                  {task.words.map((w) => (
                    <div key={w.es} className="rounded-xl border bg-muted/50 px-4 py-5 text-center">
                      <div className="text-2xl font-semibold tracking-wide text-primary">{w.es}</div>
                      <div className="mt-2 text-sm text-muted-foreground">{w.zh}</div>
                    </div>
                  ))}
                </div>
              )}
              {task.kind === 'sentence' && task.sentence && (
                <div className="min-h-40 space-y-4 py-3">
                  <p className="text-xl font-medium leading-9 sm:text-2xl sm:leading-10">{task.sentence.es}</p>
                  <p className="text-sm leading-6 text-muted-foreground">{task.sentence.zh}</p>
                </div>
              )}
              {task.kind === 'ddk' && (
                <div className="flex min-h-40 flex-col items-center justify-center gap-2">
                  <span className="text-5xl font-semibold tracking-widest text-primary">{task.big}</span>
                  <span className="text-sm text-muted-foreground">{task.zh}</span>
                </div>
              )}
              <p className="mt-5 rounded-lg bg-muted/60 px-4 py-3 text-sm leading-6 text-muted-foreground">{task.tip}</p>
            </CardContent>
          </Card>

          <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-6">
            {recState === 'recording' ? (
              <>
                <div className="num text-5xl font-semibold text-primary">{left.toFixed(1)}<span className="ml-1 text-lg text-muted-foreground">s</span></div>
                <Progress value={(100 * (task.sec - left)) / task.sec} className="w-full max-w-sm" />
                <Button variant="outline" onClick={stopRecording}>
                  <Square className="size-4" /> 提前结束
                </Button>
              </>
            ) : (
              <button
                type="button"
                onClick={startRec}
                disabled={recState === 'starting'}
                aria-label="开始录音"
                className={
                  'flex size-20 items-center justify-center rounded-full bg-primary text-primary-foreground soft-shadow transition-transform hover:scale-105 disabled:opacity-60 ' +
                  (recState === 'starting' ? '' : '')
                }
              >
                {recState === 'starting' ? <Loader2 className="size-7 animate-spin" /> : <Mic className="size-8" />}
              </button>
            )}
            {recState !== 'recording' && (
              <p className="text-sm text-muted-foreground">
                {recState === 'starting' ? '正在打开麦克风…' : `点击麦克风开始，${task.sec} 秒后自动停止`}
              </p>
            )}
            {recState === 'recording' && (
              <button type="button" className="text-xs text-muted-foreground underline underline-offset-4" onClick={cancelRec}>
                取消本段
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={recState !== 'idle'}
            >
              <FileAudio className="size-4" /> 上传音频文件
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.webm"
              className="hidden"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            {curRec && (
              <audio controls src={URL.createObjectURL(curRec.blob)} className="h-9 max-w-64" />
            )}
            {curRec && (
              <Button variant="ghost" size="sm" onClick={() => setRecorded((p) => ({ ...p, [task.kind]: undefined }))}>
                <RotateCcw className="size-4" /> 重录
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={recState !== 'idle'}>
              上一步
            </Button>
            <Button
              size="lg"
              disabled={!canNext || recState !== 'idle'}
              onClick={() => setStep(step + 1)}
            >
              {step < 4 ? '下一段' : '开始分析'}
            </Button>
          </div>

          <p className="text-xs leading-5 text-muted-foreground">
            安静房间里，手机距嘴 15~20 cm，正常音量朗读即可。录音失败时可用「上传音频文件」导入现成录音。
          </p>
        </div>
      )}
    </div>
  );
}
