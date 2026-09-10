\set ON_ERROR_STOP on
\set VERBOSITY verbose
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT count(*) FROM build_control.coordinator_leases; -- establish a stale-capable snapshot
DO $reject$ BEGIN
  BEGIN
    PERFORM build_control.admit_coordinator_wave_policy('PROGRAM-COORD-A','WAVE-COORD-A-001',1,1,repeat('a',40),repeat('a',40),repeat('a',64),repeat('a',64));
    RAISE EXCEPTION 'unsupported isolation unexpectedly accepted';
  EXCEPTION WHEN feature_not_supported THEN NULL; END;
END $reject$;
ROLLBACK;
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT count(*) FROM build_control.coordinator_leases; -- establish a stale-capable snapshot
DO $reject$ BEGIN
  BEGIN
    PERFORM build_control.admit_coordinator_wave_policy('PROGRAM-COORD-A','WAVE-COORD-A-001',1,1,repeat('a',40),repeat('a',40),repeat('a',64),repeat('a',64));
    RAISE EXCEPTION 'unsupported isolation unexpectedly accepted';
  EXCEPTION WHEN feature_not_supported THEN NULL; END;
END $reject$;
ROLLBACK;
SELECT 'ctrl003-completion-isolation-ok' AS result;
