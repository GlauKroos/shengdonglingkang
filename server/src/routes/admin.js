import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { oplog } from '../middleware/oplog.js';

const router = Router();
router.use(requireAuth, requireAdmin);

const iso = (d) => (d ? new Date(d).toISOString() : null);

// Mann–Whitney U 形式的 AUC，支持并列分数取 0.5
function auc(pairs) {
  const pos = pairs.filter((p) => p.y === 1).map((p) => p.z);
  const neg = pairs.filter((p) => p.y === 0).map((p) => p.z);
  if (!pos.length || !neg.length) return null;
  let w = 0;
  for (const a of pos) for (const b of neg) w += a > b ? 1 : a === b ? 0.5 : 0;
  return w / (pos.length * neg.length);
}

function scoreMetrics(rows) {
  if (!rows.length) return null;
  const pd = rows.filter((r) => r.label === 1);
  const hc = rows.filter((r) => r.label === 0);
  const r4 = (v) => (v === null ? null : Math.round(v * 10000) / 10000);
  const r3 = (v) => (v === null ? null : Math.round(v * 1000) / 1000);
  return {
    n: rows.length,
    pd: pd.length,
    hc: hc.length,
    auc: r4(auc(rows.map((r) => ({ y: r.label, z: Number(r.z_mean) })))),
    sens: pd.length ? r3(pd.filter((r) => r.predicted === 1).length / pd.length) : null,
    spec: hc.length ? r3(hc.filter((r) => r.predicted === 0).length / hc.length) : null,
  };
}

// 公开数据集受试者统计（来自 datasets / subjects / subject_scores 表）
router.get('/datasets', async (req, res, next) => {
  try {
    const dsRows = await query('SELECT id, code, name, language, description FROM datasets ORDER BY id');
    const agg = await query(
      `SELECT d.code, s.split, COUNT(*) AS subjects,
              COALESCE(SUM(s.label = 1), 0) AS pd, COALESCE(SUM(s.label = 0), 0) AS hc,
              COALESCE(SUM(s.n_slices), 0) AS slices
       FROM subjects s JOIN datasets d ON d.id = s.dataset_id
       GROUP BY d.code, s.split`,
    );
    const tagRows = await query(
      'SELECT model_tag FROM subject_scores GROUP BY model_tag ORDER BY MAX(created_at) DESC, model_tag DESC LIMIT 1',
    );
    const modelTag = tagRows.length ? tagRows[0].model_tag : null;
    const scoreRows = modelTag
      ? await query(
          `SELECT d.code, s.split, s.label, sc.z_mean, sc.predicted
           FROM subject_scores sc JOIN subjects s ON s.id = sc.subject_id JOIN datasets d ON d.id = s.dataset_id
           WHERE sc.model_tag = ?`,
          [modelTag],
        )
      : [];

    const empty = () => ({ subjects: 0, pd: 0, hc: 0, slices: 0 });
    const datasets = dsRows.map((d) => {
      const splits = { train: empty(), val: empty(), test: empty() };
      for (const a of agg.filter((r) => r.code === d.code)) {
        const s = splits[a.split] || (splits[a.split] = empty());
        s.subjects = Number(a.subjects);
        s.pd = Number(a.pd);
        s.hc = Number(a.hc);
        s.slices = Number(a.slices);
      }
      const all = Object.values(splits);
      const testRows = scoreRows.filter((r) => r.code === d.code && r.split === 'test');
      return {
        code: d.code,
        name: d.name,
        language: d.language,
        description: d.description,
        subjects: all.reduce((t, s) => t + s.subjects, 0),
        pd: all.reduce((t, s) => t + s.pd, 0),
        hc: all.reduce((t, s) => t + s.hc, 0),
        slices: all.reduce((t, s) => t + s.slices, 0),
        splits,
        test: scoreMetrics(testRows),
      };
    });
    const totals = datasets.reduce(
      (t, d) => ({
        datasets: t.datasets + 1,
        subjects: t.subjects + d.subjects,
        pd: t.pd + d.pd,
        hc: t.hc + d.hc,
        slices: t.slices + d.slices,
      }),
      { datasets: 0, subjects: 0, pd: 0, hc: 0, slices: 0 },
    );
    totals.scored = scoreRows.length;
    res.json({ modelTag, totals, datasets });
  } catch (err) {
    next(err);
  }
});

// 受试者明细（含模型评分），用于管理端核对入库数据
router.get('/subjects', async (req, res, next) => {
  try {
    const tagRows = await query(
      'SELECT model_tag FROM subject_scores GROUP BY model_tag ORDER BY MAX(created_at) DESC, model_tag DESC LIMIT 1',
    );
    const modelTag = tagRows.length ? tagRows[0].model_tag : null;
    const rows = await query(
      `SELECT d.code AS dataset, s.subject_code AS code, s.label, s.split, s.n_slices, s.tasks,
              sc.model_tag, sc.z_mean, sc.percent, sc.predicted, sc.correct
       FROM subjects s JOIN datasets d ON d.id = s.dataset_id
       LEFT JOIN subject_scores sc ON sc.subject_id = s.id AND sc.model_tag <=> ?
       ORDER BY d.id, FIELD(s.split, 'train', 'val', 'test'), s.subject_code
       LIMIT 500`,
      [modelTag],
    );
    res.json({
      modelTag,
      subjects: rows.map((r) => ({
        dataset: r.dataset,
        code: r.code,
        label: Number(r.label),
        split: r.split,
        slices: Number(r.n_slices),
        tasks: r.tasks,
        z: r.z_mean === null ? null : Number(r.z_mean),
        percent: r.percent === null ? null : Number(r.percent),
        predicted: r.predicted === null ? null : Number(r.predicted),
        correct: r.correct === null ? null : r.correct === 1,
      })),
    });
  } catch (err) {
    next(err);
  }
});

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
