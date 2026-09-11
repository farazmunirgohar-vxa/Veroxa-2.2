\set ON_ERROR_STOP on
DO $catalog$
DECLARE t record; f record; count_tables integer; allowed text[]; acl record;
BEGIN
 IF (SELECT nspowner::regrole::text FROM pg_namespace WHERE nspname='build_action') IS DISTINCT FROM 'veroxa_action_guardian' THEN RAISE EXCEPTION 'action schema owner'; END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname IN('veroxa_action_guardian','veroxa_action_issuer','veroxa_action_actor','veroxa_action_attestor') AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication OR rolbypassrls)) OR (SELECT count(*) FROM pg_roles WHERE rolname IN('veroxa_action_guardian','veroxa_action_issuer','veroxa_action_actor','veroxa_action_attestor'))<>4 THEN RAISE EXCEPTION 'action role flags'; END IF;
 IF EXISTS(SELECT FROM pg_auth_members WHERE roleid='veroxa_action_guardian'::regrole OR member='veroxa_action_guardian'::regrole) THEN RAISE EXCEPTION 'guardian membership forbidden'; END IF;
 IF EXISTS(SELECT FROM pg_policy WHERE polrelid IN(SELECT oid FROM pg_class WHERE relnamespace='build_action'::regnamespace)) THEN RAISE EXCEPTION 'unexpected RLS policy definition'; END IF;
 SELECT count(*) INTO count_tables FROM pg_class WHERE relnamespace='build_action'::regnamespace AND relkind='r';
 IF count_tables<>9 THEN RAISE EXCEPTION 'action table inventory'; END IF;
 FOR t IN SELECT * FROM pg_class WHERE relnamespace='build_action'::regnamespace AND relkind='r' LOOP
  IF t.relowner<>'veroxa_action_guardian'::regrole OR NOT t.relrowsecurity OR t.relforcerowsecurity THEN RAISE EXCEPTION 'action RLS/owner mismatch'; END IF;
  IF EXISTS(SELECT FROM aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) WHERE grantee<>t.relowner) THEN RAISE EXCEPTION 'unexpected action table grant'; END IF;
  IF t.relname<>'budgets' AND (SELECT count(*) FROM pg_trigger WHERE tgrelid=t.oid AND NOT tgisinternal AND tgenabled='O')<>2 THEN RAISE EXCEPTION 'immutable action triggers'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='build_action'::regnamespace)<>16 THEN RAISE EXCEPTION 'action function inventory'; END IF;
 FOR f IN SELECT * FROM pg_proc WHERE pronamespace='build_action'::regnamespace LOOP
  IF f.proowner<>'veroxa_action_guardian'::regrole OR NOT f.prosecdef OR NOT('search_path=pg_catalog, build_action'=ANY(f.proconfig)) THEN RAISE EXCEPTION 'action function context'; END IF;
  allowed:=CASE WHEN f.proname IN('issue_grant','record_consent','revoke_grant') THEN ARRAY['veroxa_action_guardian','veroxa_action_issuer'] WHEN f.proname='record_conditions' THEN ARRAY['veroxa_action_guardian','veroxa_action_attestor'] WHEN f.proname IN('decide','settle') THEN ARRAY['veroxa_action_guardian','veroxa_action_actor'] ELSE ARRAY['veroxa_action_guardian'] END;
  FOR acl IN SELECT * FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) LOOP
   IF acl.grantee=0 OR NOT(acl.grantee::regrole::text=ANY(allowed)) OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable THEN RAISE EXCEPTION 'unexpected function ACL'; END IF;
  END LOOP;
 END LOOP;
 IF (SELECT jsonb_agg(jsonb_build_array(action_name,action_class,units,consent_required,system_name,environment,parameter_keys) ORDER BY action_name) FROM build_action.registry) IS DISTINCT FROM '[ ["synthetic.checkpoint","C",3,true,"disposable-build-test","disposable",["fixture_sha256"]], ["synthetic.inspect","A",1,false,"disposable-build-test","disposable",["fixture_sha256"]], ["synthetic.prepare","B",2,true,"disposable-build-test","disposable",["fixture_sha256"]] ]'::jsonb THEN RAISE EXCEPTION 'closed registry mismatch'; END IF;
 IF has_function_privilege('veroxa_action_actor','build_action.check_request(jsonb,text)','EXECUTE') OR has_function_privilege('veroxa_action_issuer','build_action.principal(text)','EXECUTE') OR has_function_privilege('veroxa_action_guardian','build_control.coordinator_assert_mutation_context(text,text,text,bigint,bigint,bigint,text,integer,text,text,boolean)','EXECUTE') THEN RAISE EXCEPTION 'internal helper exposure'; END IF;
END $catalog$;
SELECT 'ctrl004-catalog-readback-ok';
