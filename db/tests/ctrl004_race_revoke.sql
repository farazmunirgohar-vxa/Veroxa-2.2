\set ON_ERROR_STOP on
BEGIN;
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT build_action.revoke_grant('AUTH-RACE-REVOKE',1,repeat('f',64));
SELECT pg_sleep(0.4);
COMMIT;
RESET SESSION AUTHORIZATION;
SELECT 'ctrl004-race-revocation-finished';
