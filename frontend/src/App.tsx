import { useCallback, useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import Home from './pages/Home';
import Check from './pages/Check';
import Result from './pages/Result';
import About from './pages/About';
import { APP_NAME, APP_SUB } from '@/lib/modelConfig';
import { clearHistory, loadHistory, pushHistory, type HistoryItem } from '@/lib/store';
import type { SessionResult } from '@/lib/analysis';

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
  { path: '/about', label: '方法说明' },
];

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [result, setResult] = useState<SessionResult | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route.path, route.query]);

  const handleComplete = useCallback((r: SessionResult) => {
    setResult(r);
    const now = Date.now();
    setFinishedAt(now);
    pushHistory({ time: now, percent: r.percent, level: r.level, positive: r.positive });
    setHistory(loadHistory());
    location.hash = '#/result';
  }, []);

  const handleClear = useCallback(() => {
    clearHistory();
    setHistory([]);
  }, []);

  const path = route.path === '/check' || route.path === '/result' || route.path === '/about' ? route.path : '/';

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <a href="#/" className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Activity className="size-5" />
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-semibold tracking-tight">{APP_NAME}</span>
              <span className="hidden text-[11px] text-muted-foreground sm:block">{APP_SUB}</span>
            </span>
          </a>
          <nav className="flex items-center gap-1 text-sm">
            {NAV.map((n) => (
              <a
                key={n.path}
                href={`#${n.path}`}
                className={
                  'rounded-full px-3 py-1.5 transition-colors ' +
                  (path === n.path ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:text-foreground')
                }
              >
                {n.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {path === '/' && <Home history={history} onClearHistory={handleClear} />}
        {path === '/check' && <Check key={route.query} query={route.query} onComplete={handleComplete} />}
        {path === '/result' && (
          <Result result={result} finishedAt={finishedAt} onRestart={() => { location.hash = '#/check'; }} />
        )}
        {path === '/about' && <About />}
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
            模型基于 PC-GITA 西班牙语语音语料训练与验证；推理在浏览器本地完成，录音与结果不上传服务器。
          </p>
        </div>
      </footer>
    </div>
  );
}
