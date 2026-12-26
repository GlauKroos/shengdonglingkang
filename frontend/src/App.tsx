import { useCallback, useEffect, useState } from 'react';
import { Activity, LogOut } from 'lucide-react';
import Home from './pages/Home';
import Check from './pages/Check';
import Result from './pages/Result';
import About from './pages/About';
import Login from './pages/Login';
import History from './pages/History';
import Admin from './pages/Admin';
import { APP_NAME, APP_SUB } from '@/lib/modelConfig';
import { clearHistory, loadHistory, pushHistory, type CloudSaveState, type HistoryItem } from '@/lib/store';
import type { SessionResult } from '@/lib/analysis';
import { api, type RecordPayload, type UserInfo } from '@/lib/api';

interface Route {
  path: string;
  query: string;
}

function parseHash(): Route {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = h.split('?');
  return { path, query };
}

const NAV = [
  { path: '/', label: '首页' },
  { path: '/check', label: '开始筛查' },
  { path: '/history', label: '我的档案' },
  { path: '/about', label: '方法说明' },
];

const ROUTES = new Set(['/', '/check', '/result', '/about', '/login', '/history', '/admin']);

function buildPayload(r: SessionResult): RecordPayload {
  return {
    percent: r.percent,
    level: r.level,
    positive: r.positive,
    zMean: r.logit_mean,
    durationSec: r.duration_sec,
    tasks: Object.entries(r.per_kind).map(([kind, v]) => ({
      kind,
      label: v.label,
      percent: v.percent,
      segments: v.segments,
      risk: v.risk,
    })),
    features: r.features.map((f) => ({
      key: f.key,
      name: f.name,
      value: f.value,
      unit: f.unit,
      status: f.status,
      ref: f.ref,
    })),
  };
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [result, setResult] = useState<SessionResult | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());
  const [user, setUser] = useState<UserInfo | null>(null);
  const [cloud, setCloud] = useState<CloudSaveState>({ status: 'guest' });

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route.path, route.query]);

  useEffect(() => {
    api.me().then((u) => setUser(u)).catch(() => setUser(null));
  }, []);

  const handleComplete = useCallback(
    (r: SessionResult) => {
      setResult(r);
      const now = Date.now();
      setFinishedAt(now);
      pushHistory({ time: now, percent: r.percent, level: r.level, positive: r.positive });
      setHistory(loadHistory());
      if (user) {
        setCloud({ status: 'saving' });
        api
          .saveRecord(buildPayload(r))
          .then((rec) => setCloud({ status: 'saved', id: rec.id }))
          .catch((err) => setCloud({ status: 'error', message: err?.message || '保存失败' }));
      } else {
        setCloud({ status: 'guest' });
      }
      location.hash = '#/result';
    },
    [user],
  );

  const handleClear = useCallback(() => {
    clearHistory();
    setHistory([]);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore network error on logout
    }
    setUser(null);
    if (route.path === '/history' || route.path === '/admin') location.hash = '#/';
  }, [route.path]);

  const path = ROUTES.has(route.path) ? route.path : '/';
  const nav = user?.role === 'admin' ? [...NAV, { path: '/admin', label: '管理统计' }] : NAV;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-4 sm:px-6">
          <a href="#/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Activity className="size-5" />
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-semibold tracking-tight">{APP_NAME}</span>
              <span className="hidden text-[11px] text-muted-foreground lg:block">{APP_SUB}</span>
            </span>
          </a>
          <nav className="flex items-center gap-0.5 overflow-x-auto text-sm">
            {nav.map((n) => (
              <a
                key={n.path}
                href={`#${n.path}`}
                className={
                  'whitespace-nowrap rounded-full px-2.5 py-1.5 transition-colors sm:px-3 ' +
                  (path === n.path ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground')
                }
              >
                {n.label}
              </a>
            ))}
            {user ? (
              <span className="ml-1 flex items-center gap-1 border-l pl-2">
                <span className="hidden max-w-[6rem] truncate text-xs text-muted-foreground sm:inline" title={user.username}>
                  {user.username}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
                  title="退出登录"
                >
                  <LogOut className="size-3.5" />
                  <span className="whitespace-nowrap">退出</span>
                </button>
              </span>
            ) : (
              <a
                href="#/login"
                className={
                  'ml-1 whitespace-nowrap rounded-full border px-3 py-1 transition-colors ' +
                  (path === '/login'
                    ? 'border-primary bg-primary/10 font-medium text-primary'
                    : 'border-border text-foreground hover:bg-muted')
                }
              >
                登录
              </a>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {path === '/' && <Home history={history} onClearHistory={handleClear} />}
        {path === '/check' && <Check key={route.query} query={route.query} onComplete={handleComplete} />}
        {path === '/result' && (
          <Result
            result={result}
            finishedAt={finishedAt}
            onRestart={() => { location.hash = '#/check'; }}
            user={user}
            cloud={cloud}
          />
        )}
        {path === '/about' && <About />}
        {path === '/login' && <Login user={user} onAuth={setUser} />}
        {path === '/history' && <History key={user ? user.id : 'guest'} user={user} />}
        {path === '/admin' && <Admin user={user} />}
      </main>

      <footer className="border-t bg-card">
        <div className="mx-auto w-full max-w-5xl space-y-2 px-4 py-6 text-xs leading-5 text-muted-foreground sm:px-6">
          <p className="font-medium text-foreground">
            {APP_NAME} · {APP_SUB}
          </p>
          <p>
            本工具为 2026 Qoder 高校创造力大赛 Hack4Good 赛道参赛作品，仅用于帕金森病言语改变的辅助筛查研究，
            不构成医疗诊断或治疗建议；如有健康疑问请咨询专业医生。
          </p>
          <p>
            模型基于 NeuroVoz、PC-GITA、IPVS、MDVR-KCL 四个公开语音语料训练与验证；推理在浏览器本地完成，录音不上传服务器，登录后仅将结构化结果保存到个人筛查档案。
          </p>
        </div>
      </footer>
    </div>
  );
}
