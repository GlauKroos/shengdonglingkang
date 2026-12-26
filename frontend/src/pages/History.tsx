import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, ChevronDown, LogIn, RefreshCw, Trash2, TrendingUp } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError, type RecordItem, type UserInfo } from '@/lib/api';
import { formatTime } from '@/lib/store';

const THRESHOLD_PCT = 56.21;

const statusText: Record<string, string> = {
  in: '在范围内',
  low: '偏低',
  high: '偏高',
  info: '参考',
  unknown: '未测出',
};

interface HistoryProps {
  user: UserInfo | null;
}

export default function History({ user }: HistoryProps) {
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRecords(await api.listRecords());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const trend = useMemo(
    () =>
      [...records].reverse().map((r) => {
        const d = new Date(r.createdAt);
        const p = (n: number) => String(n).padStart(2, '0');
        return {
          label: `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`,
          percent: r.percent,
          positive: r.positive,
        };
      }),
    [records],
  );

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-20 text-center">
        <CalendarClock className="mx-auto size-10 text-primary" />
        <h1 className="mt-4 text-xl font-semibold">登录后查看云端筛查档案</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          档案只保存结构化的筛查结果（风险概率、各环节得分、声学特征），不保存录音。
        </p>
        <Button className="mt-6" size="lg" onClick={() => { location.hash = '#/login'; }}>
          <LogIn className="size-4" /> 登录 / 注册
        </Button>
      </div>
    );
  }

  const remove = async (id: number) => {
    if (!window.confirm(`确定删除记录 #${id} 吗？删除后不可恢复。`)) return;
    setBusyId(id);
    setError(null);
    try {
      await api.deleteRecord(id);
      setRecords((list) => list.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '删除失败，请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  const highCount = records.filter((r) => r.positive).length;
  const last = records[0];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">{user.username} 的云端筛查档案</p>
          <h1 className="text-2xl font-semibold tracking-tight">我的档案</h1>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={'size-4 ' + (loading ? 'animate-spin' : '')} /> 刷新
        </Button>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">{error}</p>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">累计筛查</p>
            <p className="num mt-1 text-2xl font-semibold">{records.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">最近一次概率</p>
            <p className="num mt-1 text-2xl font-semibold">{last ? `${last.percent.toFixed(1)}%` : '—'}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">较高风险次数</p>
            <p className="num mt-1 text-2xl font-semibold" style={{ color: highCount > 0 ? '#c2410c' : undefined }}>
              {highCount}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="size-4 text-primary" /> 风险概率趋势
          </CardTitle>
        </CardHeader>
        <CardContent>
          {trend.length === 0 ? (
            <p className="text-sm text-muted-foreground">{loading ? '加载中…' : '还没有记录，完成一次筛查并登录后会自动保存到这里。'}</p>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend} margin={{ top: 8, right: 16, bottom: 4, left: -18 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border, #e5e7eb)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={24} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip
                    formatter={(value) => [`${Number(value).toFixed(1)}%`, '风险概率']}
                    labelFormatter={(label) => `时间 ${label}`}
                  />
                  <ReferenceLine
                    y={THRESHOLD_PCT}
                    stroke="#c2410c"
                    strokeDasharray="4 4"
                    label={{ value: `阈值 ${THRESHOLD_PCT.toFixed(1)}%`, position: 'insideTopRight', fill: '#c2410c', fontSize: 11 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="percent"
                    stroke="#0d6b57"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">筛查记录</CardTitle>
        </CardHeader>
        <CardContent>
          {loading && records.length === 0 ? (
            <p className="text-sm text-muted-foreground">加载中…</p>
          ) : records.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              <p>暂无云端记录。</p>
              <Button className="mt-4" onClick={() => { location.hash = '#/check'; }}>
                去开始筛查
              </Button>
            </div>
          ) : (
            <ul className="divide-y">
              {records.map((r) => (
                <li key={r.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      onClick={() => setOpenId(openId === r.id ? null : r.id)}
                      aria-expanded={openId === r.id}
                    >
                      <ChevronDown
                        className={
                          'size-4 shrink-0 text-muted-foreground transition-transform ' + (openId === r.id ? 'rotate-180' : '')
                        }
                      />
                      <span className="text-sm text-muted-foreground">{formatTime(new Date(r.createdAt).getTime())}</span>
                      <span className="text-xs text-muted-foreground">#{r.id}</span>
                    </button>
                    <div className="flex items-center gap-3">
                      <span
                        className="num text-base font-semibold"
                        style={{ color: r.positive ? '#c2410c' : 'var(--site-accent)' }}
                      >
                        {r.percent.toFixed(1)}%
                      </span>
                      <Badge variant={r.positive ? 'destructive' : 'secondary'}>{r.level}</Badge>
                      <button
                        type="button"
                        aria-label={`删除记录 ${r.id}`}
                        disabled={busyId === r.id}
                        onClick={() => remove(r.id)}
                        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                  {openId === r.id && (
                    <div className="mt-3 space-y-3 rounded-lg bg-muted/50 p-4 text-sm">
                      <p className="text-xs text-muted-foreground">
                        有效语音 {r.durationSec !== null ? `${r.durationSec.toFixed(1)} 秒` : '—'}
                        {r.zMean !== null ? ` · 平均切片 logit ${r.zMean.toFixed(3)}` : ''}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {r.tasks.map((t) => (
                          <div key={t.kind} className="rounded-md border bg-background px-3 py-2">
                            <p className="text-xs text-muted-foreground">{t.label || t.kind}</p>
                            <p className="num mt-0.5 font-medium">{t.percent.toFixed(1)}%</p>
                          </div>
                        ))}
                      </div>
                      {r.features.length > 0 && (
                        <div>
                          <p className="mb-1 text-xs font-medium text-muted-foreground">声学特征快照</p>
                          <div className="flex flex-wrap gap-1.5">
                            {r.features.map((f) => (
                              <span
                                key={f.key || f.name}
                                className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs"
                              >
                                <span className="text-muted-foreground">{f.name}</span>
                                <span className="num font-medium">
                                  {f.value ?? '—'} {f.unit}
                                </span>
                                <span className="text-muted-foreground">· {statusText[f.status] || f.status}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            档案仅保存结构化结果（风险概率、各环节得分、声学特征），不保存录音；可随时删除单条记录。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
