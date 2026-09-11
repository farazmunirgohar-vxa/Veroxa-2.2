\set ON_ERROR_STOP on
\ir ctrl004_helpers.sql
BEGIN;
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_action.decide(pg_temp.base_request(:'authorization_id',:'request_id',:'action_name',:'consent_id')) AS result;
SELECT pg_sleep(0.4);
COMMIT;
RESET SESSION AUTHORIZATION;
SELECT 'ctrl004-race-decision-finished';
