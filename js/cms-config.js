/**
 * WAYANAD DISTRICT POLICE CO-OPERATIVE SOCIETY LTD. NO. W 208
 * Public Website & Dividend Backend Configuration
 *
 * Local Development:
 *   Uses local cms-portal Node.js/SQLite server at http://127.0.0.1:4000
 *
 * Production (GitHub Pages + Supabase):
 *   Replace YOUR_PROJECT_REF and YOUR_SUPABASE_PUBLISHABLE_KEY with your
 *   Supabase project's public URL ref and publishable (anon) key.
 *   NEVER place the Supabase service_role key or admin secrets in this file.
 */
(function () {
  var host = window.location.hostname;
  var isLocal = host === 'localhost' || host === '127.0.0.1';
  window.WDPCS_CMS_CONFIG = window.WDPCS_CMS_CONFIG || {
    mode: isLocal ? 'local' : 'supabase',
    apiBaseUrl: isLocal
      ? 'http://127.0.0.1:4000'
      : 'https://YOUR_PROJECT_REF.supabase.co/functions/v1',
    supabaseUrl: isLocal ? '' : 'https://YOUR_PROJECT_REF.supabase.co',
    supabaseAnonKey: isLocal ? '' : 'YOUR_SUPABASE_PUBLISHABLE_KEY'
  };
})();
