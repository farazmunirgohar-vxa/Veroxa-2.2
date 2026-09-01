\set ON_ERROR_STOP on
SET ROLE veroxa_build_owner;

SELECT (build_control.append_record(
  'TEST-CONCURRENT-PROGRAM',
  'program',
  2,
  'OWNER-CONCURRENCY-TEST',
  'held',
  '2026-09-01T00:01:00Z',
  1,
  'Concurrency one-winner proof',
  '{
    "name": "Concurrency fixture",
    "purpose": "Prove one winning append",
    "scope": ["disposable test"],
    "exclusions": ["production"],
    "start_condition": "Version one exists",
    "terminal_condition": "Exactly one version two exists"
  }'::jsonb
)).version;

RESET ROLE;
