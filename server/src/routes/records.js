import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { oplog } from '../middleware/oplog.js';

const router = Router();
router.use(requireAuth);

const KINDS = new Set(['vowel', 'word', 'sentence', 'ddk']);
const STATUSES = new Set(['in', 'low', 'high', 'info', 'unknown']);

function sanitizeTasks(tasks) {
  if (!Array.isArray(tasks)) return [];
  return tasks.slice(0, 4).map((t) => ({
    kind: KINDS.has(t && t.kind) ? t.kind : 'vowel',
    label: typeof (t && t.label) === 'string' ? t.label.slice(0, 16) : '',
    percent: Number.isFinite(Number(t && t.percent))
      ? Math.min(100, Math.max(0, Math.round(Number(t.percent) * 10) / 10))
      : 0,
    segments: Number.isFinite(Number(t && t.segments))
      ? Math.min(999, Math.max(0, Math.round(Number(t.segments))))
      : 0,
    risk: typeof (t && t.risk) === 'string' ? t.risk.slice(0, 16) : '',
  }));
}

function sanitizeFeatures(features) {
  if (!Array.isArray(features)) return [];
  return features.slice(0, 16).map((f) => {
    const raw = f && f.value;
    const value = raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw)) ? null : Number(raw);
    return {
      key: typeof (f && f.key) === 'string' ? f.key.slice(0, 24) : '',
      name: typeof (f && f.name) === 'string' ? f.name.slice(0, 24) : '',
      value,
      unit: typeof (f && f.unit) === 'string' ? f.unit.slice(0, 12) : '',
      status: STATUSES.has(f && f.status) ? f.status : 'unknown',
      ref: typeof (f && f.ref) === 'string' ? f.ref.slice(0, 24) : '—',
    };
  });
}

function parseJson(value) {
  if (value === null || value === undefined) return [];
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

function rowToRecord(row) {
  return {
    id: Number(row.id),
    percent: Number(row.percent),
    level: row.level,
    positive: row.positive === 1,
    zMean: row.z_mean === null ? null : Number(row.z_mean),
    durationSec: row.duration_sec === null ? null : Number(row.duration_sec),
    tasks: parseJson(row.tasks) || [],
    features: parseJson(row.features) || [],
    createdAt: new Date(row.created_at).toISOString(),
  };
}

router.post('/', async (req, res, next) => {
  try {
    const b = req.body || {};
    const percent = Number(b.percent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      return res.status(400).json({ error: 'invalid_input', message: '风险概率不合法' });
    }
    const level = typeof b.level === 'string' ? b.level.slice(0, 16) : '';
    if (!level) return res.status(400).json({ error: 'invalid_input', message: '风险分级不合法' });
    const positive = b.positive === true || b.positive === 1 ? 1 : 0;
    const zRaw = Number(b.zMean);
    const zMean = b.zMean !== null && b.zMean !== undefined && Number.isFinite(zRaw) ? Math.max(-1000, Math.min(1000, zRaw)) : null;
    const dRaw = Number(b.durationSec);
    const durationSec = b.durationSec !== null && b.durationSec !== undefined && Number.isFinite(dRaw) ? Math.max(0, Math.min(3600, dRaw)) : null;
    const tasks = sanitizeTasks(b.tasks);
    const features = sanitizeFeatures(b.features);
    if (tasks.length === 0) {
      return res.status(400).json({ error: 'invalid_input', message: '缺少各环节得分' });
    }

    const result = await query(
      'INSERT INTO records (user_id, percent, level, positive, z_mean, duration_sec, tasks, features) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [req.user.id, Math.round(percent * 10) / 10, level, positive, zMean, durationSec, JSON.stringify(tasks), JSON.stringify(features)],
    );
    const rows = await query('SELECT * FROM records WHERE id = ? AND user_id = ? LIMIT 1', [result.insertId, req.user.id]);
    oplog(req, 'save_record', `保存筛查记录 #${result.insertId}（${percent.toFixed(1)}% ${level}）`);
    res.status(201).json({ record: rowToRecord(rows[0]) });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const parsed = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsed) ? Math.min(100, Math.max(1, parsed)) : 50;
    const rows = await query(
      `SELECT * FROM records WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
      [req.user.id],
    );
    res.json({ records: rows.map(rowToRecord) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_input', message: '记录编号不合法' });
    }
    const result = await query('DELETE FROM records WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'not_found', message: '记录不存在' });
    }
    oplog(req, 'delete_record', `删除筛查记录 #${id}`);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
