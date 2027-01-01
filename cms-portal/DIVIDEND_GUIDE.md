# WDPCS Dividend Information System – Architecture, Supabase Migration & Operations Guide

## 1. Architecture Overview
- **Public Frontend**: Static HTML/CSS/JS hosted on **GitHub Pages** (`https://www.wdpcs.in`).
- **Production Backend**: **Supabase**
  - **Database**: Supabase PostgreSQL (`supabase/migrations/20270101000000_dividend_schema.sql`)
  - **Authentication**: Supabase Auth + explicit role verification in `public.dividend_admin_roles`
  - **API Layer**: Supabase Edge Functions (`dividend-declaration`, `dividend-search`, `dividend-import`, `dividend-publish`, `dividend-rollback`, `dividend-admin`)
  - **Admin UI (Production)**: `https://www.wdpcs.in/admin-dividend.html` (`noindex, nofollow, noarchive`, unlinked from public navigation)
- **Local Development Backend**: `cms-portal/` (Node.js ≥ 24 + Express 5 + `node:sqlite`) at `http://127.0.0.1:4000`, paired with `node server.js` at `http://localhost:8080`.

---

## 2. Supabase Free-Tier Limitations
- **Project Pausing**: Free-tier Supabase projects pause automatically after **7 days of inactivity**. Resume from the Supabase Dashboard or upgrade to Pro if continuous 24/7 availability is required.
- **Database Storage**: 500 MB PostgreSQL storage (2,403 dividend records use < 5 MB).
- **Edge Functions**: Subject to free-tier invocation and CPU/memory limits (2,403-row `.xlsx` files fit comfortably within 5 MB upload and Edge Function memory limits).
- **Backups**: Automated daily backups are only included on paid plans; free-tier projects should export manual backups via `pg_dump` or the Admin Portal before/after each annual upload.

---

## 3. Step-by-Step Production Deployment Procedure

### Step 1: Create Supabase Project
1. Sign in to https://supabase.com/dashboard and create a new project in your preferred region (e.g. Mumbai `ap-south-1`).
2. Note your **Project Reference (`YOUR_PROJECT_REF`)**, **[Project URL]**, and **Publishable (anon) key** from **Project Settings → API**. Never expose the `service_role` key in frontend code.

### Step 2: Install Supabase CLI & Link Project
```powershell
npm install -g supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF
```

### Step 3: Deploy SQL Migration & RLS Policies
```powershell
supabase db push
```
Verify in the Supabase SQL Editor that `dividend_declarations`, `dividend_imports`, `dividend_records`, `dividend_audit_logs`, `dividend_admin_roles`, and `dividend_rate_limits` exist with RLS enabled.

### Step 4: Set Edge Function Secrets
```powershell
supabase secrets set DIVIDEND_CHALLENGE_SECRET="replace-with-random-64-char-hex-secret"
```
(`(https://kowauplqiwobwnbfymeb.supabase.co)` and `sb_publishable_ov2IM6ACsTUV2ieyaMs7DA_Cq0K5HMzKEY` are injected automatically into Edge Functions by Supabase.)

### Step 5: Deploy Edge Functions
```powershell
supabase functions deploy dividend-declaration --no-verify-jwt
supabase functions deploy dividend-search --no-verify-jwt
supabase functions deploy dividend-import --no-verify-jwt
supabase functions deploy dividend-publish --no-verify-jwt
supabase functions deploy dividend-rollback --no-verify-jwt
supabase functions deploy dividend-admin --no-verify-jwt
```
*(Note: `--no-verify-jwt` lets the Edge Function handle CORS `OPTIONS` preflight cleanly; `dividend-import`, `dividend-publish`, `dividend-rollback`, and `dividend-admin` verify the Supabase Auth Bearer JWT and `dividend_admin_roles` server-side on every request.)*

### Step 6: Create the First Administrator Account
1. In **Supabase Dashboard → Authentication → Users**, click **Add User** (disable public signups in **Authentication → Providers → Email**).
2. Copy the new user's `UUID` and run in **SQL Editor**:
```sql
INSERT INTO public.dividend_admin_roles (user_id, role, full_name, is_active)
VALUES ('PASTE-USER-UUID-HERE', 'super_admin', 'Society Administrator', TRUE);
```

### Step 7: Configure Production Frontend & Deploy to GitHub Pages
1. Edit `js/cms-config.js`:
   - Replace `YOUR_PROJECT_REF` with your Supabase Project Reference.
   - Replace `YOUR_SUPABASE_PUBLISHABLE_KEY` with your Supabase Publishable (`anon`) key.
2. Commit and push `main` to GitHub.

### Step 8: Live Upload, Verification & Publication
1. Visit `https://www.wdpcs.in/admin-dividend.html` and sign in with your administrator email and password.
2. Select Financial Year `2025–2026`, upload `Dividend.xlsx`, and verify the staged summary:
   - Total Records: **2,403**
   - Invalid Records: **0**
   - Duplicate Records: **0**
   - Total Declared Dividend: **₹35,48,356.00**
3. Click **Confirm & Publish Dataset**.
4. Test `https://www.wdpcs.in/dividend.html` using a known member name and membership number.

---

## 4. Local Development
```powershell
# Terminal 1: Public static site
node server.js

# Terminal 2: Local Node.js + SQLite CMS & Dividend backend
cd cms-portal
npm start
```
- Public Enquiry: `http://localhost:8080/dividend`
- Local Admin Portal: `http://127.0.0.1:4000/admin/dividend`

---

## 5. Annual Dividend Upload, Rollback & Backup
- **New Financial Year**: Click **+ New Financial Year** in the Admin Portal (`2026–2027`, etc.) and upload the new `.xlsx` file. Previous financial years remain preserved.
- **Rollback**: In **Import History & Rollback**, click **Restore** on any `Archived` import to atomically restore that dataset via `restore_dividend_import`.
- **Backup & Recovery**: Export a PostgreSQL backup using `supabase db dump -f backup.sql` before annual updates.

---

## 6. Security Policies & Troubleshooting
- **RLS Isolation**: Direct anonymous/authenticated PostgREST queries to `dividend_records` are revoked; all enquiries must pass through `dividend-search`.
- **No Wildcard / Bulk Search**: `dividend-search` requires both registered member name and membership number, rejects `*`, `%`, `_`, sets `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow, noarchive`, and enforces persistent rate limiting (`25` requests / 15 min) + progressive verification challenge after `5` failed attempts.
- **Pre-Production Advisory**: If membership numbers are publicly known or easily predictable, add registered-mobile OTP verification before production release.
- **Troubleshooting**:
  - *"Dividend information is currently unavailable"*: Check that `js/cms-config.js` has your real `YOUR_PROJECT_REF` and `YOUR_SUPABASE_PUBLISHABLE_KEY`, that the Supabase project is not paused, and that a dataset is published for the selected financial year.
  - *401 / 403 in Admin Portal*: Ensure the user exists in `auth.users` AND has an active row in `public.dividend_admin_roles`.
