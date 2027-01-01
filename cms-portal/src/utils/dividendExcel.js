'use strict';

const ExcelJS = require('exceljs');

const DEFAULT_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_MAX_ROWS = 15000;

function normalizeMemberName(name) {
  return String(name == null ? '' : name)
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function cleanDisplayMemberName(name) {
  return String(name == null ? '' : name)
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeMemberNumber(val) {
  return String(val == null ? '' : val)
    .normalize('NFC')
    .trim();
}

function normalizeFinancialYearKey(fy) {
  return String(fy == null ? '' : fy)
    .trim()
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '');
}

function paiseToDecimalString(paise) {
  const n = Number(paise) || 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(n));
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${sign}${rupees}.${rem}`;
}

function isXlsxMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  // ZIP local file header: PK\x03\x04 (or empty archive PK\x05\x06)
  return buf[0] === 0x50 && buf[1] === 0x4b && ((buf[2] === 0x03 && buf[3] === 0x04) || (buf[2] === 0x05 && buf[3] === 0x06));
}

function extractCellRawInfo(cell) {
  if (!cell) return { isFormula: false, text: '', raw: null };
  const hasFormula =
    cell.type === ExcelJS.ValueType.Formula ||
    (cell.value && typeof cell.value === 'object' && ('formula' in cell.value || 'sharedFormula' in cell.value));

  if (hasFormula) {
    return { isFormula: true, text: '', raw: cell.value };
  }

  let val = cell.value;
  if (val && typeof val === 'object') {
    if (Array.isArray(val.richText)) {
      val = val.richText.map(r => r.text || '').join('');
    } else if ('text' in val) {
      val = val.text;
    } else if (val instanceof Date) {
      val = val.toISOString().slice(0, 10);
    } else {
      val = String(val);
    }
  }

  if (val === null || val === undefined) {
    return { isFormula: false, text: '', raw: null };
  }
  const text = String(val).trim();
  if (text.startsWith('=')) {
    return { isFormula: true, text, raw: val };
  }
  return { isFormula: false, text, raw: val };
}

function parseExactAmountToPaise(cellInfo) {
  if (cellInfo.isFormula) {
    return { ok: false, error: 'Formula detected in Dividend Amount cell; static numeric value is required.' };
  }
  if (cellInfo.raw === null || cellInfo.text === '') {
    return { ok: false, error: 'Dividend Amount is blank.' };
  }

  let str = typeof cellInfo.raw === 'number'
    ? String(cellInfo.raw)
    : cellInfo.text.replace(/[₹,\s]/g, '');

  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return { ok: false, error: `Invalid non-numeric Dividend Amount "${cellInfo.text}".` };
  }

  if (str.startsWith('-')) {
    return { ok: false, error: `Negative Dividend Amount "${cellInfo.text}" is not permitted.` };
  }

  const parts = str.split('.');
  const wholeStr = parts[0];
  const fracStr = parts[1] || '';

  if (fracStr.length > 2) {
    // Reject >2 decimal places if non-zero digits beyond paise, or round? Better to reject >2 non-zero decimals for financial accuracy.
    if (!/^0+$/.test(fracStr.slice(2))) {
      return { ok: false, error: `Dividend Amount "${cellInfo.text}" has more than 2 decimal places.` };
    }
  }

  const whole = Number.parseInt(wholeStr, 10);
  const paisePart = Number.parseInt((fracStr + '00').slice(0, 2), 10);
  if (!Number.isSafeInteger(whole) || whole > 100000000) {
    return { ok: false, error: `Dividend Amount "${cellInfo.text}" exceeds safe limits.` };
  }

  const paise = whole * 100 + paisePart;
  return {
    ok: true,
    paise,
    decimalString: paiseToDecimalString(paise)
  };
}

function canonicalHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function autoDetectColumns(headers, explicitMapping = {}) {
  const mapping = {
    memberNumberCol: explicitMapping.memberNumberCol ? Number(explicitMapping.memberNumberCol) : null,
    memberNameCol: explicitMapping.memberNameCol ? Number(explicitMapping.memberNameCol) : null,
    dividendAmountCol: explicitMapping.dividendAmountCol ? Number(explicitMapping.dividendAmountCol) : null,
    financialYearCol: explicitMapping.financialYearCol ? Number(explicitMapping.financialYearCol) : null,
    addressCol: explicitMapping.addressCol ? Number(explicitMapping.addressCol) : null
  };

  for (const h of headers) {
    const c = canonicalHeader(h.label);
    if (!mapping.memberNumberCol && /^(member number|membership number|membership no|member no|mem no|reg no|member id)$/.test(c)) {
      mapping.memberNumberCol = h.colIndex;
    } else if (!mapping.memberNameCol && /^(member name|name|full name|registered member name)$/.test(c)) {
      mapping.memberNameCol = h.colIndex;
    } else if (!mapping.dividendAmountCol && /^(dividend amount|declared dividend|declared dividend amount|dividend|amount)$/.test(c)) {
      mapping.dividendAmountCol = h.colIndex;
    } else if (!mapping.financialYearCol && /^(financial year|fy|year)$/.test(c)) {
      mapping.financialYearCol = h.colIndex;
    } else if (!mapping.addressCol && /^(address|member address|postal address|place|station|residential address)$/.test(c)) {
      mapping.addressCol = h.colIndex;
    }
  }

  return mapping;
}

async function parseAndValidateDividendWorkbook(buffer, options = {}) {
  const maxFileBytes = options.maxFileBytes || DEFAULT_MAX_FILE_BYTES;
  const maxRows = options.maxRows || DEFAULT_MAX_ROWS;
  const expectedFinancialYear = options.expectedFinancialYear || '';
  const expectedFyKey = normalizeFinancialYearKey(expectedFinancialYear);

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > maxFileBytes) {
    throw new Error(`Excel file exceeds maximum allowed size (${Math.round(maxFileBytes / (1024 * 1024))} MB).`);
  }
  if (!isXlsxMagicBytes(buffer)) {
    throw new Error('Invalid file format. Only genuine Microsoft Excel (.xlsx) files are accepted.');
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch (err) {
    throw new Error('Unable to parse .xlsx workbook. Ensure the file is a valid, unencrypted Microsoft Excel (.xlsx) file.');
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('The uploaded Excel workbook contains no worksheets.');
  }

  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const info = extractCellRawInfo(cell);
    if (info.text) {
      headers.push({ colIndex: colNumber, label: info.text });
    }
  });

  if (headers.length === 0) {
    throw new Error('Header row (Row 1) is empty. Mandatory columns: Member Number, Member Name, Dividend Amount.');
  }

  const mapping = autoDetectColumns(headers, options.columnMapping || {});
  const missingCols = [];
  if (!mapping.memberNumberCol) missingCols.push('Member Number');
  if (!mapping.memberNameCol) missingCols.push('Member Name');
  if (!mapping.dividendAmountCol) missingCols.push('Dividend Amount');

  if (missingCols.length > 0) {
    return {
      ok: false,
      headerError: `Missing mandatory column(s): ${missingCols.join(', ')}.`,
      headers,
      detectedMapping: mapping,
      ignoredColumns: [],
      totalRecords: 0,
      validRecords: 0,
      invalidRecords: 0,
      duplicateRecords: 0,
      totalDividendPaise: 0,
      totalDividendAmount: '0.00',
      errors: [{ rowNumber: 1, field: 'Headers', message: `Missing mandatory column(s): ${missingCols.join(', ')}.` }],
      validRows: []
    };
  }

  const mappedColSet = new Set(
    [mapping.memberNumberCol, mapping.memberNameCol, mapping.dividendAmountCol, mapping.financialYearCol, mapping.addressCol].filter(Boolean)
  );
  const ignoredColumns = headers.filter(h => !mappedColSet.has(h.colIndex)).map(h => h.label);

  const errors = [];
  const validRows = [];
  const seenMemberNumbers = new Map(); // member_number -> first rowNumber
  const duplicateRowsSet = new Set();
  let totalRecords = 0;
  let invalidRecords = 0;
  let totalDividendPaise = 0;

  const rowCount = worksheet.rowCount;
  for (let r = 2; r <= rowCount; r++) {
    const row = worksheet.getRow(r);
    const numInfo = extractCellRawInfo(row.getCell(mapping.memberNumberCol));
    const nameInfo = extractCellRawInfo(row.getCell(mapping.memberNameCol));
    const amtInfo = extractCellRawInfo(row.getCell(mapping.dividendAmountCol));
    const fyInfo = mapping.financialYearCol ? extractCellRawInfo(row.getCell(mapping.financialYearCol)) : null;
    const addrInfo = mapping.addressCol ? extractCellRawInfo(row.getCell(mapping.addressCol)) : null;

    // Skip completely blank trailing rows
    const isCompletelyBlank =
      !numInfo.isFormula && numInfo.text === '' &&
      !nameInfo.isFormula && nameInfo.text === '' &&
      !amtInfo.isFormula && amtInfo.text === '' &&
      (!fyInfo || (!fyInfo.isFormula && fyInfo.text === ''));
    if (isCompletelyBlank) continue;

    totalRecords += 1;
    if (totalRecords > maxRows) {
      throw new Error(`Workbook exceeds maximum allowed row limit (${maxRows} records).`);
    }

    const rowErrors = [];

    // 1. Member Number
    let memberNumber = '';
    if (numInfo.isFormula) {
      rowErrors.push({ rowNumber: r, field: 'Member Number', message: 'Formula detected in Member Number cell; static value is required.' });
    } else {
      memberNumber = normalizeMemberNumber(numInfo.text);
      if (!memberNumber) {
        rowErrors.push({ rowNumber: r, field: 'Member Number', message: 'Member Number is blank.' });
      } else if (memberNumber.length > 64) {
        rowErrors.push({ rowNumber: r, field: 'Member Number', message: 'Member Number exceeds 64 characters.' });
      }
    }

    // 2. Member Name
    let memberName = '';
    if (nameInfo.isFormula) {
      rowErrors.push({ rowNumber: r, field: 'Member Name', message: 'Formula detected in Member Name cell; static value is required.' });
    } else {
      memberName = cleanDisplayMemberName(nameInfo.text);
      if (!memberName) {
        rowErrors.push({ rowNumber: r, field: 'Member Name', message: 'Member Name is blank.' });
      } else if (memberName.length > 200) {
        rowErrors.push({ rowNumber: r, field: 'Member Name', message: 'Member Name exceeds 200 characters.' });
      }
    }

    // 3. Dividend Amount
    const amtParsed = parseExactAmountToPaise(amtInfo);
    if (!amtParsed.ok) {
      rowErrors.push({ rowNumber: r, field: 'Dividend Amount', message: amtParsed.error });
    }

    // 4. Optional Financial Year check
    if (fyInfo) {
      if (fyInfo.isFormula) {
        rowErrors.push({ rowNumber: r, field: 'Financial Year', message: 'Formula detected in Financial Year cell; static value is required.' });
      } else if (fyInfo.text && expectedFyKey && normalizeFinancialYearKey(fyInfo.text) !== expectedFyKey) {
        rowErrors.push({
          rowNumber: r,
          field: 'Financial Year',
          message: `Financial Year "${fyInfo.text}" does not match selected Financial Year "${expectedFinancialYear}".`
        });
      }
    }

    // 4b. Optional Address
    let address = '';
    if (addrInfo && !addrInfo.isFormula && addrInfo.text) {
      address = cleanDisplayMemberName(addrInfo.text).slice(0, 400);
    }

    // 5. Duplicate Member Number check within same dataset
    if (memberNumber) {
      if (seenMemberNumbers.has(memberNumber)) {
        const firstRow = seenMemberNumbers.get(memberNumber);
        duplicateRowsSet.add(firstRow);
        duplicateRowsSet.add(r);
        rowErrors.push({
          rowNumber: r,
          field: 'Member Number',
          message: `Duplicate Member Number "${memberNumber}" (already appears at row ${firstRow}).`
        });
      } else {
        seenMemberNumbers.set(memberNumber, r);
      }
    }

    if (rowErrors.length > 0) {
      invalidRecords += 1;
      errors.push(...rowErrors);
    } else {
      totalDividendPaise += amtParsed.paise;
      validRows.push({
        rowNumber: r,
        member_number: memberNumber,
        member_name: memberName,
        normalised_member_name: normalizeMemberName(memberName),
        address,
        dividend_amount_paise: amtParsed.paise,
        dividend_amount: amtParsed.decimalString
      });
    }
  }

  if (totalRecords === 0) {
    errors.push({ rowNumber: 2, field: 'Dataset', message: 'The uploaded Excel file contains no member data rows.' });
  }

  return {
    ok: errors.length === 0 && validRows.length > 0,
    headerError: null,
    headers,
    detectedMapping: mapping,
    ignoredColumns,
    totalRecords,
    validRecords: validRows.length,
    invalidRecords,
    duplicateRecords: duplicateRowsSet.size,
    totalDividendPaise,
    totalDividendAmount: paiseToDecimalString(totalDividendPaise),
    errors,
    validRows
  };
}

async function buildTemplateWorkbookBuffer() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'WDPCS Ltd. No. W 208';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Dividend Data');
  sheet.columns = [
    { header: 'Member Number', key: 'member_number', width: 20, style: { numFmt: '@' } },
    { header: 'Member Name', key: 'member_name', width: 34 },
    { header: 'Dividend Amount', key: 'dividend_amount', width: 20, style: { numFmt: '0.00' } },
    { header: 'Financial Year', key: 'financial_year', width: 18, style: { numFmt: '@' } }
  ];

  // Ensure entire Member Number column is formatted as Text to preserve leading zeros
  sheet.getColumn(1).numFmt = '@';
  sheet.getColumn(4).numFmt = '@';

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2442' } };

  const sampleRows = [
    { member_number: '001024', member_name: 'Sample Member A', dividend_amount: 4250.00, financial_year: '2025–2026' },
    { member_number: '001025', member_name: 'Sample Member B', dividend_amount: 3750.50, financial_year: '2025–2026' },
    { member_number: '001026', member_name: 'Sample Member C', dividend_amount: 6000.00, financial_year: '2025–2026' }
  ];
  for (const r of sampleRows) {
    const added = sheet.addRow(r);
    added.getCell(1).numFmt = '@';
    added.getCell(4).numFmt = '@';
  }

  const guide = wb.addWorksheet('Instructions');
  guide.columns = [{ header: 'WDPCS Dividend Upload Template Instructions', key: 'note', width: 92 }];
  guide.getRow(1).font = { bold: true };
  [
    '1. Mandatory columns: Member Number, Member Name, Dividend Amount.',
    '2. Optional column: Financial Year (if omitted, the selected Financial Year in the Admin Portal is used).',
    '3. Keep the Member Number column formatted as Text (@) so leading zeros (e.g. 001024) are preserved.',
    '4. Do not use Excel formulas in data cells; enter static values only.',
    '5. Unicode / Malayalam member names are fully supported.',
    '6. Replace the fictional sample rows on the "Dividend Data" sheet before uploading.'
  ].forEach(line => guide.addRow({ note: line }));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function buildRecordsExportWorkbookBuffer(records, financialYear) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Declared Dividends');
  sheet.columns = [
    { header: 'Member Number', key: 'member_number', width: 20, style: { numFmt: '@' } },
    { header: 'Member Name', key: 'member_name', width: 34 },
    { header: 'Dividend Amount', key: 'dividend_amount', width: 20, style: { numFmt: '0.00' } },
    { header: 'Financial Year', key: 'financial_year', width: 18, style: { numFmt: '@' } }
  ];
  sheet.getColumn(1).numFmt = '@';
  sheet.getRow(1).font = { bold: true };
  for (const r of records) {
    const row = sheet.addRow({
      member_number: String(r.member_number),
      member_name: r.member_name,
      dividend_amount: Number(r.dividend_amount),
      financial_year: financialYear
    });
    row.getCell(1).numFmt = '@';
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function buildErrorReportCsv(errors) {
  const escCsv = val => `"${String(val == null ? '' : val).replace(/"/g, '""')}"`;
  const lines = ['Row Number,Field,Error Explanation'];
  for (const e of errors || []) {
    lines.push([escCsv(e.rowNumber), escCsv(e.field), escCsv(e.message)].join(','));
  }
  return lines.join('\r\n');
}

module.exports = {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_ROWS,
  normalizeMemberName,
  cleanDisplayMemberName,
  normalizeMemberNumber,
  normalizeFinancialYearKey,
  paiseToDecimalString,
  isXlsxMagicBytes,
  parseAndValidateDividendWorkbook,
  buildTemplateWorkbookBuffer,
  buildRecordsExportWorkbookBuffer,
  buildErrorReportCsv
};
