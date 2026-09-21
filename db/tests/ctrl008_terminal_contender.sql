\set ON_ERROR_STOP on
\if :{?contender_kind}
\else
  \set contender_kind terminal
\endif

\if :'contender_kind' = 'action'
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_action.decide(jsonb_build_object(
  'request_id','REQUEST-CTRL008-RACE','authorization_id',g.authorization_id,'version',g.version,
  'issuer_id',g.issuer_id,'program_id',g.program_id,'gate_id',g.gate_id,'task_id',g.task_id,
  'task_version',g.task_version,'wave_id',g.wave_id,'control_epoch',g.control_epoch,
  'environment',g.environment,'system',g.system_name,'scope',g.scope,
  'action_name','synthetic.inspect','action_class','A','parameters',jsonb_build_object('fixture_sha256',repeat('6',64)),
  'condition_version',1,'consent_id','NONE','coordinator',g.coordinator)) action_result
FROM build_action.grants g WHERE g.authorization_id='AUTH-CTRL008-001' AND g.version=1 \gset
RESET SESSION AUTHORIZATION;
SELECT CASE WHEN :'action_result'::jsonb->>'state' IN ('active','revoked')
  THEN 'ctrl008-cross-action-ok '||(:'action_result'::jsonb->>'state')
  ELSE pg_catalog.set_config('ctrl008.invalid_action_outcome',:'action_result',false) END;
\elif :'contender_kind' = 'settle'
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT CASE WHEN EXISTS(SELECT FROM build_action.decisions WHERE request_id='REQUEST-CTRL008-RACE')
  THEN (build_action.settle('REQUEST-CTRL008-RACE','cancelled',repeat('7',64))::text)
  ELSE '{"state":"no-decision"}' END settle_result \gset
RESET SESSION AUTHORIZATION;
SELECT 'ctrl008-cross-settle-ok';
\else
SET SESSION AUTHORIZATION ctrl004_test_issuer;
CREATE FUNCTION pg_temp.ctrl008_terminal_contend() RETURNS text LANGUAGE plpgsql AS $$
DECLARE r build_execution.terminal_requests; p jsonb; counts jsonb;
  projection text; result jsonb; message text;
BEGIN
  SELECT * INTO r FROM build_execution.terminal_requests WHERE terminal_mode='DRAIN_AND_SEAL';
  counts:=jsonb_build_object('live_lease_count',0,'unresolved_action_count',0,
    'incomplete_execution_count',0,'unconsumed_successor_count',0,'open_recovery_count',0,
    'retry_incident_count',0,'unknown_resource_count',0);
  projection:=build_execution.sha256_json(jsonb_build_object('request_sha256',r.request_sha256,
    'state','SEALED','counts',counts,'final_evidence_manifest_sha256',repeat('c',64),
    'current_state_invalidation_sha256',repeat('d',64),'lock_release_disposition_sha256',repeat('e',64),
    'retry_condition_sha256',repeat('f',64)));
  p:=jsonb_build_object('terminal_request_id',r.terminal_request_id,'request_sha256','PENDING',
    'final_evidence_manifest_sha256',repeat('c',64),'current_state_invalidation_sha256',repeat('d',64),
    'lock_release_disposition_sha256',repeat('e',64),'terminal_projection_sha256',projection,
    'retry_condition_sha256',repeat('f',64),'test_crash_at','NONE');
  p:=jsonb_set(p,'{request_sha256}',to_jsonb(build_execution.sha256_json(p-'request_sha256')));
  BEGIN
    result:=build_execution.apply_terminal_control(r.terminal_request_id,p);
    IF result->>'state'<>'SEALED' THEN RAISE EXCEPTION 'contender did not observe sealed result'; END IF;
    RETURN 'sealed';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF message<>'terminal drain is not ready; live, unresolved, incomplete, retry, or unknown work remains' THEN
      RAISE;
    END IF;
    RETURN 'serialized-pending-action';
  END;
END $$;
SELECT pg_temp.ctrl008_terminal_contend() terminal_outcome \gset
RESET SESSION AUTHORIZATION;
SELECT 'ctrl008-cross-terminal-ok '||:'terminal_outcome';
\endif
