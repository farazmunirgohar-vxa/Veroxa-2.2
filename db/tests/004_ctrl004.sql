\set ON_ERROR_STOP on
\set VERBOSITY verbose
SET TIME ZONE 'UTC';
BEGIN;
\ir ctrl004_helpers.sql
SELECT pg_temp.assert_true(NOT build_action.valid_at('2026-09-10T00:00:00Z','2026-09-10T01:00:00Z','2026-09-10T01:00:00Z') AND build_action.valid_at('2026-09-10T00:00:00Z','2026-09-10T01:00:00Z','2026-09-10T00:59:59.999999Z') AND NOT build_action.valid_at('2026-09-10T00:00:00Z','2026-09-10T01:00:00Z','2026-09-10T01:00:00.000001Z'),'exact expiry microsecond boundaries');
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT pg_temp.expect_failure($q$SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-FORGED-ISSUER')||'{"issuer_id":"PRINCIPAL-FORGED"}')$q$,'22023:invalid grant values or forged issuer');
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-POSITIVE-001'));
SELECT pg_temp.expect_failure($q$SELECT build_action.record_conditions('AUTH-POSITIVE-001',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('a',64))$q$,'42501:unauthenticated');
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-POSITIVE-001',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.record_consent('AUTH-POSITIVE-001',1,'CONSENT-PREPARE-001','PRINCIPAL-TEST-ACTOR','synthetic.prepare',jsonb_build_object('fixture_sha256',repeat('a',64)),clock_timestamp()+interval '5 minutes',repeat('c',64));
SELECT build_action.record_consent('AUTH-POSITIVE-001',1,'CONSENT-CHECKPOINT-001','PRINCIPAL-TEST-ACTOR','synthetic.checkpoint',jsonb_build_object('fixture_sha256',repeat('a',64)),clock_timestamp()+interval '5 minutes',repeat('c',64));
SELECT build_action.record_consent('AUTH-POSITIVE-001',1,'CONSENT-WRONG-PARAMS','PRINCIPAL-TEST-ACTOR','synthetic.prepare',jsonb_build_object('fixture_sha256',repeat('b',64)),clock_timestamp()+interval '5 minutes',repeat('c',64));
SELECT build_action.record_consent('AUTH-POSITIVE-001',1,'CONSENT-EXPIRES-001','PRINCIPAL-TEST-ACTOR','synthetic.prepare',jsonb_build_object('fixture_sha256',repeat('a',64)),clock_timestamp()+interval '200 milliseconds',repeat('c',64));
SELECT pg_temp.expect_failure($q$SELECT build_action.record_consent('AUTH-POSITIVE-001',2,'CONSENT-STALE-001','PRINCIPAL-TEST-ACTOR','synthetic.prepare',jsonb_build_object('fixture_sha256',repeat('a',64)),clock_timestamp()+interval '1 minute',repeat('c',64))$q$,'42501:consent authority denied');
SELECT pg_sleep(0.25);
RESET SESSION AUTHORIZATION;
SELECT pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-POSITIVE-A')::text AS request_a \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_true(build_action.decide(:'request_a'::jsonb)->>'state'='active','exact A allowed');
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-EXPIRED-CONSENT','synthetic.prepare','CONSENT-EXPIRES-001'),'expired consent','condition_failed');
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-WRONG-CONSENT','synthetic.prepare','CONSENT-WRONG-PARAMS'),'wrong consent parameters','condition_failed');
SELECT pg_temp.snapshot() AS before_replay \gset
SELECT pg_temp.assert_true(build_action.decide(:'request_a'::jsonb)->>'state'='active','exact A replay');
SELECT pg_temp.assert_true(pg_temp.snapshot()=:'before_replay','authorized replay read-only');
SELECT pg_temp.assert_true(build_action.decide(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-POSITIVE-B','synthetic.prepare','CONSENT-PREPARE-001'))->>'state'='active','exact B allowed');
SELECT pg_temp.assert_true(build_action.decide(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-POSITIVE-C','synthetic.checkpoint','CONSENT-CHECKPOINT-001'))->>'state'='active','exact C allowed');
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-REUSED-CONSENT','synthetic.prepare','CONSENT-PREPARE-001'),'reused consent','condition_failed');
SELECT build_action.settle('REQUEST-POSITIVE-B','cancelled',repeat('d',64));
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-POSITIVE-B','synthetic.prepare','CONSENT-PREPARE-001'),'settled replay cannot approve','condition_failed');
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-CANCELLED-REUSE','synthetic.prepare','CONSENT-PREPARE-001'),'cancelled consent cannot resurrect','condition_failed');
SELECT build_action.settle('REQUEST-POSITIVE-C','consumed',repeat('e',64));
SELECT pg_temp.snapshot() AS before_settlement_replay \gset
SELECT build_action.settle('REQUEST-POSITIVE-C','consumed',repeat('e',64));
SELECT pg_temp.assert_true(pg_temp.snapshot()=:'before_settlement_replay','settlement replay read-only');
SELECT pg_temp.expect_failure($q$SELECT build_action.settle('REQUEST-POSITIVE-C','cancelled',repeat('e',64))$q$,'23514:changed settlement replay');
SELECT pg_temp.expect_failure($q$SELECT build_action.settle('REQUEST-POSITIVE-C','consumed',repeat('f',64))$q$,'23514:changed settlement replay');
DO $denials$
DECLARE p jsonb; k text; value jsonb; name text;
BEGIN
 p:=pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-DENIAL-001');
 -- Every required field missing and NULL, including nested context and params.
 FOR k IN SELECT jsonb_object_keys(p) LOOP
  PERFORM pg_temp.assert_denied(p-k,'missing '||k);
  PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY[k],'null'),'null '||k);
 END LOOP;
 FOR k,value IN SELECT * FROM jsonb_each('{"issuer_id":"PRINCIPAL-FORGED-ISSUER","version":2,"program_id":"PROGRAM-WRONG","gate_id":"GATE-999","task_id":"CTRL-999","task_version":2,"wave_id":"WAVE-WRONG-001","control_epoch":2,"environment":"production","system":"supabase","scope":"fixture:wrong","condition_version":2,"action_class":"D","consent_id":"CONSENT-UNEXPECTED"}') LOOP
  PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY[k],value),'changed '||k);
 END LOOP;
 FOREACH name IN ARRAY ARRAY['D','E','old-repository-import','momo-data','restaurant-truth','secret','outreach','credential','spend','synthetic.unknown',' synthetic.inspect','Synthetic.Inspect'] LOOP
  PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['action_name'],to_jsonb(name)),name,'out_of_scope');
 END LOOP;
 FOREACH name IN ARRAY ARRAY['D','E'] LOOP PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['action_class'],to_jsonb(name)),'forbidden class','out_of_scope'); END LOOP;
 FOR k IN SELECT jsonb_object_keys(p->'coordinator') LOOP
  PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['coordinator'],(p->'coordinator')-k),'missing coordinator '||k);
  PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['coordinator',k],'null'),'null coordinator '||k);
 END LOOP;
 PERFORM pg_temp.assert_denied(p||'{"cost":0}','caller cost');
 PERFORM pg_temp.assert_denied(p||'{"issuer_override":true}','caller issuer override');
 PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['parameters'],'{"fixture_sha256":"bad"}'),'malformed hash');
 PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['parameters'],'{"fixture_sha256":"a","secret":"synthetic-denied"}'),'nested sensitive payload');
 PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['version'],'"1"'),'string numeric version');
 PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['version'],'1.5'),'fractional version');
 PERFORM pg_temp.assert_denied(jsonb_set(p,ARRAY['version'],'1e100'),'overflow version');
 PERFORM pg_temp.assert_denied(NULL,'SQL NULL'); PERFORM pg_temp.assert_denied('[]','array'); PERFORM pg_temp.assert_denied('"text"','scalar');
 PERFORM pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-POSITIVE-A')||jsonb_build_object('parameters',jsonb_build_object('fixture_sha256',repeat('f',64))),'changed authorized replay');
 PERFORM pg_temp.assert_denied(pg_temp.base_request('AUTH-POSITIVE-001','REQUEST-MISSING-CONSENT','synthetic.prepare'),'missing consent','condition_failed');
END $denials$;
RESET SESSION AUTHORIZATION;
-- SET ROLE is insufficient: session principal remains the unbound administrator.
SET ROLE veroxa_action_actor;
SELECT pg_temp.expect_failure($q$SELECT build_action.decide('{}')$q$,'42501:unauthenticated');
RESET ROLE;
SET SESSION AUTHORIZATION ctrl004_test_other;
SELECT pg_temp.expect_failure($q$SELECT build_action.decide('{}')$q$,'42501:unauthenticated');
RESET SESSION AUTHORIZATION;
-- Trusted issuer cannot waive mandatory gates; false evidence is recorded as false.
SET SESSION AUTHORIZATION ctrl004_test_issuer;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-POSITIVE-001',1,2,'{"security":true,"quality":false,"truth":true,"evidence":true}',repeat('e',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_denied(:'request_a'::jsonb,'stale conditions invalidate replay','condition_failed');
SELECT pg_temp.assert_denied((:'request_a'::jsonb)||'{"condition_version":2}','false quality cannot waive','condition_failed');
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-EXHAUSTED-001',0));
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-NOTBEFORE-001')||jsonb_build_object('valid_from',to_char(clock_timestamp()+interval '1 minute','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-EXHAUSTED-001',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-VERSION-001',10));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-VERSION-001',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
RESET SESSION AUTHORIZATION;
SELECT pg_temp.base_request('AUTH-VERSION-001','REQUEST-OLD-VERSION')::text AS old_version \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-EXHAUSTED-001','REQUEST-EXHAUSTED-001'),'exhausted budget','budget_exceeded');
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-NOTBEFORE-001','REQUEST-NOTBEFORE-001'),'not before database time','condition_failed');
SELECT pg_temp.assert_true(build_action.decide(:'old_version'::jsonb)->>'state'='active','version1 reservation');
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-VERSION-001',10)||'{"version":2}');
SELECT build_action.revoke_grant('AUTH-POSITIVE-001',1,repeat('f',64));
RESET SESSION AUTHORIZATION;
SELECT pg_temp.assert_true((SELECT reserved_units=1 FROM build_action.budgets WHERE authorization_id='AUTH-VERSION-001'),'new version preserves reserved budget');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_denied(:'old_version'::jsonb,'supersession invalidates replay','out_of_scope');
SELECT pg_temp.assert_denied(:'request_a'::jsonb,'revocation invalidates replay','revoked');
SELECT pg_temp.assert_true(build_action.settle('REQUEST-POSITIVE-A','consumed',repeat('f',64))->>'state'='revoked','revocation prevents consumption');
SELECT build_action.settle('REQUEST-POSITIVE-A','cancelled',repeat('f',64));
RESET SESSION AUTHORIZATION;
-- Real time expiration uses no injectable runtime clock. Trusted fixture issuer
-- creates a brief grant; the only wait here is a deterministic disposable test.
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-EXPIRES-001',2)||jsonb_build_object('expires_at',to_char(clock_timestamp()+interval '1 second','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-EXPIRES-001',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
RESET SESSION AUTHORIZATION;
SELECT pg_sleep(1.05);
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-EXPIRES-001','REQUEST-EXPIRED-001'),'actual database expiry','expired');
RESET SESSION AUTHORIZATION;
SAVEPOINT missing_budget;
DELETE FROM build_action.budgets WHERE authorization_id='AUTH-EXHAUSTED-001';
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-EXHAUSTED-001','REQUEST-UNKNOWN-BUDGET'),'missing trusted budget','budget_exceeded');
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT missing_budget;
-- Every non-guardian API/support role lacks row-write and internal-helper power.
DO $roles$
DECLARE role_name text; table_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['veroxa_build_owner','veroxa_build_writer','veroxa_build_reader','veroxa_build_identity_admin','veroxa_coordinator_guardian','veroxa_action_actor','veroxa_action_issuer','veroxa_action_attestor','ctrl004_test_actor','ctrl004_test_issuer','ctrl004_test_attestor'] LOOP
  FOR table_name IN SELECT tablename FROM pg_tables WHERE schemaname='build_action' LOOP
   PERFORM pg_temp.assert_true(NOT has_table_privilege(role_name,format('build_action.%I',table_name),'INSERT,UPDATE,DELETE,TRUNCATE'),'support-row ACL '||role_name||' '||table_name);
  END LOOP;
  PERFORM pg_temp.assert_true(NOT has_function_privilege(role_name,'build_action.lock_grant(text)','EXECUTE'),'lock helper ACL');
 END LOOP;
END $roles$;
-- A SECURITY INVOKER wrapper preserves actual caller privilege for forgery tests.
CREATE FUNCTION pg_temp.try_forgery() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 BEGIN INSERT INTO build_action.budgets VALUES('AUTH-FORGED-001',100,0,0); RAISE EXCEPTION 'forgery succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM build_action.issue_grant('{}'); RAISE EXCEPTION 'issuer API exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM build_action.check_request('{}','PRINCIPAL-TEST-ACTOR'); RAISE EXCEPTION 'helper exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.snapshot() AS before_forgery \gset
SELECT pg_temp.try_forgery();
SELECT pg_temp.assert_true(pg_temp.snapshot()=:'before_forgery','forgery rollback');
RESET SESSION AUTHORIZATION;
\ir ctrl004_catalog_readback.sql
ROLLBACK;
SELECT 'ctrl004-adversarial-sql-ok';
