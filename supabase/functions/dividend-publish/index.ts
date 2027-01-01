import { getCorsHeaders, handleCorsPreflight } from '../_shared/cors.ts';
import { getServiceClient, requireDividendAdmin } from '../_shared/auth.ts';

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
    const body = await req.json().catch(() => ({}));
    const importId = Number(body.importId);
    const confirmReplace = Boolean(body.confirmReplace);
    if (!importId) {
      return new Response(JSON.stringify({ ok: false, error: 'importId is required.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const supabase = getServiceClient();
    const { data, error } = await supabase.rpc('publish_dividend_import', {
      p_import_id: importId,
      p_admin_id: auth.admin!.userId,
      p_admin_name: auth.admin!.fullName,
      p_confirm_replace: confirmReplace
    });

    if (error) {
      return new Response(JSON.stringify({ ok: false, error: error.message }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    if (data && data.requiresConfirmation) {
      return new Response(JSON.stringify(data), {
        status: 409,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Publish failed.' }),
      { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  }
});
