# WDPCS Dividend Information Centre – Office Staff & Deployment Guide

## 1. Annual Dividend Update Procedure (Office Staff)
1. Sign in to the independent **WDPCS Website Administration Portal** (`/login.html` or `/admin/dividend`).
2. Open **Dividend Management** from the sidebar.
3. Select the target Financial Year (or click **+ New Financial Year** to add a new year such as `2026–2027`).
4. Click **Download Excel Template (.xlsx)** to obtain the standard formatted template.
   - Mandatory columns: `Member Number` (formatted as Text `@` to preserve leading zeros), `Member Name`, `Dividend Amount`.
   - Optional column: `Financial Year`.
   - Do not use Excel formulas in data cells; enter static values only.
5. Under **Upload & Stage Dividend Excel (.xlsx)**, select the `.xlsx` file and click **Upload & Validate**.
6. Review the **Import Preview**:
   - Check total records, valid records, invalid records, duplicate records, and total declared dividend amount.
   - If any blocking errors appear, download the **Errors CSV** report, fix the Excel file, and re-upload. Publishing is disabled while errors exist.
7. Once valid, check the replacement confirmation (if updating an existing year) and click **Confirm & Publish Dataset**.
8. Use **Financial Year & Declaration Settings** to update the announcement dates, optional dividend percentage, **Enable Homepage Announcement Card**, or **Enable Public Dividend Enquiry**.

## 2. Rollback & Backup / Restoration
- Every published import is retained in **Import History & Rollback**. If an incorrect sheet was published, click **Restore** next to the previous `Archived` import to roll back atomically.
- Database and media backups can be created/downloaded from **Settings & Backups** or via `npm run backup` inside `cms-portal/`.

## 3. Environment Variables & Production Deployment
In `cms-portal/.env` (never commit `.env` to GitHub):
- `NODE_ENV=production`
- `SESSION_SECRET` (minimum 32 random characters)
- `CSRF_SECRET` (minimum 32 random characters)
- `COOKIE_SECURE=true`
- `ADMIN_BASE_URL=https://admin.wdpcs.in`
- `PUBLIC_SITE_ORIGINS=https://www.wdpcs.in`

In `js/cms-config.js` on the public website, set `apiBaseUrl` to the deployed HTTPS backend URL (e.g. `https://api.wdpcs.in`).

## 4. Security Verification Checklist
- [x] Excel files and `wdpcs_cms.sqlite` are stored strictly in gitignored `cms-portal/storage/`, never in public website folders.
- [x] No public bulk JSON, autocomplete, or unauthenticated database read of `dividend_records` exists.
- [x] Public `/api/public/dividend/search` requires exact server-side match of normalized `memberName` + `memberNumber` + `financialYear`, returns `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow, noarchive`, and enforces rate limiting + progressive verification challenge.
- [x] All monetary values are stored in integer paise (`dividend_amount_paise`) and formatted fixed-precision strings (`dividend_amount`).
- [x] All administrative actions are recorded in immutable `dividend_audit_logs` and `audit_logs`.
- [x] **Pre-Production Advisory**: Membership number + name verification is a basic protection mechanism. If membership numbers are publicly known or easily predictable, enable registered-mobile OTP verification before production release.
