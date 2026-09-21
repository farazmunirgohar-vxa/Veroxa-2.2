\set ON_ERROR_STOP on
\if :{?case_id}
\else
  DO $$ BEGIN RAISE EXCEPTION 'missing case_id'; END $$;
\endif
SET SESSION AUTHORIZATION ctrl004_test_attestor;
SELECT build_execution.record_action_target_readback(:'case_id','NOT_APPLIED',repeat('7',64),
  'recovery-event:ctrl006-concurrent-readback') exact_readback_event \gset
RESET SESSION AUTHORIZATION;
DO $identity$ BEGIN
  IF current_user='ctrl004_test_actor' THEN
    RAISE EXCEPTION 'harness identity owns concurrent reconciliation hash' USING ERRCODE='42501';
  END IF;
END $identity$;
SELECT jsonb_build_object(
  'action_request_id','REQUEST-CTRL006-CONCURRENT-001',
  'action_idempotency_sha256',:'action_request_sha',
  'settlement_receipt_sha256',repeat('3',64),
  'callback_request_sha256','PENDING') reconciliation_draft \gset
SELECT jsonb_set(:'reconciliation_draft'::jsonb,'{callback_request_sha256}',
  to_jsonb(build_execution.sha256_json(:'reconciliation_draft'::jsonb-'callback_request_sha256'))) reconciliation_payload \gset
SET SESSION AUTHORIZATION ctrl004_test_actor;
DO $identity$ BEGIN
  IF current_user<>'ctrl004_test_actor' THEN
    RAISE EXCEPTION 'actor identity restored before concurrent reconciliation mutation' USING ERRCODE='42501';
  END IF;
END $identity$;
SELECT build_execution.reconcile_uncertain_action(:'case_id',:'reconciliation_payload'::jsonb) reconciliation_sha \gset
RESET SESSION AUTHORIZATION;
SELECT 'ctrl006-recovery-contender-ok';
