import { query } from '../db.js';
import { logError } from '../logger.js';

export function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').slice(0, 45);
}

// 写入操作日志表；失败只记错误日志，不阻塞业务响应
export function oplog(req, action, detail = '', user = null) {
  const u = user || req.user || null;
  const userId = u && Number.isInteger(u.id) ? u.id : null;
  let username = u && typeof u.username === 'string' ? u.username : '';
  if (!username && req.body && typeof req.body.username === 'string') username = req.body.username;
  query(
    'INSERT INTO op_logs (user_id, username, action, detail, ip) VALUES (?, ?, ?, ?, ?)',
    [userId, username.slice(0, 32) || null, action.slice(0, 32), detail.slice(0, 255), clientIp(req)],
  ).catch((err) => logError(`oplog ${action}`, err));
}
