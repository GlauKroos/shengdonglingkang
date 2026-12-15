import { config, assertConfig } from './config.js';
import { createApp } from './app.js';
import { pool, query } from './db.js';
import { logError } from './logger.js';

assertConfig();
const app = createApp();

async function start() {
  try {
    await query('SELECT 1');
  } catch (err) {
    logError('startup db check', err);
  }
  const server = app.listen(config.port, config.host, () => {
    console.log(`shengdonglingkang api listening on http://${config.host}:${config.port} (${config.env})`);
  });
  const shutdown = () => {
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logError('startup', err);
  process.exit(1);
});
