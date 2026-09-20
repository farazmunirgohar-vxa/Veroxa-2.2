-- Veroxa 2.2 / Gate 1 / CTRL-005
-- Execution evidence and atomic PASS admission. Apply only after CTRL-001..004
-- in a pristine disposable PostgreSQL 17 database.

DO $roles$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname IN
    ('veroxa_execution_guardian','veroxa_executor','veroxa_verifier')) THEN
    RAISE EXCEPTION 'unexpected pre-existing CTRL005 roles' USING ERRCODE='55000';
  END IF;
  CREATE ROLE veroxa_execution_guardian NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;
  CREATE ROLE veroxa_executor NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;
  CREATE ROLE veroxa_verifier NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOINHERIT NOREPLICATION NOBYPASSRLS;
END $roles$;

CREATE SCHEMA build_execution AUTHORIZATION veroxa_execution_guardian;
REVOKE ALL ON SCHEMA build_execution FROM PUBLIC;

CREATE TYPE build_execution.principal_kind AS ENUM ('executor','verifier');
CREATE TYPE build_execution.verdict AS ENUM ('PASS','INCONCLUSIVE','VERIFICATION_REJECTED');
CREATE TYPE build_execution.journal_state AS ENUM (
  'INTENT_RECORDED','AUTHORITY_AND_FENCE_RECHECKED','ACTION_ATTEMPTED',
  'RESULT_RECORDED','TARGET_READ_BACK','SETTLED'
);

CREATE TABLE build_execution.principals (
  principal_id text PRIMARY KEY,
  role_oid oid NOT NULL UNIQUE,
  role_name name NOT NULL UNIQUE,
  kind build_execution.principal_kind NOT NULL,
  enabled boolean NOT NULL,
  CHECK (principal_id ~ '^PRINCIPAL-[A-Z0-9-]{3,120}$')
);

CREATE TABLE build_execution.candidates (
  candidate_id text PRIMARY KEY,
  task_id text NOT NULL,
  task_version integer NOT NULL,
  executor_id text NOT NULL REFERENCES build_execution.principals(principal_id),
  source_commit text NOT NULL,
  source_tree text NOT NULL,
  candidate_sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(task_id,task_version),
  FOREIGN KEY(task_id,task_version) REFERENCES build_control.task_versions(task_id,version),
  CHECK(candidate_id ~ '^CANDIDATE-[A-Z0-9-]{3,120}$'),
  CHECK(source_commit ~ '^[0-9a-f]{40}$' AND source_tree ~ '^[0-9a-f]{40}$'
    AND candidate_sha256 ~ '^[0-9a-f]{64}$' AND isfinite(created_at))
);

CREATE TABLE build_execution.evidence_manifests (
  manifest_id text PRIMARY KEY,
  candidate_id text NOT NULL UNIQUE REFERENCES build_execution.candidates(candidate_id),
  expected_items jsonb NOT NULL,
  expected_items_sha256 text NOT NULL,
  frozen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(manifest_id ~ '^MANIFEST-[A-Z0-9-]{3,120}$'),
  CHECK(jsonb_typeof(expected_items)='array' AND jsonb_array_length(expected_items)>0),
  CHECK(expected_items_sha256 = encode(sha256(convert_to(expected_items::text,'UTF8')),'hex')),
  CHECK(isfinite(frozen_at))
);

CREATE TABLE build_execution.evidence_items (
  manifest_id text NOT NULL REFERENCES build_execution.evidence_manifests(manifest_id),
  evidence_key text NOT NULL,
  evidence_version integer NOT NULL,
  supersedes_version integer,
  evidence_sha256 text NOT NULL,
  outcome text NOT NULL,
  contradiction boolean NOT NULL DEFAULT false,
  verifier_id text NOT NULL REFERENCES build_execution.principals(principal_id),
  correction_reason_sha256 text,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(manifest_id,evidence_key,evidence_version),
  CHECK((evidence_version=1 AND supersedes_version IS NULL AND correction_reason_sha256 IS NULL)
    OR (evidence_version>1 AND supersedes_version=evidence_version-1 AND correction_reason_sha256 ~ '^[0-9a-f]{64}$')),
  CHECK(evidence_key ~ '^[a-z][a-z0-9_.:-]{2,160}$'),
  CHECK(evidence_sha256 ~ '^[0-9a-f]{64}$'),
  CHECK(outcome IN ('PASS','FAIL','MISSING','CORRUPT')),
  CHECK(isfinite(admitted_at))
);

CREATE TABLE build_execution.verifications (
  verification_id text PRIMARY KEY,
  candidate_id text NOT NULL REFERENCES build_execution.candidates(candidate_id),
  manifest_id text NOT NULL REFERENCES build_execution.evidence_manifests(manifest_id),
  decision_sequence integer NOT NULL,
  verifier_id text NOT NULL REFERENCES build_execution.principals(principal_id),
  verdict build_execution.verdict NOT NULL,
  observed_commit text NOT NULL,
  observed_tree text NOT NULL,
  observed_candidate_sha256 text NOT NULL,
  evidence_set_sha256 text NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(candidate_id,decision_sequence),
  CHECK(verification_id ~ '^VERIFICATION-[A-Z0-9-]{3,120}$'),
  CHECK(observed_commit ~ '^[0-9a-f]{40}$' AND observed_tree ~ '^[0-9a-f]{40}$'),
  CHECK(observed_candidate_sha256 ~ '^[0-9a-f]{64}$' AND evidence_set_sha256 ~ '^[0-9a-f]{64}$'),
  CHECK(isfinite(decided_at))
);

CREATE TABLE build_execution.action_journal (
  action_id text NOT NULL,
  sequence integer NOT NULL,
  candidate_id text NOT NULL REFERENCES build_execution.candidates(candidate_id),
  state build_execution.journal_state NOT NULL,
  actor_id text NOT NULL REFERENCES build_execution.principals(principal_id),
  idempotency_key text NOT NULL UNIQUE,
  record_sha256 text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(action_id,sequence),
  UNIQUE(action_id,state),
  CHECK(action_id ~ '^ACTION-[A-Z0-9-]{3,120}$' AND sequence BETWEEN 1 AND 6),
  CHECK(idempotency_key ~ '^action:[a-zA-Z0-9:_-]{3,180}$'),
  CHECK(record_sha256 ~ '^[0-9a-f]{64}$' AND isfinite(recorded_at))
);

CREATE TABLE build_execution.pass_envelopes (
  envelope_id text PRIMARY KEY,
  task_id text NOT NULL,
  leased_task_version integer NOT NULL,
  candidate_task_version integer NOT NULL,
  payload jsonb NOT NULL,
  payload_sha256 text NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(task_id,leased_task_version),
  FOREIGN KEY(task_id,leased_task_version) REFERENCES build_control.task_versions(task_id,version),
  CHECK(envelope_id ~ '^PASS-ENVELOPE-[A-Z0-9-]{3,120}$'),
  CHECK(candidate_task_version=leased_task_version+1),
  CHECK(payload_sha256=encode(sha256(convert_to(payload::text,'UTF8')),'hex')),
  CHECK(isfinite(admitted_at))
);

CREATE TABLE build_execution.pass_receipts (
  receipt_id text PRIMARY KEY,
  verification_id text NOT NULL UNIQUE REFERENCES build_execution.verifications(verification_id),
  candidate_id text NOT NULL UNIQUE REFERENCES build_execution.candidates(candidate_id),
  manifest_id text NOT NULL UNIQUE REFERENCES build_execution.evidence_manifests(manifest_id),
  coordinator_lease_id text NOT NULL UNIQUE REFERENCES build_control.coordinator_leases(lease_id),
  pass_event_id text NOT NULL UNIQUE REFERENCES build_control.task_transition_events(event_id),
  evidence_id text NOT NULL UNIQUE REFERENCES build_control.task_evidence_admissions(evidence_id),
  request_payload jsonb NOT NULL,
  request_sha256 text NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(receipt_id ~ '^EXEC-PASS-[A-Z0-9-]{3,120}$' AND isfinite(committed_at)),
  CHECK(jsonb_typeof(request_payload)='object'),
  CHECK(request_sha256 ~ '^[0-9a-f]{64}$'
    AND request_sha256=encode(sha256(convert_to(request_payload::text,'UTF8')),'hex'))
);

CREATE FUNCTION build_execution.admit_pass_envelope(
  p_envelope_id text,p_task_id text,p_leased_task_version integer,p_payload jsonb,p_payload_sha256 text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_control SET row_security=off AS $$
DECLARE expected_keys text[]:=ARRAY['authorization_record_id','authorization_version','authorization_semantic_version','expected_authorization_record_sha256','evidence_id','successor_task_id','successor_task_version','wave_id','control_epoch','source_commit','source_tree','workflow_run_id','workflow_job_id','verifier_identity','verifier_comment_id','candidate_sha256','current_state_record_id','current_state_version','current_state_semantic_version','current_state_record_sha256'];
BEGIN
  IF p_payload_sha256<>encode(sha256(convert_to(p_payload::text,'UTF8')),'hex')
    OR build_control.jsonb_has_only_keys(p_payload,expected_keys) IS DISTINCT FROM true
    OR build_control.jsonb_has_required_keys(p_payload,expected_keys) IS DISTINCT FROM true
    OR NOT EXISTS(SELECT FROM build_control.task_versions WHERE task_id=p_task_id AND version=p_leased_task_version AND status='planned')
  THEN RAISE EXCEPTION 'invalid pre-authorized PASS envelope' USING ERRCODE='42501'; END IF;
  INSERT INTO build_execution.pass_envelopes(envelope_id,task_id,leased_task_version,candidate_task_version,payload,payload_sha256)
  VALUES(p_envelope_id,p_task_id,p_leased_task_version,p_leased_task_version+1,p_payload,p_payload_sha256);
  RETURN p_envelope_id;
END $$;

CREATE FUNCTION build_execution.principal(p_kind build_execution.principal_kind)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $$
DECLARE who text;
BEGIN
  SELECT p.principal_id INTO who FROM build_execution.principals p
  JOIN pg_roles r ON r.oid=p.role_oid AND r.rolname=p.role_name
  WHERE r.rolname=session_user AND p.kind=p_kind AND p.enabled
    AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolbypassrls
    AND pg_has_role(session_user,CASE p_kind WHEN 'executor' THEN 'veroxa_executor' ELSE 'veroxa_verifier' END,'USAGE');
  IF who IS NULL THEN RAISE EXCEPTION 'unauthenticated execution principal' USING ERRCODE='42501'; END IF;
  RETURN who;
END $$;

CREATE FUNCTION build_execution.admit_principal(
  p_principal_id text,p_role_name name,p_kind build_execution.principal_kind
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $$
DECLARE r record; required_role text;
BEGIN
  IF p_principal_id !~ '^PRINCIPAL-[A-Z0-9-]{3,120}$' THEN RAISE EXCEPTION 'invalid principal identity' USING ERRCODE='22023'; END IF;
  SELECT * INTO r FROM pg_roles WHERE rolname=p_role_name;
  required_role:=CASE p_kind WHEN 'executor' THEN 'veroxa_executor' ELSE 'veroxa_verifier' END;
  IF r.rolname IS NULL OR NOT r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls
    OR NOT pg_has_role(p_role_name::name,required_role::name,'MEMBER')
    OR (p_kind='executor' AND pg_has_role(p_role_name::name,'veroxa_verifier'::name,'MEMBER'))
    OR (p_kind='verifier' AND pg_has_role(p_role_name::name,'veroxa_executor'::name,'MEMBER'))
  THEN RAISE EXCEPTION 'principal role is unsafe or crosses executor/verifier boundary' USING ERRCODE='42501'; END IF;
  INSERT INTO build_execution.principals VALUES(p_principal_id,r.oid,r.rolname,p_kind,true);
  RETURN p_principal_id;
END $$;

CREATE FUNCTION build_execution.freeze_candidate(
  p_candidate text,p_task text,p_version integer,p_commit text,p_tree text,p_sha text,
  p_manifest text,p_expected jsonb
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $$
DECLARE who text; old build_execution.candidates; expected_sha text;
BEGIN
  who:=build_execution.principal('executor');
  IF jsonb_typeof(p_expected)<>'array' OR jsonb_array_length(p_expected)=0
    OR EXISTS(SELECT FROM jsonb_array_elements(p_expected) e
      WHERE jsonb_typeof(e)<>'object' OR NOT (e ? 'key' AND e ? 'sha256')
        OR e->>'key' !~ '^[a-z][a-z0-9_.:-]{2,160}$' OR e->>'sha256' !~ '^[0-9a-f]{64}$')
    OR (SELECT count(*) FROM jsonb_array_elements(p_expected)) <>
       (SELECT count(DISTINCT e->>'key') FROM jsonb_array_elements(p_expected)e)
  THEN RAISE EXCEPTION 'invalid frozen evidence manifest' USING ERRCODE='22023'; END IF;
  expected_sha:=encode(sha256(convert_to(p_expected::text,'UTF8')),'hex');
  SELECT * INTO old FROM build_execution.candidates WHERE candidate_id=p_candidate;
  IF FOUND THEN
    IF old.task_id<>p_task OR old.task_version<>p_version OR old.executor_id<>who
      OR old.source_commit<>p_commit OR old.source_tree<>p_tree OR old.candidate_sha256<>p_sha
      OR NOT EXISTS(SELECT FROM build_execution.evidence_manifests m WHERE m.manifest_id=p_manifest
        AND m.candidate_id=p_candidate AND m.expected_items=p_expected AND m.expected_items_sha256=expected_sha)
    THEN RAISE EXCEPTION 'candidate or manifest mutation denied' USING ERRCODE='23514'; END IF;
    RETURN p_candidate;
  END IF;
  IF p_commit !~ '^[0-9a-f]{40}$' OR p_tree !~ '^[0-9a-f]{40}$' OR p_sha !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'invalid candidate identity' USING ERRCODE='22023'; END IF;
  INSERT INTO build_execution.candidates VALUES(p_candidate,p_task,p_version,who,p_commit,p_tree,p_sha,clock_timestamp());
  INSERT INTO build_execution.evidence_manifests VALUES(p_manifest,p_candidate,p_expected,expected_sha,clock_timestamp());
  RETURN p_candidate;
END $$;

CREATE FUNCTION build_execution.record_evidence(
  p_manifest text,p_key text,p_sha text,p_outcome text,p_contradiction boolean,p_correction_reason_sha256 text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $$
DECLARE who text; m build_execution.evidence_manifests; old build_execution.evidence_items;
BEGIN
  who:=build_execution.principal('verifier');
  SELECT * INTO m FROM build_execution.evidence_manifests WHERE manifest_id=p_manifest FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT FROM jsonb_array_elements(m.expected_items)e
    WHERE e->>'key'=p_key AND e->>'sha256'=p_sha)
  THEN RAISE EXCEPTION 'evidence outside frozen manifest or corrupt' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE manifest_id=p_manifest)
  THEN RAISE EXCEPTION 'evidence is sealed by atomic PASS' USING ERRCODE='55000'; END IF;
  SELECT * INTO old FROM build_execution.evidence_items WHERE manifest_id=p_manifest AND evidence_key=p_key ORDER BY evidence_version DESC LIMIT 1 FOR SHARE;
  IF FOUND THEN
    IF old.evidence_sha256=p_sha AND old.outcome=p_outcome AND old.contradiction=p_contradiction THEN RETURN old.evidence_version; END IF;
    IF p_correction_reason_sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'evidence correction requires immutable reason' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO build_execution.evidence_items(manifest_id,evidence_key,evidence_version,supersedes_version,evidence_sha256,outcome,contradiction,verifier_id,correction_reason_sha256)
    VALUES(p_manifest,p_key,coalesce(old.evidence_version,0)+1,old.evidence_version,p_sha,p_outcome,p_contradiction,who,p_correction_reason_sha256);
  RETURN coalesce(old.evidence_version,0)+1;
END $$;

CREATE FUNCTION build_execution.decide_verification(
  p_verification text,p_candidate text,p_manifest text,p_verdict build_execution.verdict,
  p_commit text,p_tree text,p_candidate_sha text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $$
DECLARE who text; c build_execution.candidates; m build_execution.evidence_manifests; evidence_sha text; seq integer;
  old build_execution.verifications; candidate_task_id text; receipt build_execution.pass_receipts; old_found boolean;
BEGIN
  who:=build_execution.principal('verifier');
  SELECT task_id INTO candidate_task_id FROM build_execution.candidates WHERE candidate_id=p_candidate;
  IF candidate_task_id IS NULL THEN RAISE EXCEPTION 'candidate is missing' USING ERRCODE='23503'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));
  SELECT * INTO c FROM build_execution.candidates WHERE candidate_id=p_candidate FOR SHARE;
  SELECT * INTO m FROM build_execution.evidence_manifests WHERE manifest_id=p_manifest AND candidate_id=p_candidate FOR UPDATE;
  IF c.candidate_id IS NULL OR m.manifest_id IS NULL OR c.task_id<>candidate_task_id OR c.executor_id=who
  THEN RAISE EXCEPTION 'executor/verifier separation denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO old FROM build_execution.verifications WHERE verification_id=p_verification;
  old_found:=FOUND;
  SELECT * INTO receipt FROM build_execution.pass_receipts WHERE candidate_id=p_candidate;
  IF old_found THEN
    IF old.candidate_id<>p_candidate OR old.manifest_id<>p_manifest OR old.verifier_id<>who OR old.verdict<>p_verdict
      OR old.observed_commit<>p_commit OR old.observed_tree<>p_tree OR old.observed_candidate_sha256<>p_candidate_sha
    THEN RAISE EXCEPTION 'changed verification replay denied' USING ERRCODE='23514'; END IF;
    IF EXISTS(SELECT FROM build_execution.verifications later WHERE later.candidate_id=p_candidate AND later.decision_sequence>old.decision_sequence)
    THEN RAISE EXCEPTION 'stale verification replay denied' USING ERRCODE='23514'; END IF;
    IF receipt.receipt_id IS NOT NULL AND receipt.verification_id<>old.verification_id
    THEN RAISE EXCEPTION 'verification history sealed by another atomic PASS' USING ERRCODE='55000'; END IF;
    RETURN old.verification_id;
  END IF;
  IF receipt.receipt_id IS NOT NULL
  THEN RAISE EXCEPTION 'verification history is sealed by atomic PASS' USING ERRCODE='55000'; END IF;
  IF c.source_commit<>p_commit OR c.source_tree<>p_tree OR c.candidate_sha256<>p_candidate_sha
  THEN RAISE EXCEPTION 'candidate mutation detected' USING ERRCODE='23514'; END IF;
  IF (SELECT count(*) FROM (SELECT DISTINCT ON(evidence_key) evidence_key FROM build_execution.evidence_items WHERE manifest_id=p_manifest ORDER BY evidence_key,evidence_version DESC)x)<>jsonb_array_length(m.expected_items)
    OR EXISTS(SELECT FROM (SELECT DISTINCT ON(evidence_key) * FROM build_execution.evidence_items WHERE manifest_id=p_manifest ORDER BY evidence_key,evidence_version DESC)x WHERE outcome<>'PASS' OR contradiction)
  THEN
    IF p_verdict='PASS' THEN RAISE EXCEPTION 'missing, failed, corrupt, or contradictory evidence' USING ERRCODE='23514'; END IF;
  ELSIF p_verdict<>'PASS' THEN NULL;
  END IF;
  evidence_sha:=encode(sha256(convert_to(coalesce((SELECT jsonb_agg(jsonb_build_object('key',evidence_key,'version',evidence_version,'sha256',evidence_sha256,'outcome',outcome,'contradiction',contradiction) ORDER BY evidence_key) FROM (SELECT DISTINCT ON(evidence_key) * FROM build_execution.evidence_items WHERE manifest_id=p_manifest ORDER BY evidence_key,evidence_version DESC)x),'[]'::jsonb)::text,'UTF8')),'hex');
  SELECT coalesce(max(decision_sequence),0)+1 INTO seq FROM build_execution.verifications WHERE candidate_id=p_candidate;
  INSERT INTO build_execution.verifications VALUES(p_verification,p_candidate,p_manifest,seq,who,p_verdict,p_commit,p_tree,p_candidate_sha,evidence_sha,clock_timestamp());
  RETURN p_verification;
END $$;

CREATE FUNCTION build_execution.record_action(
  p_action text,p_candidate text,p_state build_execution.journal_state,
  p_idempotency text,p_record_sha text
) RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution SET row_security=off AS $$
DECLARE who text; expected integer; old build_execution.action_journal;
  candidate_task_id text; candidate_executor text; candidate_manifest_id text;
BEGIN
  who:=build_execution.principal('executor');
  SELECT task_id,executor_id INTO candidate_task_id,candidate_executor
  FROM build_execution.candidates WHERE candidate_id=p_candidate;
  IF candidate_task_id IS NULL OR candidate_executor<>who
  THEN RAISE EXCEPTION 'only the candidate executor may journal actions' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||candidate_task_id,0));
  SELECT task_id,executor_id INTO candidate_task_id,candidate_executor
  FROM build_execution.candidates WHERE candidate_id=p_candidate FOR SHARE;
  SELECT manifest_id INTO candidate_manifest_id FROM build_execution.evidence_manifests
  WHERE candidate_id=p_candidate FOR UPDATE;
  IF candidate_task_id IS NULL OR candidate_executor<>who OR candidate_manifest_id IS NULL
  THEN RAISE EXCEPTION 'candidate changed while acquiring journal lock' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT FROM build_execution.pass_receipts WHERE candidate_id=p_candidate)
  THEN RAISE EXCEPTION 'action journal is sealed by atomic PASS' USING ERRCODE='55000'; END IF;
  SELECT * INTO old FROM build_execution.action_journal WHERE idempotency_key=p_idempotency;
  IF FOUND THEN
    IF old.action_id<>p_action OR old.candidate_id<>p_candidate OR old.state<>p_state OR old.actor_id<>who OR old.record_sha256<>p_record_sha
    THEN RAISE EXCEPTION 'changed action replay denied' USING ERRCODE='23514'; END IF;
    RETURN old.sequence;
  END IF;
  expected:=CASE p_state WHEN 'INTENT_RECORDED' THEN 1 WHEN 'AUTHORITY_AND_FENCE_RECHECKED' THEN 2
    WHEN 'ACTION_ATTEMPTED' THEN 3 WHEN 'RESULT_RECORDED' THEN 4 WHEN 'TARGET_READ_BACK' THEN 5 ELSE 6 END;
  IF (SELECT coalesce(max(sequence),0)+1 FROM build_execution.action_journal WHERE action_id=p_action)<>expected
  THEN RAISE EXCEPTION 'action journal transition denied' USING ERRCODE='23514'; END IF;
  INSERT INTO build_execution.action_journal VALUES(p_action,expected,p_candidate,p_state,who,p_idempotency,p_record_sha,clock_timestamp());
  RETURN expected;
END $$;

CREATE FUNCTION build_execution.commit_pass_atomic(
  p_receipt_id text,p_verification_id text,p_candidate_id text,p_manifest_id text,
  p_task_id text,p_expected_task_version integer,p_successor_task_id text,p_expected_successor_task_version integer,
  p_wave_id text,p_control_epoch bigint,p_authorization_record_id text,p_authorization_version integer,
  p_authorization_semantic_version text,p_expected_authorization_record_sha256 text,p_evidence_id text,
  p_workflow_run_id bigint,p_workflow_job_id bigint,p_verifier_comment_id bigint,
  p_current_state_record_id text,p_current_state_version integer,p_current_state_semantic_version text,p_current_state_record_sha256 text,
  p_lease_id text,p_attempt_id text,p_runtime_generation bigint,p_leader_fence_token bigint,p_fence_token bigint,
  p_coordinator_authorization_id text,p_coordinator_authorization_version integer,p_action_class text,p_lock_set_sha256 text,
  p_release_idempotency_key text,p_release_request_sha256 text
) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,build_execution,build_control SET row_security=off AS $$
DECLARE who text; c build_execution.candidates; v build_execution.verifications; m build_execution.evidence_manifests;
  pass_event text; evidence_set_sha text; existing build_execution.pass_receipts; envelope build_execution.pass_envelopes; expected_envelope jsonb;
  request_payload jsonb; request_sha text;
BEGIN
  who:=build_execution.principal('verifier');
  IF p_receipt_id !~ '^EXEC-PASS-[A-Z0-9-]{3,120}$' THEN RAISE EXCEPTION 'invalid receipt identity' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctrl005:'||p_task_id,0));
  SELECT * INTO c FROM build_execution.candidates WHERE candidate_id=p_candidate_id FOR SHARE;
  SELECT * INTO m FROM build_execution.evidence_manifests WHERE manifest_id=p_manifest_id AND candidate_id=p_candidate_id FOR UPDATE;
  SELECT * INTO v FROM build_execution.verifications WHERE verification_id=p_verification_id AND candidate_id=p_candidate_id FOR SHARE;
  expected_envelope:=jsonb_build_object(
    'authorization_record_id',p_authorization_record_id,'authorization_version',p_authorization_version,
    'authorization_semantic_version',p_authorization_semantic_version,'expected_authorization_record_sha256',p_expected_authorization_record_sha256,
    'evidence_id',p_evidence_id,'successor_task_id',p_successor_task_id,'successor_task_version',p_expected_successor_task_version,
    'wave_id',p_wave_id,'control_epoch',p_control_epoch,'source_commit',c.source_commit,'source_tree',c.source_tree,
    'workflow_run_id',p_workflow_run_id,'workflow_job_id',p_workflow_job_id,'verifier_identity',who,
    'verifier_comment_id',p_verifier_comment_id,'candidate_sha256',c.candidate_sha256,
    'current_state_record_id',p_current_state_record_id,'current_state_version',p_current_state_version,
    'current_state_semantic_version',p_current_state_semantic_version,'current_state_record_sha256',p_current_state_record_sha256);
  SELECT * INTO envelope FROM build_execution.pass_envelopes WHERE task_id=p_task_id AND leased_task_version=p_expected_task_version FOR SHARE;
  request_payload:=jsonb_build_object(
    'receipt_id',p_receipt_id,'verification_id',p_verification_id,'candidate_id',p_candidate_id,'manifest_id',p_manifest_id,
    'task_id',p_task_id,'leased_task_version',p_expected_task_version,'successor_task_id',p_successor_task_id,
    'successor_task_version',p_expected_successor_task_version,'wave_id',p_wave_id,'control_epoch',p_control_epoch,
    'authorization_record_id',p_authorization_record_id,'authorization_version',p_authorization_version,
    'authorization_semantic_version',p_authorization_semantic_version,'expected_authorization_record_sha256',p_expected_authorization_record_sha256,
    'evidence_id',p_evidence_id,'workflow_run_id',p_workflow_run_id,'workflow_job_id',p_workflow_job_id,
    'verifier_identity',who,'verifier_comment_id',p_verifier_comment_id,'current_state_record_id',p_current_state_record_id,
    'current_state_version',p_current_state_version,'current_state_semantic_version',p_current_state_semantic_version,
    'current_state_record_sha256',p_current_state_record_sha256,'lease_id',p_lease_id,'attempt_id',p_attempt_id,
    'runtime_generation',p_runtime_generation,'leader_fence_token',p_leader_fence_token,'fence_token',p_fence_token,
    'coordinator_authorization_id',p_coordinator_authorization_id,'coordinator_authorization_version',p_coordinator_authorization_version,
    'action_class',p_action_class,'lock_set_sha256',p_lock_set_sha256,'release_idempotency_key',p_release_idempotency_key,
    'release_request_sha256',p_release_request_sha256,'source_commit',c.source_commit,'source_tree',c.source_tree,
    'candidate_sha256',c.candidate_sha256,'manifest_expected_items_sha256',m.expected_items_sha256,
    'verification_evidence_set_sha256',v.evidence_set_sha256,'pass_envelope_id',envelope.envelope_id,
    'pass_envelope_payload_sha256',envelope.payload_sha256);
  request_sha:=encode(sha256(convert_to(request_payload::text,'UTF8')),'hex');
  SELECT * INTO existing FROM build_execution.pass_receipts WHERE receipt_id=p_receipt_id;
  IF FOUND THEN
    IF existing.verification_id<>p_verification_id OR existing.candidate_id<>p_candidate_id OR existing.manifest_id<>p_manifest_id
      OR existing.coordinator_lease_id<>p_lease_id OR existing.evidence_id<>p_evidence_id
      OR existing.request_payload<>request_payload OR existing.request_sha256<>request_sha
    THEN RAISE EXCEPTION 'changed atomic PASS replay denied' USING ERRCODE='23514'; END IF;
    RETURN existing.pass_event_id;
  END IF;
  IF c.candidate_id IS NULL OR m.manifest_id IS NULL OR v.verification_id IS NULL OR v.verifier_id<>who OR c.executor_id=who OR v.verdict<>'PASS'
    OR v.verification_id<>p_verification_id OR v.manifest_id<>p_manifest_id
    OR EXISTS(SELECT FROM build_execution.verifications later WHERE later.candidate_id=p_candidate_id AND later.decision_sequence>v.decision_sequence)
    OR c.task_id<>p_task_id OR c.task_version<>p_expected_task_version
    OR v.observed_commit<>c.source_commit OR v.observed_tree<>c.source_tree OR v.observed_candidate_sha256<>c.candidate_sha256
  THEN RAISE EXCEPTION 'independent immutable PASS verification missing' USING ERRCODE='42501'; END IF;
  IF (SELECT count(*) FROM (SELECT DISTINCT ON(evidence_key) evidence_key FROM build_execution.evidence_items WHERE manifest_id=p_manifest_id ORDER BY evidence_key,evidence_version DESC)x)<>jsonb_array_length(m.expected_items)
    OR EXISTS(SELECT FROM (SELECT DISTINCT ON(evidence_key) * FROM build_execution.evidence_items WHERE manifest_id=p_manifest_id ORDER BY evidence_key,evidence_version DESC)x WHERE outcome<>'PASS' OR contradiction)
  THEN RAISE EXCEPTION 'frozen evidence is missing, corrupt, or contradictory' USING ERRCODE='23514'; END IF;
  evidence_set_sha:=encode(sha256(convert_to((SELECT jsonb_agg(jsonb_build_object('key',evidence_key,'version',evidence_version,'sha256',evidence_sha256,'outcome',outcome,'contradiction',contradiction) ORDER BY evidence_key) FROM (SELECT DISTINCT ON(evidence_key) * FROM build_execution.evidence_items WHERE manifest_id=p_manifest_id ORDER BY evidence_key,evidence_version DESC)x)::text,'UTF8')),'hex');
  IF evidence_set_sha<>v.evidence_set_sha256 THEN RAISE EXCEPTION 'evidence corruption detected' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT FROM build_execution.action_journal WHERE candidate_id=p_candidate_id)
    OR EXISTS(SELECT FROM build_execution.action_journal WHERE candidate_id=p_candidate_id GROUP BY action_id
      HAVING count(*)<>6 OR count(DISTINCT state)<>6 OR min(sequence)<>1 OR max(sequence)<>6 OR bool_or(actor_id<>c.executor_id))
  THEN RAISE EXCEPTION 'every candidate action journal must be complete and settled' USING ERRCODE='55000'; END IF;
  IF build_control.coordinator_runtime_live(p_lease_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'coordinator lease is not live' USING ERRCODE='55000'; END IF;
  IF envelope.envelope_id IS NULL OR envelope.candidate_task_version<>p_expected_task_version+1 OR envelope.payload<>expected_envelope
    OR envelope.payload_sha256<>encode(sha256(convert_to(expected_envelope::text,'UTF8')),'hex')
  THEN RAISE EXCEPTION 'exact pre-authorized PASS envelope missing' USING ERRCODE='42501'; END IF;

  -- The inherited coordinator release requires the leased task head to remain
  -- planned. Release first, then append verified_candidate, then close PASS.
  -- All writes remain one database transaction; any later failure rolls the
  -- release event back with the verified transition and closeout bundle.
  PERFORM build_control.release_coordinator_lease(
    p_lease_id,p_task_id,p_attempt_id,p_runtime_generation,p_leader_fence_token,p_fence_token,
    p_coordinator_authorization_id,p_coordinator_authorization_version,p_action_class,p_lock_set_sha256,
    p_release_idempotency_key,p_release_request_sha256
  );
  INSERT INTO build_control.task_versions(task_id,version,status,supersedes_version,supersession_reason,recorded_at)
  VALUES(p_task_id,p_expected_task_version+1,'verified_candidate',p_expected_task_version,
    'Independent immutable CTRL005 candidate verification admitted atomically',clock_timestamp());
  PERFORM build_control.admit_task_pass_authorization(
    p_authorization_record_id,p_authorization_version,p_authorization_semantic_version,p_expected_authorization_record_sha256,
    p_task_id,p_expected_task_version+1,p_successor_task_id,p_expected_successor_task_version,p_wave_id,p_control_epoch,
    p_evidence_id,c.source_commit,c.source_tree,p_workflow_run_id,p_workflow_job_id,who,'PASS',p_verifier_comment_id,c.candidate_sha256,
    p_current_state_record_id,p_current_state_version,p_current_state_semantic_version,p_current_state_record_sha256);
  pass_event:=build_control.close_task_pass_atomic(
    p_task_id,p_expected_task_version+1,p_successor_task_id,p_expected_successor_task_version,p_wave_id,p_control_epoch,
    p_authorization_record_id,p_authorization_version,p_authorization_semantic_version,p_expected_authorization_record_sha256,
    p_evidence_id,c.source_commit,c.source_tree,p_workflow_run_id,p_workflow_job_id,who,p_verifier_comment_id,c.candidate_sha256,
    p_current_state_record_id,p_current_state_version,p_current_state_semantic_version,p_current_state_record_sha256
  );
  INSERT INTO build_execution.pass_receipts(receipt_id,verification_id,candidate_id,manifest_id,coordinator_lease_id,pass_event_id,evidence_id,request_payload,request_sha256)
    VALUES(p_receipt_id,p_verification_id,p_candidate_id,p_manifest_id,p_lease_id,pass_event,p_evidence_id,request_payload,request_sha);
  RETURN pass_event;
END $$;

CREATE FUNCTION build_execution.reject_mutation() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,build_execution AS $$
BEGIN RAISE EXCEPTION 'immutable CTRL005 evidence' USING ERRCODE='55000'; END $$;

DO $immutability$
DECLARE n text;
BEGIN
  FOREACH n IN ARRAY ARRAY['principals','candidates','evidence_manifests','evidence_items','verifications','action_journal','pass_envelopes','pass_receipts'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON build_execution.%I FOR EACH STATEMENT EXECUTE FUNCTION build_execution.reject_mutation()',n||'_immutable',n);
  END LOOP;
END $immutability$;

REVOKE ALL ON ALL TABLES IN SCHEMA build_execution FROM PUBLIC,veroxa_executor,veroxa_verifier;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_execution FROM PUBLIC,veroxa_executor,veroxa_verifier;
GRANT USAGE ON SCHEMA build_control TO veroxa_execution_guardian;
GRANT INSERT ON build_control.task_versions TO veroxa_execution_guardian;
GRANT EXECUTE ON FUNCTION build_control.coordinator_runtime_live(text),
  build_control.jsonb_has_only_keys(jsonb,text[]),build_control.jsonb_has_required_keys(jsonb,text[]),
  build_control.close_task_pass_atomic(text,integer,text,integer,text,bigint,text,integer,text,text,text,text,text,bigint,bigint,text,bigint,text,text,integer,text,text),
  build_control.admit_task_pass_authorization(text,integer,text,text,text,integer,text,integer,text,bigint,text,text,text,bigint,bigint,text,text,bigint,text,text,integer,text,text),
  build_control.release_coordinator_lease(text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)
TO veroxa_execution_guardian;
GRANT USAGE ON SCHEMA build_execution TO veroxa_executor,veroxa_verifier,veroxa_build_identity_admin;
GRANT EXECUTE ON FUNCTION build_execution.freeze_candidate(text,text,integer,text,text,text,text,jsonb),build_execution.record_action(text,text,build_execution.journal_state,text,text) TO veroxa_executor;
GRANT EXECUTE ON FUNCTION build_execution.record_evidence(text,text,text,text,boolean,text),build_execution.decide_verification(text,text,text,build_execution.verdict,text,text,text) TO veroxa_verifier;
GRANT EXECUTE ON FUNCTION build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text) TO veroxa_verifier;
GRANT EXECUTE ON FUNCTION build_execution.admit_principal(text,name,build_execution.principal_kind) TO veroxa_build_identity_admin;
GRANT EXECUTE ON FUNCTION build_execution.admit_pass_envelope(text,text,integer,jsonb,text) TO veroxa_build_identity_admin;
GRANT SELECT ON ALL TABLES IN SCHEMA build_execution TO veroxa_executor,veroxa_verifier,veroxa_build_reader;

ALTER TYPE build_execution.principal_kind OWNER TO veroxa_execution_guardian;
ALTER TYPE build_execution.verdict OWNER TO veroxa_execution_guardian;
ALTER TYPE build_execution.journal_state OWNER TO veroxa_execution_guardian;
DO $owners$ DECLARE n text; BEGIN FOREACH n IN ARRAY ARRAY['principals','candidates','evidence_manifests','evidence_items','verifications','action_journal','pass_envelopes','pass_receipts'] LOOP EXECUTE format('ALTER TABLE build_execution.%I OWNER TO veroxa_execution_guardian',n); END LOOP; END $owners$;
ALTER FUNCTION build_execution.principal(build_execution.principal_kind) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.admit_principal(text,name,build_execution.principal_kind) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.admit_pass_envelope(text,text,integer,jsonb,text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.freeze_candidate(text,text,integer,text,text,text,text,jsonb) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.record_evidence(text,text,text,text,boolean,text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.decide_verification(text,text,text,build_execution.verdict,text,text,text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.record_action(text,text,build_execution.journal_state,text,text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text) OWNER TO veroxa_execution_guardian;
ALTER FUNCTION build_execution.reject_mutation() OWNER TO veroxa_execution_guardian;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_execution_guardian REVOKE USAGE ON TYPES FROM PUBLIC;
