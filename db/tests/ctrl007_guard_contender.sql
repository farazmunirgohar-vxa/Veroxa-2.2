\set ON_ERROR_STOP on
SELECT evaluation_id FROM build_execution.guard_evaluations
WHERE derived_state='HEARTBEAT_MISSING' ORDER BY observed_at ASC
LIMIT 1 OFFSET :evaluation_rank \gset
SELECT jsonb_build_object('evaluation_id',:'evaluation_id',
  'incident_evidence_sha256',repeat('9',64),
  'idempotency_key','guard-incident:ctrl007-'||:'callback_key','request_sha256','PENDING') draft \gset
SELECT jsonb_set(:'draft'::jsonb,'{request_sha256}',
  to_jsonb(build_execution.ctrl007_request_sha(:'draft'::jsonb))) payload \gset
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_guard_incident(:'payload'::jsonb) incident_id \gset
RESET SESSION AUTHORIZATION;
SELECT 'ctrl007-guard-contender-ok '||:'incident_id';
