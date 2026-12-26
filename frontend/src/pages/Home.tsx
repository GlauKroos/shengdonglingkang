import { Activity, ChevronRight, ClipboardList, Headphones, Lock, Mic, ShieldCheck, Waves } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { TASKS } from './Check';
import { SAMPLES, formatTime, type HistoryItem } from '@/lib/store';

interface HomeProps {
  history: HistoryItem[];
  onClearHistory: () => void;
}

export default function Home({ history, onClearHistory }: HomeProps) {
  return (
    <div className="hero-grid">
      <section className="mx-auto grid w-full max-w-5xl gap-10 px-4 pb-12 pt-10 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:pt-16">
        <div>
          <Badge variant="outline" className="mb-4 border-primary/30 bg-primary/5 text-primary">
            Hack4Good · 技术向善 · 端侧 AI
          </Badge>
          <h1 className="text-4xl font-semibold leading-[1.15] tracking-tight sm:text-5xl">
            用 21 秒的语音，
            <br />
            听见帕金森病的<span className="text-primary">早期信号</span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">
            完成 4 段简单的发声与朗读任务，WavLM-large 语音大模型会在你的浏览器里分析构音、韵律与嗓音稳定性，
            给出风险分级和一份可解释的语音特征报告。
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button size="lg" onClick={() => { location.hash = '#/check'; }}>
              <Mic className="size-4" /> 开始筛查（约 3 分钟）
            </Button>
            <Button size="lg" variant="outline" onClick={() => { location.hash = '#/about'; }}>
              了解方法 <ChevronRight className="size-4" />
            </Button>
          </div>
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><Lock className="size-3.5 text-primary" /> 音频不出设备，不上传</span>
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-primary" /> 模型只提示风险，不替代诊断</span>
          </div>
        </div>

        <Card className="soft-shadow border-primary/15">
          <CardContent className="p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-medium">一次筛查包含</h2>
              <span className="text-xs text-muted-foreground">共约 21 秒</span>
            </div>
            <ul className="space-y-3">
              {TASKS.map((t, i) => (
                <li key={t.kind} className="flex items-center gap-3 rounded-xl border bg-muted/40 px-4 py-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{t.label} · {t.title}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {t.kind === 'vowel' && '持续发 a → i，测音高与嗓音稳定性'}
                      {t.kind === 'word' && 'patata · perro · sombra，测构音清晰度'}
                      {t.kind === 'sentence' && '朗读一句西班牙语短句，测韵律与流畅度'}
                      {t.kind === 'ddk' && '连续 pa-ta-ka，测构音灵活度'}
                    </p>
                  </div>
                  <span className="num shrink-0 text-xs text-muted-foreground">{t.sec}s</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-lg bg-primary/5 px-4 py-3 text-xs leading-5 text-muted-foreground">
              没有麦克风也可以体验示例录音：
              {SAMPLES.map((s) => (
                <a
                  key={s.id}
                  href={`#/check?demo=${s.id}`}
                  className="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap text-primary underline underline-offset-2"
                >
                  {s.id === 'hc' ? '健康对照' : '患者录音'}（{s.result.replace('风险 ', '')}）
                </a>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="mx-auto w-full max-w-5xl px-4 pb-14 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex items-start gap-3 rounded-2xl border bg-card p-5">
            <Headphones className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <h3 className="text-sm font-medium">语音大模型判别</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                WavLM-large 在 4 个公开语音语料上微调，取最后 4 层隐状态融合，对准帕金森病相关的底层语音模式。
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-2xl border bg-card p-5">
            <Waves className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <h3 className="text-sm font-medium">可解释的声学指标</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                音高稳定性、jitter、shimmer、谐噪比、语速与停顿，逐项给出测量值和参考范围。
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-2xl border bg-card p-5">
            <Activity className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <h3 className="text-sm font-medium">验证过的指标</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                5 折交叉验证 AUC 0.948±0.023；81 位留出受试者 AUC 0.931 / 灵敏度 67.5% / 特异度 90.2%。
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-5xl px-4 pb-14 sm:px-6">
        <div className="mb-5 flex items-end justify-between">
          <h2 className="text-xl font-semibold tracking-tight">它是怎么工作的</h2>
          <a href="#/about" className="inline-flex items-center gap-1 text-sm text-primary">
            完整方法说明 <ChevronRight className="size-4" />
          </a>
        </div>
        <ol className="grid gap-4 sm:grid-cols-3">
          {[
            { icon: Mic, t: '① 录音', d: '4 段任务：持续元音、词表、短句、音节重复。安静环境下正常音量即可。' },
            { icon: ClipboardList, t: '② 切片推理', d: '音频按 2 秒窗、1 秒步长切片，剔除静音段，每片独立过模型，再按切片池化。' },
            { icon: ShieldCheck, t: '③ 分级解释', d: '模型分数经 Platt 校准为概率，与验证确定的阈值比较，输出风险分级和声学报告。' },
          ].map((s) => (
            <li key={s.t} className="rounded-2xl border bg-card p-5">
              <s.icon className="size-5 text-primary" />
              <h3 className="mt-3 text-sm font-medium">{s.t}</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      {history.length > 0 && (
        <section className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
          <div className="rounded-2xl border bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-medium">本机筛查记录</h2>
              <button type="button" className="text-xs text-muted-foreground underline underline-offset-4" onClick={onClearHistory}>
                清除记录
              </button>
            </div>
            <ul className="divide-y">
              {history.map((h) => (
                <li key={h.time} className="flex items-center justify-between py-2 text-sm">
                  <span className="text-muted-foreground">{formatTime(h.time)}</span>
                  <span className="flex items-center gap-3">
                    <span className="num font-medium">{h.percent.toFixed(1)}%</span>
                    <Badge variant={h.positive ? 'destructive' : 'secondary'}>{h.level}</Badge>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">记录仅保存在此浏览器的本地存储中，可随时清除。</p>
          </div>
        </section>
      )}

      <section className="mx-auto w-full max-w-5xl px-4 pb-20 sm:px-6">
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-6 sm:flex sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">家里老人说话变慢、声音变小？</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              用 3 分钟做一次语音筛查，把结果带给医生，比单凭印象描述更具体。
            </p>
          </div>
          <Button className="mt-4 sm:mt-0" size="lg" onClick={() => { location.hash = '#/check'; }}>
            开始筛查 <ChevronRight className="size-4" />
          </Button>
        </div>
      </section>
    </div>
  );
}
