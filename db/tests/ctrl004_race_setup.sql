\set ON_ERROR_STOP on
SET TIME ZONE 'UTC';
\ir ctrl004_helpers.sql
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-RACE-BUDGET',1));
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-RACE-CONSENT',100));
SELECT build_action.issue_grant(pg_temp.base_grant('AUTH-RACE-REVOKE',100));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-RACE-BUDGET',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-RACE-CONSENT',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_action.record_conditions('AUTH-RACE-REVOKE',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('b',64));
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.record_consent('AUTH-RACE-CONSENT',1,'CONSENT-RACE-001','PRINCIPAL-TEST-ACTOR','synthetic.prepare',jsonb_build_object('fixture_sha256',repeat('a',64)),clock_timestamp()+interval '5 minutes',repeat('c',64));
RESET SESSION AUTHORIZATION;
SELECT 'ctrl004-race-setup-ok';
