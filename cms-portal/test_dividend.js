'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert');
const ExcelJS = require('exceljs');

const { createDatabase } = require('./src/db/database');
const { createCmsApp } = require('./src/app');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${msg}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${msg}`);
  }
}

async function buildWorkbookBuf(headers, rows, options = {}) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Dividend');
  sheet.addRow(headers);
  for (const r of rows) {
    const added = sheet.addRow(r);
    if (options.formulaRow && options.formulaRow === added.number) {
      added.getCell(3).value = { formula: '100+200', result: 300 };
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function request(baseUrl, method, reqPath, { body = null, headers = {}, cookie = '' } = {}) {
  const url = baseUrl + reqPath;
  const h = { ...headers };
  if (cookie) h['Cookie'] = cookie;
  let payload = body;
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    h['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const resp = await fetch(url, { method, headers: h, body: payload });
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  const setCookie = resp.headers.getSetCookie ? resp.headers.getSetCookie() : [];
  return { status: resp.status, headers: resp.headers, json, text, setCookie };
}

(async () => {
  console.log('=== Running WDPCS Dividend System Security & Integration Tests ===');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wdpcs-div-test-'));
  const dbPath = path.join(tmpDir, 'test_div.sqlite');
  const uploadDir = path.join(tmpDir, 'uploads');
  const backupDir = path.join(tmpDir, 'backups');

  const db = createDatabase(dbPath);
  const adminPassword = 'Test@WdpcsDividend#2027!';
  const app = createCmsApp({
    db,
    initDb: true,
    adminPassword,
    uploadDir,
    backupDir,
    publicSiteOrigins: ['http://localhost:8080']
  });

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthorised admin access blocked
    const unauth = await request(baseUrl, 'GET', '/api/admin/dividend/overview');
    check(unauth.status === 401, 'Unauthorised administrator access returns 401');

    // 2. Admin login
    const login = await request(baseUrl, 'POST', '/api/admin/auth/login', {
      body: { identifier: 'superadmin', password: adminPassword }
    });
    check(login.status === 200 && login.json && login.json.ok, 'Admin login succeeds');
    const cookie = (login.setCookie[0] || '').split(';')[0];
    const csrfToken = login.json.csrfToken;

    // 3. Before any dataset is published, public search returns unavailable message
    const unavail = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member A', memberNumber: '001024' }
    });
    check(
      unavail.status === 503 && unavail.json.error.includes('Dividend information is currently unavailable'),
      'Unpublished dataset returns unavailable notice'
    );

    // 4. Download Excel template
    const tpl = await request(baseUrl, 'GET', '/api/admin/dividend/template', { cookie });
    check(tpl.status === 200 && tpl.headers.get('content-type').includes('spreadsheetml'), 'Excel template downloads cleanly');

    // 5. Invalid Excel headers rejected
    const badHdrBuf = await buildWorkbookBuf(['Code', 'Person', 'Money'], [['001024', 'Sample A', 100]]);
    const fdBadHdr = new FormData();
    fdBadHdr.append('declarationId', '1');
    fdBadHdr.append('file', new Blob([badHdrBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'bad-headers.xlsx');
    const badHdrRes = await request(baseUrl, 'POST', '/api/admin/dividend/upload', {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: fdBadHdr
    });
    check(badHdrRes.status === 200 && badHdrRes.json.canPublish === false && badHdrRes.json.summary.headerError, 'Invalid Excel headers flagged and publish blocked');

    // 6. Duplicate Excel records, invalid FY, and formula cells rejected
    const badRowsBuf = await buildWorkbookBuf(
      ['Member Number', 'Member Name', 'Dividend Amount', 'Financial Year'],
      [
        ['001024', 'Sample Member A', 4250.00, '2025–2026'],
        ['001024', 'Sample Member A Duplicate', 1000.00, '2025–2026'],
        ['001025', 'Sample Member B', 500.00, '2024–2025'],
        ['001026', 'Sample Member C', 300.00, '2025–2026']
      ],
      { formulaRow: 5 }
    );
    const fdBadRows = new FormData();
    fdBadRows.append('declarationId', '1');
    fdBadRows.append('file', new Blob([badRowsBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'bad-rows.xlsx');
    const badRowsRes = await request(baseUrl, 'POST', '/api/admin/dividend/upload', {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: fdBadRows
    });
    check(
      badRowsRes.json.canPublish === false &&
      badRowsRes.json.summary.duplicateRecords === 2 &&
      badRowsRes.json.summary.invalidRecords >= 3,
      'Duplicate records, Financial Year mismatch, and Excel formulas rejected'
    );

    // Attempt to publish failed import must fail
    const pubFail = await request(baseUrl, 'POST', `/api/admin/dividend/imports/${badRowsRes.json.importId}/publish`, {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: {}
    });
    check(pubFail.status === 400, 'Publishing blocked when validation errors exist');

    // 7. Valid fictional dataset (leading zeros, alphanumeric, duplicate names, Malayalam, zero & decimal amounts, address)
    const validBuf1 = await buildWorkbookBuf(
      ['Member Number', 'Member Name', 'Dividend Amount', 'Address'],
      [
        ['001024', 'Sample Member A', 4250.00, 'Kalpetta North, Wayanad'],
        ['W208-0045', 'Sample Member B', 3750.50, 'Sulthan Bathery'],
        ['001026', 'Common Name Member', 0.00, 'Mananthavady'],
        ['001027', 'Common Name Member', 1500.25, 'Vythiri'],
        ['001028', 'രാജേഷ് കുമാർ കെ', 2100.75, 'കൽപ്പറ്റ']
      ]
    );
    const fdValid1 = new FormData();
    fdValid1.append('declarationId', '1');
    fdValid1.append('file', new Blob([validBuf1], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'valid-v1.xlsx');
    const stage1 = await request(baseUrl, 'POST', '/api/admin/dividend/upload', {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: fdValid1
    });
    check(stage1.status === 200 && stage1.json.canPublish === true && stage1.json.summary.validRecords === 5, 'Valid fictional Excel dataset staged');

    // Publish dataset 1
    const pub1 = await request(baseUrl, 'POST', `/api/admin/dividend/imports/${stage1.json.importId}/publish`, {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: { confirmReplace: false }
    });
    check(pub1.status === 200 && pub1.json.ok, 'Dataset 1 published atomically');

    // 8. Public verification tests
    const okLeadZero = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: '  sample   MEMBER   a ', memberNumber: '001024' }
    });
    check(
      okLeadZero.status === 200 &&
      okLeadZero.json.result.memberNumber === '001024' &&
      okLeadZero.json.result.memberName === 'Sample Member A' &&
      okLeadZero.json.result.address === 'Kalpetta North, Wayanad' &&
      okLeadZero.json.result.declaredDividendAmount === '4250.00' &&
      okLeadZero.headers.get('cache-control').includes('no-store') &&
      okLeadZero.headers.get('x-robots-tag').includes('noindex'),
      'Valid verification with leading zeros, address, whitespace/case normalisation, and no-store/noindex headers'
    );

    const okAlpha = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member B', memberNumber: 'W208-0045' }
    });
    check(okAlpha.status === 200 && okAlpha.json.result.declaredDividendAmount === '3750.50', 'Alphanumeric membership number & decimal amount verified');

    const okDupZero = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Common Name Member', memberNumber: '001026' }
    });
    check(okDupZero.status === 200 && okDupZero.json.result.declaredDividendAmount === '0.00', 'Duplicate member name resolved by membership number & zero dividend allowed');

    const okMalayalam = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'രാജേഷ് കുമാർ കെ', memberNumber: '001028' }
    });
    check(okMalayalam.status === 200 && okMalayalam.json.result.declaredDividendAmount === '2100.75', 'Malayalam Unicode member name verified');

    const okNumberOnly = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: '', memberNumber: '001024' }
    });
    check(okNumberOnly.status === 200 && okNumberOnly.json.result.memberName === 'Sample Member A', 'Search using membership number only succeeds');

    const okUniqueNameOnly = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member A', memberNumber: '' }
    });
    check(okUniqueNameOnly.status === 200 && okUniqueNameOnly.json.result.memberNumber === '001024', 'Search using unique member name only succeeds');

    const dupNameOnly = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Common Name Member', memberNumber: '' }
    });
    check(
      dupNameOnly.status === 200 && dupNameOnly.json.multiple === true && dupNameOnly.json.matches.length === 2,
      'Search using duplicate member name returns matching list with addresses for customer selection'
    );

    const partialNameSearch = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member', memberNumber: '' }
    });
    check(
      partialNameSearch.status === 200 && partialNameSearch.json.multiple === true && partialNameSearch.json.matches.length === 2,
      'Partial name search returns matching members'
    );

    const last4Search = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: '', memberNumber: '1024' }
    });
    check(
      last4Search.status === 200 && last4Search.json.result && last4Search.json.result.memberNumber === '001024',
      'Member number last 4 digits search returns matching record'
    );

    // Wrong number & wrong name return generic message
    const wrongNum = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member A', memberNumber: '999999' }
    });
    const wrongName = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Wrong Name', memberNumber: '001024' }
    });
    check(
      wrongNum.status === 404 && wrongName.status === 404 && wrongNum.json.error === wrongName.json.error,
      'Incorrect number and incorrect name return identical generic error message'
    );

    // 9. Dataset replacement requires explicit confirmation & supports rollback
    const validBuf2 = await buildWorkbookBuf(
      ['Member Number', 'Member Name', 'Dividend Amount'],
      [['001024', 'Sample Member A', 5000.00]]
    );
    const fdValid2 = new FormData();
    fdValid2.append('declarationId', '1');
    fdValid2.append('file', new Blob([validBuf2], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'valid-v2.xlsx');
    const stage2 = await request(baseUrl, 'POST', '/api/admin/dividend/upload', {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: fdValid2
    });

    const pub2NoConfirm = await request(baseUrl, 'POST', `/api/admin/dividend/imports/${stage2.json.importId}/publish`, {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: { confirmReplace: false }
    });
    check(pub2NoConfirm.status === 409 && pub2NoConfirm.json.requiresConfirmation, 'Replacing published dataset requires explicit confirmation');

    const pub2Confirm = await request(baseUrl, 'POST', `/api/admin/dividend/imports/${stage2.json.importId}/publish`, {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: { confirmReplace: true }
    });
    check(pub2Confirm.status === 200, 'Dataset 2 replaced Dataset 1 atomically');

    const afterReplace = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member A', memberNumber: '001024' }
    });
    check(afterReplace.json.result.declaredDividendAmount === '5000.00', 'Public enquiry reflects replaced dataset');

    // Rollback to Dataset 1
    const restore1 = await request(baseUrl, 'POST', `/api/admin/dividend/imports/${stage1.json.importId}/restore`, {
      cookie,
      headers: { 'X-CSRF-Token': csrfToken },
      body: {}
    });
    check(restore1.status === 200, 'Dataset 1 restored atomically');

    const afterRestore = await request(baseUrl, 'POST', '/api/public/dividend/search', {
      body: { financialYear: '2025–2026', memberName: 'Sample Member A', memberNumber: '001024' }
    });
    check(afterRestore.json.result.declaredDividendAmount === '4250.00', 'Public enquiry reflects restored dataset');

    // 10. Abuse protection challenge after repeated failed attempts
    let challengeTriggered = false;
    for (let i = 0; i < 6; i++) {
      const r = await request(baseUrl, 'POST', '/api/public/dividend/search', {
        body: { financialYear: '2025–2026', memberName: 'Bad', memberNumber: '0000' }
      });
      if (r.json && r.json.challengeRequired) {
        challengeTriggered = true;
        break;
      }
    }
    check(challengeTriggered, 'Progressive security verification challenge triggers after repeated failed attempts');

  } finally {
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`\nDIVIDEND TEST RESULTS: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
})();
