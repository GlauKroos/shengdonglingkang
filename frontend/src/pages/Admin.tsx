import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LogIn, RefreshCw, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError, type AdminLog, type AdminOverview, type AdminUser, type UserInfo } from '@/lib/api';
import { formatTime } from '@/lib/store';

const actionText: Record<string, string> = {
  register: '注册',
  login: '登录',
  login_failed: '登录失败',
  logout: '退出登录',
  save_record: '保存档案',
  delete_record: '删除档案',
  toggle_user: '用户启停',
};

interface AdminProps {
  user: UserInfo | null;
}

function fmt(iso: string | null): string {
  return iso ? formatTime(new Date(iso).getTime()) : '—';
}

export default function Admin({ user }: AdminProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [logs, setLogs] = useState<AdminLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!user || user.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const [ov, us, lg] = await Promise.all([api.adminOverview(), api.adminUsers(), api.adminLogs()]);
      setOverview(ov);
      setUsers(us);
      setLogs(lg);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '加载失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const daily = useMemo(() => {
    if (!overview) return [];
    const byDay = new Map(overview.daily.map((d) => [d.day, d]));
    const usersByDay = new Map(overview.dailyUsers.map((d) => [d.day, d.count]));
    const out: { day: string; count: number; positive: number; users: number }[] = [];
    const now = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const p = (n: number) => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      const hit = byDay.get(key);
      out.push({
        day: `${p(d.getMonth() + 1)}-${p(d.getDate())}`,
        count: hit ? hit.count : 0,
        positive: hit ? hit.positive : 0,
        users: usersByDay.get(key) || 0,
      });
    }
    return out;
  }, [overview]);

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-20 text-center">
        <ShieldAlert className="mx-auto size-10 text-primary" />
        <h1 className="mt-4 text-xl font-semibold">管理统计需要管理员账号</h1>
        <p className="mt-2 text-sm text-muted-foreground">请先使用管理员账号登录。</p>
        <Button className="mt-6" size="lg" onClick={() => { location.hash = '#/login'; }}>
          <LogIn className="size-4" /> 去登录
        </Button>
      </div>
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-20 text-center">
        <ShieldAlert className="mx-auto size-10 text-muted-foreground" />
        <h1 className="mt-4 text-xl font-semibold">无访问权限</h1>
        <p className="mt-2 text-sm text-muted-foreground">当前账号不是管理员，无法查看管理统计。</p>
      </div>
    );
  }

  const toggleUser = async (u: AdminUser) => {
    const next: 0 | 1 = u.status === 1 ? 0 : 1;
    if (!window.confirm(`确定${next === 1 ? '启用' : '停用'}用户「${u.username}」吗？`)) return;
    setBusyId(u.id);
    setError(null);
    try {
      await api.adminSetUserStatus(u.id, next);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败，请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  const positiveRate = overview && overview.records.total > 0 ? (overview.records.positive / overview.records.total) * 100 : 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">管理员 {user.username}</p>
          <h1 className="text-2xl font-semibold tracking-tight">管理统计</h1>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={'size-4 ' + (loading ? 'animate-spin' : '')} /> 刷新
        </Button>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">{error}</p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">注册用户</p>
            <p className="num mt-1 text-2xl font-semibold">{overview ? overview.users.total : '—'}</p>
            <p className="mt-1 text-xs text-muted-foreground">今日新增 {overview ? overview.users.today : '—'}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">筛查记录</p>
            <p className="num mt-1 text-2xl font-semibold">{overview ? overview.records.total : '—'}</p>
            <p className="mt-1 text-xs text-muted-foreground">今日 {overview ? overview.records.today : '—'}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">较高风险占比</p>
            <p className="num mt-1 text-2xl font-semibold" style={{ color: '#c2410c' }}>
              {overview ? `${positiveRate.toFixed(1)}%` : '—'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">较高风险 {overview ? overview.records.positive : '—'} 条</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">近 7 天筛查</p>
            <p className="num mt-1 text-2xl font-semibold">{overview ? overview.records.week : '—'}</p>
            <p className="mt-1 text-xs text-muted-foreground">含今日</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">近 14 天筛查趋势</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 8, right: 16, bottom: 4, left: -20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border, #e5e7eb)" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={12} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="筛查次数" fill="#0d6b57" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="positive" name="较高风险" fill="#c2410c" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">绿色为筛查次数，橙色为较高风险次数。</p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">用户管理</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>用户名</TableHead>
                  <TableHead>角色</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>档案数</TableHead>
                  <TableHead>注册时间</TableHead>
                  <TableHead>最近登录</TableHead>
                  <TableHead>操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="num">{u.id}</TableCell>
                    <TableCell className="font-medium">{u.username}</TableCell>
                    <TableCell>{u.role === 'admin' ? '管理员' : '普通用户'}</TableCell>
                    <TableCell>
                      <Badge variant={u.status === 1 ? 'secondary' : 'destructive'}>{u.status === 1 ? '启用' : '停用'}</Badge>
                    </TableCell>
                    <TableCell className="num">{u.recordCount}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmt(u.createdAt)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmt(u.lastLoginAt)}</TableCell>
                    <TableCell>
                      {u.role === 'admin' || u.id === user.id ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <Button variant="outline" size="sm" disabled={busyId === u.id} onClick={() => toggleUser(u)}>
                          {u.status === 1 ? '停用' : '启用'}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">操作日志（最近 {logs.length} 条）</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>时间</TableHead>
                  <TableHead>用户</TableHead>
                  <TableHead>操作</TableHead>
                  <TableHead>详情</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fmt(l.createdAt)}</TableCell>
                    <TableCell>{l.username || '—'}</TableCell>
                    <TableCell>
                      <Badge variant={l.action === 'login_failed' ? 'destructive' : 'secondary'}>
                        {actionText[l.action] || l.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{l.detail || '—'}</TableCell>
                    <TableCell className="num text-xs text-muted-foreground">{l.ip || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
