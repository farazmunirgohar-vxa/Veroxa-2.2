\set ON_ERROR_STOP on
DO $$
DECLARE n integer;
BEGIN
  IF (SELECT count(*) FROM build_control.schema_migrations
      WHERE migration_id='005_build_control_forward_coordinator_recovery'
        AND source_path='db/migrations/005a_build_control_forward_coordinator_recovery.sql')<>1
  THEN RAISE EXCEPTION 'CTRL003F exact migration ledger row missing'; END IF;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
  WHERE ns.nspname='build_control' AND c.relname IN('coordinator_capacity_revisions','coordinator_forward_recoveries')
    AND c.relrowsecurity AND NOT c.relforcerowsecurity
    AND pg_get_userbyid(c.relowner)='veroxa_coordinator_guardian';
  IF n<>2 THEN RAISE EXCEPTION 'CTRL003F guardian ownership or row security mismatch'; END IF;
  IF has_schema_privilege('public','build_control','USAGE')
    OR has_function_privilege('public','build_control.admit_coordinator_capacity_revision(jsonb)','EXECUTE')
    OR has_function_privilege('public','build_control.forward_recover_coordinator(jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'PUBLIC CTRL003F access detected'; END IF;
  IF has_table_privilege('veroxa_coordinator_guardian','build_action.principals','SELECT')
  THEN RAISE EXCEPTION 'coordinator guardian must not bypass accepted principal-table RLS'; END IF;
  IF NOT has_function_privilege('veroxa_action_issuer','build_control.admit_coordinator_capacity_revision(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_actor','build_control.forward_recover_coordinator(jsonb)','EXECUTE')
    OR NOT has_schema_privilege('veroxa_action_issuer','build_control','USAGE')
    OR NOT has_schema_privilege('veroxa_action_actor','build_control','USAGE')
    OR NOT has_schema_privilege('veroxa_coordinator_guardian','build_action','USAGE')
    OR NOT has_schema_privilege('veroxa_coordinator_guardian','build_execution','USAGE')
  THEN RAISE EXCEPTION 'authenticated CTRL003F API grants missing'; END IF;
  IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace
      WHERE ns.nspname='build_control' AND c.relname IN('coordinator_capacity_revisions','coordinator_forward_recoveries')
        AND NOT t.tgisinternal AND t.tgname LIKE '%reject_%')<>4
  THEN RAISE EXCEPTION 'append-only/sensitive triggers missing'; END IF;
  IF NOT EXISTS(SELECT FROM pg_constraint
      WHERE conrelid='build_control.coordinator_leases'::regclass
        AND conname='coordinator_leases_identities'
        AND pg_get_constraintdef(oid) LIKE '%coord-acquire:%')
    OR NOT EXISTS(SELECT FROM information_schema.columns
      WHERE table_schema='build_control' AND table_name='coordinator_forward_recoveries'
        AND column_name='lease_acquisition_key' AND is_nullable='NO')
  THEN RAISE EXCEPTION 'inherited acquisition namespace or receipt binding missing'; END IF;
  IF NOT EXISTS(SELECT FROM pg_constraint
      WHERE conrelid='build_control.coordinator_capacity_revisions'::regclass
        AND confrelid='build_action.principals'::regclass
        AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (successor_principal_id)%')
  THEN RAISE EXCEPTION 'successor principal existence foreign key missing'; END IF;
  IF EXISTS(SELECT FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='build_control' AND p.proname IN('admit_coordinator_capacity_revision','forward_recover_coordinator')
      AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, build_control, build_action'=ANY(p.proconfig))))
  THEN RAISE EXCEPTION 'CTRL003F fixed search path missing'; END IF;
END $$;
SELECT 'ctrl003f-catalog-ok';
