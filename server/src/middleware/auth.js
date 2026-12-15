import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';

function readUid(req) {
  const token = req.cookies?.[config.cookieName];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return payload && typeof payload.uid === 'number' ? payload.uid : null;
  } catch {
    return null;
  }
}

async function loadUser(uid) {
  const rows = await query('SELECT id, username, role, status FROM users WHERE id = ? LIMIT 1', [uid]);
  if (!rows.length || rows[0].status !== 1) return null;
  return { id: rows[0].id, username: rows[0].username, role: rows[0].role };
}

export async function optionalAuth(req, res, next) {
  try {
    const uid = readUid(req);
    req.user = uid === null ? null : await loadUser(uid);
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAuth(req, res, next) {
  try {
    const uid = readUid(req);
    const user = uid === null ? null : await loadUser(uid);
    if (!user) {
      return res.status(401).json({ error: 'unauthorized', message: '请先登录' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'forbidden', message: '需要管理员权限' });
  }
  next();
}

export function issueSession(res, user) {
  const token = jwt.sign({ uid: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: 7 * 24 * 3600 * 1000,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie(config.cookieName, { path: '/' });
}
