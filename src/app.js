import { login, listRecords, migrateRecord, listFailedJobs, retryJob, retryAllJobs, listDuplicates, resolveDuplicate } from './api.js';

export function createApp(root) {
  let state = { employees: [], contacts: [], running: false };

  function getToken() {
    return localStorage.getItem('auth_token');
  }

  function setToken(token, username) {
    if (token) {
      localStorage.setItem('auth_token', token);
      localStorage.setItem('auth_username', username);
    } else {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('auth_username');
    }
  }

  // ---- Login screen ----
  function renderLogin() {
    root.innerHTML = `
      <div class="login-container">
        <div class="login-card">
          <h1>Attachment Migrator</h1>
          <p class="login-sub">Enter your credentials</p>
          <form id="loginForm">
            <label>Username</label>
            <input type="text" id="loginUser" placeholder="admin" required autofocus>
            <label>Password</label>
            <input type="password" id="loginPass" placeholder="••••••" required>
            <button type="submit" id="loginBtn">Sign In</button>
            <p class="login-error" id="loginError"></p>
          </form>
        </div>
      </div>
    `;

    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('loginBtn');
      const errEl = document.getElementById('loginError');
      btn.disabled = true;
      btn.textContent = 'Signing in...';
      errEl.textContent = '';

      try {
        const result = await login(
          document.getElementById('loginUser').value,
          document.getElementById('loginPass').value
        );
        setToken(result.token, result.username);
        renderMain();
      } catch (err) {
        errEl.textContent = 'Invalid credentials';
        btn.disabled = false;
        btn.textContent = 'Sign In';
      }
    });
  }

  // ---- Main app ----
  async function renderMain() {
    const username = localStorage.getItem('auth_username') || '';
    root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
        <h1 style="margin:0">Attachment Migrator</h1>
        <button class="btn-logout" id="logoutBtn">Sign out ${username}</button>
      </div>
      <div class="tabs">
        <div class="tab active" data-tab="employees">Employees</div>
        <div class="tab" data-tab="contacts">Contacts</div>
        <div class="tab dlq-tab" data-tab="failed">Failed Jobs</div>
        <div class="tab dup-tab" data-tab="duplicates">Duplicates</div>
      </div>
      <div class="panel active" id="panel-employees"></div>
      <div class="panel" id="panel-contacts"></div>
      <div class="panel" id="panel-failed"></div>
      <div class="panel" id="panel-duplicates"></div>
      <div id="progressBar" style="display:none"></div>
      <div class="log" id="log">Ready.</div>
    `;

    document.getElementById('logoutBtn').addEventListener('click', () => {
      setToken(null, null);
      renderLogin();
    });

    const logEl = document.getElementById('log');

    function log(msg, type = 'info') {
      const time = new Date().toLocaleTimeString();
      logEl.innerHTML += `\n<span class="${type}">[${time}]</span> ${msg}`;
      logEl.scrollTop = logEl.scrollHeight;
    }

    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById('panel-' + tab.dataset.tab).classList.add('active');
      });
    });

    function renderPanel(containerId, model) {
      const records = model === 'hr.employee' ? state.employees : state.contacts;
      const container = document.getElementById(containerId);

      container.innerHTML = `
        <div class="toolbar">
          <input type="checkbox" class="select-all">
          <button class="btn-primary migrate-selected" disabled>Migrate Selected</button>
        </div>
        <table>
          <thead><tr><th style="width:30px"></th><th>Name</th><th>Attachments</th><th></th></tr></thead>
          <tbody>
            ${records.length === 0
              ? '<tr><td colspan="4" class="empty">No records found</td></tr>'
              : records.map(r => `
                <tr data-id="${r.id}">
                  <td><input type="checkbox" class="row-check" data-id="${r.id}"></td>
                  <td>${r.name || '(no name)'}</td>
                  <td><span class="badge badge-has">${r.attachment_count}</span></td>
                  <td><button class="btn-sm btn-migrate">Migrate</button></td>
                </tr>
              `).join('')}
          </tbody>
        </table>
      `;

      const tbody = container.querySelector('tbody');
      const selectAll = container.querySelector('.select-all');
      const batchBtn = container.querySelector('.migrate-selected');

      function updateBatchBtn() {
        const checked = [...tbody.querySelectorAll('.row-check:checked')];
        batchBtn.disabled = checked.length === 0;
      }

      selectAll.addEventListener('change', () => {
        tbody.querySelectorAll('.row-check').forEach(cb => cb.checked = selectAll.checked);
        updateBatchBtn();
      });

      tbody.querySelectorAll('.row-check').forEach(cb => {
        cb.addEventListener('change', updateBatchBtn);
      });

      tbody.querySelectorAll('.btn-migrate').forEach((btn, i) => {
        btn.addEventListener('click', () => migrateOne(model, records[i]));
      });

      batchBtn.addEventListener('click', () => {
        const checkedIds = new Set([...tbody.querySelectorAll('.row-check:checked')].map(cb => +cb.dataset.id));
        const selected = records.filter(r => checkedIds.has(r.id));
        migrateBatch(model, selected);
      });
    }

    // ---- DLQ panel ----
    async function renderDlqPanel() {
      const container = document.getElementById('panel-failed');
      try {
        const jobs = await listFailedJobs();
        if (jobs.length === 0) {
          container.innerHTML = '<div class="empty">No failed jobs</div>';
          return;
        }
        container.innerHTML = `
          <div class="toolbar">
            <button class="btn-danger" id="retryAllBtn">Retry All (${jobs.length})</button>
            <button class="btn-primary" id="refreshDlqBtn">Refresh</button>
          </div>
          <table>
            <thead><tr><th>Job ID</th><th>Type</th><th>Record</th><th>File</th><th>Error</th><th></th></tr></thead>
            <tbody>
              ${jobs.map(j => `
                <tr data-jobid="${j.id}">
                  <td>${j.id}</td>
                  <td>${j.resModel === 'hr.employee' ? 'Employee' : 'Contact'}</td>
                  <td>${j.recordName || '-'}</td>
                  <td>${j.fileName || '-'}</td>
                  <td class="error-cell">${j.failedReason || 'Unknown'}</td>
                  <td><button class="btn-sm btn-retry" data-jobid="${j.id}">Retry</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `;

        container.querySelectorAll('.btn-retry').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.dataset.jobid;
            log(`Retrying job ${id}...`, 'warn');
            try {
              await retryJob(id);
              log(`Job ${id} retry queued`, 'success');
              renderDlqPanel();
            } catch (err) {
              log(`Retry failed for job ${id}: ${err.message}`, 'error');
            }
          });
        });

        document.getElementById('retryAllBtn').addEventListener('click', async () => {
          log(`Retrying all ${jobs.length} failed jobs...`, 'warn');
          try {
            const result = await retryAllJobs();
            log(result.message, 'success');
            renderDlqPanel();
          } catch (err) {
            log(`Retry all failed: ${err.message}`, 'error');
          }
        });

        document.getElementById('refreshDlqBtn').addEventListener('click', renderDlqPanel);
      } catch (err) {
        container.innerHTML = `<div class="empty">Error loading failed jobs: ${err.message}</div>`;
      }
    }

    // ---- Duplicates panel ----
    async function renderDuplicatesPanel() {
      const container = document.getElementById('panel-duplicates');
      try {
        const items = await listDuplicates();
        if (items.length === 0) {
          container.innerHTML = '<div class="empty">No pending duplicates</div>';
          return;
        }
        container.innerHTML = `
          <div class="toolbar">
            <span style="font-size:13px;color:#666">${items.length} record(s) need resolution</span>
            <button class="btn-primary" id="refreshDupBtn">Refresh</button>
          </div>
          ${items.map(item => `
            <div class="dup-card" data-jobid="${item.jobId}">
              <div class="dup-header">
                <strong>${item.fileName}</strong> — ${item.recordName}
                <span class="dup-model">${item.resModel === 'hr.employee' ? 'Employee' : 'Contact'}</span>
              </div>
              <div class="dup-picker">
                <span class="dup-label">Link to destination record:</span>
                <select class="dup-select" data-jobid="${item.jobId}">
                  ${item.duplicates.map(d => `<option value="${d.id}">${d.name} (ID ${d.id})</option>`).join('')}
                </select>
                <button class="btn-sm btn-confirm-dup" data-jobid="${item.jobId}">Confirm</button>
              </div>
            </div>
          `).join('')}
        `;

        container.querySelectorAll('.btn-confirm-dup').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.dataset.jobid;
            const select = container.querySelector(`.dup-select[data-jobid="${id}"]`);
            const chosenDestId = parseInt(select.value, 10);
            btn.disabled = true;
            btn.textContent = 'Resolving...';
            log(`Resolving duplicate for job ${id} → destination ID ${chosenDestId}`, 'warn');
            try {
              const result = await resolveDuplicate(id, chosenDestId);
              log(result.message, 'success');
              await renderDuplicatesPanel();
            } catch (err) {
              log(`Resolve failed: ${err.message}`, 'error');
              btn.disabled = false;
              btn.textContent = 'Confirm';
            }
          });
        });

        document.getElementById('refreshDupBtn').addEventListener('click', renderDuplicatesPanel);
      } catch (err) {
        container.innerHTML = `<div class="empty">Error: ${err.message}</div>`;
      }
    }

    function showProgressBar(name, total) {
      const el = document.getElementById('progressBar');
      el.style.display = 'block';
      el.innerHTML = `
        <div class="progress-label">Migrating <strong>${name}</strong></div>
        <div class="progress-track">
          <div class="progress-fill" id="progressFill" style="width:0%"></div>
        </div>
        <div class="progress-stats" id="progressStats">0 / ${total} (0 failed, 0 duplicates)</div>
      `;
    }

    function updateProgressBar(completed, failed, duplicates, total) {
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      const fill = document.getElementById('progressFill');
      const stats = document.getElementById('progressStats');
      if (fill) fill.style.width = Math.min(pct, 100) + '%';
      if (stats) stats.textContent = `${completed} / ${total} (${failed} failed, ${duplicates} duplicates)`;
    }

    function hideProgressBar() {
      const el = document.getElementById('progressBar');
      if (el) el.style.display = 'none';
    }

    async function trackProgress(sessionId) {
      return new Promise((resolve) => {
        const es = new EventSource(`/api/progress/sse/${sessionId}`);

        es.onmessage = (event) => {
          const s = JSON.parse(event.data);
          updateProgressBar(s.completed, s.failed, s.duplicates, s.total);
          if (s.done) {
            es.close();
            resolve({ uploaded: s.completed, failed: s.failed });
          }
        };

        es.onerror = () => {
          es.close();
          resolve({ uploaded: 0, failed: 0 });
        };
      });
    }

    // ---- Duplicates panel ----
    async function renderDuplicatesPanel() {
      const container = document.getElementById('panel-duplicates');
      try {
        const items = await listDuplicates();
        if (items.length === 0) {
          container.innerHTML = '<div class="empty">No pending duplicates</div>';
          return;
        }
        container.innerHTML = `
          <div class="toolbar">
            <span style="font-size:13px;color:#666">${items.length} record(s) need resolution</span>
            <button class="btn-primary" id="refreshDupBtn">Refresh</button>
          </div>
          ${items.map(item => `
            <div class="dup-card" data-jobid="${item.jobId}">
              <div class="dup-header">
                <strong>${item.fileName}</strong> — ${item.recordName}
                <span class="dup-model">${item.resModel === 'hr.employee' ? 'Employee' : 'Contact'}</span>
              </div>
              <div class="dup-picker">
                <span class="dup-label">Link to destination record:</span>
                <select class="dup-select" data-jobid="${item.jobId}">
                  ${item.duplicates.map(d => `<option value="${d.id}">${d.name} (ID ${d.id})</option>`).join('')}
                </select>
                <button class="btn-sm btn-confirm-dup" data-jobid="${item.jobId}">Confirm</button>
              </div>
            </div>
          `).join('')}
        `;

        container.querySelectorAll('.btn-confirm-dup').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.dataset.jobid;
            const select = container.querySelector(`.dup-select[data-jobid="${id}"]`);
            const chosenDestId = parseInt(select.value, 10);
            btn.disabled = true;
            btn.textContent = 'Resolving...';
            log(`Resolving duplicate for job ${id} → destination ID ${chosenDestId}`, 'warn');
            try {
              const result = await resolveDuplicate(id, chosenDestId);
              log(result.message, 'success');
              await renderDuplicatesPanel();
            } catch (err) {
              log(`Resolve failed: ${err.message}`, 'error');
              btn.disabled = false;
              btn.textContent = 'Confirm';
            }
          });
        });

        document.getElementById('refreshDupBtn').addEventListener('click', renderDuplicatesPanel);
      } catch (err) {
        container.innerHTML = `<div class="empty">Error: ${err.message}</div>`;
      }
    }

    async function migrateOne(model, record) {
      if (state.running) return;
      state.running = true;
      const type = model === 'hr.employee' ? 'employee' : 'contact';
      log(`Starting migration of ${type} ${record.name} (ID ${record.id})...`, 'info');
      try {
        const { sessionId, total } = await migrateRecord(model, record.id);
        showProgressBar(record.name, total);
        const result = await trackProgress(sessionId, record.name);
        hideProgressBar();
        log(`Done: ${record.name} — ${result.uploaded} uploaded, ${result.failed} failed`, 'success');
      } catch (err) {
        hideProgressBar();
        log(`Failed: ${record.name} — ${err.message}`, 'error');
      } finally {
        state.running = false;
      }
    }

    async function migrateBatch(model, records) {
      if (state.running) return;
      state.running = true;
      const type = model === 'hr.employee' ? 'employees' : 'contacts';
      log(`Batch migrating ${records.length} ${type}...`, 'info');
      for (const rec of records) {
        const typeLabel = model === 'hr.employee' ? 'employee' : 'contact';
        log(`Starting migration of ${typeLabel} ${rec.name} (ID ${rec.id})...`, 'info');
        try {
          const { sessionId, total } = await migrateRecord(model, rec.id);
          showProgressBar(rec.name, total);
          const result = await trackProgress(sessionId, rec.name);
          hideProgressBar();
          log(`Done: ${rec.name} — ${result.uploaded} uploaded, ${result.failed} failed`, 'success');
        } catch (err) {
          hideProgressBar();
          log(`Failed: ${rec.name} — ${err.message}`, 'error');
        }
      }
      log(`Batch complete for ${records.length} ${type}`, 'success');
      state.running = false;
    }

    async function loadDlq() {
      log('Loading failed jobs...', 'info');
      await renderDlqPanel();
      log('Failed jobs loaded', 'success');
    }

    async function loadDuplicates() {
      log('Loading pending duplicates...', 'info');
      await renderDuplicatesPanel();
      log('Pending duplicates loaded', 'success');
    }

    async function load() {
      log('Loading employees...', 'info');
      try {
        state.employees = await listRecords('hr.employee');
        renderPanel('panel-employees', 'hr.employee');
        log(`Loaded ${state.employees.length} employees with attachments`, 'success');
      } catch (err) {
        document.getElementById('panel-employees').innerHTML = `<div class="empty">Failed: ${err.message}</div>`;
        log(`Error loading employees: ${err.message}`, 'error');
      }

      log('Loading contacts...', 'info');
      try {
        state.contacts = await listRecords('res.partner');
        renderPanel('panel-contacts', 'res.partner');
        log(`Loaded ${state.contacts.length} contacts with attachments`, 'success');
      } catch (err) {
        document.getElementById('panel-contacts').innerHTML = `<div class="empty">Failed: ${err.message}</div>`;
        log(`Error loading contacts: ${err.message}`, 'error');
      }
    }

    await load();
    await loadDlq();
    await loadDuplicates();
  }

  // ---- Entry ----
  if (getToken()) {
    renderMain().catch(err => console.error(err));
  } else {
    renderLogin();
  }
}
