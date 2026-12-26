import 'dotenv/config';
import path from 'node:path';

const num = (value, fallback) => (value === undefined || value === '' ? fallback : Number(value));

export const config = {
  env: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '127.0.0.1',
  port: num(process.env.PORT, 3000),
  trustProxy: process.env.TRUST_PROXY === 'true',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: num(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'pd_app',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'shengdonglingkang',
    waitForConnections: true,
    connectionLimit: num(process.env.DB_POOL, 10),
    charset: 'utf8mb4_unicode_ci',
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
  },
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: 'pd_token',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  logDir: process.env.LOG_DIR || path.resolve(process.cwd(), 'logs'),
};

export function assertConfig() {
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 characters');
  }
  if (!config.db.password) {
    throw new Error('DB_PASSWORD must be set');
  }
}
