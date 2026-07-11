const BASE = '/api';

function authHeaders() {
  const token = localStorage.getItem('auth_token');
  return token ? { Authorization: `Basic ${token}` } : {};
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...authHeaders(), 'Content-Type': 'application/json', ...options.headers },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

export async function login(username, password) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error('Invalid credentials');
  return res.json();
}

export async function listRecords(model) {
  const endpoint = model === 'hr.employee' ? 'employees' : 'contacts';
  return request(`${BASE}/list/${endpoint}`);
}

export async function migrateRecord(model, id) {
  const endpoint = model === 'hr.employee' ? 'employees' : 'contacts';
  return request(`${BASE}/migrate/${endpoint}/${id}`, { method: 'POST' });
}

export async function listFailedJobs() {
  return request(`${BASE}/dlq/failed`);
}

export async function retryJob(jobId) {
  return request(`${BASE}/dlq/retry/${jobId}`, { method: 'POST' });
}

export async function retryAllJobs() {
  return request(`${BASE}/dlq/retry-all`, { method: 'POST' });
}

export async function listDuplicates() {
  return request(`${BASE}/dlq/duplicates`);
}

export async function getProgress(sessionId) {
  return request(`${BASE}/progress/${sessionId}`);
}

export async function resolveDuplicate(jobId, chosenDestId) {
  return request(`${BASE}/dlq/resolve-duplicate`, {
    method: 'POST',
    body: JSON.stringify({ jobId, chosenDestId }),
  });
}
