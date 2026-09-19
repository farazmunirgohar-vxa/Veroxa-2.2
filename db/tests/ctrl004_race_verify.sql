\set ON_ERROR_STOP on
\ir ctrl004_helpers.sql
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM build_action.decisions WHERE authorization_id='AUTH-RACE-BUDGET'),'exactly one budget reservation');
SELECT pg_temp.assert_true((SELECT reserved_units=1 AND consumed_units=0 AND limit_units=1 FROM build_action.budgets WHERE authorization_id='AUTH-RACE-BUDGET'),'no concurrent overspend');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM build_action.decisions WHERE consent_id='CONSENT-RACE-001'),'one consent consumer');
SELECT pg_temp.assert_true((SELECT reserved_units=2 AND consumed_units=0 FROM build_action.budgets WHERE authorization_id='AUTH-RACE-CONSENT'),'consent loser did not reserve');
SELECT pg_temp.assert_true(NOT EXISTS(SELECT FROM build_action.decisions d JOIN build_action.revocations r USING(authorization_id) WHERE d.decided_at>=r.effective_at),'no decision after revocation linearization');
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT pg_temp.assert_denied(pg_temp.base_request('AUTH-RACE-REVOKE','REQUEST-AFTER-REVOKE'),'next boundary revocation','revoked');
RESET SESSION AUTHORIZATION;
SELECT 'ctrl004-races-ok';
