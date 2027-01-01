import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export function getServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export interface AdminContext {
  userId: string;
  email: string;
  role: 'super_admin' | 'financial_admin' | 'viewer';
  fullName: string;
}

export async function requireDividendAdmin(
  req: Request,
  allowedRoles: Array<'super_admin' | 'financial_admin' | 'viewer'>
): Promise<{ admin?: AdminContext; errorResponse?: Response; cors: Record<string, string> }> {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return {
      cors: {},
      errorResponse: new Response(JSON.stringify({ ok: false, error: 'Authentication required.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      })
    };
  }

  const supabase = getServiceClient();
  const { data: userData, error: userErr } = await supabase.auth.getUser(token);
  if (userErr || !userData?.user) {
    return {
      cors: {},
      errorResponse: new Response(JSON.stringify({ ok: false, error: 'Invalid or expired session.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      })
    };
  }

  const { data: roleRow, error: roleErr } = await supabase
    .from('dividend_admin_roles')
    .select('role, full_name, is_active')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (roleErr || !roleRow || !roleRow.is_active) {
    return {
      cors: {},
      errorResponse: new Response(JSON.stringify({ ok: false, error: 'Administrator role not assigned or inactive.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      })
    };
  }

  if (!allowedRoles.includes(roleRow.role)) {
    return {
      cors: {},
      errorResponse: new Response(JSON.stringify({ ok: false, error: 'Insufficient administrator permissions.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      })
    };
  }

  return {
    cors: {},
    admin: {
      userId: userData.user.id,
      email: userData.user.email || '',
      role: roleRow.role,
      fullName: roleRow.full_name || userData.user.email || 'Administrator'
    }
  };
}
