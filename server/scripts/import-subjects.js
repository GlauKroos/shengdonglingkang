// 将公开数据集受试者及其模型评分导入 MySQL：datasets / subjects / subject_scores
// 用法（服务器上，/opt/shengdonglingkang/server）: npm run import-subjects
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from '../src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const seedPath = process.argv[2] || path.join(here, '..', 'data', 'subjects.json');
const seed = JSON.parse(readFileSync(seedPath, 'utf8'));

if (!seed.model_tag || !Array.isArray(seed.datasets) || !Array.isArray(seed.subjects)) {
  console.error('subjects.json 格式不正确：需要 model_tag / datasets / subjects');
  process.exit(1);
}

const conn = await pool.getConnection();
try {
  await conn.beginTransaction();

  const datasetIds = {};
  for (const d of seed.datasets) {
    await conn.execute(
      `INSERT INTO datasets (code, name, language, description) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), language = VALUES(language), description = VALUES(description)`,
      [d.code, d.name, d.language, d.description || null],
    );
    const [rows] = await conn.execute('SELECT id FROM datasets WHERE code = ?', [d.code]);
    datasetIds[d.code] = rows[0].id;
  }

  const subjectIds = [];
  let slices = 0;
  let pd = 0;
  for (const s of seed.subjects) {
    const datasetId = datasetIds[s.dataset];
    if (!datasetId) throw new Error(`未知数据集代号: ${s.dataset}`);
    const label = s.label === 1 ? 1 : 0;
    slices += Number(s.n_slices) || 0;
    pd += label;
    await conn.execute(
      `INSERT INTO subjects (dataset_id, subject_code, label, split, n_slices, tasks) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE label = VALUES(label), split = VALUES(split), n_slices = VALUES(n_slices), tasks = VALUES(tasks)`,
      [datasetId, s.code, label, s.split, Number(s.n_slices) || 0, s.tasks || null],
    );
    const [rows] = await conn.execute(
      'SELECT id FROM subjects WHERE dataset_id = ? AND subject_code = ?',
      [datasetId, s.code],
    );
    const subjectId = rows[0].id;
    subjectIds.push(subjectId);
    if (s.z !== undefined && s.z !== null) {
      const predicted = s.predicted === 1 ? 1 : 0;
      await conn.execute(
        `INSERT INTO subject_scores (subject_id, model_tag, z_mean, percent, predicted, correct) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE z_mean = VALUES(z_mean), percent = VALUES(percent), predicted = VALUES(predicted), correct = VALUES(correct)`,
        [subjectId, seed.model_tag, Number(s.z).toFixed(4), Number(s.percent).toFixed(1), predicted, predicted === label ? 1 : 0],
      );
    }
  }

  // 种子文件是受试者表的唯一来源：删除本次未包含的旧记录，保持与模型版本一致
  if (subjectIds.length) {
    await conn.query('DELETE FROM subjects WHERE id NOT IN (?)', [subjectIds]);
  } else {
    await conn.execute('DELETE FROM subjects');
  }
  await conn.query('DELETE FROM datasets WHERE id NOT IN (?)', [Object.values(datasetIds)]);
  await conn.execute('DELETE FROM subject_scores WHERE model_tag <> ?', [seed.model_tag]);

  await conn.commit();

  const [[ds]] = await conn.execute('SELECT COUNT(*) AS n FROM datasets');
  const [[ss]] = await conn.execute('SELECT COUNT(*) AS n FROM subjects');
  const [[sc]] = await conn.execute('SELECT COUNT(*) AS n FROM subject_scores');
  console.log(
    `已导入：数据集 ${ds.n} 个 / 受试者 ${ss.n} 人（PD ${pd} / HC ${ss.n - pd}）/ 切片 ${slices} 条 / 评分 ${sc.n} 条（模型 ${seed.model_tag}）`,
  );
} catch (err) {
  await conn.rollback();
  throw err;
} finally {
  conn.release();
  await pool.end();
}
