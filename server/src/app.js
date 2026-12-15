import express from 'express';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { config } from './config.js';
import { createStream, logError } from './logger.js';
import { query } from './db.js';
import authRouter from './routes/auth.js';
import recordsRouter from './routes/records.js';
import adminRouter from './routes/admin.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    morgan(
      ':remote-addr - [:date[iso]] ":method :url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent" - :response-time ms',
      { stream: createStream('access.log') },
    ),
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', async (req, res) => {
    try {
      await query('SELECT 1');
      res.json({ ok: true, time: new Date().toISOString() });
    } catch (err) {
      logError('health', err);
      res.status(503).json({ error: 'db_unavailable', message: '数据库暂不可用' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/records', recordsRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not_found', message: '接口不存在' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'payload_too_large', message: '请求内容过大' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'bad_json', message: '请求格式错误' });
    }
    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'conflict', message: '数据已存在' });
    }
    logError(`${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: 'internal_error', message: '服务器内部错误' });
  });

  return app;
}
