import { getCorsHeaders, handleCorsPreflight } from '../_shared/cors.ts';
import { getServiceClient, requireDividendAdmin } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  const cors = getCorsHeaders(req);

  const auth = await requireDividendAdmin(req, ['super_admin', 'financial_admin', 'viewer']);
  if (auth.errorResponse) {
    const h = new Headers(auth.errorResponse.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(auth.errorResponse.body, { status: auth.errorResponse.status, headers: h });
  }

  const supabase = getServiceClient();
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || 'overview';

  try {
    if (req.method === 'GET' && action === 'overview') {
      const [{ data: decls }, { data: imports }, { data: audits }] = await Promise.all([
        supabase.from('dividend_declarations').select('*').order('financial_year', { ascending: false }),
        supabase.from('dividend_imports').select('id, declaration_id, file_name, total_records, valid_records, invalid_records, duplicate_records, total_dividend_amount, import_status, uploaded_at, published_at').order('id', { ascending: false }).limit(50),
        supabase.from('dividend_audit_logs').select('*').order('id', { ascending: false }).limit(50)
      ]);
      return new Response(JSON.stringify({ ok: true, declarations: decls || [], imports: imports || [], auditLogs: audits || [], admin: auth.admin }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    if (req.method === 'GET' && action === 'preview') {
      const importId = Number(url.searchParams.get('importId'));
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get('pageSize')) || 25));
      const { data: imp } = await supabase.from('dividend_imports').select('*').eq('id', importId).maybeSingle();
      if (!imp) {
        return new Response(JSON.stringify({ ok: false, error: 'Import not found.' }), {
          status: 404,
          headers: { ...cors, 'Content-Type': 'application/json' }
        });
      }

      const offset = (page - 1) * pageSize;
      let rows: unknown[] = [];
      let totalRows = 0;

      if (imp.import_status === 'Staged' && Array.isArray(imp.staged_records_json)) {
        totalRows = imp.staged_records_json.length;
        rows = imp.staged_records_json.slice(offset, offset + pageSize);
      } else {
        const { data: recs, count } = await supabase
          .from('dividend_records')
          .select('id, member_number, member_name, address, dividend_amount', { count: 'exact' })
          .eq('import_id', importId)
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1);
        rows = recs || [];
        totalRows = count || 0;
      }

      return new Response(JSON.stringify({ ok: true, importInfo: imp, validationSummary: imp.validation_summary_json, page, pageSize, totalRows, rows }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    if (req.method === 'POST' && action === 'create_declaration') {
      if (auth.admin!.role === 'viewer') {
        return new Response(JSON.stringify({ ok: false, error: 'Read-only role.' }), { status: 403, headers: { ...cors, 'Content-Type': 'application/json' } });
      }
      const body = await req.json().catch(() => ({}));
      const fy = String(body.financialYear || '').trim();
      if (!fy) return new Response(JSON.stringify({ ok: false, error: 'Financial Year is required.' }), { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } });

      const { data: created, error } = await supabase
        .from('dividend_declarations')
        .insert({
          financial_year: fy,
          declaration_date: String(body.declarationDate || '').trim(),
          distribution_start_date: String(body.distributionStartDate || '').trim(),
          announcement_title: String(body.announcementTitle || 'Dividend Declaration').trim(),
          announcement_description: String(body.announcementDescription || `The Wayanad District Police Co-operative Society has declared the dividend for the financial year ${fy}.`).trim(),
          publication_status: 'Draft',
          updated_by: auth.admin!.userId
        })
        .select('id')
        .single();
      if (error) throw error;

      await supabase.from('dividend_audit_logs').insert({
        administrator_id: auth.admin!.userId,
        administrator_name: auth.admin!.fullName,
        action: 'DECLARATION_CREATED',
        declaration_id: created.id,
        action_details: { financialYear: fy }
      });

      return new Response(JSON.stringify({ ok: true, id: created.id }), { status: 201, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    if (req.method === 'PUT' && action === 'update_declaration') {
      if (auth.admin!.role === 'viewer') {
        return new Response(JSON.stringify({ ok: false, error: 'Read-only role.' }), { status: 403, headers: { ...cors, 'Content-Type': 'application/json' } });
      }
      const body = await req.json().catch(() => ({}));
      const id = Number(body.id);
      const { error } = await supabase
        .from('dividend_declarations')
        .update({
          declaration_date: body.declarationDate,
          distribution_start_date: body.distributionStartDate,
          dividend_percentage: body.dividendPercentage || null,
          announcement_title: body.announcementTitle,
          announcement_description: body.announcementDescription,
          publication_status: body.publicationStatus,
          homepage_card_enabled: Boolean(body.homepageCardEnabled),
          public_enquiry_enabled: Boolean(body.publicEnquiryEnabled),
          updated_by: auth.admin!.userId,
          updated_at: new Date().toISOString()
        })
        .eq('id', id);
      if (error) throw error;

      await supabase.from('dividend_audit_logs').insert({
        administrator_id: auth.admin!.userId,
        administrator_name: auth.admin!.fullName,
        action: 'DECLARATION_UPDATED',
        declaration_id: id,
        action_details: { publicationStatus: body.publicationStatus, homepageCardEnabled: Boolean(body.homepageCardEnabled) }
      });

      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Unsupported action.' }), { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Admin request failed.' }),
      { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  }
});
