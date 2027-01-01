'use strict';

const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { sanitizePlainText } = require('../utils/sanitize');
const { recordAudit } = require('../utils/audit');
const {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_ROWS,
  normalizeMemberName,
  normalizeMemberNumber,
  parseAndValidateDividendWorkbook,
  buildTemplateWorkbookBuffer,
  buildRecordsExportWorkbookBuffer,
  buildErrorReportCsv
} = require('../utils/dividendExcel');

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: DEFAULT_MAX_FILE_BYTES,
    files: 1
  }
});

function recordDividendAudit(db, { user, action, importId = null, declarationId = null, details = {} }) {
  try {
    db.prepare(`
      INSERT INTO dividend_audit_logs
        (administrator_id, administrator_name, action, import_id, declaration_id, action_details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      user ? user.id : null,
      user ? (user.full_name || user.username) : 'system',
      sanitizePlainText(action, 64),
      importId,
      declarationId,
      JSON.stringify(details).slice(0, 8000)
    );
  } catch (err) {
    console.error('[DIVIDEND_AUDIT_ERROR]', err.message);
  }
}

function createDividendAdminRouter({ getDb, requirePermission }) {
  const router = express.Router();

  // 1. Overview: Declarations + Import History + Audit Logs
  router.get('/overview', requirePermission('dividend:view', 'dividend:manage', 'dividend:publish'), (req, res) => {
    const db = getDb();
    const declarations = db.prepare(`
      SELECT d.*,
             u.full_name AS updated_by_name,
             i.file_name AS active_file_name,
             i.total_records AS active_total_records,
             i.total_dividend_amount AS active_total_dividend_amount,
             i.published_at AS active_published_at,
             i.uploaded_at AS active_uploaded_at
      FROM dividend_declarations d
      LEFT JOIN admin_users u ON u.id = d.updated_by
      LEFT JOIN dividend_imports i ON i.id = d.active_import_id
      ORDER BY d.financial_year DESC, d.id DESC
    `).all();

    const imports = db.prepare(`
      SELECT i.id, i.declaration_id, d.financial_year, i.file_name, i.total_records, i.valid_records,
             i.invalid_records, i.duplicate_records, i.total_dividend_amount, i.import_status,
             i.uploaded_by, u.full_name AS uploaded_by_name, i.uploaded_at, i.published_at
      FROM dividend_imports i
      JOIN dividend_declarations d ON d.id = i.declaration_id
      LEFT JOIN admin_users u ON u.id = i.uploaded_by
      ORDER BY i.id DESC
      LIMIT 50
    `).all();

    const auditLogs = db.prepare(`
      SELECT l.*, d.financial_year
      FROM dividend_audit_logs l
      LEFT JOIN dividend_declarations d ON d.id = l.declaration_id
      ORDER BY l.id DESC
      LIMIT 50
    `).all();

    return res.json({ ok: true, declarations, imports, auditLogs });
  });

  // 2. Create New Financial Year Declaration
  router.post('/declarations', requirePermission('dividend:manage', 'dividend:publish'), (req, res) => {
    const db = getDb();
    const body = req.body || {};
    const financialYear = sanitizePlainText(body.financialYear, 32);
    if (!financialYear) {
      return res.status(400).json({ ok: false, error: 'Financial Year is required (e.g. 2026–2027).' });
    }
    const existing = db.prepare(`SELECT id FROM dividend_declarations WHERE financial_year = ?`).get(financialYear);
    if (existing) {
      return res.status(409).json({ ok: false, error: `Declaration for financial year "${financialYear}" already exists.` });
    }

    const declarationDate = sanitizePlainText(body.declarationDate || '', 32);
    const distributionStartDate = sanitizePlainText(body.distributionStartDate || '', 32);
    const rawPct = body.dividendPercentage !== undefined && body.dividendPercentage !== null && String(body.dividendPercentage).trim() !== ''
      ? sanitizePlainText(String(body.dividendPercentage), 24)
      : null;
    const announcementTitle = sanitizePlainText(body.announcementTitle || 'Dividend Declaration', 140);
    const announcementDescription = sanitizePlainText(
      body.announcementDescription ||
        `The Wayanad District Police Co-operative Society has declared the dividend for the financial year ${financialYear}. Members can check their individual dividend details through our online enquiry facility.`,
      1000
    );

    const result = db.prepare(`
      INSERT INTO dividend_declarations
        (financial_year, declaration_date, distribution_start_date, dividend_percentage, announcement_title, announcement_description, publication_status, homepage_card_enabled, public_enquiry_enabled, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?)
    `).run(
      financialYear,
      declarationDate,
      distributionStartDate,
      rawPct,
      announcementTitle,
      announcementDescription,
      body.homepageCardEnabled ? 1 : 0,
      body.publicEnquiryEnabled !== false ? 1 : 0,
      req.user.id
    );

    const newId = Number(result.lastInsertRowid);
    recordDividendAudit(db, {
      user: req.user,
      action: 'DECLARATION_CREATED',
      declarationId: newId,
      details: { financialYear }
    });
    recordAudit(db, {
      req, user: req.user, action: 'DIVIDEND_DECLARATION_CREATED', module: 'Dividend Management',
      targetId: String(newId), targetLabel: financialYear
    });

    return res.status(201).json({ ok: true, id: newId });
  });

  // 3. Update Declaration Details / Publish / Unpublish / Archive / Homepage Card Toggle
  router.put('/declarations/:id', requirePermission('dividend:manage', 'dividend:publish'), (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM dividend_declarations WHERE id = ?`).get(id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Dividend declaration not found.' });

    const body = req.body || {};
    const nextStatus = body.publicationStatus !== undefined
      ? sanitizePlainText(body.publicationStatus, 24)
      : existing.publication_status;

    if (!['Draft', 'Published', 'Archived'].includes(nextStatus)) {
      return res.status(400).json({ ok: false, error: 'Invalid publication status.' });
    }

    if (nextStatus !== existing.publication_status) {
      const canPublish = req.permissions.has('dividend:publish') || req.user.role_slug === 'super_admin';
      if (!canPublish) {
        return res.status(403).json({ ok: false, error: 'You do not have permission to publish or archive declarations.' });
      }
    }

    const declarationDate = body.declarationDate !== undefined ? sanitizePlainText(body.declarationDate, 32) : existing.declaration_date;
    const distributionStartDate = body.distributionStartDate !== undefined ? sanitizePlainText(body.distributionStartDate, 32) : existing.distribution_start_date;
    const dividendPercentage = body.dividendPercentage !== undefined
      ? (String(body.dividendPercentage || '').trim() === '' ? null : sanitizePlainText(String(body.dividendPercentage), 24))
      : existing.dividend_percentage;
    const announcementTitle = body.announcementTitle !== undefined ? sanitizePlainText(body.announcementTitle, 140) : existing.announcement_title;
    const announcementDescription = body.announcementDescription !== undefined ? sanitizePlainText(body.announcementDescription, 1000) : existing.announcement_description;
    const homepageCardEnabled = body.homepageCardEnabled !== undefined ? (body.homepageCardEnabled ? 1 : 0) : existing.homepage_card_enabled;
    const publicEnquiryEnabled = body.publicEnquiryEnabled !== undefined ? (body.publicEnquiryEnabled ? 1 : 0) : existing.public_enquiry_enabled;

    db.prepare(`
      UPDATE dividend_declarations
      SET declaration_date = ?,
          distribution_start_date = ?,
          dividend_percentage = ?,
          announcement_title = ?,
          announcement_description = ?,
          publication_status = ?,
          homepage_card_enabled = ?,
          public_enquiry_enabled = ?,
          updated_by = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      declarationDate,
      distributionStartDate,
      dividendPercentage,
      announcementTitle,
      announcementDescription,
      nextStatus,
      homepageCardEnabled,
      publicEnquiryEnabled,
      req.user.id,
      id
    );

    recordDividendAudit(db, {
      user: req.user,
      action: 'DECLARATION_UPDATED',
      declarationId: id,
      details: {
        financialYear: existing.financial_year,
        publicationStatus: nextStatus,
        homepageCardEnabled: Boolean(homepageCardEnabled),
        publicEnquiryEnabled: Boolean(publicEnquiryEnabled)
      }
    });
    recordAudit(db, {
      req, user: req.user, action: 'DIVIDEND_DECLARATION_UPDATED', module: 'Dividend Management',
      targetId: String(id), targetLabel: existing.financial_year,
      oldValue: { status: existing.publication_status, homepageCardEnabled: existing.homepage_card_enabled },
      newValue: { status: nextStatus, homepageCardEnabled }
    });

    return res.json({ ok: true });
  });

  // 4. Download Standard Excel Template (.xlsx)
  router.get('/template', requirePermission('dividend:view', 'dividend:manage'), async (req, res) => {
    try {
      const buf = await buildTemplateWorkbookBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="WDPCS-Dividend-Upload-Template.xlsx"');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(buf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'Unable to generate Excel template.' });
    }
  });

  // 5. Upload & Stage Excel File (Upload -> Validate -> Preview)
  router.post(
    '/upload',
    requirePermission('dividend:manage', 'dividend:publish'),
    excelUpload.single('file'),
    async (req, res) => {
      const db = getDb();
      try {
        if (!req.file) {
          return res.status(400).json({ ok: false, error: 'Please select an Excel (.xlsx) file to upload.' });
        }
        const ext = path.extname(req.file.originalname || '').toLowerCase();
        if (ext !== '.xlsx') {
          return res.status(400).json({ ok: false, error: 'Only .xlsx Excel files are supported.' });
        }

        const declarationId = Number(req.body.declarationId);
        const decl = db.prepare(`SELECT * FROM dividend_declarations WHERE id = ?`).get(declarationId);
        if (!decl) {
          return res.status(404).json({ ok: false, error: 'Selected financial year declaration was not found.' });
        }

        let columnMapping = {};
        if (req.body.columnMapping) {
          try {
            columnMapping = JSON.parse(req.body.columnMapping);
          } catch (_) {
            return res.status(400).json({ ok: false, error: 'Invalid columnMapping JSON.' });
          }
        }

        const parsed = await parseAndValidateDividendWorkbook(req.file.buffer, {
          maxFileBytes: DEFAULT_MAX_FILE_BYTES,
          maxRows: DEFAULT_MAX_ROWS,
          expectedFinancialYear: decl.financial_year,
          columnMapping
        });

        const safeFileName = sanitizePlainText(path.basename(req.file.originalname || 'upload.xlsx'), 180);
        const importStatus = parsed.ok ? 'Staged' : 'Failed';
        const summaryMeta = {
          headerError: parsed.headerError,
          headers: parsed.headers,
          detectedMapping: parsed.detectedMapping,
          ignoredColumns: parsed.ignoredColumns,
          errors: parsed.errors.slice(0, 2000)
        };

        const insertRes = db.prepare(`
          INSERT INTO dividend_imports
            (declaration_id, file_name, total_records, valid_records, invalid_records, duplicate_records,
             total_dividend_amount_paise, total_dividend_amount, import_status, validation_summary_json, staged_records_json, uploaded_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          decl.id,
          safeFileName,
          parsed.totalRecords,
          parsed.validRecords,
          parsed.invalidRecords,
          parsed.duplicateRecords,
          parsed.totalDividendPaise,
          parsed.totalDividendAmount,
          importStatus,
          JSON.stringify(summaryMeta),
          parsed.ok ? JSON.stringify(parsed.validRows) : null,
          req.user.id
        );

        const importId = Number(insertRes.lastInsertRowid);

        recordDividendAudit(db, {
          user: req.user,
          action: parsed.ok ? 'EXCEL_STAGED' : 'EXCEL_VALIDATION_FAILED',
          importId,
          declarationId: decl.id,
          details: {
            fileName: safeFileName,
            financialYear: decl.financial_year,
            totalRecords: parsed.totalRecords,
            validRecords: parsed.validRecords,
            invalidRecords: parsed.invalidRecords,
            duplicateRecords: parsed.duplicateRecords,
            totalDividendAmount: parsed.totalDividendAmount
          }
        });
        recordAudit(db, {
          req, user: req.user, action: parsed.ok ? 'DIVIDEND_EXCEL_STAGED' : 'DIVIDEND_EXCEL_FAILED',
          module: 'Dividend Management', targetId: String(importId), targetLabel: `${decl.financial_year} (${safeFileName})`
        });

        return res.json({
          ok: true,
          importId,
          financialYear: decl.financial_year,
          fileName: safeFileName,
          importStatus,
          canPublish: parsed.ok,
          hasExistingPublished: Boolean(decl.active_import_id),
          summary: {
            totalRecords: parsed.totalRecords,
            validRecords: parsed.validRecords,
            invalidRecords: parsed.invalidRecords,
            duplicateRecords: parsed.duplicateRecords,
            totalDividendAmount: parsed.totalDividendAmount,
            ignoredColumns: parsed.ignoredColumns,
            headerError: parsed.headerError,
            headers: parsed.headers,
            detectedMapping: parsed.detectedMapping
          },
          errors: parsed.errors.slice(0, 200),
          previewRows: parsed.validRows.slice(0, 25)
        });
      } catch (err) {
        return res.status(400).json({ ok: false, error: err.message || 'Excel upload failed.' });
      }
    }
  );

  // 6. Paginated Preview of Staged or Published/Archived Import
  router.get('/imports/:importId/preview', requirePermission('dividend:view', 'dividend:manage', 'dividend:publish'), (req, res) => {
    const db = getDb();
    const importId = Number(req.params.importId);
    const imp = db.prepare(`
      SELECT i.*, d.financial_year, d.active_import_id
      FROM dividend_imports i
      JOIN dividend_declarations d ON d.id = i.declaration_id
      WHERE i.id = ?
    `).get(importId);
    if (!imp) return res.status(404).json({ ok: false, error: 'Import record not found.' });

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(req.query.pageSize, 10) || 25));
    const offset = (page - 1) * pageSize;

    const validationSummary = JSON.parse(imp.validation_summary_json || '{}');
    let rows = [];
    let totalRows = 0;

    if (imp.import_status === 'Staged' && imp.staged_records_json) {
      const allStaged = JSON.parse(imp.staged_records_json);
      totalRows = allStaged.length;
      rows = allStaged.slice(offset, offset + pageSize);
    } else {
      totalRows = db.prepare(`SELECT COUNT(*) AS cnt FROM dividend_records WHERE import_id = ?`).get(importId).cnt;
      rows = db.prepare(`
        SELECT id, member_number, member_name, address, dividend_amount
        FROM dividend_records
        WHERE import_id = ?
        ORDER BY id ASC
        LIMIT ? OFFSET ?
      `).all(importId, pageSize, offset);
    }

    return res.json({
      ok: true,
      importInfo: {
        id: imp.id,
        declaration_id: imp.declaration_id,
        financial_year: imp.financial_year,
        file_name: imp.file_name,
        total_records: imp.total_records,
        valid_records: imp.valid_records,
        invalid_records: imp.invalid_records,
        duplicate_records: imp.duplicate_records,
        total_dividend_amount: imp.total_dividend_amount,
        import_status: imp.import_status,
        uploaded_at: imp.uploaded_at,
        published_at: imp.published_at,
        hasExistingPublished: Boolean(imp.active_import_id && imp.active_import_id !== imp.id)
      },
      validationSummary,
      page,
      pageSize,
      totalRows,
      rows
    });
  });

  // 7. Download Validation Error Report (CSV)
  router.get('/imports/:importId/error-report', requirePermission('dividend:view', 'dividend:manage'), (req, res) => {
    const db = getDb();
    const importId = Number(req.params.importId);
    const imp = db.prepare(`SELECT id, file_name, validation_summary_json FROM dividend_imports WHERE id = ?`).get(importId);
    if (!imp) return res.status(404).json({ ok: false, error: 'Import record not found.' });

    const summary = JSON.parse(imp.validation_summary_json || '{}');
    const csv = buildErrorReportCsv(summary.errors || []);
    res.setHeader('Content-Type', 'text/csv; charset=UTF-8');
    res.setHeader('Content-Disposition', `attachment; filename="dividend-errors-import-${importId}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  });

  // 8. Atomic Publish of Staged Import
  router.post('/imports/:importId/publish', requirePermission('dividend:publish'), (req, res) => {
    const db = getDb();
    const importId = Number(req.params.importId);
    const body = req.body || {};

    const imp = db.prepare(`SELECT * FROM dividend_imports WHERE id = ?`).get(importId);
    if (!imp) return res.status(404).json({ ok: false, error: 'Staged import not found.' });
    if (imp.import_status !== 'Staged') {
      return res.status(400).json({ ok: false, error: `Cannot publish import with status "${imp.import_status}".` });
    }
    if (imp.invalid_records > 0 || imp.valid_records <= 0 || !imp.staged_records_json) {
      return res.status(400).json({ ok: false, error: 'Publishing is disabled while blocking validation errors exist.' });
    }

    const decl = db.prepare(`SELECT * FROM dividend_declarations WHERE id = ?`).get(imp.declaration_id);
    if (!decl) return res.status(404).json({ ok: false, error: 'Parent declaration not found.' });

    if (decl.active_import_id && !body.confirmReplace) {
      return res.status(409).json({
        ok: false,
        requiresConfirmation: true,
        error: `Financial year ${decl.financial_year} already has a published dataset (Import #${decl.active_import_id}). Explicit confirmation is required to replace it.`
      });
    }

    const stagedRows = JSON.parse(imp.staged_records_json);

    try {
      db.exec('BEGIN IMMEDIATE;');

      if (decl.active_import_id) {
        db.prepare(`UPDATE dividend_imports SET import_status = 'Archived' WHERE id = ?`).run(decl.active_import_id);
      }

      const insertRec = db.prepare(`
        INSERT INTO dividend_records
          (import_id, member_number, member_name, normalised_member_name, address, dividend_amount_paise, dividend_amount)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const row of stagedRows) {
        insertRec.run(
          importId,
          normalizeMemberNumber(row.member_number),
          row.member_name,
          normalizeMemberName(row.member_name),
          row.address || '',
          row.dividend_amount_paise,
          row.dividend_amount
        );
      }

      db.prepare(`
        UPDATE dividend_imports
        SET import_status = 'Published', published_at = datetime('now'), staged_records_json = NULL
        WHERE id = ?
      `).run(importId);

      db.prepare(`
        UPDATE dividend_declarations
        SET active_import_id = ?, publication_status = 'Published', updated_by = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(importId, req.user.id, decl.id);

      db.exec('COMMIT;');
    } catch (err) {
      try { db.exec('ROLLBACK;'); } catch (_) {}
      return res.status(500).json({ ok: false, error: 'Atomic publish failed; existing dataset was preserved unchanged.' });
    }

    recordDividendAudit(db, {
      user: req.user,
      action: 'DATASET_PUBLISHED',
      importId,
      declarationId: decl.id,
      details: {
        financialYear: decl.financial_year,
        replacedImportId: decl.active_import_id,
        totalRecords: stagedRows.length,
        totalDividendAmount: imp.total_dividend_amount
      }
    });
    recordAudit(db, {
      req, user: req.user, action: 'DIVIDEND_DATASET_PUBLISHED', module: 'Dividend Management',
      targetId: String(importId), targetLabel: decl.financial_year
    });

    return res.json({ ok: true, publishedImportId: importId });
  });

  // 9. Restore / Rollback to a Previously Published (Archived) Dataset
  router.post('/imports/:importId/restore', requirePermission('dividend:publish'), (req, res) => {
    const db = getDb();
    const importId = Number(req.params.importId);
    const imp = db.prepare(`SELECT * FROM dividend_imports WHERE id = ?`).get(importId);
    if (!imp) return res.status(404).json({ ok: false, error: 'Import record not found.' });
    if (imp.import_status !== 'Archived') {
      return res.status(400).json({ ok: false, error: 'Only previously published (Archived) datasets can be restored.' });
    }

    const recCount = db.prepare(`SELECT COUNT(*) AS cnt FROM dividend_records WHERE import_id = ?`).get(importId).cnt;
    if (recCount === 0) {
      return res.status(400).json({ ok: false, error: 'No stored records found for this archived import.' });
    }

    const decl = db.prepare(`SELECT * FROM dividend_declarations WHERE id = ?`).get(imp.declaration_id);
    if (!decl) return res.status(404).json({ ok: false, error: 'Parent declaration not found.' });

    try {
      db.exec('BEGIN IMMEDIATE;');
      if (decl.active_import_id && decl.active_import_id !== importId) {
        db.prepare(`UPDATE dividend_imports SET import_status = 'Archived' WHERE id = ?`).run(decl.active_import_id);
      }
      db.prepare(`UPDATE dividend_imports SET import_status = 'Published', published_at = datetime('now') WHERE id = ?`).run(importId);
      db.prepare(`
        UPDATE dividend_declarations
        SET active_import_id = ?, updated_by = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(importId, req.user.id, decl.id);
      db.exec('COMMIT;');
    } catch (err) {
      try { db.exec('ROLLBACK;'); } catch (_) {}
      return res.status(500).json({ ok: false, error: 'Rollback failed; active dataset preserved.' });
    }

    recordDividendAudit(db, {
      user: req.user,
      action: 'DATASET_RESTORED',
      importId,
      declarationId: decl.id,
      details: { financialYear: decl.financial_year, previousImportId: decl.active_import_id }
    });
    recordAudit(db, {
      req, user: req.user, action: 'DIVIDEND_DATASET_RESTORED', module: 'Dividend Management',
      targetId: String(importId), targetLabel: decl.financial_year
    });

    return res.json({ ok: true, restoredImportId: importId });
  });

  // 10. Administrative Record Search (Authenticated Only)
  router.get('/records', requirePermission('dividend:view', 'dividend:manage'), (req, res) => {
    const db = getDb();
    const declarationId = Number(req.query.declarationId);
    const decl = db.prepare(`SELECT * FROM dividend_declarations WHERE id = ?`).get(declarationId);
    if (!decl) return res.status(404).json({ ok: false, error: 'Declaration not found.' });
    if (!decl.active_import_id) {
      return res.json({ ok: true, rows: [], totalRows: 0, page: 1, pageSize: 25 });
    }

    const q = sanitizePlainText(req.query.q || '', 120).trim();
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(req.query.pageSize, 10) || 25));
    const offset = (page - 1) * pageSize;

    let rows;
    let totalRows;
    if (q) {
      const like = `%${q.toLowerCase()}%`;
      totalRows = db.prepare(`
        SELECT COUNT(*) AS cnt FROM dividend_records
        WHERE import_id = ? AND (LOWER(member_number) LIKE ? OR normalised_member_name LIKE ?)
      `).get(decl.active_import_id, like, like).cnt;
      rows = db.prepare(`
        SELECT id, member_number, member_name, address, dividend_amount, updated_at
        FROM dividend_records
        WHERE import_id = ? AND (LOWER(member_number) LIKE ? OR normalised_member_name LIKE ?)
        ORDER BY id ASC LIMIT ? OFFSET ?
      `).all(decl.active_import_id, like, like, pageSize, offset);
    } else {
      totalRows = db.prepare(`SELECT COUNT(*) AS cnt FROM dividend_records WHERE import_id = ?`).get(decl.active_import_id).cnt;
      rows = db.prepare(`
        SELECT id, member_number, member_name, address, dividend_amount, updated_at
        FROM dividend_records
        WHERE import_id = ?
        ORDER BY id ASC LIMIT ? OFFSET ?
      `).all(decl.active_import_id, pageSize, offset);
    }

    return res.json({ ok: true, rows, totalRows, page, pageSize });
  });

  // 11. Export Authorised Published Records (.xlsx)
  router.get('/export', requirePermission('dividend:view', 'dividend:manage'), async (req, res) => {
    const db = getDb();
    const declarationId = Number(req.query.declarationId);
    const decl = db.prepare(`SELECT * FROM dividend_declarations WHERE id = ?`).get(declarationId);
    if (!decl || !decl.active_import_id) {
      return res.status(404).json({ ok: false, error: 'No published dividend records available for export.' });
    }

    const records = db.prepare(`
      SELECT member_number, member_name, dividend_amount
      FROM dividend_records
      WHERE import_id = ?
      ORDER BY id ASC
    `).all(decl.active_import_id);

    const buf = await buildRecordsExportWorkbookBuffer(records, decl.financial_year);

    recordDividendAudit(db, {
      user: req.user,
      action: 'RECORDS_EXPORTED',
      importId: decl.active_import_id,
      declarationId: decl.id,
      details: { financialYear: decl.financial_year, recordCount: records.length }
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="WDPCS-Dividend-${decl.financial_year.replace(/[^a-zA-Z0-9_-]/g, '-')}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(buf);
  });

  return router;
}

module.exports = {
  createDividendAdminRouter
};
