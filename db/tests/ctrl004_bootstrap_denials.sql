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
 IF current_database()<>(CASE a WHEN 'absent' THEN 'postgres' WHEN 'primary-state' THEN 'ctrl003_ci' ELSE 'ctrl004_ci_denials' END) THEN RAISE EXCEPTION 'denial fixture target containment'; END IF;
 IF a<>'absent' AND (to_regnamespace('build_action') IS NULL OR to_regclass('build_control.schema_migrations') IS NULL) THEN RAISE EXCEPTION 'installed synthetic source required'; END IF;
END $$;
SELECT :'denial_action'='init' AS do_init, :'denial_action'='setup' AS do_setup, :'denial_action' IN('state','primary-state') AS do_state, :'denial_action'='release' AS do_release, :'denial_action'='restore' AS do_restore, :'denial_action'='absent' AS do_absent \gset
SELECT :'denial_action' IN('init','state','primary-state') AS do_snapshot \gset
\if :do_snapshot
-- Transactionally consistent full logical data/catalog/sequence/role observation.
-- The fixture schema and pg_temp instrumentation are excluded; all protected
-- build_control/build_action data and stable catalog properties are included.
-- Object addresses scope dependencies, descriptions, labels and initial ACLs.
CREATE FUNCTION pg_temp.ctrl004_denial_objects() RETURNS TABLE(classid oid,objid oid) LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 WITH ns AS (SELECT oid FROM pg_namespace WHERE nspname IN('build_control','build_action')),
 rel AS (SELECT oid FROM pg_class WHERE relnamespace IN(TABLE ns))
 SELECT 'pg_namespace'::regclass::oid,oid FROM ns
 UNION ALL SELECT 'pg_class'::regclass::oid,oid FROM rel
 UNION ALL SELECT 'pg_proc'::regclass::oid,oid FROM pg_proc WHERE pronamespace IN(TABLE ns)
 UNION ALL SELECT 'pg_type'::regclass::oid,oid FROM pg_type WHERE typnamespace IN(TABLE ns)
 UNION ALL SELECT 'pg_constraint'::regclass::oid,oid FROM pg_constraint WHERE connamespace IN(TABLE ns)
 UNION ALL SELECT 'pg_attrdef'::regclass::oid,oid FROM pg_attrdef WHERE adrelid IN(TABLE rel)
 UNION ALL SELECT 'pg_trigger'::regclass::oid,oid FROM pg_trigger WHERE tgrelid IN(TABLE rel)
 UNION ALL SELECT 'pg_policy'::regclass::oid,oid FROM pg_policy WHERE polrelid IN(TABLE rel)
 UNION ALL SELECT 'pg_rewrite'::regclass::oid,oid FROM pg_rewrite WHERE ev_class IN(TABLE rel)
 UNION ALL SELECT 'pg_default_acl'::regclass::oid,oid FROM pg_default_acl WHERE defaclnamespace IN(TABLE ns)
$$;
CREATE FUNCTION pg_temp.ctrl004_denial_payload() RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
#variable_conflict error
DECLARE v_relation record; rows jsonb; payload jsonb:='{}'; v_ns oid[]; v_rel oid[]; v_types oid[];
BEGIN
 SELECT array_agg(n.oid ORDER BY n.oid) INTO v_ns FROM pg_namespace n WHERE n.nspname IN('build_control','build_action');
 SELECT array_agg(c.oid ORDER BY c.oid) INTO v_rel FROM pg_class c WHERE c.relnamespace=ANY(v_ns);
 SELECT array_agg(t.oid ORDER BY t.oid) INTO v_types FROM pg_type t WHERE t.typnamespace=ANY(v_ns);
 FOR v_relation IN SELECT n.nspname,c.relname,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN('build_control','build_action') AND c.relkind IN('r','p','S') ORDER BY n.nspname,c.relname LOOP
  IF v_relation.relkind='S' THEN
   EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(''last_value'',last_value,''log_cnt'',log_cnt,''is_called'',is_called) ORDER BY last_value,log_cnt,is_called),''[]''::jsonb) FROM %I.%I',v_relation.nspname,v_relation.relname) INTO rows;
  ELSE
   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',v_relation.nspname,v_relation.relname) INTO rows;
  END IF;
  payload:=payload||jsonb_build_object('data:'||v_relation.nspname||'.'||v_relation.relname,rows);
 END LOOP;
 SELECT payload||jsonb_build_object('schemas',jsonb_agg(to_jsonb(n) ORDER BY n.nspname)) INTO payload FROM pg_namespace n WHERE n.nspname IN('build_control','build_action');
 SELECT payload||jsonb_build_object('relations',jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relkind,c.relnamespace,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.relreplident,c.reloptions,c.relpersistence) ORDER BY c.oid)) INTO payload FROM pg_class c WHERE c.relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('attributes',jsonb_agg(to_jsonb(a) ORDER BY a.attrelid,a.attnum)) INTO payload FROM pg_attribute a WHERE a.attrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('defaults',coalesce(jsonb_agg(jsonb_build_array(d.adrelid,d.adnum,pg_get_expr(d.adbin,d.adrelid)) ORDER BY d.adrelid,d.adnum),'[]')) INTO payload FROM pg_attrdef d WHERE d.adrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('functions',jsonb_agg(jsonb_build_array(p.oid,pg_get_functiondef(p.oid),to_jsonb(p)) ORDER BY p.oid)) INTO payload FROM pg_proc p WHERE p.pronamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('constraints',jsonb_agg(to_jsonb(c) ORDER BY c.oid)) INTO payload FROM pg_constraint c WHERE c.connamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('indexes',jsonb_agg(to_jsonb(i) ORDER BY i.indexrelid)) INTO payload FROM pg_index i WHERE i.indrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('policies',coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.oid),'[]')) INTO payload FROM pg_policy p WHERE p.polrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('triggers',jsonb_agg(to_jsonb(t) ORDER BY t.oid)) INTO payload FROM pg_trigger t WHERE t.tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace IN('build_control'::regnamespace,'build_action'::regnamespace));
 SELECT payload||jsonb_build_object('default_acls',coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.oid),'[]')) INTO payload FROM pg_default_acl d WHERE d.defaclnamespace IN('build_control'::regnamespace,'build_action'::regnamespace);
 SELECT payload||jsonb_build_object('roles',jsonb_agg(to_jsonb(role_row) ORDER BY role_row.oid)) INTO payload FROM pg_roles role_row;
 SELECT payload||jsonb_build_object('memberships',coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.oid),'[]')) INTO payload FROM pg_auth_members m;
 SELECT payload||jsonb_build_object('sequence_config',coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.seqrelid),'[]')) INTO payload FROM pg_sequence s WHERE s.seqrelid=ANY(v_rel);
 SELECT payload||jsonb_build_object('global_default_acls',coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.oid),'[]')) INTO payload FROM pg_default_acl d WHERE d.defaclnamespace=0;
 -- Effective postgres/global/table ACL, including hard-wired baseline when absent.
 -- This exact component is included in the complete digest and sensitivity output.
 SELECT payload||jsonb_build_object('postgres_global_table_acl',coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]')) INTO payload
 FROM aclexplode(coalesce((SELECT d.defaclacl FROM pg_default_acl d WHERE d.defaclnamespace=0 AND d.defaclrole='postgres'::regrole AND d.defaclobjtype='r'),acldefault('r','postgres'::regrole))) a;
 SELECT payload||jsonb_build_object('relation_definitions',coalesce(jsonb_agg(to_jsonb(c)-ARRAY['relfilenode','relpages','reltuples','relallvisible','relfrozenxid','relminmxid','reltoastrelid'] ORDER BY c.oid),'[]')) INTO payload FROM pg_class c WHERE c.oid=ANY(v_rel);
 SELECT payload||jsonb_build_object('types',coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.oid),'[]')) INTO payload FROM pg_type t WHERE t.oid=ANY(v_types);
 SELECT payload||jsonb_build_object('enums',coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.oid),'[]')) INTO payload FROM pg_enum e WHERE e.enumtypid=ANY(v_types);
 SELECT payload||jsonb_build_object('ranges',coalesce(jsonb_agg(to_jsonb(rg) ORDER BY rg.rngtypid),'[]')) INTO payload FROM pg_range rg WHERE rg.rngtypid=ANY(v_types) OR rg.rngmultitypid=ANY(v_types);
 SELECT payload||jsonb_build_object('rewrite_rules',coalesce(jsonb_agg(to_jsonb(rw) ORDER BY rw.oid),'[]')) INTO payload FROM pg_rewrite rw WHERE rw.ev_class=ANY(v_rel);
 SELECT payload||jsonb_build_object('inheritance',coalesce(jsonb_agg(to_jsonb(ih) ORDER BY ih.inhrelid,ih.inhseqno),'[]')) INTO payload FROM pg_inherits ih WHERE ih.inhrelid=ANY(v_rel) OR ih.inhparent=ANY(v_rel);
 SELECT payload||jsonb_build_object('partitioning',coalesce(jsonb_agg(to_jsonb(pt) ORDER BY pt.partrelid),'[]')) INTO payload FROM pg_partitioned_table pt WHERE pt.partrelid=ANY(v_rel);
 SELECT payload||jsonb_build_object('dependencies',coalesce(jsonb_agg(to_jsonb(dep) ORDER BY dep.classid,dep.objid,dep.objsubid,dep.refclassid,dep.refobjid,dep.refobjsubid,dep.deptype),'[]')) INTO payload FROM pg_depend dep WHERE EXISTS(SELECT FROM pg_temp.ctrl004_denial_objects() obj WHERE (obj.classid=dep.classid AND obj.objid=dep.objid) OR (obj.classid=dep.refclassid AND obj.objid=dep.refobjid));
 SELECT payload||jsonb_build_object('shared_dependencies',coalesce(jsonb_agg(to_jsonb(sd) ORDER BY sd.dbid,sd.classid,sd.objid,sd.objsubid,sd.refclassid,sd.refobjid,sd.deptype),'[]')) INTO payload FROM pg_shdepend sd WHERE sd.dbid=(SELECT db.oid FROM pg_database db WHERE db.datname=current_database()) AND EXISTS(SELECT FROM pg_temp.ctrl004_denial_objects() obj WHERE obj.classid=sd.classid AND obj.objid=sd.objid);
 SELECT payload||jsonb_build_object('descriptions',coalesce(jsonb_agg(to_jsonb(ds) ORDER BY ds.classoid,ds.objoid,ds.objsubid),'[]')) INTO payload FROM pg_description ds WHERE EXISTS(SELECT FROM pg_temp.ctrl004_denial_objects() obj WHERE obj.classid=ds.classoid AND obj.objid=ds.objoid);
 SELECT payload||jsonb_build_object('security_labels',coalesce(jsonb_agg(to_jsonb(sl) ORDER BY sl.classoid,sl.objoid,sl.objsubid,sl.provider),'[]')) INTO payload FROM pg_seclabel sl WHERE EXISTS(SELECT FROM pg_temp.ctrl004_denial_objects() obj WHERE obj.classid=sl.classoid AND obj.objid=sl.objoid);
 SELECT payload||jsonb_build_object('initial_privileges',coalesce(jsonb_agg(to_jsonb(ip) ORDER BY ip.classoid,ip.objoid,ip.objsubid),'[]')) INTO payload FROM pg_init_privs ip WHERE EXISTS(SELECT FROM pg_temp.ctrl004_denial_objects() obj WHERE obj.classid=ip.classoid AND obj.objid=ip.objoid);
 SELECT payload||jsonb_build_object('database_role_settings',coalesce(jsonb_agg(to_jsonb(st) ORDER BY st.setdatabase,st.setrole),'[]')) INTO payload FROM pg_db_role_setting st WHERE st.setdatabase=0 OR st.setdatabase=(SELECT db.oid FROM pg_database db WHERE db.datname=current_database());
 SELECT payload||jsonb_build_object('database_definition',to_jsonb(db)-ARRAY['datfrozenxid','datminmxid']) INTO payload FROM pg_database db WHERE db.datname=current_database();
 SELECT payload||jsonb_build_object('tablespaces',coalesce(jsonb_agg(to_jsonb(sp) ORDER BY sp.oid),'[]')) INTO payload FROM pg_tablespace sp WHERE sp.oid IN(SELECT db.dattablespace FROM pg_database db WHERE db.datname=current_database()) OR sp.oid IN(SELECT c.reltablespace FROM pg_class c WHERE c.oid=ANY(v_rel));
 SELECT payload||jsonb_build_object('languages',coalesce(jsonb_agg(to_jsonb(lg) ORDER BY lg.oid),'[]')) INTO payload FROM pg_language lg WHERE lg.oid IN(SELECT p.prolang FROM pg_proc p WHERE p.pronamespace=ANY(v_ns));
 SELECT payload||jsonb_build_object('parameter_acls',coalesce(jsonb_agg(to_jsonb(pa) ORDER BY pa.oid),'[]')) INTO payload FROM pg_parameter_acl pa;
 -- Unsupported object classes are absent in this exact finite synthetic schema.
 -- Reject rather than silently omit their state or invoke unsafe deparsers.
 IF EXISTS(SELECT FROM pg_class c WHERE c.oid=ANY(v_rel) AND c.relkind NOT IN('r','p','S','i','I','v'))
 OR EXISTS(SELECT FROM pg_proc p WHERE p.pronamespace=ANY(v_ns) AND p.prokind NOT IN('f','p'))
 OR EXISTS(SELECT FROM pg_operator o WHERE o.oprnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_opclass o WHERE o.opcnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_opfamily o WHERE o.opfnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_collation o WHERE o.collnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_conversion o WHERE o.connamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_ts_config o WHERE o.cfgnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_ts_dict o WHERE o.dictnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_ts_parser o WHERE o.prsnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_ts_template o WHERE o.tmplnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_statistic_ext o WHERE o.stxnamespace=ANY(v_ns) OR o.stxrelid=ANY(v_rel))
 OR EXISTS(SELECT FROM pg_cast o WHERE o.castsource=ANY(v_types) OR o.casttarget=ANY(v_types))
 OR EXISTS(SELECT FROM pg_transform o WHERE o.trftype=ANY(v_types))
 OR EXISTS(SELECT FROM pg_extension o WHERE o.extnamespace=ANY(v_ns))
 OR EXISTS(SELECT FROM pg_event_trigger)
 OR EXISTS(SELECT FROM pg_publication)
 OR EXISTS(SELECT FROM pg_subscription)
 THEN RAISE EXCEPTION 'unsupported protected logical catalog class'; END IF;
 RETURN payload;
END $$;
CREATE FUNCTION pg_temp.ctrl004_denial_state() RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 RETURN encode(sha256(convert_to(pg_temp.ctrl004_denial_payload()::text,'UTF8')),'hex');
END $$;
\endif
\if :do_init
BEGIN;
CREATE SCHEMA ctrl004_denial_fixture;
REVOKE ALL ON SCHEMA ctrl004_denial_fixture FROM PUBLIC;
CREATE TABLE ctrl004_denial_fixture.saved_migrations AS TABLE build_control.schema_migrations;
CREATE TABLE ctrl004_denial_fixture.case_state (singleton boolean PRIMARY KEY CHECK(singleton), active_case text NOT NULL);
INSERT INTO ctrl004_denial_fixture.case_state VALUES(true,'NONE');
DO $$ BEGIN IF (SELECT count(*) FROM ctrl004_denial_fixture.saved_migrations)<>4 THEN RAISE EXCEPTION 'four installed migration rows required'; END IF; END $$;
COMMIT;
-- Fixed init-only probes. Baselines survive real ROLLBACK in excluded pg_temp.
CREATE TEMP TABLE ctrl004_sensitivity_baseline (probe text PRIMARY KEY,payload jsonb NOT NULL);
INSERT INTO pg_temp.ctrl004_sensitivity_baseline VALUES('sequence',pg_temp.ctrl004_denial_payload());
SELECT 'ctrl004-sensitivity-sequence-baseline:'||jsonb_build_object('digest',encode(sha256(convert_to(payload::text,'UTF8')),'hex'),'sequence_config',payload->'sequence_config','sequence_row',payload->'data:build_control.coordinator_fence_tokens')::text FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='sequence';
BEGIN ISOLATION LEVEL REPEATABLE READ;
DO $$
DECLARE v_baseline jsonb; v_index integer; v_mutated jsonb; v_expected jsonb;
BEGIN
 SELECT payload INTO STRICT v_baseline FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='sequence';
 IF pg_temp.ctrl004_denial_payload() IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'sequence baseline changed'; END IF;
 SELECT (s.ordinality-1)::integer INTO STRICT v_index FROM jsonb_array_elements(v_baseline->'sequence_config') WITH ORDINALITY s(value,ordinality) WHERE (s.value->>'seqrelid')::oid='build_control.coordinator_fence_tokens'::regclass;
 IF v_baseline#>ARRAY['sequence_config',v_index::text,'seqcache'] IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'sequence cache1 baseline required'; END IF;
 IF jsonb_array_length(v_baseline->'data:build_control.coordinator_fence_tokens')<>1 THEN RAISE EXCEPTION 'one sequence row required'; END IF;
 ALTER SEQUENCE build_control.coordinator_fence_tokens CACHE 2;
 v_mutated:=pg_temp.ctrl004_denial_payload();
 v_expected:=jsonb_set(v_baseline,ARRAY['sequence_config',v_index::text,'seqcache'],'2'::jsonb);
 -- PG17.11 CACHE change transactionally rewrites sequence storage and resets log_cnt.
 v_expected:=jsonb_set(v_expected,ARRAY['data:build_control.coordinator_fence_tokens','0','log_cnt'],'0'::jsonb);
 IF v_mutated IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'sequence sensitivity unexpected logical delta'; END IF;
 IF v_mutated#>ARRAY['data:build_control.coordinator_fence_tokens','0','last_value'] IS DISTINCT FROM v_baseline#>ARRAY['data:build_control.coordinator_fence_tokens','0','last_value'] OR v_mutated#>ARRAY['data:build_control.coordinator_fence_tokens','0','is_called'] IS DISTINCT FROM v_baseline#>ARRAY['data:build_control.coordinator_fence_tokens','0','is_called'] THEN RAISE EXCEPTION 'sequence position changed'; END IF;
 IF encode(sha256(convert_to(v_mutated::text,'UTF8')),'hex')=encode(sha256(convert_to(v_baseline::text,'UTF8')),'hex') THEN RAISE EXCEPTION 'sequence digest insensitive'; END IF;
 RAISE NOTICE 'ctrl004-sensitivity-sequence-mutated:%',jsonb_build_object('digest',encode(sha256(convert_to(v_mutated::text,'UTF8')),'hex'),'sequence_config',v_mutated->'sequence_config','sequence_row',v_mutated->'data:build_control.coordinator_fence_tokens');
END $$;
ROLLBACK;
DO $$
DECLARE v_baseline jsonb; v_restored jsonb;
BEGIN
 SELECT payload INTO STRICT v_baseline FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='sequence';
 v_restored:=pg_temp.ctrl004_denial_payload();
 IF v_restored IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'sequence rollback full logical mismatch'; END IF;
 RAISE NOTICE 'ctrl004-sensitivity-sequence-restored:%',jsonb_build_object('digest',encode(sha256(convert_to(v_restored::text,'UTF8')),'hex'),'sequence_config',v_restored->'sequence_config','sequence_row',v_restored->'data:build_control.coordinator_fence_tokens');
END $$;
SELECT 'ctrl004-sensitivity-sequence-ok';
INSERT INTO pg_temp.ctrl004_sensitivity_baseline VALUES('default-acl',pg_temp.ctrl004_denial_payload());
SELECT 'ctrl004-sensitivity-default-acl-baseline:'||jsonb_build_object('digest',encode(sha256(convert_to(payload::text,'UTF8')),'hex'),'global_default_acls',payload->'global_default_acls','postgres_global_table_acl',payload->'postgres_global_table_acl')::text FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='default-acl';
BEGIN ISOLATION LEVEL REPEATABLE READ;
DO $$
DECLARE v_baseline jsonb; v_mutated jsonb; v_added jsonb; v_public_acl jsonb:=jsonb_build_object('grantor','postgres'::regrole::oid,'grantee',0::oid,'privilege_type','SELECT','is_grantable',false);
BEGIN
 SELECT payload INTO STRICT v_baseline FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='default-acl';
 IF pg_temp.ctrl004_denial_payload() IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'default ACL baseline changed'; END IF;
 -- Stronger baseline: no postgres global table-class override exists at all.
 IF EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') d(value) WHERE (d.value->>'defaclrole')::oid='postgres'::regrole AND d.value->>'defaclobjtype'='r') OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') a(value) WHERE (a.value->>'grantee')::oid=0) THEN RAISE EXCEPTION 'postgres global table PUBLIC grant absence required'; END IF;
 ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO PUBLIC;
 v_mutated:=pg_temp.ctrl004_denial_payload();
 IF jsonb_array_length(v_mutated->'postgres_global_table_acl')<>jsonb_array_length(v_baseline->'postgres_global_table_acl')+1 OR (SELECT count(*) FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') a(value) WHERE a.value=v_public_acl)<>1 OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') b(value) WHERE (SELECT count(*) FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') m(value) WHERE m.value=b.value)<>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') x(value) WHERE x.value=b.value)) OR EXISTS(SELECT FROM jsonb_array_elements(v_mutated->'postgres_global_table_acl') m(value) WHERE m.value IS DISTINCT FROM v_public_acl AND NOT EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'postgres_global_table_acl') b(value) WHERE b.value=m.value)) THEN RAISE EXCEPTION 'global ACL exact PUBLIC SELECT delta required'; END IF;
 SELECT d.value INTO STRICT v_added FROM jsonb_array_elements(v_mutated->'global_default_acls') d(value) WHERE (d.value->>'defaclrole')::oid='postgres'::regrole AND d.value->>'defaclobjtype'='r';
 IF v_added->'defaclnamespace' IS DISTINCT FROM to_jsonb(0::oid) THEN RAISE EXCEPTION 'global namespace zero required'; END IF;
 IF jsonb_array_length(v_mutated->'global_default_acls')<>jsonb_array_length(v_baseline->'global_default_acls')+1 OR EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') b(value) WHERE (SELECT count(*) FROM jsonb_array_elements(v_mutated->'global_default_acls') m(value) WHERE m.value=b.value)<>(SELECT count(*) FROM jsonb_array_elements(v_baseline->'global_default_acls') x(value) WHERE x.value=b.value)) OR EXISTS(SELECT FROM jsonb_array_elements(v_mutated->'global_default_acls') m(value) WHERE m.value IS DISTINCT FROM v_added AND NOT EXISTS(SELECT FROM jsonb_array_elements(v_baseline->'global_default_acls') b(value) WHERE b.value=m.value)) OR (v_mutated-ARRAY['global_default_acls','postgres_global_table_acl']) IS DISTINCT FROM (v_baseline-ARRAY['global_default_acls','postgres_global_table_acl']) THEN RAISE EXCEPTION 'default ACL altered protected existing state'; END IF;
 IF encode(sha256(convert_to(v_mutated::text,'UTF8')),'hex')=encode(sha256(convert_to(v_baseline::text,'UTF8')),'hex') THEN RAISE EXCEPTION 'global ACL digest insensitive'; END IF;
 RAISE NOTICE 'ctrl004-sensitivity-default-acl-mutated:%',jsonb_build_object('digest',encode(sha256(convert_to(v_mutated::text,'UTF8')),'hex'),'global_default_acls',v_mutated->'global_default_acls','postgres_global_table_acl',v_mutated->'postgres_global_table_acl');
END $$;
ROLLBACK;
DO $$
DECLARE v_baseline jsonb; v_restored jsonb;
BEGIN
 SELECT payload INTO STRICT v_baseline FROM pg_temp.ctrl004_sensitivity_baseline WHERE probe='default-acl';
 v_restored:=pg_temp.ctrl004_denial_payload();
 IF v_restored IS DISTINCT FROM v_baseline THEN RAISE EXCEPTION 'default ACL rollback full logical mismatch'; END IF;
 RAISE NOTICE 'ctrl004-sensitivity-default-acl-restored:%',jsonb_build_object('digest',encode(sha256(convert_to(v_restored::text,'UTF8')),'hex'),'global_default_acls',v_restored->'global_default_acls','postgres_global_table_acl',v_restored->'postgres_global_table_acl');
END $$;
SELECT 'ctrl004-sensitivity-default-acl-ok';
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
