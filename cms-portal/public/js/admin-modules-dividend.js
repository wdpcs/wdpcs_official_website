'use strict';

window.AdminModulesDividend = (() => {
  const { esc, statusBadge } = window.AdminUtils;

  function formatINR(amountStr) {
    const n = Number(amountStr);
    if (!Number.isFinite(n)) return '₹0.00';
    return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  let selectedDeclId = null;
  let stagedImportState = null;

  async function render(moduleKey, mount) {
    const { apiFetch, showToast, hasPerm, openModal, closeModal } = window.AdminApp;
    const canManage = hasPerm('dividend:manage') || hasPerm('dividend:publish');
    const canPublish = hasPerm('dividend:publish');

    const overview = await apiFetch('/api/admin/dividend/overview');
    const declarations = overview.declarations || [];
    const imports = overview.imports || [];
    const auditLogs = overview.auditLogs || [];

    if (!selectedDeclId || !declarations.some(d => d.id === selectedDeclId)) {
      selectedDeclId = declarations[0] ? declarations[0].id : null;
    }
    const activeDecl = declarations.find(d => d.id === selectedDeclId) || null;

    mount.innerHTML = `
      <div class="section-header-row" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:16px;">
        <div>
          <h1 style="margin:0 0 4px;">Dividend Management</h1>
          <p class="muted" style="margin:0;">Upload member dividend Excel (.xlsx) datasets, stage &amp; validate records, publish atomically, and manage financial years.</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <a href="/api/admin/dividend/template" class="btn btn-secondary" download>Download Excel Template (.xlsx)</a>
          ${canManage ? '<button type="button" id="divNewYearBtn" class="btn btn-primary">+ New Financial Year</button>' : ''}
        </div>
      </div>

      ${activeDecl ? `
      <div class="stats-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:12px; margin-bottom:20px;">
        <div class="panel" style="padding:14px;">
          <div class="muted" style="font-size:12px;">Active Financial Year</div>
          <div style="font-size:20px; font-weight:700; margin-top:4px;">${esc(activeDecl.financial_year)}</div>
        </div>
        <div class="panel" style="padding:14px;">
          <div class="muted" style="font-size:12px;">Total Member Records</div>
          <div style="font-size:20px; font-weight:700; margin-top:4px;">${activeDecl.active_total_records || 0}</div>
        </div>
        <div class="panel" style="padding:14px;">
          <div class="muted" style="font-size:12px;">Total Declared Dividend</div>
          <div style="font-size:20px; font-weight:700; margin-top:4px; color:#155434;">${formatINR(activeDecl.active_total_dividend_amount || 0)}</div>
        </div>
        <div class="panel" style="padding:14px;">
          <div class="muted" style="font-size:12px;">Last Successful Upload</div>
          <div style="font-size:13px; font-weight:600; margin-top:6px;">${activeDecl.active_published_at ? esc(activeDecl.active_published_at.slice(0, 16).replace('T', ' ')) : 'No dataset published'}</div>
        </div>
        <div class="panel" style="padding:14px;">
          <div class="muted" style="font-size:12px;">Publication Status</div>
          <div style="margin-top:6px;">${statusBadge(activeDecl.publication_status)}</div>
        </div>
      </div>

      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <h2 class="panel-title">Financial Year &amp; Declaration Settings</h2>
          <div style="display:flex; align-items:center; gap:8px;">
            <label for="divDeclSelect" style="font-size:13px; font-weight:600;">Select Year:</label>
            <select id="divDeclSelect" class="form-control" style="width:auto;">
              ${declarations.map(d => `<option value="${d.id}" ${d.id === activeDecl.id ? 'selected' : ''}>${esc(d.financial_year)} (${esc(d.publication_status)})</option>`).join('')}
            </select>
          </div>
        </div>

        <form id="divDeclForm" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-top:12px;">
          <div class="form-group">
            <label>Announcement Heading</label>
            <input type="text" id="divTitle" class="form-control" value="${esc(activeDecl.announcement_title)}" ${canManage ? '' : 'disabled'}>
          </div>
          <div class="form-group">
            <label>Declaration Date</label>
            <input type="date" id="divDeclDate" class="form-control" value="${esc(activeDecl.declaration_date)}" ${canManage ? '' : 'disabled'}>
          </div>
          <div class="form-group">
            <label>Distribution Commencement Date</label>
            <input type="date" id="divDistDate" class="form-control" value="${esc(activeDecl.distribution_start_date)}" ${canManage ? '' : 'disabled'}>
          </div>
          <div class="form-group">
            <label>Dividend Percentage (Optional)</label>
            <input type="text" id="divPct" class="form-control" placeholder="Leave blank if not announced" value="${esc(activeDecl.dividend_percentage || '')}" ${canManage ? '' : 'disabled'}>
          </div>
          <div class="form-group" style="grid-column:1 / -1;">
            <label>Announcement Description</label>
            <textarea id="divDesc" class="form-control" rows="2" ${canManage ? '' : 'disabled'}>${esc(activeDecl.announcement_description)}</textarea>
          </div>
          <div class="form-group">
            <label>Publication Status</label>
            <select id="divPubStatus" class="form-control" ${canPublish ? '' : 'disabled'}>
              <option value="Draft" ${activeDecl.publication_status === 'Draft' ? 'selected' : ''}>Draft</option>
              <option value="Published" ${activeDecl.publication_status === 'Published' ? 'selected' : ''}>Published</option>
              <option value="Archived" ${activeDecl.publication_status === 'Archived' ? 'selected' : ''}>Archived</option>
            </select>
          </div>
          <div class="form-group" style="display:flex; flex-direction:column; justify-content:center; gap:8px;">
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
              <input type="checkbox" id="divHomepageToggle" ${activeDecl.homepage_card_enabled ? 'checked' : ''} ${canManage ? '' : 'disabled'}>
              <span>Enable Homepage Announcement Card</span>
            </label>
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
              <input type="checkbox" id="divEnquiryToggle" ${activeDecl.public_enquiry_enabled ? 'checked' : ''} ${canManage ? '' : 'disabled'}>
              <span>Enable Public Dividend Enquiry</span>
            </label>
          </div>
          ${canManage ? `
          <div style="grid-column:1 / -1; display:flex; justify-content:flex-end;">
            <button type="submit" class="btn btn-primary">Save Declaration Settings</button>
          </div>` : ''}
        </form>
      </div>

      ${canManage ? `
      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-header">
          <h2 class="panel-title">Upload &amp; Stage Dividend Excel (.xlsx) &mdash; ${esc(activeDecl.financial_year)}</h2>
        </div>
        <p class="muted" style="font-size:13px; margin-bottom:12px;">
          Workflow: <strong>Upload &rarr; Validate &rarr; Preview &rarr; Confirm &rarr; Publish</strong>.
          Data is never published automatically upon upload. Formulas in mandatory cells are rejected.
        </p>
        <form id="divUploadForm" style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end;">
            <div class="form-group" style="flex:1; min-width:260px;">
              <label for="divExcelFile">Select Microsoft Excel (.xlsx) File</label>
              <input type="file" id="divExcelFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="form-control" required>
            </div>
            <button type="submit" class="btn btn-primary" id="divUploadBtn">Upload &amp; Validate</button>
          </div>
          <details style="font-size:13px;">
            <summary style="cursor:pointer; font-weight:600;">Optional: Custom Column Numbers (if Excel headings differ from standard template)</summary>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; margin-top:10px;">
              <div><label>Member Number Col #</label><input type="number" min="1" id="mapNumCol" class="form-control" placeholder="Auto"></div>
              <div><label>Member Name Col #</label><input type="number" min="1" id="mapNameCol" class="form-control" placeholder="Auto"></div>
              <div><label>Dividend Amount Col #</label><input type="number" min="1" id="mapAmtCol" class="form-control" placeholder="Auto"></div>
              <div><label>Financial Year Col #</label><input type="number" min="1" id="mapFyCol" class="form-control" placeholder="Auto"></div>
            </div>
          </details>
        </form>
        <div id="divStageMount" style="margin-top:16px;"></div>
      </div>` : ''}

      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <h2 class="panel-title">Published Member Records (${esc(activeDecl.financial_year)})</h2>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input type="search" id="divAdminSearchInput" class="form-control" style="width:220px;" placeholder="Search member no. or name...">
            <button type="button" id="divAdminSearchBtn" class="btn btn-secondary btn-sm">Search</button>
            ${activeDecl.active_import_id ? `<a href="/api/admin/dividend/export?declarationId=${activeDecl.id}" class="btn btn-secondary btn-sm">Export (.xlsx)</a>` : ''}
          </div>
        </div>
        <div id="divRecordsTableMount" style="margin-top:12px;"></div>
      </div>
      ` : '<div class="panel"><p>No dividend declarations found. Click "+ New Financial Year" to create one.</p></div>'}

      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-header"><h2 class="panel-title">Import History &amp; Rollback</h2></div>
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>ID</th><th>Year</th><th>File Name</th><th>Records</th><th>Invalid</th><th>Total Dividend</th><th>Status</th><th>Uploaded</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${imports.length === 0 ? '<tr><td colspan="9" class="muted">No imports yet.</td></tr>' : imports.map(imp => `
                <tr>
                  <td>#${imp.id}</td>
                  <td>${esc(imp.financial_year)}</td>
                  <td>${esc(imp.file_name)}</td>
                  <td>${imp.valid_records} / ${imp.total_records}</td>
                  <td>${imp.invalid_records > 0 ? `<span style="color:#dc2626;font-weight:700;">${imp.invalid_records}</span>` : '0'}</td>
                  <td>${formatINR(imp.total_dividend_amount)}</td>
                  <td>${statusBadge(imp.import_status)}</td>
                  <td>${esc((imp.uploaded_at || '').slice(0, 16).replace('T', ' '))}</td>
                  <td style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm div-preview-imp-btn" data-id="${imp.id}">Preview</button>
                    ${imp.invalid_records > 0 ? `<a href="/api/admin/dividend/imports/${imp.id}/error-report" class="btn btn-warning btn-sm">Errors CSV</a>` : ''}
                    ${canPublish && imp.import_status === 'Archived' ? `<button type="button" class="btn btn-primary btn-sm div-restore-imp-btn" data-id="${imp.id}">Restore</button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">Dividend Audit Trail</h2></div>
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead><tr><th>Timestamp</th><th>Administrator</th><th>Action</th><th>Year</th><th>Details</th></tr></thead>
            <tbody>
              ${auditLogs.length === 0 ? '<tr><td colspan="5" class="muted">No dividend audit events recorded.</td></tr>' : auditLogs.map(l => `
                <tr>
                  <td>${esc((l.action_timestamp || '').slice(0, 19).replace('T', ' '))}</td>
                  <td>${esc(l.administrator_name)}</td>
                  <td><code>${esc(l.action)}</code></td>
                  <td>${esc(l.financial_year || '-')}</td>
                  <td style="font-size:12px;">${esc(l.action_details)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    // Bind New Financial Year modal
    const newYearBtn = document.getElementById('divNewYearBtn');
    if (newYearBtn) {
      newYearBtn.addEventListener('click', () => {
        openModal({
          title: 'Create New Financial Year Declaration',
          bodyHtml: `
            <div class="form-group">
              <label>Financial Year (e.g. 2026–2027)</label>
              <input type="text" id="newFyInput" class="form-control" placeholder="2026–2027" required>
            </div>
            <div class="form-group">
              <label>Declaration Date</label>
              <input type="date" id="newDeclDate" class="form-control">
            </div>
            <div class="form-group">
              <label>Distribution Commencement Date</label>
              <input type="date" id="newDistDate" class="form-control">
            </div>
          `,
          footerButtons: [
            { label: 'Cancel', className: 'btn btn-secondary', onClick: closeModal },
            {
              label: 'Create Financial Year',
              className: 'btn btn-primary',
              onClick: async () => {
                const fy = document.getElementById('newFyInput').value.trim();
                if (!fy) return showToast('Financial Year is required.', 'error');
                try {
                  const res = await apiFetch('/api/admin/dividend/declarations', {
                    method: 'POST',
                    body: {
                      financialYear: fy,
                      declarationDate: document.getElementById('newDeclDate').value,
                      distributionStartDate: document.getElementById('newDistDate').value
                    }
                  });
                  selectedDeclId = res.id;
                  closeModal();
                  showToast(`Financial year ${fy} created.`);
                  render(moduleKey, mount);
                } catch (err) {
                  showToast(err.message, 'error');
                }
              }
            }
          ]
        });
      });
    }

    const declSelect = document.getElementById('divDeclSelect');
    if (declSelect) {
      declSelect.addEventListener('change', () => {
        selectedDeclId = Number(declSelect.value);
        stagedImportState = null;
        render(moduleKey, mount);
      });
    }

    const declForm = document.getElementById('divDeclForm');
    if (declForm && activeDecl) {
      declForm.addEventListener('submit', async e => {
        e.preventDefault();
        try {
          await apiFetch(`/api/admin/dividend/declarations/${activeDecl.id}`, {
            method: 'PUT',
            body: {
              announcementTitle: document.getElementById('divTitle').value.trim(),
              declarationDate: document.getElementById('divDeclDate').value,
              distributionStartDate: document.getElementById('divDistDate').value,
              dividendPercentage: document.getElementById('divPct').value.trim(),
              announcementDescription: document.getElementById('divDesc').value.trim(),
              publicationStatus: document.getElementById('divPubStatus').value,
              homepageCardEnabled: document.getElementById('divHomepageToggle').checked,
              publicEnquiryEnabled: document.getElementById('divEnquiryToggle').checked
            }
          });
          showToast('Declaration settings saved.');
          render(moduleKey, mount);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    async function loadStagedPreview(importId, page = 1) {
      const stageMount = document.getElementById('divStageMount');
      if (!stageMount) return;
      const data = await apiFetch(`/api/admin/dividend/imports/${importId}/preview?page=${page}&pageSize=15`);
      const imp = data.importInfo;
      const vs = data.validationSummary || {};
      const errors = vs.errors || [];
      const totalPages = Math.max(1, Math.ceil(data.totalRows / data.pageSize));
      const canPublishThis = canPublish && imp.import_status === 'Staged' && imp.invalid_records === 0 && imp.valid_records > 0;

      stageMount.innerHTML = `
        <div style="border:1px solid #cbd5e1; border-radius:8px; padding:16px; background:#f8fafc;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
            <h3 style="margin:0;">Import Preview &mdash; #${imp.id} (${esc(imp.file_name)})</h3>
            <div>${statusBadge(imp.import_status)}</div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:12px; font-size:13px;">
            <div><strong>Financial Year:</strong> ${esc(imp.financial_year)}</div>
            <div><strong>Total Records:</strong> ${imp.total_records}</div>
            <div><strong>Valid Records:</strong> <span style="color:#155434;font-weight:700;">${imp.valid_records}</span></div>
            <div><strong>Invalid Records:</strong> <span style="color:${imp.invalid_records > 0 ? '#dc2626' : '#155434'};font-weight:700;">${imp.invalid_records}</span></div>
            <div><strong>Duplicate Records:</strong> ${imp.duplicate_records}</div>
            <div><strong>Total Dividend:</strong> ${formatINR(imp.total_dividend_amount)}</div>
          </div>

          ${vs.ignoredColumns && vs.ignoredColumns.length ? `
            <div class="alert alert-warning" style="margin-bottom:12px;">
              Ignored unrelated columns: ${vs.ignoredColumns.map(c => `<strong>${esc(c)}</strong>`).join(', ')}
            </div>
          ` : ''}

          ${errors.length > 0 ? `
            <div class="alert alert-error" style="margin-bottom:12px;">
              <strong>Blocking Validation Errors (${errors.length}):</strong> Publishing is disabled until all errors are resolved.
              <a href="/api/admin/dividend/imports/${imp.id}/error-report" class="btn btn-secondary btn-sm" style="margin-left:10px;">Download Error Report (CSV)</a>
              <ul style="margin:8px 0 0 18px; max-height:180px; overflow:auto; font-size:12px;">
                ${errors.slice(0, 50).map(err => `<li>Row ${err.rowNumber} (${esc(err.field)}): ${esc(err.message)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}

          ${data.rows.length > 0 ? `
            <div style="overflow-x:auto; margin-bottom:12px;">
              <table class="data-table">
                <thead><tr><th>Member Number</th><th>Member Name</th><th>Declared Dividend</th></tr></thead>
                <tbody>
                  ${data.rows.map(r => `
                    <tr>
                      <td><code>${esc(r.member_number)}</code></td>
                      <td>${esc(r.member_name)}</td>
                      <td>${formatINR(r.dividend_amount)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
              <div style="font-size:13px;">Page ${data.page} of ${totalPages} (${data.totalRows} rows)</div>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-secondary btn-sm" id="divStagePrev" ${data.page <= 1 ? 'disabled' : ''}>Prev</button>
                <button type="button" class="btn btn-secondary btn-sm" id="divStageNext" ${data.page >= totalPages ? 'disabled' : ''}>Next</button>
              </div>
            </div>
          ` : ''}

          ${canPublishThis ? `
            <div style="margin-top:14px; padding-top:12px; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
              <label style="display:flex; align-items:center; gap:8px; font-size:13px;">
                ${imp.hasExistingPublished ? '<input type="checkbox" id="divConfirmReplaceChk"> <span><strong>Confirm replacing</strong> the currently published dataset for this financial year</span>' : '<span>Ready for atomic publication.</span>'}
              </label>
              <button type="button" id="divPublishBtn" class="btn btn-primary">Confirm &amp; Publish Dataset</button>
            </div>
          ` : ''}
        </div>
      `;

      const prevBtn = document.getElementById('divStagePrev');
      const nextBtn = document.getElementById('divStageNext');
      if (prevBtn) prevBtn.addEventListener('click', () => loadStagedPreview(importId, data.page - 1));
      if (nextBtn) nextBtn.addEventListener('click', () => loadStagedPreview(importId, data.page + 1));

      const pubBtn = document.getElementById('divPublishBtn');
      if (pubBtn) {
        pubBtn.addEventListener('click', async () => {
          const chk = document.getElementById('divConfirmReplaceChk');
          if (imp.hasExistingPublished && (!chk || !chk.checked)) {
            return showToast('Please check the confirmation box before replacing the existing published dataset.', 'error');
          }
          try {
            await apiFetch(`/api/admin/dividend/imports/${imp.id}/publish`, {
              method: 'POST',
              body: { confirmReplace: Boolean(!imp.hasExistingPublished || (chk && chk.checked)) }
            });
            stagedImportState = null;
            showToast(`Dataset #${imp.id} published atomically for ${imp.financial_year}.`);
            render(moduleKey, mount);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }
    }

    const uploadForm = document.getElementById('divUploadForm');
    if (uploadForm && activeDecl) {
      uploadForm.addEventListener('submit', async e => {
        e.preventDefault();
        const fileInput = document.getElementById('divExcelFile');
        if (!fileInput.files || !fileInput.files[0]) return showToast('Select an .xlsx file.', 'error');

        const fd = new FormData();
        fd.append('file', fileInput.files[0]);
        fd.append('declarationId', String(activeDecl.id));
        const mapping = {};
        const nCol = document.getElementById('mapNumCol').value;
        const nmCol = document.getElementById('mapNameCol').value;
        const aCol = document.getElementById('mapAmtCol').value;
        const fCol = document.getElementById('mapFyCol').value;
        if (nCol) mapping.memberNumberCol = Number(nCol);
        if (nmCol) mapping.memberNameCol = Number(nmCol);
        if (aCol) mapping.dividendAmountCol = Number(aCol);
        if (fCol) mapping.financialYearCol = Number(fCol);
        if (Object.keys(mapping).length > 0) fd.append('columnMapping', JSON.stringify(mapping));

        try {
          const res = await apiFetch('/api/admin/dividend/upload', { method: 'POST', body: fd });
          stagedImportState = res.importId;
          showToast(res.canPublish ? 'Excel validated and staged for preview.' : 'Validation errors found. Review the error report below.', res.canPublish ? 'success' : 'warning');
          await loadStagedPreview(res.importId, 1);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if (stagedImportState) {
      await loadStagedPreview(stagedImportState, 1);
    }

    async function loadAdminRecords(page = 1) {
      const recMount = document.getElementById('divRecordsTableMount');
      if (!recMount || !activeDecl) return;
      const q = (document.getElementById('divAdminSearchInput') || {}).value || '';
      const data = await apiFetch(`/api/admin/dividend/records?declarationId=${activeDecl.id}&page=${page}&pageSize=15&q=${encodeURIComponent(q)}`);
      if (data.totalRows === 0) {
        recMount.innerHTML = '<p class="muted">No published records found for this filter.</p>';
        return;
      }
      const totalPages = Math.max(1, Math.ceil(data.totalRows / data.pageSize));
      recMount.innerHTML = `
        <div style="overflow-x:auto;">
          <table class="data-table">
            <thead><tr><th>Member Number</th><th>Member Name</th><th>Declared Dividend</th></tr></thead>
            <tbody>
              ${data.rows.map(r => `<tr><td><code>${esc(r.member_number)}</code></td><td>${esc(r.member_name)}</td><td>${formatINR(r.dividend_amount)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px; font-size:13px;">
          <span>Showing page ${data.page} of ${totalPages} (${data.totalRows} total records)</span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" id="divRecPrev" ${data.page <= 1 ? 'disabled' : ''}>Prev</button>
            <button type="button" class="btn btn-secondary btn-sm" id="divRecNext" ${data.page >= totalPages ? 'disabled' : ''}>Next</button>
          </div>
        </div>
      `;
      const p = document.getElementById('divRecPrev');
      const n = document.getElementById('divRecNext');
      if (p) p.addEventListener('click', () => loadAdminRecords(data.page - 1));
      if (n) n.addEventListener('click', () => loadAdminRecords(data.page + 1));
    }

    if (activeDecl) {
      await loadAdminRecords(1);
      const sBtn = document.getElementById('divAdminSearchBtn');
      const sInp = document.getElementById('divAdminSearchInput');
      if (sBtn) sBtn.addEventListener('click', () => loadAdminRecords(1));
      if (sInp) sInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); loadAdminRecords(1); } });
    }

    mount.querySelectorAll('.div-preview-imp-btn').forEach(btn => {
      btn.addEventListener('click', () => loadStagedPreview(Number(btn.dataset.id), 1));
    });

    mount.querySelectorAll('.div-restore-imp-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id);
        if (!window.confirm(`Restore previously published dataset #${id}?`)) return;
        try {
          await apiFetch(`/api/admin/dividend/imports/${id}/restore`, { method: 'POST', body: {} });
          showToast(`Dataset #${id} restored.`);
          render(moduleKey, mount);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  return { render };
})();
