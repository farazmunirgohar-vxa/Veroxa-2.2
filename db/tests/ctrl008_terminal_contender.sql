\set ON_ERROR_STOP on
\ir ctrl004_helpers.sql
\if :{?contender_kind}
\else
  \set contender_kind terminal
\endif

-- psql \if accepts one Boolean token; comparisons must be evaluated by SQL.
SELECT :'contender_kind' IN ('action','settle','terminal') contender_kind_valid,
  :'contender_kind'='action' contender_is_action,
  :'contender_kind'='settle' contender_is_settle,
  :'contender_kind'='terminal' contender_is_terminal \gset
\if :contender_kind_valid
\else
  DO $unknown$ BEGIN
    -- Keep the rejection constant: psql variables are not interpolated inside
    -- dollar-quoted bodies, and the accepted contender kinds are a closed set.
    RAISE EXCEPTION 'unknown CTRL008 contender kind';
  END $unknown$;
\endif

-- Every protected predecessor read and callback construction occurs as the
-- harness before SET SESSION AUTHORIZATION. Only the real API call executes
-- as the exact restricted actor/issuer.
CREATE FUNCTION pg_temp.ctrl008_contender_action_request() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $action$
  SELECT jsonb_build_object(
    'request_id','REQUEST-CTRL008-RACE','authorization_id',g.authorization_id,'version',g.version,
    'issuer_id',g.issuer_id,'program_id',g.program_id,'gate_id',g.gate_id,'task_id',g.task_id,
    'task_version',g.task_version,'wave_id',g.wave_id,'control_epoch',g.control_epoch,
    'environment',g.environment,'system',g.system_name,'scope',g.scope,
    'action_name','synthetic.inspect','action_class','A',
    'parameters',jsonb_build_object('fixture_sha256',repeat('6',64)),
    'condition_version',1,'consent_id','NONE','coordinator',g.coordinator)
  FROM build_action.grants g
  WHERE g.authorization_id='AUTH-CTRL008-001' AND g.version=1
$action$;
CREATE FUNCTION pg_temp.ctrl008_contender_decision_exists() RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $decision$
  SELECT EXISTS(SELECT FROM build_action.decisions WHERE request_id='REQUEST-CTRL008-RACE')
$decision$;
CREATE FUNCTION pg_temp.ctrl008_contender_terminal_input()
RETURNS TABLE(request_id text,callback jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $terminal$
DECLARE r build_execution.terminal_requests; p jsonb;
  counts jsonb:=jsonb_build_object('live_lease_count',0,'unresolved_action_count',0,
    'incomplete_execution_count',0,'unconsumed_successor_count',0,'open_recovery_count',0,
    'retry_incident_count',0,'unknown_resource_count',0); projection text;
BEGIN
  SELECT * INTO r FROM build_execution.terminal_requests WHERE terminal_mode='DRAIN_AND_SEAL';
  projection:=build_execution.sha256_json(jsonb_build_object('request_sha256',r.request_sha256,
    'state','SEALED','counts',counts,'final_evidence_manifest_sha256',repeat('c',64),
    'current_state_invalidation_sha256',repeat('d',64),
    'lock_release_disposition_sha256',repeat('e',64),'retry_condition_sha256',repeat('f',64)));
  p:=jsonb_build_object('terminal_request_id',r.terminal_request_id,'request_sha256','PENDING',
    'final_evidence_manifest_sha256',repeat('c',64),
    'current_state_invalidation_sha256',repeat('d',64),
    'lock_release_disposition_sha256',repeat('e',64),'terminal_projection_sha256',projection,
    'retry_condition_sha256',repeat('f',64),'test_crash_at','NONE');
  request_id:=r.terminal_request_id;
  callback:=jsonb_set(p,'{request_sha256}',
    to_jsonb(build_execution.sha256_json(p-'request_sha256')));
  RETURN NEXT;
END $terminal$;

-- psql variables are expanded only in the top-level SELECT below.  The helper
-- is deliberately SECURITY INVOKER, so the identity check and the real API
-- call execute as the exact restricted issuer rather than as the harness that
-- created the protected fixture input.
CREATE FUNCTION pg_temp.ctrl008_apply_terminal_contender(
  p_request_id text,p_callback jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $terminal_apply$
DECLARE result jsonb; message text;
BEGIN
  IF current_user<>session_user OR current_user<>'ctrl004_test_issuer'
    OR (SELECT rolsuper OR rolbypassrls FROM pg_catalog.pg_roles WHERE rolname=current_user) THEN
    RAISE EXCEPTION 'terminal contender is not running as exact restricted issuer';
  END IF;
  BEGIN
    result:=build_execution.apply_terminal_control(p_request_id,p_callback);
    IF result->>'state'<>'SEALED' THEN
      RAISE EXCEPTION 'contender did not observe sealed result';
    END IF;
    RETURN result;
  EXCEPTION WHEN SQLSTATE '55000' THEN
    GET STACKED DIAGNOSTICS message=MESSAGE_TEXT;
    IF message<>'terminal drain is not ready; live, unresolved, incomplete, retry, or unknown work remains' THEN
      RAISE;
    END IF;
    RETURN jsonb_build_object('state','NOT_READY');
  END;
END $terminal_apply$;
REVOKE ALL ON FUNCTION pg_temp.ctrl008_apply_terminal_contender(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.ctrl008_apply_terminal_contender(text,jsonb) TO ctrl004_test_issuer;

\if :contender_is_action
SELECT pg_temp.ctrl008_contender_action_request()::text contender_action_request \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
SELECT build_action.decide(:'contender_action_request'::jsonb) action_result \gset
RESET SESSION AUTHORIZATION;
SELECT CASE WHEN :'action_result'::jsonb->>'state' IN ('active','revoked')
  THEN 'ctrl008-cross-action-ok '||(:'action_result'::jsonb->>'state')
  ELSE pg_catalog.set_config('ctrl008.invalid_action_outcome',:'action_result',false) END;
\elif :contender_is_settle
SELECT pg_temp.ctrl008_contender_decision_exists() contender_decision_exists \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
\if :contender_decision_exists
SELECT build_action.settle('REQUEST-CTRL008-RACE','cancelled',repeat('7',64))::text settle_result \gset
\else
SELECT '{"state":"no-decision"}' settle_result \gset
\endif
RESET SESSION AUTHORIZATION;
SELECT 'ctrl008-cross-settle-ok';
\elif :contender_is_terminal
SELECT request_id contender_terminal_request_id,callback::text contender_terminal_callback
FROM pg_temp.ctrl008_contender_terminal_input() \gset
SET SESSION AUTHORIZATION ctrl004_test_issuer;
SELECT pg_temp.ctrl008_apply_terminal_contender(
  :'contender_terminal_request_id',:'contender_terminal_callback'::jsonb)::text
  contender_terminal_result \gset
RESET SESSION AUTHORIZATION;
SELECT 'ctrl008-cross-terminal-ok';
\endif
