\set ON_ERROR_STOP on
DO $$ BEGIN
  IF to_regclass('build_control.coordinator_capacity_revisions') IS NOT NULL
    OR to_regclass('build_control.coordinator_forward_recoveries') IS NOT NULL
    OR to_regprocedure('build_control.forward_recover_coordinator(jsonb)') IS NOT NULL
  THEN RAISE EXCEPTION 'CTRL003F objects survived rollback'; END IF;
END $$;
SELECT 'ctrl003f-absent-ok';
