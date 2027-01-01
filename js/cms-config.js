/**
 * WAYANAD DISTRICT POLICE CO-OPERATIVE SOCIETY LTD. NO. W 208
 * Public Website & Dividend Backend Configuration
 *
 * Local Development:
 *   Uses local cms-portal Node.js/SQLite server at http://127.0.0.1:4000
 *
 * Production (GitHub Pages + Supabase):
 *   Uses Supabase Edge Functions & Auth for https://www.wdpcs.in
 *   Only the public Project URL and Publishable key are stored here.
 */
(function () {
  var host = window.location.hostname;
  var isLocal = host === 'localhost' || host === '127.0.0.1';
  window.WDPCS_CMS_CONFIG = window.WDPCS_CMS_CONFIG || {
    mode: isLocal ? 'local' : 'supabase',
    apiBaseUrl: isLocal
      ? 'http://127.0.0.1:4000'
      : 'https://kowauplqiwobwnbfymeb.supabase.co/functions/v1',
    supabaseUrl: isLocal ? '' : 'https://kowauplqiwobwnbfymeb.supabase.co',
    supabaseAnonKey: isLocal ? '' : 'sb_publishable_ov2IM6ACsTUV2ieyaMs7DA_Cq0K5HMz'
  };
})();
