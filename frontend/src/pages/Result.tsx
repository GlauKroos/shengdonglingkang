import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ChevronDown, CircleCheck, Info, Printer, RotateCcw, TriangleAlert } from 'lucide-react';
import type { SessionResult } from '@/lib/analysis';
import { formatTime, type CloudSaveState } from '@/lib/store';
import type { UserInfo } from '@/lib/api';

interface ResultProps {
  result: SessionResult | null;
  finishedAt: number | null;
  onRestart: () => void;
  user: UserInfo | null;
  cloud: CloudSaveState;
}

const statusText: Record<string, string> = {
  in: '在范围内',
  low: '偏低',
  high: '偏高',
  info: '参考',
  unknown: '未测出',
};

function statusClass(s: string): string {
  if (s === 'in') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (s === 'low' || s === 'high') return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-muted text-muted-foreground border-border';
}

function riskColor(positive: boolean): string {
  return positive ? '#c2410c' : 'var(--site-accent)';
}

export default function Result({ result, finishedAt, onRestart, user, cloud }: ResultProps) {
  const [openHint, setOpenHint] = useState<string | null>(null);

  if (!result) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <h1 className="text-xl font-semibold">还没有筛查结果</h1>
        <p className="mt-2 text-sm text-muted-foreground">完成 4 段录音后才能生成报告。</p>
        <Button className="mt-6" onClick={onRestart}>
          去开始筛查
        </Button>
      </div>
    );
  }

  const r = result;
  const thrPct = r.threshold_prob * 100;
  const kinds = ['word', 'sentence', 'ddk'].filter((k) => r.per_kind[k]);
  const profileBits: string[] = [];
  if (r.profile.gender === 'male') profileBits.push('男');
  if (r.profile.gender === 'female') profileBits.push('女');
  if (r.profile.age) profileBits.push(`${r.profile.age} 岁`);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">帕金森病语音筛查报告{finishedAt ? ` · ${formatTime(finishedAt)}` : ''}</p>
          <h1 className="text-2xl font-semibold tracking-tight">筛查结果</h1>
        </div>
        <div className="no-print flex gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" /> 打印 / 存 PDF
          </Button>
          <Button variant="outline" size="sm" onClick={onRestart}>
            <RotateCcw className="size-4" /> 重新检测
          </Button>
        </div>
      </div>

      {cloud.status === 'guest' && (
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            本次结果仅保存在本机浏览器。登录后，新完成的筛查结果（不含录音）会自动保存到云端档案。
          </span>
          <a href="#/login" className="font-medium text-primary underline underline-offset-4">
            去登录
          </a>
        </div>
      )}
      {cloud.status === 'saving' && (
        <div className="no-print mb-4 rounded-lg border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          正在保存到云端筛查档案…
        </div>
      )}
      {cloud.status === 'saved' && (
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="inline-flex items-center gap-2">
            <CircleCheck className="size-4" /> 已保存到云端筛查档案（记录 #{cloud.id}）
          </span>
          <a href="#/history" className="font-medium underline underline-offset-4">
            查看我的档案
          </a>
        </div>
      )}
      {cloud.status === 'error' && (
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>未能保存到云端：{cloud.message}（本机记录不受影响）</span>
          {user && (
            <a href="#/history" className="font-medium underline underline-offset-4">
              查看我的档案
            </a>
          )}
        </div>
      )}

      {r.warnings.length > 0 && (
        <div className="mb-4 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {r.warnings.map((w) => (
            <p key={w} className="flex items-start gap-2">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}

      <Card className="soft-shadow overflow-hidden">
        <CardContent className="p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm text-muted-foreground">综合风险概率</p>
              <div className="num mt-1 flex items-baseline gap-1">
                <span className="text-6xl font-semibold tracking-tight" style={{ color: riskColor(r.positive) }}>
                  {r.percent.toFixed(1)}
                </span>
                <span className="text-2xl text-muted-foreground">%</span>
              </div>
            </div>
            <Badge
              className="px-3 py-1 text-sm"
              style={{
                backgroundColor: r.positive ? '#fdf1e8' : 'color-mix(in oklab, var(--site-accent) 10%, white)',
                color: riskColor(r.positive),
                borderColor: 'transparent',
              }}
            >
              {r.level}
            </Badge>
          </div>

          <div className="mt-6">
            <div className="threshold-track relative h-3 w-full overflow-hidden rounded-full">
              <div
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${Math.min(100, r.percent).toFixed(1)}%`, backgroundColor: riskColor(r.positive) }}
              />
              <div
                className="absolute inset-y-0 w-0.5 bg-foreground/70"
                style={{ left: `calc(${thrPct.toFixed(1)}% - 1px)` }}
                aria-hidden
              />
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted-foreground">
              <span>0%</span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-3 w-0.5 bg-foreground/70" /> 判定阈值 {thrPct.toFixed(1)}%
              </span>
              <span>100%</span>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-4 border-t pt-5 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">有效语音</dt>
              <dd className="num mt-0.5 font-medium">{r.duration_sec.toFixed(1)} 秒 / {r.clips} 段</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">参与判定的切片</dt>
              <dd className="num mt-0.5 font-medium">
                {r.segments}/{r.segments_total}
                {r.segments_dropped > 0 && <span className="text-muted-foreground">（剔除 {r.segments_dropped}）</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">判定一致性</dt>
              <dd className="mt-0.5 font-medium">{r.consistency}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">受试者</dt>
              <dd className="mt-0.5 font-medium">{profileBits.length ? profileBits.join(' · ') : '未填写'}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">各环节得分</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {kinds.map((k) => {
            const v = r.per_kind[k];
            const color = v.percent >= thrPct ? '#c2410c' : 'var(--site-accent)';
            return (
              <div key={k}>
                <div className="mb-1.5 flex items-baseline justify-between text-sm">
                  <span>{v.label}（{v.segments} 段）</span>
                  <span className="num font-medium" style={{ color }}>
                    {v.percent.toFixed(1)}%
                  </span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, v.percent)}%`, backgroundColor: color }} />
                  <div className="absolute inset-y-0 w-0.5 bg-foreground/50" style={{ left: `calc(${thrPct}% - 1px)` }} />
                </div>
              </div>
            );
          })}
          <p className="text-xs leading-5 text-muted-foreground">
            元音发声（a—i）不参与风险打分：训练数据上持续元音的判别力很弱，它在本系统中用于测量音高与嗓音稳定性（见下方声学特征）。
          </p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Info className="size-4 text-primary" /> 语音特征分析
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          {r.features.length === 0 && <p className="text-sm text-muted-foreground">录音过短，未能提取声学特征。</p>}
          {r.features.map((f) => (
            <div key={f.key} className="border-b last:border-0">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm"
                onClick={() => setOpenHint(openHint === f.key ? null : f.key)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ChevronDown className={'size-3.5 shrink-0 text-muted-foreground transition-transform ' + (openHint === f.key ? 'rotate-180' : '')} />
                  <span className="truncate">{f.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="num font-medium">{f.value ?? '—'}</span>
                  <span className="w-14 text-xs text-muted-foreground">{f.unit}</span>
                  <span className={'inline-flex h-5 items-center rounded-full border px-2 text-xs ' + statusClass(f.status)}>
                    {statusText[f.status] || f.status}
                  </span>
                </span>
              </button>
              {openHint === f.key && (
                <p className="pb-3 pl-6 pr-2 text-xs leading-5 text-muted-foreground">
                  {f.hint}
                  {f.ref !== '—' && <span className="ml-1">参考范围 {f.ref} {f.unit}。</span>}
                </p>
              )}
            </div>
          ))}
          <p className="pt-3 text-xs leading-5 text-muted-foreground">{r.feature_summary.note}</p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">解读与建议</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm leading-6">
          <p className="rounded-lg bg-muted/60 px-4 py-3">{r.advice.summary}</p>
          {r.advice.suggestions.length > 0 && (
            <ol className="list-decimal space-y-2 pl-5">
              {r.advice.suggestions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
          <div className="space-y-1.5 border-t pt-3 text-xs leading-5 text-muted-foreground">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <CircleCheck className="size-3.5 text-primary" /> 需要了解的边界
            </p>
            {r.advice.limitations.map((s) => (
              <p key={s}>· {s}</p>
            ))}
          </div>
          <p className="border-t pt-3 text-xs leading-5 text-muted-foreground">{r.disclaimer}</p>
        </CardContent>
      </Card>

      <div className="no-print mt-6 flex flex-wrap gap-3">
        <Button onClick={onRestart}>
          <RotateCcw className="size-4" /> 再测一次
        </Button>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer className="size-4" /> 打印 / 存 PDF
        </Button>
        <a href="#/" className="inline-flex items-center text-sm text-muted-foreground underline underline-offset-4">
          返回首页
        </a>
      </div>
    </div>
  );
}
