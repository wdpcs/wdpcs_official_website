import * as XLSX from 'https://esm.sh/xlsx@0.18.5';
import { getCorsHeaders, handleCorsPreflight } from '../_shared/cors.ts';
import { getServiceClient, requireDividendAdmin } from '../_shared/auth.ts';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 15000;

function isXlsxMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));
}

function normalizeMemberName(name: string): string {
  return String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanDisplay(val: unknown): string {
  return String(val == null ? '' : val).normalize('NFC').trim().replace(/\s+/g, ' ');
}

function normalizeFyKey(fy: string): string {
  return String(fy || '').trim().replace(/[–—−]/g, '-').replace(/\s+/g, '');
}

function canonicalHeader(h: string): string {
  return String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseExactAmount(rawVal: unknown, hasFormula: boolean): { ok: boolean; paise?: number; decimal?: string; error?: string } {
  if (hasFormula) return { ok: false, error: 'Formula detected in Dividend Amount cell; static numeric value is required.' };
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
    return { ok: false, error: 'Dividend Amount is blank.' };
  }
  const str = typeof rawVal === 'number' ? String(rawVal) : String(rawVal).trim().replace(/[₹,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return { ok: false, error: `Invalid non-numeric Dividend Amount "${rawVal}".` };
  }
  if (str.startsWith('-')) {
    return { ok: false, error: `Negative Dividend Amount "${rawVal}" is not permitted.` };
  }
  const [wholeStr, fracStr = ''] = str.split('.');
  if (fracStr.length > 2 && !/^0+$/.test(fracStr.slice(2))) {
    return { ok: false, error: `Dividend Amount "${rawVal}" has more than 2 decimal places.` };
  }
  const whole = Number.parseInt(wholeStr, 10);
  const paisePart = Number.parseInt((fracStr + '00').slice(0, 2), 10);
  if (!Number.isSafeInteger(whole) || whole > 100000000) {
    return { ok: false, error: `Dividend Amount "${rawVal}" exceeds safe limits.` };
  }
  const paise = whole * 100 + paisePart;
  const decimal = `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
  return { ok: true, paise, decimal };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  const cors = getCorsHeaders(req);

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const auth = await requireDividendAdmin(req, ['super_admin', 'financial_admin']);
  if (auth.errorResponse) {
    const h = new Headers(auth.errorResponse.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(auth.errorResponse.body, { status: auth.errorResponse.status, headers: h });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const declarationId = Number(formData.get('declarationId'));
    const mappingRaw = formData.get('columnMapping');

    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ ok: false, error: 'Please select an Excel (.xlsx) file.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      return new Response(JSON.stringify({ ok: false, error: 'Only .xlsx Excel files are supported.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: 'File is empty or exceeds 5 MB limit.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }
    if (!isXlsxMagicBytes(bytes)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid file format. Only genuine .xlsx files are accepted.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const supabase = getServiceClient();
    const { data: decl, error: declErr } = await supabase
      .from('dividend_declarations')
      .select('*')
      .eq('id', declarationId)
      .maybeSingle();

    if (declErr || !decl) {
      return new Response(JSON.stringify({ ok: false, error: 'Selected financial year declaration not found.' }), {
        status: 404,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    let explicitMapping: Record<string, number> = {};
    if (typeof mappingRaw === 'string' && mappingRaw.trim()) {
      explicitMapping = JSON.parse(mappingRaw);
    }

    const wb = XLSX.read(bytes, { type: 'array', cellFormula: true });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) {
      return new Response(JSON.stringify({ ok: false, error: 'Excel workbook contains no worksheets.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const ws = wb.Sheets[sheetName];
    const ref = ws['!ref'];
    if (!ref) {
      return new Response(JSON.stringify({ ok: false, error: 'Worksheet is empty.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const range = XLSX.utils.decode_range(ref);
    const headers: Array<{ colIndex: number; label: string }> = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r: range.s.r, c })];
      const text = cleanDisplay(cell?.v);
      if (text) headers.push({ colIndex: c + 1, label: text });
    }

    let memberNumberCol = explicitMapping.memberNumberCol || 0;
    let memberNameCol = explicitMapping.memberNameCol || 0;
    let dividendAmountCol = explicitMapping.dividendAmountCol || 0;
    let financialYearCol = explicitMapping.financialYearCol || 0;
    let addressCol = explicitMapping.addressCol || 0;

    for (const h of headers) {
      const c = canonicalHeader(h.label);
      if (!memberNumberCol && /^(member number|membership number|membership no|member no|mem no|reg no|member id)$/.test(c)) memberNumberCol = h.colIndex;
      else if (!memberNameCol && /^(member name|name|full name|registered member name)$/.test(c)) memberNameCol = h.colIndex;
      else if (!dividendAmountCol && /^(dividend amount|declared dividend|declared dividend amount|dividend|amount)$/.test(c)) dividendAmountCol = h.colIndex;
      else if (!financialYearCol && /^(financial year|fy|year)$/.test(c)) financialYearCol = h.colIndex;
      else if (!addressCol && /^(address|member address|postal address|place|station|residential address)$/.test(c)) addressCol = h.colIndex;
    }

    const missingCols: string[] = [];
    if (!memberNumberCol) missingCols.push('Member Number');
    if (!memberNameCol) missingCols.push('Member Name');
    if (!dividendAmountCol) missingCols.push('Dividend Amount');

    const mappedSet = new Set([memberNumberCol, memberNameCol, dividendAmountCol, financialYearCol, addressCol].filter(Boolean));
    const ignoredColumns = headers.filter((h) => !mappedSet.has(h.colIndex)).map((h) => h.label);

    const errors: Array<{ rowNumber: number; field: string; message: string }> = [];
    const validRows: Array<Record<string, unknown>> = [];
    const seen = new Map<string, number>();
    const dupSet = new Set<number>();
    let totalRecords = 0;
    let invalidRecords = 0;
    let totalPaise = 0;

    if (missingCols.length > 0) {
      errors.push({ rowNumber: 1, field: 'Headers', message: `Missing mandatory column(s): ${missingCols.join(', ')}.` });
    } else {
      const expectedFyKey = normalizeFyKey(decl.financial_year);
      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        const readCell = (col1: number) => {
          if (!col1) return { hasFormula: false, text: '', raw: null };
          const cell = ws[XLSX.utils.encode_cell({ r, c: col1 - 1 })];
          if (!cell) return { hasFormula: false, text: '', raw: null };
          const hasFormula = Boolean(cell.f) || (typeof cell.v === 'string' && cell.v.trim().startsWith('='));
          return { hasFormula, text: cleanDisplay(cell.v), raw: cell.v };
        };

        const numCell = readCell(memberNumberCol);
        const nameCell = readCell(memberNameCol);
        const amtCell = readCell(dividendAmountCol);
        const fyCell = financialYearCol ? readCell(financialYearCol) : null;
        const addrCell = addressCol ? readCell(addressCol) : null;

        if (!numCell.hasFormula && !numCell.text && !nameCell.hasFormula && !nameCell.text && !amtCell.hasFormula && !amtCell.text) {
          continue;
        }

        totalRecords++;
        if (totalRecords > MAX_ROWS) {
          throw new Error(`Workbook exceeds maximum allowed row limit (${MAX_ROWS}).`);
        }

        const rowNum = r + 1;
        const rowErrs: Array<{ rowNumber: number; field: string; message: string }> = [];
        const memberNumber = numCell.hasFormula ? '' : String(numCell.raw ?? '').trim();
        if (numCell.hasFormula) rowErrs.push({ rowNumber: rowNum, field: 'Member Number', message: 'Formula detected in Member Number cell.' });
        else if (!memberNumber) rowErrs.push({ rowNumber: rowNum, field: 'Member Number', message: 'Member Number is blank.' });

        const memberName = nameCell.hasFormula ? '' : nameCell.text;
        if (nameCell.hasFormula) rowErrs.push({ rowNumber: rowNum, field: 'Member Name', message: 'Formula detected in Member Name cell.' });
        else if (!memberName) rowErrs.push({ rowNumber: rowNum, field: 'Member Name', message: 'Member Name is blank.' });

        const amt = parseExactAmount(amtCell.raw, amtCell.hasFormula);
        if (!amt.ok) rowErrs.push({ rowNumber: rowNum, field: 'Dividend Amount', message: amt.error! });

        if (fyCell && fyCell.text && normalizeFyKey(fyCell.text) !== expectedFyKey) {
          rowErrs.push({ rowNumber: rowNum, field: 'Financial Year', message: `Financial Year "${fyCell.text}" does not match "${decl.financial_year}".` });
        }

        if (memberNumber) {
          if (seen.has(memberNumber)) {
            dupSet.add(seen.get(memberNumber)!);
            dupSet.add(rowNum);
            rowErrs.push({ rowNumber: rowNum, field: 'Member Number', message: `Duplicate Member Number "${memberNumber}".` });
          } else {
            seen.set(memberNumber, rowNum);
          }
        }

        if (rowErrs.length > 0) {
          invalidRecords++;
          errors.push(...rowErrs);
        } else {
          totalPaise += amt.paise!;
          validRows.push({
            rowNumber: rowNum,
            member_number: memberNumber,
            member_name: memberName,
            normalised_member_name: normalizeMemberName(memberName),
            address: addrCell && !addrCell.hasFormula ? addrCell.text.slice(0, 400) : '',
            dividend_amount: amt.decimal!
          });
        }
      }
    }

    const totalDividendAmount = `${Math.floor(totalPaise / 100)}.${String(totalPaise % 100).padStart(2, '0')}`;
    const canPublish = errors.length === 0 && validRows.length > 0;
    const importStatus = canPublish ? 'Staged' : 'Failed';
    const safeFileName = file.name.replace(/[^\w.\- ()]/g, '_').slice(0, 180);

    const { data: impRow, error: insErr } = await supabase
      .from('dividend_imports')
      .insert({
        declaration_id: decl.id,
        file_name: safeFileName,
        total_records: totalRecords,
        valid_records: validRows.length,
        invalid_records: invalidRecords,
        duplicate_records: dupSet.size,
        total_dividend_amount: totalDividendAmount,
        import_status: importStatus,
        validation_summary_json: {
          headerError: missingCols.length ? `Missing mandatory column(s): ${missingCols.join(', ')}.` : null,
          headers,
          ignoredColumns,
          errors: errors.slice(0, 2000)
        },
        staged_records_json: canPublish ? validRows : null,
        uploaded_by: auth.admin!.userId
      })
      .select('id')
      .single();

    if (insErr) throw insErr;

    await supabase.from('dividend_audit_logs').insert({
      administrator_id: auth.admin!.userId,
      administrator_name: auth.admin!.fullName,
      action: canPublish ? 'EXCEL_STAGED' : 'EXCEL_VALIDATION_FAILED',
      import_id: impRow.id,
      declaration_id: decl.id,
      action_details: {
        fileName: safeFileName,
        financialYear: decl.financial_year,
        totalRecords,
        validRecords: validRows.length,
        invalidRecords,
        duplicateRecords: dupSet.size,
        totalDividendAmount
      }
    });

    return new Response(
      JSON.stringify({
        ok: true,
        importId: impRow.id,
        financialYear: decl.financial_year,
        fileName: safeFileName,
        importStatus,
        canPublish,
        hasExistingPublished: Boolean(decl.active_import_id),
        summary: {
          totalRecords,
          validRecords: validRows.length,
          invalidRecords,
          duplicateRecords: dupSet.size,
          totalDividendAmount,
          ignoredColumns,
          headerError: missingCols.length ? `Missing mandatory column(s): ${missingCols.join(', ')}.` : null
        },
        errors: errors.slice(0, 200),
        previewRows: validRows.slice(0, 25)
      }),
      { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Excel import failed.' }),
      { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  }
});
