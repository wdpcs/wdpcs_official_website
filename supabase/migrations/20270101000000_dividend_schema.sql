-- ============================================================================
-- WDPCS Dividend Information System – Supabase PostgreSQL Migration
-- Wayanad District Police Co-operative Society Ltd. No. W 208
-- ============================================================================
-- Note: Zero real member records are included in this migration.
-- ============================================================================

-- 1. Administrator Role Assignments (linked to Supabase Auth users)
CREATE TABLE IF NOT EXISTS public.dividend_admin_roles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'financial_admin', 'viewer')),
  full_name TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Financial-Year Dividend Declarations
CREATE TABLE IF NOT EXISTS public.dividend_declarations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  financial_year TEXT NOT NULL UNIQUE,
  declaration_date TEXT NOT NULL DEFAULT '',
  distribution_start_date TEXT NOT NULL DEFAULT '',
  dividend_percentage TEXT DEFAULT NULL,
  announcement_title TEXT NOT NULL DEFAULT 'Dividend Declaration',
  announcement_description TEXT NOT NULL DEFAULT '',
  publication_status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (publication_status IN ('Draft', 'Published', 'Archived')),
  homepage_card_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  public_enquiry_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  active_import_id BIGINT DEFAULT NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Staged & Published Excel Import Batches
CREATE TABLE IF NOT EXISTS public.dividend_imports (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  declaration_id BIGINT NOT NULL REFERENCES public.dividend_declarations(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  total_records INTEGER NOT NULL DEFAULT 0,
  valid_records INTEGER NOT NULL DEFAULT 0,
  invalid_records INTEGER NOT NULL DEFAULT 0,
  duplicate_records INTEGER NOT NULL DEFAULT 0,
  total_dividend_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  import_status TEXT NOT NULL DEFAULT 'Staged'
    CHECK (import_status IN ('Staged', 'Published', 'Archived', 'Failed')),
  validation_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  staged_records_json JSONB DEFAULT NULL,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_dividend_imports_decl
  ON public.dividend_imports (declaration_id, id DESC);

-- 4. Confidential Member Dividend Records
CREATE TABLE IF NOT EXISTS public.dividend_records (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id BIGINT NOT NULL REFERENCES public.dividend_imports(id) ON DELETE CASCADE,
  member_number TEXT NOT NULL,
  member_name TEXT NOT NULL,
  normalised_member_name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  dividend_amount NUMERIC(12, 2) NOT NULL CHECK (dividend_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (import_id, member_number)
);

CREATE INDEX IF NOT EXISTS idx_dividend_records_lookup
  ON public.dividend_records (import_id, normalised_member_name, member_number);

CREATE INDEX IF NOT EXISTS idx_dividend_records_member_no
  ON public.dividend_records (import_id, member_number);

-- 5. Immutable Dividend Audit Trail
CREATE TABLE IF NOT EXISTS public.dividend_audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  administrator_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  administrator_name TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  import_id BIGINT REFERENCES public.dividend_imports(id) ON DELETE SET NULL,
  declaration_id BIGINT REFERENCES public.dividend_declarations(id) ON DELETE SET NULL,
  action_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  action_details JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_dividend_audit_ts
  ON public.dividend_audit_logs (action_timestamp DESC);

CREATE OR REPLACE FUNCTION public.prevent_dividend_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Dividend audit logs are immutable and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_dividend_audit_update ON public.dividend_audit_logs;
CREATE TRIGGER trg_prevent_dividend_audit_update
  BEFORE UPDATE OR DELETE ON public.dividend_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_dividend_audit_mutation();

-- 6. Persistent Rate Limiting & Abuse Tracking for Public Search
CREATE TABLE IF NOT EXISTS public.dividend_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  request_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.dividend_admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dividend_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dividend_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dividend_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dividend_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dividend_rate_limits ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke direct anonymous/authenticated table access to private tables.
-- All public & admin access goes through verified Supabase Edge Functions (service_role).
REVOKE ALL ON public.dividend_records FROM anon, authenticated;
REVOKE ALL ON public.dividend_imports FROM anon, authenticated;
REVOKE ALL ON public.dividend_audit_logs FROM anon, authenticated;
REVOKE ALL ON public.dividend_admin_roles FROM anon, authenticated;
REVOKE ALL ON public.dividend_rate_limits FROM anon, authenticated;
REVOKE ALL ON public.dividend_declarations FROM anon, authenticated;

-- ============================================================================
-- ATOMIC TRANSACTIONAL PUBLICATION & ROLLBACK FUNCTIONS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.publish_dividend_import(
  p_import_id BIGINT,
  p_admin_id UUID,
  p_admin_name TEXT,
  p_confirm_replace BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_imp public.dividend_imports%ROWTYPE;
  v_decl public.dividend_declarations%ROWTYPE;
  v_prev_import_id BIGINT;
BEGIN
  SELECT * INTO v_imp FROM public.dividend_imports WHERE id = p_import_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staged import not found';
  END IF;

  IF v_imp.import_status <> 'Staged' THEN
    RAISE EXCEPTION 'Cannot publish import with status %', v_imp.import_status;
  END IF;

  IF v_imp.invalid_records > 0 OR v_imp.valid_records <= 0 OR v_imp.staged_records_json IS NULL THEN
    RAISE EXCEPTION 'Publishing is blocked while validation errors exist or staged records are empty';
  END IF;

  SELECT * INTO v_decl FROM public.dividend_declarations WHERE id = v_imp.declaration_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent financial year declaration not found';
  END IF;

  v_prev_import_id := v_decl.active_import_id;
  IF v_prev_import_id IS NOT NULL AND NOT p_confirm_replace THEN
    RETURN jsonb_build_object(
      'ok', false,
      'requiresConfirmation', true,
      'error', format('Financial year %s already has a published dataset (Import #%s). Confirmation required.', v_decl.financial_year, v_prev_import_id)
    );
  END IF;

  IF v_prev_import_id IS NOT NULL THEN
    UPDATE public.dividend_imports
    SET import_status = 'Archived'
    WHERE id = v_prev_import_id;
  END IF;

  INSERT INTO public.dividend_records (
    import_id, member_number, member_name, normalised_member_name, address, dividend_amount
  )
  SELECT
    p_import_id,
    trim(rec->>'member_number'),
    trim(rec->>'member_name'),
    lower(regexp_replace(trim(rec->>'member_name'), '\s+', ' ', 'g')),
    COALESCE(trim(rec->>'address'), ''),
    (rec->>'dividend_amount')::NUMERIC(12, 2)
  FROM jsonb_array_elements(v_imp.staged_records_json) AS rec;

  UPDATE public.dividend_imports
  SET import_status = 'Published',
      published_at = now(),
      staged_records_json = NULL
  WHERE id = p_import_id;

  UPDATE public.dividend_declarations
  SET active_import_id = p_import_id,
      publication_status = 'Published',
      updated_by = p_admin_id,
      updated_at = now()
  WHERE id = v_decl.id;

  INSERT INTO public.dividend_audit_logs (
    administrator_id, administrator_name, action, import_id, declaration_id, action_details
  )
  VALUES (
    p_admin_id,
    COALESCE(NULLIF(p_admin_name, ''), 'admin'),
    'DATASET_PUBLISHED',
    p_import_id,
    v_decl.id,
    jsonb_build_object(
      'financialYear', v_decl.financial_year,
      'replacedImportId', v_prev_import_id,
      'totalRecords', v_imp.valid_records,
      'totalDividendAmount', v_imp.total_dividend_amount
    )
  );

  RETURN jsonb_build_object('ok', true, 'publishedImportId', p_import_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_dividend_import(
  p_import_id BIGINT,
  p_admin_id UUID,
  p_admin_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_imp public.dividend_imports%ROWTYPE;
  v_decl public.dividend_declarations%ROWTYPE;
  v_prev_import_id BIGINT;
  v_rec_count INTEGER;
BEGIN
  SELECT * INTO v_imp FROM public.dividend_imports WHERE id = p_import_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import record not found';
  END IF;

  IF v_imp.import_status <> 'Archived' THEN
    RAISE EXCEPTION 'Only previously published (Archived) datasets can be restored';
  END IF;

  SELECT COUNT(*) INTO v_rec_count FROM public.dividend_records WHERE import_id = p_import_id;
  IF v_rec_count = 0 THEN
    RAISE EXCEPTION 'No stored records found for archived import';
  END IF;

  SELECT * INTO v_decl FROM public.dividend_declarations WHERE id = v_imp.declaration_id FOR UPDATE;
  v_prev_import_id := v_decl.active_import_id;

  IF v_prev_import_id IS NOT NULL AND v_prev_import_id <> p_import_id THEN
    UPDATE public.dividend_imports SET import_status = 'Archived' WHERE id = v_prev_import_id;
  END IF;

  UPDATE public.dividend_imports
  SET import_status = 'Published',
      published_at = now()
  WHERE id = p_import_id;

  UPDATE public.dividend_declarations
  SET active_import_id = p_import_id,
      updated_by = p_admin_id,
      updated_at = now()
  WHERE id = v_decl.id;

  INSERT INTO public.dividend_audit_logs (
    administrator_id, administrator_name, action, import_id, declaration_id, action_details
  )
  VALUES (
    p_admin_id,
    COALESCE(NULLIF(p_admin_name, ''), 'admin'),
    'DATASET_RESTORED',
    p_import_id,
    v_decl.id,
    jsonb_build_object(
      'financialYear', v_decl.financial_year,
      'previousImportId', v_prev_import_id
    )
  );

  RETURN jsonb_build_object('ok', true, 'restoredImportId', p_import_id);
END;
$$;

-- Seed default 2025-2026 declaration metadata (zero member records)
INSERT INTO public.dividend_declarations (
  financial_year,
  declaration_date,
  distribution_start_date,
  dividend_percentage,
  announcement_title,
  announcement_description,
  publication_status,
  homepage_card_enabled,
  public_enquiry_enabled,
  active_import_id
)
VALUES (
  '2025–2026',
  '2026-12-11',
  '2026-12-15',
  NULL,
  'Dividend Declaration',
  'The Wayanad District Police Co-operative Society has declared the dividend for the financial year 2025–2026. Members can check their individual dividend details through our online enquiry facility.',
  'Published',
  TRUE,
  TRUE,
  NULL
)
ON CONFLICT (financial_year) DO NOTHING;
