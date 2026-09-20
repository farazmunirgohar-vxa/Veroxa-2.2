\set ON_ERROR_STOP on
DO $$ BEGIN
  IF to_regnamespace('build_execution') IS NOT NULL
    OR EXISTS(SELECT FROM pg_roles WHERE rolname='veroxa_execution_guardian')
    OR to_regprocedure('build_action.ctrl005_binding_live(text,integer,text,text,text,text,integer,text,bigint)') IS NOT NULL
    OR to_regprocedure('build_control.ctrl005_outbox_binding(text,text,text,text,integer)') IS NOT NULL
    OR EXISTS(SELECT FROM build_control.schema_migrations WHERE migration_id='005_build_control_execution_atomic_pass') THEN
    RAISE EXCEPTION 'CTRL005 rollback/absence proof failed';
  END IF;
END $$;
SELECT 'ctrl005-absent-ok';
