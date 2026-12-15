import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { validateCredentials } from '../utils/validate.js';
import { createLimiter } from '../middleware/rateLimit.js';
import { issueSession, clearSession, optionalAuth } from '../middleware/auth.js';
import { oplog } from '../middleware/oplog.js';

const router = Router();

const registerLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 20, message: '注册过于频繁，请稍后再试' });
const loginLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 20, message: '登录尝试过于频繁，请稍后再试' });

router.post('/register', registerLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    const invalid = validateCredentials(username, password);
    if (invalid) return res.status(400).json({ error: 'invalid_input', message: invalid });

    const exists = await query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    if (exists.length) return res.status(409).json({ error: 'username_taken', message: '用户名已被注册' });

    const hash = await bcrypt.hash(password, 10);
    const result = await query('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', [username, hash, 'user']);
    const user = { id: result.insertId, username, role: 'user' };
    issueSession(res, user);
    oplog(req, 'register', '新用户注册', user);
    res.status(201).json({ user });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'username_taken', message: '用户名已被注册' });
    }
    next(err);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'invalid_input', message: '请输入用户名和密码' });
    }
    const rows = await query(
      'SELECT id, username, password_hash, role, status FROM users WHERE username = ? LIMIT 1',
      [username.slice(0, 64)],
    );
    const row = rows[0];
    const ok = row ? await bcrypt.compare(password, row.password_hash) : false;
    if (!row || !ok) {
      oplog(req, 'login_failed', '用户名或密码错误', { id: row ? row.id : null, username: String(username).slice(0, 32) });
      return res.status(401).json({ error: 'invalid_credentials', message: '用户名或密码错误' });
    }
    if (row.status !== 1) {
      return res.status(403).json({ error: 'account_disabled', message: '账号已被停用，请联系管理员' });
    }
    const user = { id: row.id, username: row.username, role: row.role };
    await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [row.id]);
    issueSession(res, user);
    oplog(req, 'login', '登录成功', user);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', optionalAuth, (req, res) => {
  if (req.user) oplog(req, 'logout', '退出登录');
  clearSession(res);
  res.json({ ok: true });
});

router.get('/me', optionalAuth, (req, res) => {
  res.json({ user: req.user || null });
});

export default router;
