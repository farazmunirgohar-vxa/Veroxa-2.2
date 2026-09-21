-- Veroxa 2.2 / Gate 1 / forward CTRL-003 dependency.
-- Additive recovery of a paused coordinator whose prior authority is revoked
-- and whose included-capacity checkpoint is exactly zero. Accepted CTRL-003
-- objects and history are not replaced or updated.

CREATE TABLE build_control.coordinator_capacity_revisions (
  capacity_revision_id text PRIMARY KEY,
  paused_lease_id text NOT NULL REFERENCES build_control.coordinator_leases(lease_id),
  successor_admission_id text NOT NULL REFERENCES build_control.coordinator_authority_admissions(admission_id),
  successor_principal_id text NOT NULL REFERENCES build_action.principals(principal_id),
  successor_coordinator_id text NOT NULL,
  resource_class text NOT NULL,
  capacity_units integer NOT NULL,
  additional_spend_usd_micros bigint NOT NULL,
  old_checkpoint_sha256 text NOT NULL,
  lock_set_sha256 text NOT NULL,
  issuer_principal_id text NOT NULL REFERENCES build_action.principals(principal_id),
  attestation_sha256 text NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT coordinator_capacity_revision_identity CHECK (
    capacity_revision_id ~ '^CAPACITY-REVISION-[0-9a-f]{64}$'
    AND successor_coordinator_id ~ '^COORDINATOR-[A-Z0-9-]{3,120}$'
  ),
  CONSTRAINT coordinator_capacity_revision_zero_cost CHECK (
    resource_class = 'INCLUDED_ZERO_COST'
    AND capacity_units > 0
    AND additional_spend_usd_micros = 0
  ),
  CONSTRAINT coordinator_capacity_revision_hashes CHECK (
    old_checkpoint_sha256 ~ '^[0-9a-f]{64}$'
    AND lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND attestation_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT coordinator_capacity_revision_time CHECK (isfinite(admitted_at)),
  CONSTRAINT coordinator_capacity_revision_unique UNIQUE(paused_lease_id, successor_admission_id),
  CONSTRAINT coordinator_capacity_revision_integrity CHECK (
    attestation_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'capacity_revision_id',capacity_revision_id,
      'paused_lease_id',paused_lease_id,
      'successor_admission_id',successor_admission_id,
      'successor_principal_id',successor_principal_id,
      'successor_coordinator_id',successor_coordinator_id,
      'resource_class',resource_class,
      'capacity_units',capacity_units,
      'additional_spend_usd_micros',additional_spend_usd_micros,
      'old_checkpoint_sha256',old_checkpoint_sha256,
      'lock_set_sha256',lock_set_sha256,
      'issuer_principal_id',issuer_principal_id
    )::text,'UTF8')),'hex')
  )
);

CREATE TABLE build_control.coordinator_forward_recoveries (
  recovery_id text PRIMARY KEY,
  capacity_revision_id text NOT NULL UNIQUE REFERENCES build_control.coordinator_capacity_revisions(capacity_revision_id),
  paused_lease_id text NOT NULL UNIQUE REFERENCES build_control.coordinator_leases(lease_id),
  successor_lease_id text NOT NULL UNIQUE REFERENCES build_control.coordinator_leases(lease_id),
  successor_admission_id text NOT NULL REFERENCES build_control.coordinator_authority_admissions(admission_id),
  actor_principal_id text NOT NULL,
  old_runtime_generation bigint NOT NULL,
  new_runtime_generation bigint NOT NULL,
  old_fence_token bigint NOT NULL,
  new_fence_token bigint NOT NULL,
  lock_set_sha256 text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  lease_acquisition_key text NOT NULL UNIQUE,
  lease_seconds integer NOT NULL,
  request_sha256 text NOT NULL,
  result_sha256 text NOT NULL,
  recovered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT coordinator_forward_recovery_identity CHECK (
    recovery_id ~ '^COORD-RECOVERY-[0-9a-f]{64}$'
    AND successor_lease_id ~ '^COORD-LEASE-[0-9a-f]{64}$'
    AND idempotency_key ~ '^coord-forward-recover:[a-zA-Z0-9:_-]{3,170}$'
    AND lease_acquisition_key ~ '^coord-acquire:[a-zA-Z0-9:_-]{3,180}$'
  ),
  CONSTRAINT coordinator_forward_recovery_generation CHECK (
    old_runtime_generation > 0 AND new_runtime_generation = old_runtime_generation + 1
    AND old_fence_token > 0 AND new_fence_token > old_fence_token
  ),
  CONSTRAINT coordinator_forward_recovery_lease CHECK (lease_seconds > 0),
  CONSTRAINT coordinator_forward_recovery_hashes CHECK (
    lock_set_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256 ~ '^[0-9a-f]{64}$'
    AND result_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT coordinator_forward_recovery_time CHECK (isfinite(recovered_at)),
  CONSTRAINT coordinator_forward_recovery_integrity CHECK (
    result_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'recovery_id',recovery_id,
      'successor_lease_id',successor_lease_id,
      'new_runtime_generation',new_runtime_generation,
      'new_fence_token',new_fence_token,
      'lock_set_sha256',lock_set_sha256
    )::text,'UTF8')),'hex')
  )
);

CREATE FUNCTION build_control.admit_coordinator_capacity_revision(p jsonb)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control, build_action
SET row_security = off
AS $function$
DECLARE
  who text;
  old_lease build_control.coordinator_leases;
  old_head build_control.coordinator_lease_events;
  admission build_control.coordinator_authority_admissions;
  lock_sha text;
  expected_id text;
  expected_attestation text;
  prior build_control.coordinator_capacity_revisions;
  database_now timestamptz;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'capacity revision admission requires READ COMMITTED isolation' USING ERRCODE='0A000';
  END IF;
  IF p IS NULL OR NOT build_execution.exact_keys(p,ARRAY[
    'paused_lease_id','successor_admission_id','successor_principal_id',
    'successor_coordinator_id','capacity_units','old_checkpoint_sha256',
    'lock_set_sha256'
  ]) THEN RAISE EXCEPTION 'invalid capacity revision shape' USING ERRCODE='22023'; END IF;
  who := build_action.principal('issuer');
  IF jsonb_typeof(p->'capacity_units') <> 'number'
    OR p->>'capacity_units' !~ '^[1-9][0-9]*$'
    OR (p->>'capacity_units')::integer <= 0
    OR p->>'old_checkpoint_sha256' !~ '^[0-9a-f]{64}$'
    OR p->>'lock_set_sha256' !~ '^[0-9a-f]{64}$'
    OR p->>'successor_coordinator_id' !~ '^COORDINATOR-[A-Z0-9-]{3,120}$'
  THEN RAISE EXCEPTION 'invalid capacity revision value' USING ERRCODE='22023'; END IF;
  SELECT * INTO old_lease FROM build_control.coordinator_leases
    WHERE lease_id=p->>'paused_lease_id';
  IF NOT FOUND OR old_lease.leader_lease_id IS NOT NULL THEN
    RAISE EXCEPTION 'capacity revision requires an original leader lease' USING ERRCODE='55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(old_lease.program_id||':'||old_lease.wave_id,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(old_lease.lease_id,0));
  SELECT build_control.lock_set_sha256(array_agg(lock_identity ORDER BY lock_identity)) INTO lock_sha
    FROM build_control.coordinator_lock_claims WHERE lease_id=old_lease.lease_id;
  IF lock_sha IS DISTINCT FROM old_lease.lock_set_sha256 OR lock_sha IS DISTINCT FROM p->>'lock_set_sha256'
  THEN RAISE EXCEPTION 'capacity revision lock set does not match frozen claims' USING ERRCODE='55000'; END IF;
  SELECT * INTO prior FROM build_control.coordinator_capacity_revisions
    WHERE paused_lease_id=old_lease.lease_id OR successor_admission_id=p->>'successor_admission_id';
  IF FOUND THEN
    IF prior.paused_lease_id IS DISTINCT FROM old_lease.lease_id
      OR prior.successor_admission_id IS DISTINCT FROM p->>'successor_admission_id'
      OR prior.successor_principal_id IS DISTINCT FROM p->>'successor_principal_id'
      OR prior.successor_coordinator_id IS DISTINCT FROM p->>'successor_coordinator_id'
      OR prior.resource_class<>'INCLUDED_ZERO_COST'
      OR prior.capacity_units IS DISTINCT FROM (p->>'capacity_units')::integer
      OR prior.additional_spend_usd_micros<>0
      OR prior.old_checkpoint_sha256 IS DISTINCT FROM p->>'old_checkpoint_sha256'
      OR prior.lock_set_sha256 IS DISTINCT FROM lock_sha
      OR prior.issuer_principal_id IS DISTINCT FROM who
    THEN RAISE EXCEPTION 'changed capacity revision replay' USING ERRCODE='23514'; END IF;
    RETURN prior.capacity_revision_id;
  END IF;
  database_now:=clock_timestamp();
  SELECT * INTO old_head FROM build_control.coordinator_lease_heads
    WHERE lease_id=old_lease.lease_id;
  IF NOT FOUND OR old_head.event_kind NOT IN ('drain','fence')
    OR old_head.remaining_budget IS DISTINCT FROM 0
    OR old_head.checkpoint_payload_sha256 IS DISTINCT FROM p->>'old_checkpoint_sha256'
  THEN RAISE EXCEPTION 'capacity revision requires exact paused zero checkpoint' USING ERRCODE='54000'; END IF;
  IF NOT EXISTS(SELECT FROM build_control.coordinator_authority_revocations r
    WHERE r.authorization_record_id=old_lease.authorization_record_id
      AND r.authorization_version=old_lease.authorization_version
      AND r.task_id=old_lease.task_id)
  THEN RAISE EXCEPTION 'historical coordinator authority is not revoked' USING ERRCODE='55000'; END IF;
  admission:=build_control.coordinator_assert_admission(
    p->>'successor_admission_id',old_lease.program_id,old_lease.wave_id,
    old_lease.control_epoch,old_lease.task_id,old_lease.task_version,
    old_lease.action_class,p->>'lock_set_sha256',database_now);
  IF admission.authorization_record_id=old_lease.authorization_record_id
    OR admission.dependency_sha256<>(SELECT dependency_sha256 FROM build_control.coordinator_authority_admissions WHERE admission_id=old_lease.admission_id)
    OR admission.compatibility_sha256<>(SELECT compatibility_sha256 FROM build_control.coordinator_authority_admissions WHERE admission_id=old_lease.admission_id)
  THEN RAISE EXCEPTION 'successor authority is absent, revoked, expired, or incompatible' USING ERRCODE='42501'; END IF;
  expected_id := 'CAPACITY-REVISION-'||encode(sha256(convert_to(jsonb_build_array(
    old_lease.lease_id,admission.admission_id,p->>'successor_principal_id',
    p->>'successor_coordinator_id',(p->>'capacity_units')::integer,
    p->>'old_checkpoint_sha256',lock_sha,who)::text,'UTF8')),'hex');
  expected_attestation := encode(sha256(convert_to(jsonb_build_object(
    'capacity_revision_id',expected_id,'paused_lease_id',old_lease.lease_id,
    'successor_admission_id',admission.admission_id,
    'successor_principal_id',p->>'successor_principal_id',
    'successor_coordinator_id',p->>'successor_coordinator_id',
    'resource_class','INCLUDED_ZERO_COST','capacity_units',(p->>'capacity_units')::integer,
    'additional_spend_usd_micros',0,'old_checkpoint_sha256',p->>'old_checkpoint_sha256',
    'lock_set_sha256',lock_sha,'issuer_principal_id',who)::text,'UTF8')),'hex');
  INSERT INTO build_control.coordinator_capacity_revisions(
    capacity_revision_id,paused_lease_id,successor_admission_id,successor_principal_id,
    successor_coordinator_id,resource_class,capacity_units,additional_spend_usd_micros,
    old_checkpoint_sha256,lock_set_sha256,issuer_principal_id,attestation_sha256)
  VALUES(expected_id,old_lease.lease_id,admission.admission_id,p->>'successor_principal_id',
    p->>'successor_coordinator_id','INCLUDED_ZERO_COST',(p->>'capacity_units')::integer,0,
    p->>'old_checkpoint_sha256',lock_sha,who,expected_attestation);
  RETURN expected_id;
END;
$function$;

CREATE FUNCTION build_control.forward_recover_coordinator(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control, build_action
SET row_security = off
AS $function$
DECLARE
  who text;
  revision build_control.coordinator_capacity_revisions;
  old_lease build_control.coordinator_leases;
  old_head build_control.coordinator_lease_events;
  admission build_control.coordinator_authority_admissions;
  prior build_control.coordinator_forward_recoveries;
  expected_generation bigint;
  new_fence bigint;
  new_lease_id text;
  recovery_id text;
  result_value jsonb;
  result_sha text;
  expected_request_sha text;
  lease_acquisition_key text;
  database_now timestamptz;
  expires_value timestamptz;
  claim text;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'forward coordinator recovery requires READ COMMITTED isolation' USING ERRCODE='0A000';
  END IF;
  IF p IS NULL OR NOT build_execution.exact_keys(p,ARRAY[
    'capacity_revision_id','paused_lease_id','new_runtime_generation',
    'lease_seconds','idempotency_key','request_sha256'
  ]) THEN RAISE EXCEPTION 'invalid forward recovery shape' USING ERRCODE='22023'; END IF;
  who:=build_action.principal('actor');
  IF p->>'capacity_revision_id' !~ '^CAPACITY-REVISION-[0-9a-f]{64}$'
    OR p->>'paused_lease_id' !~ '^COORD-LEASE-[0-9a-f]{64}$'
    OR jsonb_typeof(p->'new_runtime_generation')<>'number'
    OR p->>'new_runtime_generation' !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p->'lease_seconds')<>'number'
    OR p->>'lease_seconds' !~ '^[1-9][0-9]*$'
    OR p->>'idempotency_key' !~ '^coord-forward-recover:[a-zA-Z0-9:_-]{3,170}$'
    OR p->>'request_sha256' !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'invalid forward recovery value' USING ERRCODE='22023'; END IF;
  expected_request_sha:=encode(sha256(convert_to(jsonb_build_object(
    'capacity_revision_id',p->>'capacity_revision_id',
    'paused_lease_id',p->>'paused_lease_id',
    'new_runtime_generation',(p->>'new_runtime_generation')::bigint,
    'lease_seconds',(p->>'lease_seconds')::integer,
    'idempotency_key',p->>'idempotency_key'
  )::text,'UTF8')),'hex');
  IF p->>'request_sha256'<>expected_request_sha
  THEN RAISE EXCEPTION 'forward recovery request hash is not canonical' USING ERRCODE='22023'; END IF;
  lease_acquisition_key:='coord-acquire:forward:'||expected_request_sha;
  SELECT * INTO revision FROM build_control.coordinator_capacity_revisions
    WHERE capacity_revision_id=p->>'capacity_revision_id';
  IF NOT FOUND OR revision.paused_lease_id<>p->>'paused_lease_id'
    OR revision.successor_principal_id<>who OR revision.resource_class<>'INCLUDED_ZERO_COST'
    OR revision.capacity_units<=0 OR revision.additional_spend_usd_micros<>0
  THEN RAISE EXCEPTION 'authenticated included-capacity revision is missing or mismatched' USING ERRCODE='42501'; END IF;
  SELECT * INTO old_lease FROM build_control.coordinator_leases WHERE lease_id=revision.paused_lease_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'paused lease is missing' USING ERRCODE='55000'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(old_lease.program_id||':'||old_lease.wave_id,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(old_lease.lease_id,0));
  SELECT * INTO prior FROM build_control.coordinator_forward_recoveries
    WHERE idempotency_key=p->>'idempotency_key';
  IF FOUND THEN
    IF prior.capacity_revision_id<>revision.capacity_revision_id OR prior.paused_lease_id<>old_lease.lease_id
      OR prior.actor_principal_id<>who OR prior.new_runtime_generation<>(p->>'new_runtime_generation')::bigint
      OR prior.lease_seconds<>(p->>'lease_seconds')::integer
      OR prior.lease_acquisition_key<>lease_acquisition_key
      OR prior.request_sha256<>p->>'request_sha256'
    THEN RAISE EXCEPTION 'changed forward recovery replay' USING ERRCODE='23514'; END IF;
    RETURN jsonb_build_object('recovery_id',prior.recovery_id,'successor_lease_id',prior.successor_lease_id,
      'new_runtime_generation',prior.new_runtime_generation,'new_fence_token',prior.new_fence_token,
      'lock_set_sha256',prior.lock_set_sha256,'result_sha256',prior.result_sha256);
  END IF;
  IF EXISTS(SELECT FROM build_control.coordinator_forward_recoveries WHERE paused_lease_id=old_lease.lease_id)
  THEN RAISE EXCEPTION 'paused lease already has a forward successor' USING ERRCODE='23505'; END IF;
  SELECT * INTO old_head FROM build_control.coordinator_lease_heads WHERE lease_id=old_lease.lease_id;
  IF old_lease.leader_lease_id IS NOT NULL OR old_head.event_kind NOT IN ('drain','fence')
    OR old_head.remaining_budget IS DISTINCT FROM 0
    OR old_head.checkpoint_payload_sha256<>revision.old_checkpoint_sha256
    OR old_lease.lock_set_sha256<>revision.lock_set_sha256
  THEN RAISE EXCEPTION 'forward recovery requires exact paused zero-capacity predecessor' USING ERRCODE='54000'; END IF;
  IF NOT EXISTS(SELECT FROM build_control.coordinator_authority_revocations r
    WHERE r.authorization_record_id=old_lease.authorization_record_id
      AND r.authorization_version=old_lease.authorization_version AND r.task_id=old_lease.task_id)
  THEN RAISE EXCEPTION 'old authority must remain revoked' USING ERRCODE='55000'; END IF;
  database_now:=clock_timestamp();
  admission:=build_control.coordinator_assert_admission(
    revision.successor_admission_id,old_lease.program_id,old_lease.wave_id,
    old_lease.control_epoch,old_lease.task_id,old_lease.task_version,
    old_lease.action_class,revision.lock_set_sha256,database_now);
  IF admission.authorization_record_id=old_lease.authorization_record_id
  THEN RAISE EXCEPTION 'successor authority is not currently compatible' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT FROM build_control.coordinator_lock_claims c
    WHERE c.lease_id=old_lease.lease_id)
    OR build_control.lock_set_sha256(ARRAY(SELECT c.lock_identity FROM build_control.coordinator_lock_claims c
      WHERE c.lease_id=old_lease.lease_id ORDER BY c.lock_identity))<>revision.lock_set_sha256
  THEN RAISE EXCEPTION 'frozen canonical lock claims are incomplete or changed' USING ERRCODE='55000'; END IF;
  SELECT coalesce(max(runtime_generation),0)+1 INTO expected_generation
    FROM build_control.coordinator_leases
    WHERE program_id=old_lease.program_id AND wave_id=old_lease.wave_id
      AND control_epoch=old_lease.control_epoch AND leader_lease_id IS NULL;
  IF expected_generation<>old_lease.runtime_generation+1
    OR (p->>'new_runtime_generation')::bigint<>expected_generation
  THEN RAISE EXCEPTION 'forward recovery generation is stale or nonconsecutive' USING ERRCODE='55000'; END IF;
  IF (p->>'lease_seconds')::integer NOT BETWEEN 1 AND admission.maximum_lease_seconds
  THEN RAISE EXCEPTION 'forward recovery lease duration exceeds successor authority' USING ERRCODE='22023'; END IF;
  new_fence:=nextval('build_control.coordinator_fence_tokens');
  expires_value:=least(database_now+make_interval(secs=>(p->>'lease_seconds')::integer),admission.expires_at);
  new_lease_id:='COORD-LEASE-'||encode(sha256(convert_to(jsonb_build_array(
    old_lease.lease_id,revision.capacity_revision_id,expected_generation,new_fence,
    p->>'idempotency_key',p->>'request_sha256')::text,'UTF8')),'hex');
  PERFORM build_control.coordinator_append_event(old_lease.lease_id,'superseded',
    'coord-event:forward-supersede:'||substr(new_lease_id,13),
    encode(sha256(convert_to('forward:'||(p->>'request_sha256'),'UTF8')),'hex'),old_head.expires_at);
  INSERT INTO build_control.coordinator_leases(
    lease_id,leader_lease_id,resume_from_lease_id,program_id,wave_id,control_epoch,
    task_id,task_version,attempt_id,coordinator_id,runtime_generation,leader_fence_token,
    fence_token,admission_id,authorization_record_id,authorization_version,
    authorization_semantic_version,action_class,lock_set_sha256,
    acquisition_idempotency_key,acquisition_request_sha256,acquisition_kind,
    acquisition_behavior_sha256,acquired_at,initial_expires_at)
  VALUES(new_lease_id,NULL,old_lease.lease_id,old_lease.program_id,old_lease.wave_id,old_lease.control_epoch,
    old_lease.task_id,old_lease.task_version,old_lease.attempt_id,revision.successor_coordinator_id,
    expected_generation,new_fence,new_fence,admission.admission_id,admission.authorization_record_id,
    admission.authorization_version,admission.authorization_semantic_version,admission.action_class,
    revision.lock_set_sha256,lease_acquisition_key,p->>'request_sha256','resume',
    encode(sha256(convert_to(jsonb_build_array('forward-recovery',revision.capacity_revision_id,
      who,expected_generation,revision.lock_set_sha256,p->>'request_sha256')::text,'UTF8')),'hex'),
    database_now,expires_value);
  FOR claim IN SELECT c.lock_identity FROM build_control.coordinator_lock_claims c
    WHERE c.lease_id=old_lease.lease_id ORDER BY c.lock_identity
  LOOP INSERT INTO build_control.coordinator_lock_claims(lease_id,lock_identity,claimed_at)
    VALUES(new_lease_id,claim,database_now); END LOOP;
  PERFORM build_control.coordinator_append_event(new_lease_id,'resumed',
    'coord-event:forward-resumed:'||substr(new_lease_id,13),p->>'request_sha256',expires_value);
  recovery_id:='COORD-RECOVERY-'||encode(sha256(convert_to(jsonb_build_array(
    revision.capacity_revision_id,old_lease.lease_id,new_lease_id,who,
    old_lease.runtime_generation,expected_generation,new_fence,
    revision.lock_set_sha256,p->>'idempotency_key',p->>'request_sha256')::text,'UTF8')),'hex');
  result_value:=jsonb_build_object('recovery_id',recovery_id,'successor_lease_id',new_lease_id,
    'new_runtime_generation',expected_generation,'new_fence_token',new_fence,
    'lock_set_sha256',revision.lock_set_sha256);
  result_sha:=encode(sha256(convert_to(result_value::text,'UTF8')),'hex');
  INSERT INTO build_control.coordinator_forward_recoveries(
    recovery_id,capacity_revision_id,paused_lease_id,successor_lease_id,successor_admission_id,
    actor_principal_id,old_runtime_generation,new_runtime_generation,old_fence_token,new_fence_token,
    lock_set_sha256,idempotency_key,lease_acquisition_key,lease_seconds,
    request_sha256,result_sha256,recovered_at)
  VALUES(recovery_id,revision.capacity_revision_id,old_lease.lease_id,new_lease_id,admission.admission_id,
    who,old_lease.runtime_generation,expected_generation,old_lease.fence_token,new_fence,
    revision.lock_set_sha256,p->>'idempotency_key',lease_acquisition_key,
    (p->>'lease_seconds')::integer,
    p->>'request_sha256',result_sha,database_now);
  RETURN result_value||jsonb_build_object('result_sha256',result_sha);
END;
$function$;

CREATE TRIGGER coordinator_capacity_revisions_reject_mutation
  BEFORE UPDATE OR DELETE OR TRUNCATE ON build_control.coordinator_capacity_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION build_control.reject_mutation();
CREATE TRIGGER coordinator_capacity_revisions_reject_sensitive
  BEFORE INSERT ON build_control.coordinator_capacity_revisions
  FOR EACH ROW EXECUTE FUNCTION build_control.reject_sensitive_row();
CREATE TRIGGER coordinator_forward_recoveries_reject_mutation
  BEFORE UPDATE OR DELETE OR TRUNCATE ON build_control.coordinator_forward_recoveries
  FOR EACH STATEMENT EXECUTE FUNCTION build_control.reject_mutation();
CREATE TRIGGER coordinator_forward_recoveries_reject_sensitive
  BEFORE INSERT ON build_control.coordinator_forward_recoveries
  FOR EACH ROW EXECUTE FUNCTION build_control.reject_sensitive_row();

ALTER TABLE build_control.coordinator_capacity_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE build_control.coordinator_forward_recoveries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON build_control.coordinator_capacity_revisions,
  build_control.coordinator_forward_recoveries FROM PUBLIC,
  veroxa_build_owner,veroxa_build_identity_admin,veroxa_build_reader,veroxa_build_writer;
REVOKE ALL ON FUNCTION build_control.admit_coordinator_capacity_revision(jsonb),
  build_control.forward_recover_coordinator(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION build_action.principal(text),build_execution.exact_keys(jsonb,text[])
  TO veroxa_coordinator_guardian;
GRANT USAGE ON SCHEMA build_action TO veroxa_coordinator_guardian;
GRANT USAGE ON SCHEMA build_execution TO veroxa_coordinator_guardian;
GRANT USAGE ON SCHEMA build_control TO veroxa_action_issuer,veroxa_action_actor;
GRANT EXECUTE ON FUNCTION build_control.admit_coordinator_capacity_revision(jsonb)
  TO veroxa_action_issuer;
GRANT EXECUTE ON FUNCTION build_control.forward_recover_coordinator(jsonb)
  TO veroxa_action_actor;
GRANT SELECT ON build_control.coordinator_capacity_revisions,
  build_control.coordinator_forward_recoveries TO veroxa_build_reader,veroxa_build_owner;

ALTER TABLE build_control.coordinator_capacity_revisions OWNER TO veroxa_coordinator_guardian;
ALTER TABLE build_control.coordinator_forward_recoveries OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.admit_coordinator_capacity_revision(jsonb) OWNER TO veroxa_coordinator_guardian;
ALTER FUNCTION build_control.forward_recover_coordinator(jsonb) OWNER TO veroxa_coordinator_guardian;
