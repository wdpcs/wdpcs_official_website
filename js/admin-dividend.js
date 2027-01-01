/**
 * WAYANAD DISTRICT POLICE CO-OPERATIVE SOCIETY LTD. NO. W 208
 * Production Dividend Administration Client (Supabase Auth + Edge Functions)
 */
(function () {
  'use strict';

  var cfg = window.WDPCS_CMS_CONFIG || {};
  var fnBase = (cfg.apiBaseUrl || '').replace(/\/+$/, '');
  var sbUrl = (cfg.supabaseUrl || '').replace(/\/+$/, '');
  var sbKey = cfg.supabaseAnonKey || '';

  var loginSection = document.getElementById('adminLoginSection');
  var loginForm = document.getElementById('adminLoginForm');
  var workspace = document.getElementById('adminWorkspace');
  var authBar = document.getElementById('adminAuthBar');
  var userLabel = document.getElementById('adminUserLabel');
  var logoutBtn = document.getElementById('adminLogoutBtn');
  var toastEl = document.getElementById('adminToast');

  var accessToken = '';
  var selectedDeclId = null;
  var stagedImportId = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatINR(val) {
    var n = Number(val);
    return Number.isFinite(n)
      ? '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '₹0.00';
  }

  function showToast(msg, type) {
    toastEl.textContent = msg;
    toastEl.className = 'dividend-alert ' + (type === 'error' ? 'error' : 'info');
    toastEl.style.display = 'block';
  }

  function isConfigured() {
    return Boolean(fnBase && sbUrl && sbKey && fnBase.indexOf('YOUR_PROJECT_REF') === -1 && sbKey.indexOf('YOUR_SUPABASE') === -1);
  }

  async function fnFetch(path, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    headers['apikey'] = sbKey;
    headers['Authorization'] = 'Bearer ' + accessToken;
    if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
      if (typeof opts.body !== 'string') opts.body = JSON.stringify(opts.body);
    }
    var resp = await fetch(fnBase + path, Object.assign({}, opts, { headers: headers }));
    if (resp.status === 401) {
      logout();
      throw new Error('Session expired. Please sign in again.');
    }
    var data = await resp.json().catch(function () { return null; });
    if (!resp.ok || (data && data.ok === false)) {
      var err = new Error((data && data.error) || ('Request failed (' + resp.status + ')'));
      err.data = data;
      err.status = resp.status;
      throw err;
    }
    return data;
  }

  function logout() {
    accessToken = '';
    authBar.style.display = 'none';
    workspace.style.display = 'none';
    workspace.innerHTML = '';
    loginSection.style.display = 'block';
  }

  async function loadWorkspace() {
    var data = await fnFetch('/dividend-admin?action=overview');
    var declarations = data.declarations || [];
    var imports = data.imports || [];
    var audits = data.auditLogs || [];
    var admin = data.admin || {};

    userLabel.textContent = (admin.fullName || admin.email || 'Admin') + ' (' + (admin.role || '') + ')';
    authBar.style.display = 'flex';
    loginSection.style.display = 'none';
    workspace.style.display = 'block';

    if (!selectedDeclId || !declarations.some(function (d) { return d.id === selectedDeclId; })) {
      selectedDeclId = declarations[0] ? declarations[0].id : null;
    }
    var activeDecl = declarations.find(function (d) { return d.id === selectedDeclId; }) || null;
    var activeImp = activeDecl && activeDecl.active_import_id
      ? imports.find(function (i) { return i.id === activeDecl.active_import_id; })
      : null;

    var canEdit = admin.role === 'super_admin' || admin.role === 'financial_admin';

    workspace.innerHTML =
      '<div class="dividend-form-card" style="margin-bottom:20px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">' +
          '<div><h2 style="margin:0;">Dividend Management</h2><p style="margin:4px 0 0; color:#475569; font-size:0.875rem;">Supabase Production Backend</p></div>' +
          (canEdit ? '<button type="button" id="sbNewFyBtn" class="btn btn-primary btn-sm">+ New Financial Year</button>' : '') +
        '</div>' +
        (activeDecl ? (
          '<div class="dividend-result-grid" style="margin-top:16px;">' +
            '<div><div class="dividend-result-field-label">Financial Year</div><div class="dividend-result-field-value">' + esc(activeDecl.financial_year) + '</div></div>' +
            '<div><div class="dividend-result-field-label">Total Records</div><div class="dividend-result-field-value">' + (activeImp ? activeImp.total_records : 0) + '</div></div>' +
            '<div><div class="dividend-result-field-label">Total Declared Dividend</div><div class="dividend-result-field-value">' + formatINR(activeImp ? activeImp.total_dividend_amount : 0) + '</div></div>' +
            '<div><div class="dividend-result-field-label">Publication Status</div><div class="dividend-result-field-value">' + esc(activeDecl.publication_status) + '</div></div>' +
          '</div>' +
          '<div style="margin-top:12px;"><label style="font-weight:600;">Select Financial Year: </label>' +
            '<select id="sbDeclSelect" class="dividend-input" style="min-height:38px; padding:4px 10px;">' +
              declarations.map(function (d) { return '<option value="' + d.id + '"' + (d.id === activeDecl.id ? ' selected' : '') + '>' + esc(d.financial_year) + ' (' + esc(d.publication_status) + ')</option>'; }).join('') +
            '</select>' +
          '</div>'
        ) : '') +
      '</div>' +
      (canEdit && activeDecl ? (
        '<div class="dividend-form-card" style="margin-bottom:20px;">' +
          '<h3 style="margin-top:0;">Upload &amp; Stage Dividend Excel (.xlsx) &mdash; ' + esc(activeDecl.financial_year) + '</h3>' +
          '<form id="sbUploadForm" style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">' +
            '<div class="dividend-form-group" style="flex:1; min-width:240px;">' +
              '<label for="sbExcelFile">Select .xlsx File</label>' +
              '<input type="file" id="sbExcelFile" accept=".xlsx" class="dividend-input" required>' +
            '</div>' +
            '<button type="submit" class="btn btn-primary">Upload &amp; Validate</button>' +
          '</form>' +
          '<div id="sbStageMount" style="margin-top:16px;"></div>' +
        '</div>'
      ) : '') +
      '<div class="dividend-form-card" style="margin-bottom:20px;">' +
        '<h3 style="margin-top:0;">Import History &amp; Rollback</h3>' +
        '<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:0.875rem;">' +
          '<thead><tr style="text-align:left; border-bottom:1px solid #cbd5e1;"><th>ID</th><th>File</th><th>Valid / Total</th><th>Total Dividend</th><th>Status</th><th>Action</th></tr></thead>' +
          '<tbody>' +
            (imports.length === 0 ? '<tr><td colspan="6" style="padding:10px 0;">No imports yet.</td></tr>' : imports.map(function (imp) {
              return '<tr style="border-bottom:1px solid #e2e8f0;">' +
                '<td style="padding:8px 4px;">#' + imp.id + '</td>' +
                '<td>' + esc(imp.file_name) + '</td>' +
                '<td>' + imp.valid_records + ' / ' + imp.total_records + '</td>' +
                '<td>' + formatINR(imp.total_dividend_amount) + '</td>' +
                '<td>' + esc(imp.import_status) + '</td>' +
                '<td>' +
                  (canEdit && imp.import_status === 'Archived' ? '<button type="button" class="btn btn-secondary btn-sm sb-restore-btn" data-id="' + imp.id + '">Restore</button>' : '') +
                '</td></tr>';
            }).join('')) +
          '</tbody></table></div>' +
      '</div>' +
      '<div class="dividend-form-card">' +
        '<h3 style="margin-top:0;">Recent Dividend Audit Logs</h3>' +
        '<div style="overflow-x:auto;"><table style="width:100%; border-collapse:collapse; font-size:0.8rem;">' +
          '<thead><tr style="text-align:left; border-bottom:1px solid #cbd5e1;"><th>Time</th><th>Admin</th><th>Action</th><th>Details</th></tr></thead>' +
          '<tbody>' +
            audits.slice(0, 15).map(function (a) {
              return '<tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:6px 4px;">' + esc((a.action_timestamp || '').slice(0, 19).replace('T', ' ')) + '</td><td>' + esc(a.administrator_name) + '</td><td><code>' + esc(a.action) + '</code></td><td>' + esc(JSON.stringify(a.action_details || {})) + '</td></tr>';
            }).join('') +
          '</tbody></table></div>' +
      '</div>';

    var declSel = document.getElementById('sbDeclSelect');
    if (declSel) {
      declSel.addEventListener('change', function () {
        selectedDeclId = Number(declSel.value);
        stagedImportId = null;
        loadWorkspace();
      });
    }

    var newFyBtn = document.getElementById('sbNewFyBtn');
    if (newFyBtn) {
      newFyBtn.addEventListener('click', async function () {
        var fy = window.prompt('Enter new Financial Year (e.g. 2026–2027):');
        if (!fy) return;
        try {
          var res = await fnFetch('/dividend-admin?action=create_declaration', {
            method: 'POST',
            body: { financialYear: fy.trim() }
          });
          selectedDeclId = res.id;
          showToast('Financial year created.');
          loadWorkspace();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    var uploadForm = document.getElementById('sbUploadForm');
    if (uploadForm && activeDecl) {
      uploadForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var fileInp = document.getElementById('sbExcelFile');
        if (!fileInp.files || !fileInp.files[0]) return;
        var fd = new FormData();
        fd.append('file', fileInp.files[0]);
        fd.append('declarationId', String(activeDecl.id));
        try {
          var res = await fnFetch('/dividend-import', { method: 'POST', body: fd });
          stagedImportId = res.importId;
          renderStagePreview(res);
          showToast(res.canPublish ? 'Excel validated and staged for preview.' : 'Validation errors found.', res.canPublish ? 'info' : 'error');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    workspace.querySelectorAll('.sb-restore-btn').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = Number(btn.getAttribute('data-id'));
        if (!window.confirm('Restore archived dataset #' + id + '?')) return;
        try {
          await fnFetch('/dividend-rollback', { method: 'POST', body: { importId: id } });
          showToast('Dataset #' + id + ' restored.');
          loadWorkspace();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderStagePreview(res) {
    var mount = document.getElementById('sbStageMount');
    if (!mount) return;
    var s = res.summary || {};
    var errs = res.errors || [];
    mount.innerHTML =
      '<div style="border:1px solid #cbd5e1; border-radius:8px; padding:14px; background:#f8fafc;">' +
        '<div><strong>Import #' + res.importId + '</strong> &mdash; ' + esc(res.fileName) + '</div>' +
        '<div style="margin:8px 0; font-size:0.875rem;">Total: ' + s.totalRecords + ' | Valid: ' + s.validRecords + ' | Invalid: ' + s.invalidRecords + ' | Duplicates: ' + s.duplicateRecords + ' | Total Dividend: ' + formatINR(s.totalDividendAmount) + '</div>' +
        (errs.length ? '<div class="dividend-alert error">Blocking errors (' + errs.length + '): ' + esc(errs.slice(0, 5).map(function (e) { return 'Row ' + e.rowNumber + ': ' + e.message; }).join('; ')) + '</div>' : '') +
        (res.canPublish ? '<button type="button" id="sbPublishBtn" class="btn btn-primary" style="margin-top:10px;">Confirm &amp; Publish Dataset</button>' : '') +
      '</div>';

    var pubBtn = document.getElementById('sbPublishBtn');
    if (pubBtn) {
      pubBtn.addEventListener('click', async function () {
        if (res.hasExistingPublished && !window.confirm('Replace the currently published dataset for ' + res.financialYear + '?')) return;
        try {
          await fnFetch('/dividend-publish', {
            method: 'POST',
            body: { importId: res.importId, confirmReplace: true }
          });
          stagedImportId = null;
          showToast('Dataset published atomically!');
          loadWorkspace();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  }

  loginForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!isConfigured()) {
      showToast('Supabase configuration is not set yet. Update js/cms-config.js with your Supabase Project URL and Publishable Key.', 'error');
      return;
    }
    var email = document.getElementById('adminEmail').value.trim();
    var password = document.getElementById('adminPassword').value;
    try {
      var resp = await fetch(sbUrl + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': sbKey },
        body: JSON.stringify({ email: email, password: password })
      });
      var data = await resp.json();
      if (!resp.ok || !data.access_token) {
        throw new Error(data.error_description || data.msg || 'Invalid administrator credentials.');
      }
      accessToken = data.access_token;
      await loadWorkspace();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  logoutBtn.addEventListener('click', logout);
})();
