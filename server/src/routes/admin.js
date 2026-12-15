import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { oplog } from '../middleware/oplog.js';

const router = Router();
router.use(requireAuth, requireAdmin);

const iso = (d) => (d ? new Date(d).toISOString() : null);

router.get('/overview', async (req, res, next) => {
  try {
    const userAgg = await query(
      'SELECT COUNT(*) AS total, COALESCE(SUM(created_at >= CURDATE()), 0) AS today FROM users',
    );
    const recordAgg = await query(
      'SELECT COUNT(*) AS total, COALESCE(SUM(positive), 0) AS positive, COALESCE(SUM(created_at >= CURDATE()), 0) AS today, COALESCE(SUM(created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)), 0) AS week FROM records',
    );
    const levels = await query('SELECT level, COUNT(*) AS count FROM records GROUP BY level ORDER BY count DESC');
    const daily = await query(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS count, COALESCE(SUM(positive), 0) AS positive FROM records WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY) GROUP BY day ORDER BY day",
    );
    const dailyUsers = await query(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS count FROM users WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY) GROUP BY day ORDER BY day",
    );
    const recent = await query(
      'SELECT r.id, r.percent, r.level, r.positive, r.created_at, u.username FROM records r JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC, r.id DESC LIMIT 8',
    );

    res.json({
      users: { total: Number(userAgg[0].total), today: Number(userAgg[0].today) },
      records: {
        total: Number(recordAgg[0].total),
        positive: Number(recordAgg[0].positive),
        today: Number(recordAgg[0].today),
        week: Number(recordAgg[0].week),
      },
      levels: levels.map((l) => ({ level: l.level, count: Number(l.count) })),
      daily: daily.map((d) => ({ day: d.day, count: Number(d.count), positive: Number(d.positive) })),
      dailyUsers: dailyUsers.map((d) => ({ day: d.day, count: Number(d.count) })),
      recent: recent.map((r) => ({
        id: Number(r.id),
        percent: Number(r.percent),
        level: r.level,
        positive: r.positive === 1,
        username: r.username,
        createdAt: iso(r.created_at),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const rows = await query(
      'SELECT u.id, u.username, u.role, u.status, u.created_at, u.last_login_at, COUNT(r.id) AS record_count, MAX(r.created_at) AS last_record_at FROM users u LEFT JOIN records r ON r.user_id = u.id GROUP BY u.id ORDER BY u.id DESC LIMIT 200',
    );
    res.json({
      users: rows.map((u) => ({
        id: Number(u.id),
        username: u.username,
        role: u.role,
        status: Number(u.status),
        createdAt: iso(u.created_at),
        lastLoginAt: iso(u.last_login_at),
        recordCount: Number(u.record_count),
        lastRecordAt: iso(u.last_record_at),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = req.body && req.body.status;
    if (!Number.isInteger(id) || id <= 0 || (status !== 0 && status !== 1)) {
      return res.status(400).json({ error: 'invalid_input', message: '参数不合法' });
    }
    if (id === req.user.id) {
      return res.status(400).json({ error: 'invalid_operation', message: '不能修改自己的账号状态' });
    }
    const rows = await query('SELECT id, role FROM users WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'not_found', message: '用户不存在' });
    if (rows[0].role === 'admin') {
      return res.status(400).json({ error: 'invalid_operation', message: '不能停用管理员账号' });
    }
    await query('UPDATE users SET status = ? WHERE id = ?', [status, id]);
    oplog(req, 'toggle_user', `${status === 1 ? '启用' : '停用'}用户 #${id}`);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/logs', async (req, res, next) => {
  try {
    const parsed = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsed) ? Math.min(200, Math.max(1, parsed)) : 80;
    const rows = await query(
      `SELECT id, username, action, detail, ip, created_at FROM op_logs ORDER BY id DESC LIMIT ${limit}`,
    );
    res.json({
      logs: rows.map((l) => ({
        id: Number(l.id),
        username: l.username,
        action: l.action,
        detail: l.detail,
        ip: l.ip,
        createdAt: iso(l.created_at),
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
