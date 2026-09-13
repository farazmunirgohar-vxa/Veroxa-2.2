\set ON_ERROR_STOP on
\set VERBOSITY verbose
\if :{?denial_action}
\else
DO $$ BEGIN RAISE EXCEPTION 'missing closed denial action'; END $$;
\endif
\if :{?denial_case}
\else
DO $$ BEGIN RAISE EXCEPTION 'missing closed denial case'; END $$;
\endif
SELECT set_config('ctrl004.denial_action',:'denial_action',false),set_config('ctrl004.denial_case',:'denial_case',false);
-- No caller SQL, object name, path, target, or authority input is accepted.
DO $$
DECLARE a text:=current_setting('ctrl004.denial_action'); c text:=current_setting('ctrl004.denial_case');
BEGIN
 IF session_user<>'postgres' OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'denial fixture execution context'; END IF;
 IF a NOT IN('init','setup','state','release','restore','absent','primary-state') THEN RAISE EXCEPTION 'unknown closed denial action'; END IF;
 IF c NOT IN('NONE','missing-checksum-001','missing-checksum-002','missing-checksum-003','missing-checksum-004','wrong-checksum-001','wrong-checksum-002','wrong-checksum-003','wrong-checksum-004','missing-predecessor-001','missing-predecessor-002','missing-predecessor-003','positive-noop') THEN RAISE EXCEPTION 'unknown closed denial case'; END IF;
 IF (a IN('setup','restore') AND c='NONE') OR (a NOT IN('setup','restore') AND c<>'NONE') THEN RAISE EXCEPTION 'case/action mismatch'; END IF;
 IF current_database()<>CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END THEN RAISE EXCEPTION 'denial fixture target containment'; END IF;
 IF a<>'absent' AND (to_regnamespace('build_action') IS NULL OR to_regclass('build_control.schema_migrations') IS NULL) THEN RAISE EXCEPTION 'installed synthetic source required'; END IF;
END $$;
SELECT :'denial_action'='init' AS do_init, :'denial_action'='setup' AS do_setup, :'denial_action' IN('state','primary-state') AS do_state, :'denial_action'='release' AS do_release, :'denial_action'='restore' AS do_restore, :'denial_action'='absent' AS do_absent \gset
\if :do_init
BEGIN;
CREATE SCHEMA ctrl004_denial_fixture;
REVOKE ALL ON SCHEMA ctrl004_denial_fixture FROM PUBLIC;
CREATE TABLE ctrl004_denial_fixture.saved_migrations AS TABLE build_control.schema_migrations;
CREATE TABLE ctrl004_denial_fixture.case_state (singleton boolean PRIMARY KEY CHECK(singleton), active_case text NOT NULL);
INSERT INTO ctrl004_denial_fixture.case_state VALUES(true,'NONE');
DO $$ BEGIN IF (SELECT count(*) FROM ctrl004_denial_fixture.saved_migrations)<>4 THEN RAISE EXCEPTION 'four installed migration rows required'; END IF; END $$;
COMMIT;
SELECT 'ctrl004-denial-init-ok';
\endif
\if :do_setup
BEGIN;
DO $$
DECLARE c text:=current_setting('ctrl004.denial_case'); target text; affected integer;
BEGIN
 IF (SELECT active_case FROM ctrl004_denial_fixture.case_state WHERE singleton) IS DISTINCT FROM 'NONE' THEN RAISE EXCEPTION 'prior denial case was not restored'; END IF;
 IF EXISTS((TABLE build_control.schema_migrations EXCEPT TABLE ctrl004_denial_fixture.saved_migrations) UNION ALL (TABLE ctrl004_denial_fixture.saved_migrations EXCEPT TABLE build_control.schema_migrations)) THEN RAISE EXCEPTION 'setup baseline migration mismatch'; END IF;
 target:=CASE c WHEN 'missing-predecessor-001' THEN '001_build_control_ctrl001' WHEN 'missing-predecessor-002' THEN '002_build_control_program_dag' WHEN 'missing-predecessor-003' THEN '003_build_control_coordinator_safety' ELSE NULL END;
 IF target IS NOT NULL THEN
  ALTER TABLE build_control.schema_migrations DISABLE TRIGGER USER;
  DELETE FROM build_control.schema_migrations WHERE migration_id=target;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'exact predecessor fixture row required'; END IF;
  ALTER TABLE build_control.schema_migrations ENABLE TRIGGER USER;
 END IF;
 UPDATE ctrl004_denial_fixture.case_state SET active_case=c WHERE singleton;
END $$;
COMMIT;
SELECT 'ctrl004-denial-setup-ok';
\endif
\if :do_state
-- Transactionally consistent full logical data/catalog/sequence/role observation.
-- The fixture schema and pg_temp instrumentation are excluded; all protected
-- build_control/build_action data and stable catalog properties are included.
CREATE FUNCTION pg_temp.ctrl004_denial_state() RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; rows jsonb; payload jsonb:='{}';
BEGIN
 FOR r IN SELECT n.nspname,c.relname,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN('build_control','build_action') AND c.relkind IN('r','p','S') ORDER BY n.nspname,c.relname LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',r.nspname,r.relname) INTO rows;
  payload:=payload||jsonb_build_object('data:'||r.nspname||'.'||r.relname,rows);
 END LOOP;
 SELECT payload||jsonb_build_object('schemas',jsonb_agg(to_jsonb(n) ORDER BY n.nspname)) INTO payload FROM pg_namespace n WHERE n.nspname IN('build_control','build_action');
 SELECT payload||jsonb_build_object('relations',jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relkind,c.relnamespace,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.relreplident,c.reloptions,c.relpersistence) ORDER BY c.oid)) INTO payload FROM pg_class c WHERE c.relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('attributes',jsonb_agg(to_jsonb(a) ORDER BY a.attrelid,a.attnum)) INTO payload FROM pg_attribute a WHERE a.attrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('defaults',coalesce(jsonb_agg(jsonb_build_array(d.adrelid,d.adnum,pg_get_expr(d.adbin,d.adrelid)) ORDER BY d.adrelid,d.adnum),'[]')) INTO payload FROM pg_attrdef d WHERE d.adrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('functions',jsonb_agg(jsonb_build_array(p.oid,pg_get_functiondef(p.oid),p.proowner,p.proacl,p.proconfig) ORDER BY p.oid)) INTO payload FROM pg_proc p WHERE p.pronamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('constraints',jsonb_agg(to_jsonb(c) ORDER BY c.oid)) INTO payload FROM pg_constraint c WHERE c.connamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('indexes',jsonb_agg(to_jsonb(i) ORDER BY i.indexrelid)) INTO payload FROM pg_index i WHERE i.indrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('policies',coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.oid),'[]')) INTO payload FROM pg_policy p WHERE p.polrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('triggers',jsonb_agg(to_jsonb(t) ORDER BY t.oid)) INTO payload FROM pg_trigger t WHERE t.tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('default_acls',coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.oid),'[]')) INTO payload FROM pg_default_acl d WHERE d.defaclnamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('roles',jsonb_agg(to_jsonb(r) ORDER BY r.oid)) INTO payload FROM pg_roles r;
 SELECT payload||jsonb_build_object('memberships',coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.oid),'[]')) INTO payload FROM pg_auth_members m;
 RETURN encode(sha256(convert_to(payload::text,'UTF8')),'hex');
END $$;
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT 'ctrl004-denial-state:'||pg_temp.ctrl004_denial_state();
ROLLBACK;
\endif
\if :do_release
BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend') THEN RAISE EXCEPTION 'denial backend or transaction remains'; END IF;
 IF EXISTS(SELECT FROM pg_prepared_xacts WHERE database=current_database()) THEN RAISE EXCEPTION 'prepared denial transaction remains'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('veroxa-2.2/build-control/CTRL-004',0)) THEN RAISE EXCEPTION 'bootstrap advisory lock remains'; END IF;
END $$;
ROLLBACK;
SELECT 'ctrl004-denial-release-ok';
\endif
\if :do_restore
BEGIN;
DO $$ BEGIN
 IF (SELECT active_case FROM ctrl004_denial_fixture.case_state WHERE singleton) IS DISTINCT FROM current_setting('ctrl004.denial_case') THEN RAISE EXCEPTION 'restore case mismatch'; END IF;
 ALTER TABLE build_control.schema_migrations DISABLE TRIGGER USER;
 INSERT INTO build_control.schema_migrations SELECT s.* FROM ctrl004_denial_fixture.saved_migrations s WHERE NOT EXISTS(SELECT FROM build_control.schema_migrations m WHERE m.migration_id=s.migration_id);
 ALTER TABLE build_control.schema_migrations ENABLE TRIGGER USER;
 IF EXISTS((TABLE build_control.schema_migrations EXCEPT TABLE ctrl004_denial_fixture.saved_migrations) UNION ALL (TABLE ctrl004_denial_fixture.saved_migrations EXCEPT TABLE build_control.schema_migrations)) THEN RAISE EXCEPTION 'restored migration mismatch'; END IF;
 UPDATE ctrl004_denial_fixture.case_state SET active_case='NONE' WHERE singleton;
END $$;
COMMIT;
SELECT 'ctrl004-denial-restore-ok';
\endif
\if :do_absent
DO $$ BEGIN IF EXISTS(SELECT FROM pg_database WHERE datname='ctrl004_ci_denials') OR EXISTS(SELECT FROM pg_stat_activity WHERE datname='ctrl004_ci_denials') OR EXISTS(SELECT FROM pg_prepared_xacts WHERE database='ctrl004_ci_denials') THEN RAISE EXCEPTION 'denial clone containment incomplete'; END IF; END $$;
SELECT 'ctrl004-denial-absent-ok';
\endif
