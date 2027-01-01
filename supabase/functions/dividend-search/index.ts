import { getCorsHeaders, handleCorsPreflight } from '../_shared/cors.ts';
import { getServiceClient } from '../_shared/auth.ts';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 25;
const FAILED_THRESHOLD_FOR_CHALLENGE = 5;

function normalizeMemberName(name: string): string {
  return String(name || '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeMemberNumber(num: string): string {
  return String(num || '').normalize('NFC').trim();
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function createChallengeToken(answer: string, secret: string): Promise<string> {
  const exp = Date.now() + 5 * 60 * 1000;
  const sig = await hmacSign(`${exp}:${answer}`, secret);
  return `${exp}.${sig}`;
}

async function verifyChallengeToken(token: string, answer: string, secret: string): Promise<boolean> {
  if (!token || !answer) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = await hmacSign(`${parts[0]}:${String(answer).trim()}`, secret);
  return parts[1] === expected;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const cors = getCorsHeaders(req);
  const secHeaders = {
    ...cors,
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Pragma': 'no-cache',
    'Expires': '0',
    'X-Robots-Tag': 'noindex, nofollow, noarchive'
  };

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: secHeaders
    });
  }

  try {
    const supabase = getServiceClient();
    const challengeSecret = Deno.env.get('DIVIDEND_CHALLENGE_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'wdpcs-challenge';

    const fwd = req.headers.get('x-forwarded-for') || '';
    const clientIp = fwd.split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown';
    const ipHash = await sha256Hex(clientIp);
    const now = Date.now();

    // Persistent PostgreSQL rate limit & abuse tracking
    const { data: rl } = await supabase
      .from('dividend_rate_limits')
      .select('*')
      .eq('ip_hash', ipHash)
      .maybeSingle();

    let reqCount = 1;
    let failedCount = 0;
    let windowStartIso = new Date(now).toISOString();

    if (rl && now - new Date(rl.window_start).getTime() < WINDOW_MS) {
      reqCount = (rl.request_count || 0) + 1;
      failedCount = rl.failed_count || 0;
      windowStartIso = rl.window_start;
    }

    await supabase.from('dividend_rate_limits').upsert({
      ip_hash: ipHash,
      window_start: windowStartIso,
      request_count: reqCount,
      failed_count: failedCount,
      updated_at: new Date(now).toISOString()
    });

    if (reqCount > MAX_REQUESTS_PER_WINDOW) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Too many search attempts. Please try again after some time.' }),
        { status: 429, headers: secHeaders }
      );
    }

    const body = await req.json().catch(() => ({}));

    if (failedCount >= FAILED_THRESHOLD_FOR_CHALLENGE) {
      const validChallenge = await verifyChallengeToken(body.challengeToken, body.challengeAnswer, challengeSecret);
      if (!validChallenge) {
        const a = Math.floor(Math.random() * 8) + 2;
        const b = Math.floor(Math.random() * 8) + 1;
        const token = await createChallengeToken(String(a + b), challengeSecret);
        return new Response(
          JSON.stringify({
            ok: false,
            challengeRequired: true,
            challengeQuestion: `Security verification: What is ${a} + ${b}?`,
            challengeToken: token,
            error: 'Please complete the verification check before searching again.'
          }),
          { status: 403, headers: secHeaders }
        );
      }
    }

    const financialYear = String(body.financialYear || '').trim();
    const normName = normalizeMemberName(body.memberName || '');
    const normNumber = normalizeMemberNumber(body.memberNumber || '');

    // Reject wildcard characters; allow name, member number, last 4 digits, or both
    if ((!normName && !normNumber) || /[*%_]/.test(normName) || /[*%_]/.test(normNumber)) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Please enter your member name, membership number, or last 4 digits of your membership number.'
        }),
        { status: 400, headers: secHeaders }
      );
    }

    if (normName && !normNumber && normName.length < 2) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Please enter at least 2 characters of the member name, or enter your membership number.'
        }),
        { status: 400, headers: secHeaders }
      );
    }

    let declQuery = supabase
      .from('dividend_declarations')
      .select('id, financial_year, active_import_id, updated_at')
      .eq('publication_status', 'Published')
      .eq('public_enquiry_enabled', true);

    if (financialYear) {
      declQuery = declQuery.eq('financial_year', financialYear);
    } else {
      declQuery = declQuery.order('financial_year', { ascending: false });
    }

    const { data: decl, error: declErr } = await declQuery.limit(1).maybeSingle();
    if (declErr) throw declErr;

    if (!decl || !decl.active_import_id) {
      return new Response(
        JSON.stringify({
          ok: false,
          unavailable: true,
          error: 'Dividend information is currently unavailable. Please contact the Society office for further details.'
        }),
        { status: 503, headers: secHeaders }
      );
    }

    const { data: imp } = await supabase
      .from('dividend_imports')
      .select('published_at')
      .eq('id', decl.active_import_id)
      .maybeSingle();

    const isLast4 = /^\d{4}$/.test(normNumber);
    let recQuery = supabase
      .from('dividend_records')
      .select('member_name, member_number, address, dividend_amount')
      .eq('import_id', decl.active_import_id);

    if (normName && normNumber) {
      recQuery = recQuery.ilike('normalised_member_name', `%${normName}%`);
      if (isLast4) {
        recQuery = recQuery.or(`member_number.eq.${normNumber},member_number.ilike.%${normNumber}`);
      } else {
        recQuery = recQuery.eq('member_number', normNumber);
      }
    } else if (normNumber) {
      if (isLast4) {
        recQuery = recQuery.or(`member_number.eq.${normNumber},member_number.ilike.%${normNumber}`);
      } else {
        recQuery = recQuery.eq('member_number', normNumber);
      }
    } else {
      recQuery = recQuery.ilike('normalised_member_name', `%${normName}%`);
    }

    const { data: matches, error: recErr } = await recQuery.order('id', { ascending: true });
    if (recErr) throw recErr;

    if (!matches || matches.length === 0) {
      await supabase.from('dividend_rate_limits').upsert({
        ip_hash: ipHash,
        window_start: windowStartIso,
        request_count: reqCount,
        failed_count: failedCount + 1,
        updated_at: new Date().toISOString()
      });

      return new Response(
        JSON.stringify({
          ok: false,
          error: 'We could not find a matching dividend record. Please verify your details or contact the Society office.'
        }),
        { status: 404, headers: secHeaders }
      );
    }

    // Reset failed counter on valid verification
    await supabase.from('dividend_rate_limits').upsert({
      ip_hash: ipHash,
      window_start: windowStartIso,
      request_count: reqCount,
      failed_count: 0,
      updated_at: new Date().toISOString()
    });

    const lastUpdated = (imp && imp.published_at) || decl.updated_at || null;
    const formatRow = (r: { member_name: string; member_number: string; address: string; dividend_amount: number }) => ({
      memberName: r.member_name,
      memberNumber: r.member_number,
      address: r.address || '',
      financialYear: decl.financial_year,
      declaredDividendAmount: Number(r.dividend_amount).toFixed(2),
      lastUpdated
    });

    if (matches.length === 1) {
      return new Response(
        JSON.stringify({ ok: true, result: formatRow(matches[0]) }),
        { status: 200, headers: secHeaders }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        multiple: true,
        truncated: false,
        matches: matches.map(formatRow)
      }),
      { status: 200, headers: secHeaders }
    );
  } catch (_) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'We are unable to retrieve the information at the moment. Please try again later.'
      }),
      { status: 500, headers: secHeaders }
    );
  }
});
