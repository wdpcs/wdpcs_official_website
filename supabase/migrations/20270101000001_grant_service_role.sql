-- Ensure service_role has full access to dividend tables, sequences, and RPCs
-- while anon and authenticated remain strictly revoked.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE public.dividend_admin_roles TO service_role;
GRANT ALL ON TABLE public.dividend_declarations TO service_role;
GRANT ALL ON TABLE public.dividend_imports TO service_role;
GRANT ALL ON TABLE public.dividend_records TO service_role;
GRANT ALL ON TABLE public.dividend_audit_logs TO service_role;
GRANT ALL ON TABLE public.dividend_rate_limits TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION public.publish_dividend_import(BIGINT, UUID, TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.restore_dividend_import(BIGINT, UUID, TEXT) TO service_role;
