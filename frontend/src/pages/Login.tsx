import { useState, type FormEvent } from 'react';
import { Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError, type UserInfo } from '@/lib/api';

interface LoginProps {
  user: UserInfo | null;
  onAuth: (user: UserInfo | null) => void;
}

export default function Login({ user, onAuth }: LoginProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const name = username.trim();
    if (!name || !password) {
      setError('请输入用户名和密码');
      return;
    }
    if (mode === 'register') {
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(name)) {
        setError('用户名需为 3–20 位字母、数字或下划线');
        return;
      }
      if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
        setError('密码至少 8 位，且同时包含字母和数字');
        return;
      }
      if (password !== confirm) {
        setError('两次输入的密码不一致');
        return;
      }
    }
    setBusy(true);
    try {
      const u = mode === 'login' ? await api.login(name, password) : await api.register(name, password);
      onAuth(u);
      location.hash = '#/history';
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    try {
      await api.logout();
    } catch {
      // ignore network error on logout
    }
    onAuth(null);
    setBusy(false);
  };

  if (user) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-6">
        <Card className="soft-shadow">
          <CardHeader>
            <CardTitle className="text-xl">已登录</CardTitle>
            <CardDescription>
              当前账号：{user.username}
              {user.role === 'admin' ? '（管理员）' : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button onClick={() => { location.hash = '#/history'; }}>进入我的档案</Button>
            {user.role === 'admin' && (
              <Button variant="outline" onClick={() => { location.hash = '#/admin'; }}>
                管理统计
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={logout}>
              退出登录
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-12 sm:px-6">
      <div className="mb-6 text-center">
        <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Activity className="size-6" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">登录声动聆康</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          登录后筛查结果（不含录音）会自动保存到云端档案，可随时查看历史与趋势。
        </p>
      </div>
      <Card className="soft-shadow">
        <CardContent className="p-6">
          <div className="mb-5 grid grid-cols-2 rounded-lg bg-muted p-1 text-sm">
            {(['login', 'register'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={
                  'rounded-md py-1.5 transition-colors ' +
                  (mode === m ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')
                }
              >
                {m === 'login' ? '登录' : '注册'}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="username">用户名</Label>
              <Input
                id="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="3–20 位字母、数字或下划线"
                maxLength={20}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">密码</Label>
              <Input
                id="password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? '请输入密码' : '至少 8 位，包含字母和数字'}
                maxLength={64}
              />
            </div>
            {mode === 'register' && (
              <div className="space-y-1.5">
                <Label htmlFor="confirm">确认密码</Label>
                <Input
                  id="confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="再次输入密码"
                  maxLength={64}
                />
              </div>
            )}
            {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy} size="lg">
              {busy ? '请稍候…' : mode === 'login' ? '登录' : '注册并登录'}
            </Button>
          </form>
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            不登录也可以完成筛查：录音与推理仍只在浏览器本地进行，结果仅保存在本机。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
