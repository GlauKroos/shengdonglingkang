import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';

const [username, password] = process.argv.slice(2);

if (!username || !password) {
  console.error('用法: npm run create-admin -- <用户名> <密码>');
  process.exit(1);
}
if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
  console.error('用户名需为 3–20 位字母、数字或下划线');
  process.exit(1);
}
if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
  console.error('密码至少 8 位，且同时包含字母和数字');
  process.exit(1);
}

const hash = await bcrypt.hash(password, 10);
const [rows] = await pool.execute('SELECT id FROM users WHERE username = ?', [username]);

if (rows.length) {
  await pool.execute("UPDATE users SET password_hash = ?, role = 'admin', status = 1 WHERE id = ?", [hash, rows[0].id]);
  console.log(`已更新管理员账号: ${username}`);
} else {
  await pool.execute("INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')", [username, hash]);
  console.log(`已创建管理员账号: ${username}`);
}

await pool.end();
