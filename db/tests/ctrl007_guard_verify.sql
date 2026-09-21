\set ON_ERROR_STOP on
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM build_execution.guard_incidents;
  IF n<>3 THEN RAISE EXCEPTION 'concurrent material streams created % incidents',n; END IF;
  SELECT count(*) INTO n FROM build_execution.guard_incident_callbacks;
  IF n<>4 THEN RAISE EXCEPTION 'concurrent callbacks created % callback receipts',n; END IF;
  IF (SELECT array_agg(incident_version ORDER BY incident_version)
      FROM build_execution.guard_incidents)<>ARRAY[1,2,3] THEN
    RAISE EXCEPTION 'material transitions did not allocate consecutive immutable versions'; END IF;
  SELECT count(*) INTO n FROM build_execution.guard_incident_callbacks WHERE suppressed;
  IF n<>1 THEN RAISE EXCEPTION 'distinct-key identical callbacks suppressed % receipts, expected one',n; END IF;
  SELECT count(*) INTO n FROM build_execution.guard_incident_callbacks WHERE NOT suppressed;
  IF n<>3 THEN RAISE EXCEPTION 'material transitions emitted % unsuppressed receipts, expected three',n; END IF;
  IF NOT EXISTS(SELECT FROM build_execution.guard_incident_projection
    WHERE exact_verified_state='HEARTBEAT_MISSING'
      AND project='VEROXA-2.2' AND task_id='CTRL-840'
      AND why_stopped_or_unobservable='HEARTBEAT_DEADLINE_EXCEEDED'
      AND recovery_attempted_and_result='NOT_ATTEMPTED'
      AND other_approved_work='CONTINUE_INDEPENDENT_ELIGIBLE_WORK'
      AND action_needed_from_faraz='NOTHING'
      AND automatic_retry_condition='ON_HEARTBEAT') THEN
    RAISE EXCEPTION 'privacy-safe incident projection is incomplete'; END IF;
  IF EXISTS(SELECT FROM build_execution.guard_incident_projection p
    WHERE row_to_json(p)::text ~* '(secret|password|customer|provider|credential|product[_ -]?os)') THEN
    RAISE EXCEPTION 'incident projection leaked forbidden detail'; END IF;
END $$;
\ir ctrl007_catalog_readback.sql
SELECT 'ctrl007-guard-verify-ok';
