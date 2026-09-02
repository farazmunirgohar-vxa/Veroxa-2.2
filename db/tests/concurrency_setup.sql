\set ON_ERROR_STOP on
SET ROLE veroxa_build_identity_admin;

SELECT (build_control.register_owner(
  'OWNER-CONCURRENCY-TEST',
  'system',
  'Disposable concurrency test owner',
  session_user
)).owner_id;

RESET ROLE;

CREATE SCHEMA ctrl001_test;
CREATE TABLE ctrl001_test.concurrent_arrivals (
  contender text PRIMARY KEY CHECK (contender IN ('A', 'B')),
  arrived_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
SET ROLE veroxa_build_owner;

SELECT (build_control.append_record(
  'TEST-CONCURRENT-PROGRAM',
  'program',
  1,
  'OWNER-CONCURRENCY-TEST',
  'active',
  '2026-09-01T00:00:00Z',
  NULL,
  NULL,
  '{
    "name": "Concurrency fixture",
    "purpose": "Prove one winning append",
    "scope": ["disposable test"],
    "exclusions": ["production"],
    "start_condition": "Version one exists",
    "terminal_condition": "Exactly one version two exists"
  }'::jsonb
)).record_id;

RESET ROLE;
SELECT 'concurrency-setup-ok' AS concurrency_setup_result;
