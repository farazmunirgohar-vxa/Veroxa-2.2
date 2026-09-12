\set ON_ERROR_STOP on
DO $$ BEGIN
 IF to_regnamespace('build_action') IS NOT NULL OR EXISTS(SELECT FROM pg_roles WHERE rolname IN('veroxa_action_guardian','veroxa_action_actor','veroxa_action_issuer','veroxa_action_attestor')) OR EXISTS(SELECT FROM build_control.schema_migrations WHERE migration_id='004_build_control_action_authority') THEN RAISE EXCEPTION 'CTRL004 rollback/absence proof failed'; END IF;
END $$;
SELECT 'ctrl004-absent-ok';
