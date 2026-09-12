-- CTRL-004: bounded synthetic decision/reservation primitive, PostgreSQL 17.
-- No provider, external executor, PASS transition, scheduler or monetary spend.
DO $roles$
DECLARE n text;
BEGIN
  FOREACH n IN ARRAY ARRAY['veroxa_action_guardian','veroxa_action_issuer','veroxa_action_actor','veroxa_action_attestor'] LOOP
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname=n) THEN
      RAISE EXCEPTION 'unexpected pre-existing action role' USING ERRCODE='55000';
    END IF;
    EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',n);
  END LOOP;
END $roles$;
CREATE SCHEMA build_action AUTHORIZATION veroxa_action_guardian;
REVOKE ALL ON SCHEMA build_action FROM PUBLIC;

CREATE TABLE build_action.principals (
  principal_id text PRIMARY KEY CHECK (principal_id ~ '^PRINCIPAL-[A-Z0-9-]{3,80}$'),
  role_oid oid NOT NULL UNIQUE,
  role_name name NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('issuer','actor','attestor')),
  enabled boolean NOT NULL DEFAULT true
);
-- Empty until a trusted database administrator binds existing LOGIN role OID/name.
-- Runtime APIs cannot enroll principals, change role membership, or set enabled.
CREATE TABLE build_action.registry (
  action_name text PRIMARY KEY,
  action_class text NOT NULL CHECK (action_class IN ('A','B','C')),
  units bigint NOT NULL CHECK (units BETWEEN 1 AND 1000000),
  consent_required boolean NOT NULL,
  system_name text NOT NULL CHECK(system_name='disposable-build-test'),
  environment text NOT NULL CHECK(environment='disposable'),
  parameter_keys text[] NOT NULL CHECK(parameter_keys=ARRAY['fixture_sha256'])
);
INSERT INTO build_action.registry VALUES
 ('synthetic.inspect','A',1,false,'disposable-build-test','disposable',ARRAY['fixture_sha256']),
 ('synthetic.prepare','B',2,true,'disposable-build-test','disposable',ARRAY['fixture_sha256']),
 ('synthetic.checkpoint','C',3,true,'disposable-build-test','disposable',ARRAY['fixture_sha256']);
CREATE TABLE build_action.grants (
  authorization_id text NOT NULL CHECK(authorization_id ~ '^AUTH-[A-Z0-9-]{3,80}$'),
  version integer NOT NULL CHECK(version>0),
  issuer_id text NOT NULL REFERENCES build_action.principals(principal_id),
  actor_id text NOT NULL REFERENCES build_action.principals(principal_id),
  program_id text NOT NULL,
  gate_id text NOT NULL,
  task_id text NOT NULL,
  task_version integer NOT NULL CHECK(task_version>0),
  wave_id text NOT NULL,
  control_epoch bigint NOT NULL CHECK(control_epoch>0),
  environment text NOT NULL CHECK(environment='disposable'),
  system_name text NOT NULL CHECK(system_name='disposable-build-test'),
  scope text NOT NULL CHECK(scope ~ '^fixture:[a-z0-9-]{1,40}$'),
  allowed_actions text[] NOT NULL,
  excluded_actions text[] NOT NULL,
  budget_limit bigint NOT NULL CHECK(budget_limit BETWEEN 0 AND 1000000),
  valid_from timestamptz NOT NULL CHECK(isfinite(valid_from)),
  expires_at timestamptz NOT NULL CHECK(isfinite(expires_at)),
  coordinator jsonb NOT NULL,
  rollback text NOT NULL CHECK(rollback='cancel-reservation-no-external-effect'),
  payload jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(authorization_id,version), CHECK(valid_from<expires_at),
  FOREIGN KEY(task_id,task_version) REFERENCES build_control.task_versions(task_id,version),
  FOREIGN KEY(wave_id,control_epoch) REFERENCES build_control.wave_identities(wave_id,control_epoch),
  FOREIGN KEY(gate_id) REFERENCES build_control.gate_identities(gate_id)
);
CREATE TABLE build_action.budgets (
  authorization_id text PRIMARY KEY,
  limit_units bigint NOT NULL CHECK(limit_units BETWEEN 0 AND 1000000),
  reserved_units bigint NOT NULL DEFAULT 0 CHECK(reserved_units>=0),
  consumed_units bigint NOT NULL DEFAULT 0 CHECK(consumed_units>=0),
  CHECK(reserved_units+consumed_units<=limit_units)
);
CREATE TABLE build_action.revocations (
  authorization_id text PRIMARY KEY,
  issuer_id text NOT NULL REFERENCES build_action.principals(principal_id),
  reason_sha256 text NOT NULL CHECK(reason_sha256 ~ '^[0-9a-f]{64}$'),
  effective_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE build_action.conditions (
  authorization_id text NOT NULL,
  authorization_version integer NOT NULL,
  version integer NOT NULL CHECK(version>0),
  attestor_id text NOT NULL REFERENCES build_action.principals(principal_id),
  gates jsonb NOT NULL,
  evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(authorization_id,authorization_version,version),
  FOREIGN KEY(authorization_id,authorization_version) REFERENCES build_action.grants(authorization_id,version)
);
CREATE TABLE build_action.consents (
  consent_id text PRIMARY KEY CHECK(consent_id ~ '^CONSENT-[A-Z0-9-]{3,80}$'),
  authorization_id text NOT NULL,
  authorization_version integer NOT NULL,
  actor_id text NOT NULL REFERENCES build_action.principals(principal_id),
  action_name text NOT NULL REFERENCES build_action.registry(action_name),
  parameters jsonb NOT NULL,
  scope text NOT NULL,
  expires_at timestamptz NOT NULL CHECK(isfinite(expires_at)),
  evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[0-9a-f]{64}$'),
  FOREIGN KEY(authorization_id,authorization_version) REFERENCES build_action.grants(authorization_id,version)
);
CREATE TABLE build_action.decisions (
  request_id text PRIMARY KEY CHECK(request_id ~ '^REQUEST-[A-Z0-9-]{3,80}$'),
  authorization_id text NOT NULL,
  authorization_version integer NOT NULL,
  actor_id text NOT NULL REFERENCES build_action.principals(principal_id),
  request jsonb NOT NULL,
  cost_units bigint NOT NULL CHECK(cost_units>0),
  consent_id text UNIQUE REFERENCES build_action.consents(consent_id),
  decided_at timestamptz NOT NULL,
  response jsonb NOT NULL,
  FOREIGN KEY(authorization_id,authorization_version) REFERENCES build_action.grants(authorization_id,version)
);
CREATE TABLE build_action.settlements (
  request_id text PRIMARY KEY REFERENCES build_action.decisions(request_id),
  actor_id text NOT NULL REFERENCES build_action.principals(principal_id),
  outcome text NOT NULL CHECK(outcome IN ('consumed','cancelled')),
  receipt_sha256 text NOT NULL CHECK(receipt_sha256 ~ '^[0-9a-f]{64}$'),
  settled_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION build_action.exact_keys(p jsonb, keys text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,build_action
AS $$ SELECT CASE WHEN p IS NULL OR jsonb_typeof(p)<>'object' THEN false ELSE
  (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k) = (SELECT array_agg(k ORDER BY k) FROM unnest(keys) k)
  AND NOT EXISTS(SELECT FROM jsonb_each(p) x WHERE x.value='null'::jsonb) END $$;
CREATE FUNCTION build_action.valid_parameters(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,build_action
AS $$ SELECT build_action.exact_keys(p,ARRAY['fixture_sha256']) AND jsonb_typeof(p->'fixture_sha256')='string' AND p->>'fixture_sha256' ~ '^[0-9a-f]{64}$' $$;
CREATE FUNCTION build_action.valid_coordinator(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,build_action
AS $$ SELECT build_action.exact_keys(p,ARRAY['lease_id','attempt_id','runtime_generation','leader_fence_token','fence_token','authorization_id','authorization_version','action_class','lock_set_sha256','source_commit','source_tree'])
  AND p->>'lease_id' ~ '^COORD-LEASE-[0-9a-f]{64}$' AND p->>'attempt_id' ~ '^ATTEMPT-[A-Z0-9-]{3,120}$'
  AND p->>'runtime_generation' ~ '^[1-9][0-9]{0,14}$' AND jsonb_typeof(p->'runtime_generation')='number'
  AND p->>'leader_fence_token' ~ '^[1-9][0-9]{0,14}$' AND jsonb_typeof(p->'leader_fence_token')='number'
  AND p->>'fence_token' ~ '^[1-9][0-9]{0,14}$' AND jsonb_typeof(p->'fence_token')='number'
  AND p->>'authorization_version' ~ '^[1-9][0-9]{0,7}$' AND jsonb_typeof(p->'authorization_version')='number'
  AND p->>'authorization_id' ~ '^[A-Z][A-Z0-9-]{3,120}$' AND p->>'action_class' ~ '^A_[A-Z0-9_]{2,80}$'
  AND p->>'lock_set_sha256' ~ '^[0-9a-f]{64}$' AND p->>'source_commit' ~ '^[0-9a-f]{40}$' AND p->>'source_tree' ~ '^[0-9a-f]{40}$'
  AND NOT EXISTS(SELECT FROM jsonb_each(p) x WHERE x.key NOT IN ('runtime_generation','leader_fence_token','fence_token','authorization_version') AND jsonb_typeof(x.value)<>'string') $$;
CREATE FUNCTION build_action.valid_at(p_from timestamptz,p_expiry timestamptz,p_now timestamptz) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,build_action
AS $$ SELECT coalesce(isfinite(p_from) AND isfinite(p_expiry) AND isfinite(p_now) AND p_from<=p_now AND p_now<p_expiry,false) $$;
CREATE FUNCTION build_action.principal(p_kind text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE who text; BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'action operations require READ COMMITTED' USING ERRCODE='0A000'; END IF;
 SELECT p.principal_id INTO who FROM build_action.principals p JOIN pg_roles r ON r.oid=p.role_oid AND r.rolname=p.role_name
 WHERE r.rolname=session_user AND p.kind=p_kind AND p.enabled AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolbypassrls
 AND pg_has_role(session_user,CASE p_kind WHEN 'issuer' THEN 'veroxa_action_issuer' WHEN 'attestor' THEN 'veroxa_action_attestor' ELSE 'veroxa_action_actor' END,'USAGE');
 IF who IS NULL THEN RAISE EXCEPTION 'unauthenticated action principal' USING ERRCODE='42501'; END IF;
 RETURN who;
END $$;
CREATE FUNCTION build_action.lock_grant(p_id text) RETURNS build_action.grants
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE g build_action.grants; task_lock text; BEGIN
 SELECT * INTO g FROM build_action.grants WHERE authorization_id=p_id ORDER BY version DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown authorization' USING ERRCODE='22023'; END IF;
 -- CTRL002 program -> CTRL003 wave -> sorted task identities -> action grant.
 -- Freeze predecessor version/dependency mutations through their existing locks.
 PERFORM pg_advisory_xact_lock(hashtextextended(g.program_id,0));
 PERFORM pg_advisory_xact_lock(hashtextextended(g.program_id||':'||g.wave_id,0));
 FOR task_lock IN SELECT t.task_id FROM build_control.task_identities t JOIN build_control.gate_identities gi USING(gate_id) WHERE gi.program_id=g.program_id ORDER BY t.task_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(task_lock,0));
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended('ctrl004:'||p_id,0));
 SELECT * INTO g FROM build_action.grants WHERE authorization_id=p_id ORDER BY version DESC LIMIT 1;
 RETURN g;
END $$;
CREATE FUNCTION build_action.context_live(g build_action.grants) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ SELECT coalesce(EXISTS(
 SELECT FROM build_control.coordinator_leases l
 JOIN build_control.coordinator_authority_admissions a USING(admission_id)
 JOIN build_control.task_identities t ON t.task_id=l.task_id
 JOIN build_control.gate_identities gi ON gi.gate_id=t.gate_id
 WHERE l.lease_id=g.coordinator->>'lease_id' AND l.attempt_id=g.coordinator->>'attempt_id'
 AND l.runtime_generation=(g.coordinator->>'runtime_generation')::bigint
 AND l.leader_fence_token=(g.coordinator->>'leader_fence_token')::bigint AND l.fence_token=(g.coordinator->>'fence_token')::bigint
 AND l.authorization_record_id=g.coordinator->>'authorization_id' AND l.authorization_version=(g.coordinator->>'authorization_version')::integer
 AND l.action_class=g.coordinator->>'action_class' AND l.lock_set_sha256=g.coordinator->>'lock_set_sha256'
 AND a.source_commit=g.coordinator->>'source_commit' AND a.source_tree=g.coordinator->>'source_tree'
 AND l.program_id=g.program_id AND l.wave_id=g.wave_id AND l.control_epoch=g.control_epoch
 AND l.task_id=g.task_id AND l.task_version=g.task_version AND t.gate_id=g.gate_id AND gi.program_id=g.program_id
 AND build_control.coordinator_runtime_live(l.lease_id)),false) $$;
CREATE FUNCTION build_action.issue_grant(p jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE task_lock text; who text; prior build_action.grants; g build_action.grants; b build_action.budgets; actions text[]; excluded_names text[]; n integer; BEGIN
 who:=build_action.principal('issuer');
 IF build_action.exact_keys(p,ARRAY['authorization_id','version','issuer_id','actor_id','program_id','gate_id','task_id','task_version','wave_id','control_epoch','environment','system','scope','allowed_actions','excluded_actions','budget_limit','valid_from','expires_at','coordinator','rollback']) IS DISTINCT FROM true THEN RAISE EXCEPTION 'malformed grant' USING ERRCODE='22023'; END IF;
 IF p->>'issuer_id' IS DISTINCT FROM who OR p->>'authorization_id' !~ '^AUTH-[A-Z0-9-]{3,80}$'
 OR jsonb_typeof(p->'version')<>'number' OR p->>'version' !~ '^[1-9][0-9]{0,7}$'
 OR jsonb_typeof(p->'task_version')<>'number' OR p->>'task_version' !~ '^[1-9][0-9]{0,7}$'
 OR jsonb_typeof(p->'control_epoch')<>'number' OR p->>'control_epoch' !~ '^[1-9][0-9]{0,14}$'
 OR jsonb_typeof(p->'budget_limit')<>'number' OR p->>'budget_limit' !~ '^(0|[1-9][0-9]{0,5}|1000000)$'
 OR p->>'environment'<>'disposable' OR p->>'system'<>'disposable-build-test' OR p->>'scope' !~ '^fixture:[a-z0-9-]{1,40}$'
 OR p->>'rollback'<>'cancel-reservation-no-external-effect'
 OR jsonb_typeof(p->'allowed_actions')<>'array' OR jsonb_typeof(p->'excluded_actions')<>'array'
 OR build_action.valid_coordinator(p->'coordinator') IS DISTINCT FROM true
 OR p->>'valid_from' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$'
 OR p->>'expires_at' !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$'
 OR EXISTS(SELECT FROM jsonb_each(p) x WHERE x.key NOT IN ('version','task_version','control_epoch','budget_limit','allowed_actions','excluded_actions','coordinator') AND jsonb_typeof(x.value)<>'string') THEN RAISE EXCEPTION 'invalid grant values or forged issuer' USING ERRCODE='22023'; END IF;
 SELECT array_agg(value ORDER BY value),count(*) INTO actions,n FROM jsonb_array_elements_text(p->'allowed_actions');
 IF n<1 OR n>3 OR n<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p->'allowed_actions')) OR EXISTS(SELECT FROM unnest(actions) x WHERE NOT EXISTS(SELECT FROM build_action.registry WHERE action_name=x)) THEN RAISE EXCEPTION 'out_of_scope action list' USING ERRCODE='22023'; END IF;
 SELECT coalesce(array_agg(value ORDER BY value),ARRAY[]::text[]) INTO excluded_names FROM jsonb_array_elements_text(p->'excluded_actions');
 IF cardinality(excluded_names)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p->'excluded_actions')) OR cardinality(excluded_names)>3 OR EXISTS(SELECT FROM unnest(excluded_names) x WHERE NOT EXISTS(SELECT FROM build_action.registry WHERE action_name=x)) THEN RAISE EXCEPTION 'out_of_scope exclusion list' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p->>'program_id',0));
 PERFORM pg_advisory_xact_lock(hashtextextended((p->>'program_id')||':'||(p->>'wave_id'),0));
 FOR task_lock IN SELECT t.task_id FROM build_control.task_identities t JOIN build_control.gate_identities gi USING(gate_id) WHERE gi.program_id=p->>'program_id' ORDER BY t.task_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(task_lock,0));
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended('ctrl004:'||(p->>'authorization_id'),0));
 SELECT * INTO prior FROM build_action.grants WHERE authorization_id=p->>'authorization_id' ORDER BY version DESC LIMIT 1;
 IF FOUND THEN
  IF prior.issuer_id<>who OR prior.program_id<>p->>'program_id' OR prior.wave_id<>p->>'wave_id' OR prior.actor_id<>p->>'actor_id' THEN RAISE EXCEPTION 'immutable authorization identity' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM build_action.revocations WHERE authorization_id=prior.authorization_id) THEN RAISE EXCEPTION 'revoked authorization cannot resume' USING ERRCODE='55000'; END IF;
  IF prior.version=(p->>'version')::integer THEN
   IF prior.payload IS DISTINCT FROM p OR NOT build_action.valid_at(prior.valid_from,prior.expires_at,clock_timestamp()) OR NOT build_action.context_live(prior) THEN RAISE EXCEPTION 'changed or inactive grant replay' USING ERRCODE='23514'; END IF;
   RETURN jsonb_build_object('authorization_id',prior.authorization_id,'version',prior.version,'state','recorded');
  END IF;
  IF (p->>'version')::integer<>prior.version+1 THEN RAISE EXCEPTION 'stale grant version' USING ERRCODE='23514'; END IF;
 ELSE
  IF (p->>'version')::integer<>1 THEN RAISE EXCEPTION 'first grant version must be one' USING ERRCODE='23514'; END IF;
 END IF;
 IF NOT EXISTS(SELECT FROM build_action.principals WHERE principal_id=p->>'actor_id' AND kind='actor' AND enabled) THEN RAISE EXCEPTION 'unknown actor' USING ERRCODE='42501'; END IF;
 INSERT INTO build_action.grants VALUES(p->>'authorization_id',(p->>'version')::integer,who,p->>'actor_id',p->>'program_id',p->>'gate_id',p->>'task_id',(p->>'task_version')::integer,p->>'wave_id',(p->>'control_epoch')::bigint,p->>'environment',p->>'system',p->>'scope',actions,excluded_names,(p->>'budget_limit')::bigint,(p->>'valid_from')::timestamptz,(p->>'expires_at')::timestamptz,p->'coordinator',p->>'rollback',p,clock_timestamp()) RETURNING * INTO g;
 IF clock_timestamp()>=g.expires_at OR NOT build_action.context_live(g) THEN RAISE EXCEPTION 'inactive grant context' USING ERRCODE='55000'; END IF;
 INSERT INTO build_action.budgets(authorization_id,limit_units) VALUES(g.authorization_id,g.budget_limit)
 ON CONFLICT(authorization_id) DO UPDATE SET limit_units=excluded.limit_units;
 RETURN jsonb_build_object('authorization_id',g.authorization_id,'version',g.version,'state','recorded');
END $$;
CREATE FUNCTION build_action.record_conditions(p_id text,p_auth_version integer,p_version integer,p_gates jsonb,p_evidence text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE who text; g build_action.grants; old build_action.conditions; BEGIN
 who:=build_action.principal('attestor');
 IF p_id IS NULL OR p_auth_version IS NULL OR p_version IS NULL OR p_evidence IS NULL OR p_evidence !~ '^[0-9a-f]{64}$' OR build_action.exact_keys(p_gates,ARRAY['security','quality','truth','evidence']) IS DISTINCT FROM true OR EXISTS(SELECT FROM jsonb_each(p_gates) x WHERE jsonb_typeof(value)<>'boolean') THEN RAISE EXCEPTION 'malformed condition record' USING ERRCODE='22023'; END IF;
 g:=build_action.lock_grant(p_id);
 IF who=g.issuer_id OR who=g.actor_id OR p_auth_version<>g.version OR EXISTS(SELECT FROM build_action.revocations WHERE authorization_id=p_id) OR NOT build_action.valid_at(g.valid_from,g.expires_at,clock_timestamp()) OR NOT build_action.context_live(g) THEN RAISE EXCEPTION 'condition authority denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO old FROM build_action.conditions WHERE authorization_id=p_id AND authorization_version=p_auth_version ORDER BY version DESC LIMIT 1;
 IF FOUND AND old.version=p_version THEN
  IF old.attestor_id<>who OR old.gates IS DISTINCT FROM p_gates OR old.evidence_sha256 IS DISTINCT FROM p_evidence THEN RAISE EXCEPTION 'changed condition replay' USING ERRCODE='23514'; END IF;
  RETURN old.version;
 END IF;
 IF p_version<>coalesce(old.version,0)+1 THEN RAISE EXCEPTION 'stale condition version' USING ERRCODE='23514'; END IF;
 INSERT INTO build_action.conditions VALUES(p_id,p_auth_version,p_version,who,p_gates,p_evidence,clock_timestamp()); RETURN p_version;
END $$;
CREATE FUNCTION build_action.record_consent(p_id text,p_auth_version integer,p_consent text,p_actor text,p_action text,p_parameters jsonb,p_expiry timestamptz,p_evidence text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE who text; g build_action.grants; old build_action.consents; BEGIN
 who:=build_action.principal('issuer');
 IF p_id IS NULL OR p_auth_version IS NULL OR p_consent IS NULL OR p_actor IS NULL OR p_action IS NULL OR p_expiry IS NULL OR p_evidence IS NULL OR p_consent !~ '^CONSENT-[A-Z0-9-]{3,80}$' OR p_evidence !~ '^[0-9a-f]{64}$' OR build_action.valid_parameters(p_parameters) IS DISTINCT FROM true OR NOT isfinite(p_expiry) THEN RAISE EXCEPTION 'malformed consent' USING ERRCODE='22023'; END IF;
 g:=build_action.lock_grant(p_id);
 IF who<>g.issuer_id OR p_auth_version<>g.version OR p_actor<>g.actor_id OR NOT(p_action=ANY(g.allowed_actions)) OR p_action=ANY(g.excluded_actions) OR NOT EXISTS(SELECT FROM build_action.registry WHERE action_name=p_action AND consent_required) OR EXISTS(SELECT FROM build_action.revocations WHERE authorization_id=p_id) OR NOT build_action.valid_at(g.valid_from,g.expires_at,clock_timestamp()) OR p_expiry>g.expires_at OR p_expiry<=clock_timestamp() OR NOT build_action.context_live(g) THEN RAISE EXCEPTION 'consent authority denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO old FROM build_action.consents WHERE consent_id=p_consent;
 IF FOUND THEN
  IF old.authorization_id<>p_id OR old.authorization_version<>p_auth_version OR old.actor_id<>p_actor OR old.action_name<>p_action OR old.parameters IS DISTINCT FROM p_parameters OR old.scope<>g.scope OR old.expires_at<>p_expiry OR old.evidence_sha256<>p_evidence THEN RAISE EXCEPTION 'changed consent replay' USING ERRCODE='23514'; END IF;
  RETURN old.consent_id;
 END IF;
 INSERT INTO build_action.consents VALUES(p_consent,p_id,p_auth_version,p_actor,p_action,p_parameters,g.scope,p_expiry,p_evidence); RETURN p_consent;
END $$;
CREATE FUNCTION build_action.revoke_grant(p_id text,p_version integer,p_reason text) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE who text; g build_action.grants; old build_action.revocations; BEGIN
 who:=build_action.principal('issuer');
 IF p_id IS NULL OR p_version IS NULL OR p_reason IS NULL OR p_reason !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'malformed revocation' USING ERRCODE='22023'; END IF;
 g:=build_action.lock_grant(p_id);
 IF g.issuer_id<>who OR g.version<>p_version THEN RAISE EXCEPTION 'revocation authority denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO old FROM build_action.revocations WHERE authorization_id=p_id;
 IF FOUND THEN
  IF old.reason_sha256<>p_reason THEN RAISE EXCEPTION 'changed revocation replay' USING ERRCODE='23514'; END IF;
  RETURN old.effective_at;
 END IF;
 INSERT INTO build_action.revocations VALUES(p_id,who,p_reason,clock_timestamp()) RETURNING * INTO old; RETURN old.effective_at;
END $$;
CREATE FUNCTION build_action.denied(p jsonb,p_error text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=pg_catalog,build_action
AS $$ SELECT jsonb_build_object('state',CASE WHEN p_error IN ('expired','revoked') THEN p_error ELSE 'denied' END,'error',p_error,'authorization_id',p->>'authorization_id','version',p->'version') $$;
CREATE FUNCTION build_action.check_request(p jsonb,p_actor text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE g build_action.grants; c build_action.conditions; r build_action.registry; BEGIN
 IF build_action.exact_keys(p,ARRAY['request_id','authorization_id','version','issuer_id','program_id','gate_id','task_id','task_version','wave_id','control_epoch','environment','system','scope','action_name','action_class','parameters','condition_version','consent_id','coordinator']) IS DISTINCT FROM true THEN RETURN 'out_of_scope'; END IF;
 IF p->>'request_id' !~ '^REQUEST-[A-Z0-9-]{3,80}$' OR p->>'authorization_id' !~ '^AUTH-[A-Z0-9-]{3,80}$'
 OR jsonb_typeof(p->'version')<>'number' OR p->>'version' !~ '^[1-9][0-9]{0,7}$'
 OR jsonb_typeof(p->'condition_version')<>'number' OR p->>'condition_version' !~ '^[1-9][0-9]{0,7}$'
 OR jsonb_typeof(p->'task_version')<>'number' OR p->>'task_version' !~ '^[1-9][0-9]{0,7}$'
 OR jsonb_typeof(p->'control_epoch')<>'number' OR p->>'control_epoch' !~ '^[1-9][0-9]{0,14}$'
 OR build_action.valid_parameters(p->'parameters') IS DISTINCT FROM true OR build_action.valid_coordinator(p->'coordinator') IS DISTINCT FROM true
 OR EXISTS(SELECT FROM jsonb_each(p) x WHERE x.key NOT IN ('version','task_version','control_epoch','condition_version','parameters','coordinator') AND jsonb_typeof(x.value)<>'string') THEN RETURN 'out_of_scope'; END IF;
 SELECT * INTO r FROM build_action.registry WHERE action_name=p->>'action_name';
 IF NOT FOUND OR r.action_class<>p->>'action_class' THEN RETURN 'out_of_scope'; END IF;
 SELECT * INTO g FROM build_action.grants WHERE authorization_id=p->>'authorization_id' ORDER BY version DESC LIMIT 1;
 IF NOT FOUND OR g.actor_id<>p_actor OR g.issuer_id<>p->>'issuer_id' OR g.version<>(p->>'version')::integer THEN RETURN 'out_of_scope'; END IF;
 IF EXISTS(SELECT FROM build_action.revocations WHERE authorization_id=g.authorization_id) THEN RETURN 'revoked'; END IF;
 IF clock_timestamp()>=g.expires_at THEN RETURN 'expired'; END IF;
 IF clock_timestamp()<g.valid_from THEN RETURN 'condition_failed'; END IF;
 IF g.environment<>p->>'environment' OR g.system_name<>p->>'system' OR r.environment<>p->>'environment' OR r.system_name<>p->>'system' THEN RETURN 'environment_mismatch'; END IF;
 IF g.program_id<>p->>'program_id' OR g.gate_id<>p->>'gate_id' OR g.task_id<>p->>'task_id' OR g.task_version<>(p->>'task_version')::integer OR g.wave_id<>p->>'wave_id' OR g.control_epoch<>(p->>'control_epoch')::bigint OR g.scope<>p->>'scope' OR g.coordinator IS DISTINCT FROM p->'coordinator' OR NOT(p->>'action_name'=ANY(g.allowed_actions)) OR p->>'action_name'=ANY(g.excluded_actions) THEN RETURN 'out_of_scope'; END IF;
 IF NOT build_action.context_live(g) THEN RETURN 'condition_failed'; END IF;
 SELECT * INTO c FROM build_action.conditions WHERE authorization_id=g.authorization_id AND authorization_version=g.version ORDER BY version DESC LIMIT 1;
 IF NOT FOUND OR c.version<>(p->>'condition_version')::integer OR c.gates<>'{"security":true,"quality":true,"truth":true,"evidence":true}'::jsonb THEN RETURN 'condition_failed'; END IF;
 IF NOT r.consent_required AND p->>'consent_id'<>'NONE' THEN RETURN 'out_of_scope'; END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION build_action.decide(p jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE who text; g build_action.grants; error text; r build_action.registry; old build_action.decisions; c build_action.consents; b build_action.budgets; response jsonb; decision_time timestamptz; BEGIN
 who:=build_action.principal('actor');
 -- Shape validation precedes using untrusted lock identities and every write.
 IF build_action.exact_keys(p,ARRAY['request_id','authorization_id','version','issuer_id','program_id','gate_id','task_id','task_version','wave_id','control_epoch','environment','system','scope','action_name','action_class','parameters','condition_version','consent_id','coordinator']) IS DISTINCT FROM true THEN RETURN build_action.denied(p,'out_of_scope'); END IF;
 IF NOT EXISTS(SELECT FROM build_action.grants WHERE authorization_id=p->>'authorization_id') THEN RETURN build_action.denied(p,'out_of_scope'); END IF;
 g:=build_action.lock_grant(p->>'authorization_id');
 error:=build_action.check_request(p,who);
 IF error IS NOT NULL THEN RETURN build_action.denied(p,error); END IF;
 SELECT * INTO old FROM build_action.decisions WHERE request_id=p->>'request_id';
 IF FOUND THEN
  IF old.actor_id<>who OR old.request IS DISTINCT FROM p THEN RETURN build_action.denied(p,'out_of_scope'); END IF;
  IF EXISTS(SELECT FROM build_action.settlements WHERE request_id=old.request_id) THEN RETURN build_action.denied(p,'condition_failed'); END IF;
  RETURN old.response; -- exact unsettled replay is read-only, including budget and consent.
 END IF;
 SELECT * INTO r FROM build_action.registry WHERE action_name=p->>'action_name';
 IF r.units IS NULL THEN RETURN build_action.denied(p,'budget_exceeded'); END IF;
 IF r.consent_required THEN
  SELECT * INTO c FROM build_action.consents WHERE consent_id=p->>'consent_id';
  IF NOT FOUND OR c.authorization_id<>g.authorization_id OR c.authorization_version<>g.version OR c.actor_id<>who OR c.action_name<>r.action_name OR c.parameters IS DISTINCT FROM p->'parameters' OR c.scope<>g.scope OR clock_timestamp()>=c.expires_at OR EXISTS(SELECT FROM build_action.decisions WHERE consent_id=c.consent_id) THEN RETURN build_action.denied(p,'condition_failed'); END IF;
 END IF;
 SELECT * INTO b FROM build_action.budgets WHERE authorization_id=g.authorization_id FOR UPDATE;
 IF NOT FOUND OR b.limit_units-b.reserved_units-b.consumed_units<r.units THEN RETURN build_action.denied(p,'budget_exceeded'); END IF;
 -- Sample real database time again after all blocking locks and checks.
 decision_time:=clock_timestamp();
 IF NOT build_action.valid_at(g.valid_from,g.expires_at,decision_time) THEN RETURN build_action.denied(p,'expired'); END IF;
 IF r.consent_required AND decision_time>=c.expires_at THEN RETURN build_action.denied(p,'condition_failed'); END IF;
 IF NOT build_action.context_live(g) THEN RETURN build_action.denied(p,'condition_failed'); END IF;
 response:=jsonb_build_object('state','active','authorization_id',g.authorization_id,'version',g.version,'request_id',p->>'request_id','reserved_units',r.units,'decision_time',decision_time,'external_effect',false);
 INSERT INTO build_action.decisions VALUES(p->>'request_id',g.authorization_id,g.version,who,p,r.units,CASE WHEN r.consent_required THEN c.consent_id ELSE NULL END,decision_time,response);
 UPDATE build_action.budgets SET reserved_units=reserved_units+r.units WHERE authorization_id=g.authorization_id;
 RETURN response;
END $$;
CREATE FUNCTION build_action.settle(p_request text,p_outcome text,p_receipt text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,build_action SET row_security=off
AS $$ DECLARE who text; d build_action.decisions; g build_action.grants; old build_action.settlements; error text; BEGIN
 who:=build_action.principal('actor');
 IF p_request IS NULL OR p_outcome IS NULL OR p_receipt IS NULL OR p_request !~ '^REQUEST-[A-Z0-9-]{3,80}$' OR p_outcome NOT IN ('consumed','cancelled') OR p_receipt !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'malformed settlement' USING ERRCODE='22023'; END IF;
 SELECT * INTO d FROM build_action.decisions WHERE request_id=p_request;
 IF NOT FOUND OR d.actor_id<>who THEN RAISE EXCEPTION 'unknown or wrong-actor settlement' USING ERRCODE='42501'; END IF;
 g:=build_action.lock_grant(d.authorization_id);
 IF p_outcome='consumed' THEN
  error:=build_action.check_request(d.request,who);
  IF error IS NOT NULL THEN RETURN build_action.denied(d.request,error); END IF;
 END IF;
 -- Cancellation after revocation/expiry/version change only releases an existing
 -- reservation. It cannot authorize work, resurrect consent, or consume budget.
 SELECT * INTO old FROM build_action.settlements WHERE request_id=p_request;
 IF FOUND THEN
  IF old.actor_id<>who OR old.outcome<>p_outcome OR old.receipt_sha256<>p_receipt THEN RAISE EXCEPTION 'changed settlement replay' USING ERRCODE='23514'; END IF;
  RETURN to_jsonb(old);
 END IF;
 INSERT INTO build_action.settlements VALUES(p_request,who,p_outcome,p_receipt,clock_timestamp()) RETURNING * INTO old;
 UPDATE build_action.budgets SET reserved_units=reserved_units-d.cost_units,consumed_units=consumed_units+CASE WHEN p_outcome='consumed' THEN d.cost_units ELSE 0 END WHERE authorization_id=d.authorization_id;
 RETURN to_jsonb(old);
END $$;
CREATE FUNCTION build_action.reject_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,build_action
AS $$ BEGIN RAISE EXCEPTION 'immutable action record' USING ERRCODE='55000'; END $$;

DO $seal$
DECLARE t record; f record;
BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='build_action' LOOP
  EXECUTE format('ALTER TABLE build_action.%I OWNER TO veroxa_action_guardian',t.tablename);
  EXECUTE format('ALTER TABLE build_action.%I ENABLE ROW LEVEL SECURITY',t.tablename);
  IF t.tablename<>'budgets' THEN
   EXECUTE format('CREATE TRIGGER immutable_action_row BEFORE UPDATE OR DELETE ON build_action.%I FOR EACH ROW EXECUTE FUNCTION build_action.reject_mutation()',t.tablename);
   EXECUTE format('CREATE TRIGGER immutable_action_truncate BEFORE TRUNCATE ON build_action.%I FOR EACH STATEMENT EXECUTE FUNCTION build_action.reject_mutation()',t.tablename);
  END IF;
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='build_action' LOOP
  EXECUTE format('ALTER FUNCTION %s OWNER TO veroxa_action_guardian',f.signature);
 END LOOP;
END $seal$;
REVOKE ALL ON ALL TABLES IN SCHEMA build_action FROM PUBLIC,veroxa_build_owner,veroxa_build_reader,veroxa_build_writer,veroxa_build_identity_admin,veroxa_coordinator_guardian,veroxa_action_issuer,veroxa_action_actor,veroxa_action_attestor;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_action FROM PUBLIC,veroxa_build_owner,veroxa_build_reader,veroxa_build_writer,veroxa_build_identity_admin,veroxa_coordinator_guardian,veroxa_action_issuer,veroxa_action_actor,veroxa_action_attestor;
GRANT USAGE ON SCHEMA build_action TO veroxa_action_issuer,veroxa_action_actor,veroxa_action_attestor;
GRANT EXECUTE ON FUNCTION build_action.issue_grant(jsonb),build_action.record_consent(text,integer,text,text,text,jsonb,timestamptz,text),build_action.revoke_grant(text,integer,text) TO veroxa_action_issuer;
GRANT EXECUTE ON FUNCTION build_action.record_conditions(text,integer,integer,jsonb,text) TO veroxa_action_attestor;
GRANT EXECUTE ON FUNCTION build_action.decide(jsonb),build_action.settle(text,text,text) TO veroxa_action_actor;
GRANT USAGE ON SCHEMA build_control TO veroxa_action_guardian;
GRANT SELECT ON build_control.coordinator_leases,build_control.coordinator_authority_admissions,build_control.task_identities,build_control.gate_identities TO veroxa_action_guardian;
-- Existing narrowly scoped public live-bit capability only; no internal mutator.
GRANT EXECUTE ON FUNCTION build_control.coordinator_runtime_live(text) TO veroxa_action_guardian;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_action_guardian IN SCHEMA build_action REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_action_guardian IN SCHEMA build_action REVOKE ALL ON TABLES FROM PUBLIC;
