export const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

export function validateCredentials(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') {
    return '用户名和密码不能为空';
  }
  if (!USERNAME_RE.test(username)) {
    return '用户名需为 3–20 位字母、数字或下划线';
  }
  if (password.length < 8 || password.length > 64) {
    return '密码长度需为 8–64 位';
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return '密码需同时包含字母和数字';
  }
  return null;
}
