export interface UserInfo {
  id: number;
  username: string;
  role: 'user' | 'admin';
}

export interface TaskScore {
  kind: string;
  label: string;
  percent: number;
  segments: number;
  risk: string;
}

export interface FeatureSnapshot {
  key: string;
  name: string;
  value: number | null;
  unit: string;
  status: string;
  ref: string;
}

export interface RecordItem {
  id: number;
  percent: number;
  level: string;
  positive: boolean;
  zMean: number | null;
  durationSec: number | null;
  tasks: TaskScore[];
  features: FeatureSnapshot[];
  createdAt: string;
}

export interface RecordPayload {
  percent: number;
  level: string;
  positive: boolean;
  zMean?: number | null;
  durationSec?: number | null;
  tasks: TaskScore[];
  features: FeatureSnapshot[];
}

export interface AdminOverview {
  users: { total: number; today: number };
  records: { total: number; positive: number; today: number; week: number };
  levels: { level: string; count: number }[];
  daily: { day: string; count: number; positive: number }[];
  dailyUsers: { day: string; count: number }[];
  recent: { id: number; percent: number; level: string; positive: boolean; username: string; createdAt: string }[];
}

export interface AdminUser {
  id: number;
  username: string;
  role: 'user' | 'admin';
  status: number;
  createdAt: string;
  lastLoginAt: string | null;
  recordCount: number;
  lastRecordAt: string | null;
}

export interface AdminLog {
  id: number;
  username: string | null;
  action: string;
  detail: string | null;
  ip: string | null;
  createdAt: string;
}

export interface AdminDatasetSplit {
  subjects: number;
  pd: number;
  hc: number;
  slices: number;
}

export interface AdminDatasetEval {
  n: number;
  pd: number;
  hc: number;
  auc: number | null;
  sens: number | null;
  spec: number | null;
}

export interface AdminDataset {
  code: string;
  name: string;
  language: string;
  description: string | null;
  subjects: number;
  pd: number;
  hc: number;
  slices: number;
  splits: Record<'train' | 'val' | 'test', AdminDatasetSplit>;
  test: AdminDatasetEval | null;
}

export interface AdminDatasets {
  modelTag: string | null;
  totals: { datasets: number; subjects: number; pd: number; hc: number; slices: number; scored: number };
  datasets: AdminDataset[];
}

export interface AdminSubject {
  dataset: string;
  code: string;
  label: number;
  split: 'train' | 'val' | 'test';
  slices: number;
  tasks: string | null;
  z: number | null;
  percent: number | null;
  predicted: number | null;
  correct: boolean | null;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    });
  } catch {
    throw new ApiError(0, 'network_error', '无法连接服务器，请检查网络');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON body
  }
  if (!res.ok) {
    const body = (data || {}) as { error?: string; message?: string };
    throw new ApiError(res.status, body.error || 'request_failed', body.message || `请求失败（${res.status}）`);
  }
  return data as T;
}

export const api = {
  me: () => request<{ user: UserInfo | null }>('/auth/me').then((r) => r.user),
  register: (username: string, password: string) =>
    request<{ user: UserInfo }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }).then((r) => r.user),
  login: (username: string, password: string) =>
    request<{ user: UserInfo }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }).then((r) => r.user),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  saveRecord: (payload: RecordPayload) =>
    request<{ record: RecordItem }>('/records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => r.record),
  listRecords: () => request<{ records: RecordItem[] }>('/records').then((r) => r.records),
  deleteRecord: (id: number) => request<{ ok: boolean }>(`/records/${id}`, { method: 'DELETE' }),
  adminOverview: () => request<AdminOverview>('/admin/overview'),
  adminUsers: () => request<{ users: AdminUser[] }>('/admin/users').then((r) => r.users),
  adminSetUserStatus: (id: number, status: 0 | 1) =>
    request<{ ok: boolean }>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminLogs: () => request<{ logs: AdminLog[] }>('/admin/logs').then((r) => r.logs),
  adminDatasets: () => request<AdminDatasets>('/admin/datasets'),
  adminSubjects: () => request<{ modelTag: string | null; subjects: AdminSubject[] }>('/admin/subjects').then((r) => r.subjects),
};
