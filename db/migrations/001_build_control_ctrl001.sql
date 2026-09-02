-- Veroxa 2.2 / Gate 1 / CTRL-001
-- PostgreSQL 17 source migration. Apply only through
-- db/bootstrap/bootstrap_ctrl001.psql in a disposable or Build-test database.

CREATE TYPE build_control.owner_kind AS ENUM (
  'founder',
  'architecture',
  'operator',
  'service',
  'system'
);

CREATE TYPE build_control.owner_status AS ENUM (
  'active',
  'retired'
);

CREATE TYPE build_control.record_kind AS ENUM (
  'program',
  'gate',
  'requirement',
  'architecture_contract',
  'current_state',
  'evidence',
  'authorization',
  'decision'
);

CREATE TYPE build_control.record_status AS ENUM (
  'draft',
  'proposed',
  'adopted',
  'active',
  'held',
  'passed',
  'failed',
  'completed',
  'recorded',
  'verified',
  'partial',
  'unavailable',
  'conflicting',
  'denied',
  'expired',
  'revoked',
  'open',
  'deferred',
  'decided',
  'superseded',
  'retired'
);

CREATE TABLE build_control.control_owners (
  owner_id text PRIMARY KEY,
  owner_kind build_control.owner_kind NOT NULL,
  database_principal name NOT NULL UNIQUE,
  display_name text NOT NULL,
  status build_control.owner_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT control_owners_id_format
    CHECK (owner_id ~ '^OWNER-[A-Z0-9][A-Z0-9-]{2,120}$'),
  CONSTRAINT control_owners_display_name_nonempty
    CHECK (btrim(display_name) <> '')
);

CREATE TABLE build_control.record_identities (
  record_id text PRIMARY KEY,
  record_kind build_control.record_kind NOT NULL,
  created_by_owner_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT record_identities_id_kind_unique
    UNIQUE (record_id, record_kind),
  CONSTRAINT record_identities_id_format
    CHECK (record_id ~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$'),
  CONSTRAINT record_identities_owner_fk
    FOREIGN KEY (created_by_owner_id)
    REFERENCES build_control.control_owners (owner_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE build_control.record_versions (
  record_id text NOT NULL,
  version integer NOT NULL,
  record_kind build_control.record_kind NOT NULL,
  owner_id text NOT NULL,
  status build_control.record_status NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  supersedes_version integer,
  supersession_reason text,
  payload jsonb NOT NULL,
  payload_sha256 text NOT NULL DEFAULT repeat('0', 64),
  previous_record_sha256 text,
  record_sha256 text NOT NULL DEFAULT repeat('0', 64),
  PRIMARY KEY (record_id, version),
  CONSTRAINT record_versions_event_binding_unique
    UNIQUE (record_id, version, record_sha256, recorded_at),
  CONSTRAINT record_versions_identity_fk
    FOREIGN KEY (record_id, record_kind)
    REFERENCES build_control.record_identities (record_id, record_kind)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT record_versions_owner_fk
    FOREIGN KEY (owner_id)
    REFERENCES build_control.control_owners (owner_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT record_versions_version_positive CHECK (version > 0),
  CONSTRAINT record_versions_timestamps_finite CHECK (
    isfinite(recorded_at) AND isfinite(effective_at)
  ),
  CONSTRAINT record_versions_supersession_shape CHECK (
    (version = 1 AND supersedes_version IS NULL AND supersession_reason IS NULL)
    OR
    (version > 1 AND supersedes_version IS NOT NULL
      AND supersedes_version = version - 1
      AND supersession_reason IS NOT NULL
      AND btrim(supersession_reason) <> '')
  ),
  CONSTRAINT record_versions_payload_object
    CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT record_versions_hash_format
    CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'
      AND record_sha256 ~ '^[0-9a-f]{64}$'
      AND (previous_record_sha256 IS NULL OR previous_record_sha256 ~ '^[0-9a-f]{64}$')),
  CONSTRAINT record_versions_predecessor_hash_shape CHECK (
    (version = 1 AND previous_record_sha256 IS NULL)
    OR (version > 1 AND previous_record_sha256 IS NOT NULL)
  )
);

CREATE INDEX record_versions_kind_status_idx
  ON build_control.record_versions (record_kind, status, record_id, version DESC);

CREATE TABLE build_control.control_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  contract_version integer NOT NULL,
  aggregate_record_id text NOT NULL,
  aggregate_version integer NOT NULL,
  aggregate_sequence integer NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  correlation_id text NOT NULL,
  causation_sequence integer,
  causation_event_id text,
  occurred_at timestamptz NOT NULL,
  record_sha256 text NOT NULL,
  previous_event_sha256 text,
  event_sha256 text NOT NULL UNIQUE,
  CONSTRAINT control_events_record_version_fk
    FOREIGN KEY (
      aggregate_record_id, aggregate_version, record_sha256, occurred_at
    )
    REFERENCES build_control.record_versions (
      record_id, version, record_sha256, recorded_at
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT control_events_aggregate_version_unique
    UNIQUE (aggregate_record_id, aggregate_version),
  CONSTRAINT control_events_aggregate_sequence_unique
    UNIQUE (aggregate_record_id, aggregate_sequence),
  CONSTRAINT control_events_causation_binding_unique
    UNIQUE (aggregate_record_id, aggregate_sequence, event_id, event_sha256),
  CONSTRAINT control_events_outbox_binding_unique
    UNIQUE (event_id, event_sha256, correlation_id, occurred_at),
  CONSTRAINT control_events_causation_fk
    FOREIGN KEY (
      aggregate_record_id, causation_sequence,
      causation_event_id, previous_event_sha256
    )
    REFERENCES build_control.control_events (
      aggregate_record_id, aggregate_sequence,
      event_id, event_sha256
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT control_events_type_contract CHECK (
    event_type = 'governing_record.version_appended'
    AND contract_version = 1
  ),
  CONSTRAINT control_events_sequence_shape CHECK (
    aggregate_version > 0 AND aggregate_sequence = aggregate_version
  ),
  CONSTRAINT control_events_id_format CHECK (
    event_id = 'EVT-' || encode(sha256(convert_to(
      aggregate_record_id || ':' || aggregate_version::text || ':' || record_sha256,
      'UTF8'
    )), 'hex')
    AND idempotency_key =
      'record-version:' || aggregate_record_id || ':' || aggregate_version::text
    AND correlation_id = 'CORR-' || encode(
      sha256(convert_to(aggregate_record_id, 'UTF8')), 'hex'
    )
  ),
  CONSTRAINT control_events_time_finite CHECK (isfinite(occurred_at)),
  CONSTRAINT control_events_hash_format CHECK (
    record_sha256 ~ '^[0-9a-f]{64}$'
    AND event_sha256 ~ '^[0-9a-f]{64}$'
    AND (previous_event_sha256 IS NULL OR previous_event_sha256 ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT control_events_integrity_hash CHECK (
    event_sha256 = encode(sha256(convert_to(jsonb_build_object(
      'event_id', event_id,
      'event_type', event_type,
      'contract_version', contract_version,
      'aggregate_record_id', aggregate_record_id,
      'aggregate_version', aggregate_version,
      'aggregate_sequence', aggregate_sequence,
      'idempotency_key', idempotency_key,
      'correlation_id', correlation_id,
      'causation_sequence', causation_sequence,
      'causation_event_id', causation_event_id,
      'occurred_at_utc', to_char(
        occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ),
      'record_sha256', record_sha256,
      'previous_event_sha256', previous_event_sha256
    )::text, 'UTF8')), 'hex')
  ),
  CONSTRAINT control_events_chain_shape CHECK (
    (aggregate_version = 1
      AND causation_sequence IS NULL
      AND causation_event_id IS NULL
      AND previous_event_sha256 IS NULL)
    OR
    (aggregate_version > 1
      AND causation_sequence IS NOT NULL
      AND causation_sequence = aggregate_version - 1
      AND causation_event_id IS NOT NULL
      AND previous_event_sha256 IS NOT NULL)
  )
);

CREATE INDEX control_events_occurred_idx
  ON build_control.control_events (occurred_at, event_id);

CREATE TABLE build_control.outbox_events (
  outbox_id text PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  topic text NOT NULL,
  contract_version integer NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  correlation_id text NOT NULL,
  event_sha256 text NOT NULL,
  created_at timestamptz NOT NULL,
  available_at timestamptz NOT NULL,
  delivery_state text NOT NULL,
  CONSTRAINT outbox_events_event_fk
    FOREIGN KEY (event_id, event_sha256, correlation_id, created_at)
    REFERENCES build_control.control_events (
      event_id, event_sha256, correlation_id, occurred_at
    )
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT outbox_events_contract CHECK (
    topic = 'build_control.governing_record.version_appended.v1'
    AND contract_version = 1
    AND delivery_state = 'pending'
  ),
  CONSTRAINT outbox_events_identity_shape CHECK (
    outbox_id = 'OUT-' || encode(sha256(convert_to(event_id, 'UTF8')), 'hex')
    AND idempotency_key = 'outbox:' || event_id
  ),
  CONSTRAINT outbox_events_time_shape CHECK (
    isfinite(created_at)
    AND isfinite(available_at)
    AND available_at = created_at
  ),
  CONSTRAINT outbox_events_hash_format CHECK (
    event_sha256 ~ '^[0-9a-f]{64}$'
  )
);

CREATE INDEX outbox_events_pending_idx
  ON build_control.outbox_events (available_at, outbox_id)
  WHERE delivery_state = 'pending';

CREATE VIEW build_control.record_history
WITH (security_barrier = true)
AS
SELECT
  rv.record_id,
  rv.version,
  rv.record_kind,
  rv.owner_id,
  o.owner_kind,
  rv.status,
  rv.recorded_at,
  rv.effective_at,
  rv.supersedes_version,
  lead(rv.version) OVER (
    PARTITION BY rv.record_id ORDER BY rv.version
  ) AS superseded_by_version,
  rv.supersession_reason,
  rv.payload,
  rv.payload_sha256,
  rv.previous_record_sha256,
  rv.record_sha256
FROM build_control.record_versions AS rv
JOIN build_control.control_owners AS o ON o.owner_id = rv.owner_id;

CREATE VIEW build_control.record_heads
WITH (security_barrier = true)
AS
SELECT DISTINCT ON (rv.record_id)
  rv.record_id,
  rv.version,
  rv.record_kind,
  rv.owner_id,
  o.owner_kind,
  rv.status,
  rv.recorded_at,
  rv.effective_at,
  rv.supersedes_version,
  rv.supersession_reason,
  rv.payload,
  rv.payload_sha256,
  rv.previous_record_sha256,
  rv.record_sha256
FROM build_control.record_versions AS rv
JOIN build_control.control_owners AS o ON o.owner_id = rv.owner_id
ORDER BY rv.record_id, rv.version DESC;

CREATE FUNCTION build_control.jsonb_has_only_keys(
  p_payload jsonb,
  p_allowed text[]
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT jsonb_typeof(p_payload) = 'object'
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_object_keys(p_payload) AS supplied(key)
      WHERE NOT (supplied.key = ANY (p_allowed))
    );
$function$;

CREATE FUNCTION build_control.jsonb_has_required_keys(
  p_payload jsonb,
  p_required text[]
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT jsonb_typeof(p_payload) = 'object'
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(p_required) AS required(key)
      WHERE NOT (p_payload ? required.key)
        OR p_payload -> required.key = 'null'::jsonb
    );
$function$;

CREATE FUNCTION build_control.jsonb_is_string_array(p_value jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF jsonb_typeof(p_value) <> 'array' THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_value) AS item(value)
    WHERE jsonb_typeof(item.value) <> 'string'
       OR btrim(item.value #>> '{}') = ''
  );
END;
$function$;

CREATE FUNCTION build_control.jsonb_is_nonempty_string_array(p_value jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF jsonb_typeof(p_value) <> 'array' OR jsonb_array_length(p_value) = 0 THEN
    RETURN false;
  END IF;

  RETURN build_control.jsonb_is_string_array(p_value);
END;
$function$;

CREATE FUNCTION build_control.jsonb_is_nonempty_string_map(p_value jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF jsonb_typeof(p_value) <> 'object' OR p_value = '{}'::jsonb THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM jsonb_each(p_value) AS item(key, value)
    WHERE item.key !~ '^[a-z][a-z0-9_]{0,63}$'
       OR jsonb_typeof(item.value) <> 'string'
       OR btrim(item.value #>> '{}') = ''
  );
END;
$function$;

CREATE FUNCTION build_control.jsonb_is_nonempty_scalar_map(p_value jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF jsonb_typeof(p_value) <> 'object' OR p_value = '{}'::jsonb THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM jsonb_each(p_value) AS item(key, value)
    WHERE item.key !~ '^[a-z][a-z0-9_]{0,63}$'
       OR jsonb_typeof(item.value) NOT IN ('string', 'number', 'boolean')
       OR (jsonb_typeof(item.value) = 'string' AND btrim(item.value #>> '{}') = '')
  );
END;
$function$;

CREATE FUNCTION build_control.jsonb_is_source_ref_array(p_value jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  item jsonb;
BEGIN
  IF jsonb_typeof(p_value) <> 'array' OR jsonb_array_length(p_value) = 0 THEN
    RETURN false;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_value)
  LOOP
    IF jsonb_typeof(item) <> 'object' THEN
      RETURN false;
    END IF;

    IF NOT build_control.jsonb_has_only_keys(item, ARRAY[
      'source_identity', 'source_type', 'integrity_sha256', 'captured_at'
    ]) OR NOT build_control.jsonb_has_required_keys(item, ARRAY['source_identity'])
      OR jsonb_typeof(item -> 'source_identity') <> 'string'
      OR btrim(item ->> 'source_identity') = ''
      OR (item ? 'source_type' AND (
        jsonb_typeof(item -> 'source_type') <> 'string'
        OR btrim(item ->> 'source_type') = ''
      ))
      OR (item ? 'integrity_sha256' AND (
        jsonb_typeof(item -> 'integrity_sha256') <> 'string'
        OR (item ->> 'integrity_sha256') !~ '^[0-9a-f]{64}$'
      ))
      OR (item ? 'captured_at' AND (
        jsonb_typeof(item -> 'captured_at') <> 'string'
        OR (item ->> 'captured_at') !~
          '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
      ))
    THEN
      RETURN false;
    END IF;
  END LOOP;

  RETURN true;
END;
$function$;

CREATE FUNCTION build_control.payload_has_forbidden_key(p_payload jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  item_key text;
  item_value jsonb;
  normalized_key text;
BEGIN
  IF jsonb_typeof(p_payload) = 'object' THEN
    FOR item_key, item_value IN SELECT key, value FROM jsonb_each(p_payload)
    LOOP
      normalized_key := regexp_replace(lower(item_key), '[^a-z0-9]+', '', 'g');
      IF normalized_key = ANY (ARRAY[
        'password', 'passwd', 'secret', 'secretvalue', 'apikey',
        'accesstoken', 'refreshtoken', 'clientsecret', 'privatekey',
        'servicerolekey', 'credentialvalue', 'cookievalue',
        'tenantid', 'restaurantid', 'customerdata', 'customerrecord',
        'menuitemid', 'mediaassetid', 'producttenantdata'
      ]) THEN
        RETURN true;
      END IF;

      IF build_control.payload_has_forbidden_key(item_value) THEN
        RETURN true;
      END IF;
    END LOOP;
  ELSIF jsonb_typeof(p_payload) = 'array' THEN
    FOR item_value IN SELECT value FROM jsonb_array_elements(p_payload)
    LOOP
      IF build_control.payload_has_forbidden_key(item_value) THEN
        RETURN true;
      END IF;
    END LOOP;
  END IF;

  RETURN false;
END;
$function$;

CREATE FUNCTION build_control.payload_has_secret_value(p_payload jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT p_payload::text ~* $secret_pattern$(-----BEGIN[[:space:]][A-Z0-9[:space:]]*PRIVATE[[:space:]]KEY-----|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|sk-(proj-)?[A-Za-z0-9_-]{20,}|sb_(secret|publishable)_[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{20,}|AIza[0-9A-Za-z_-]{35}|(sk|rk)_live_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|bearer[[:space:]]+[A-Za-z0-9._~-]{16,}|(password|passwd|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret)[[:space:]]*[:=][[:space:]]*["']?[^[:space:]"',}]{8,}|://[^/@:[:space:]]+:[^/@[:space:]]+@)$secret_pattern$;
$function$;

CREATE FUNCTION build_control.validate_ref(
  p_ref jsonb,
  p_field text
)
RETURNS void
LANGUAGE plpgsql
STABLE
STRICT
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF jsonb_typeof(p_ref) <> 'object'
    OR NOT build_control.jsonb_has_only_keys(p_ref, ARRAY['record_id', 'version'])
    OR NOT build_control.jsonb_has_required_keys(p_ref, ARRAY['record_id', 'version'])
    OR jsonb_typeof(p_ref -> 'record_id') <> 'string'
    OR (p_ref ->> 'record_id') !~ '^[A-Z][A-Z0-9]*-[A-Z0-9][A-Z0-9-]*$'
    OR jsonb_typeof(p_ref -> 'version') <> 'number'
    OR (p_ref ->> 'version') !~ '^[1-9][0-9]*$'
  THEN
    RAISE EXCEPTION 'invalid record reference in %', p_field
      USING ERRCODE = '23514';
  END IF;
END;
$function$;

CREATE FUNCTION build_control.validate_rfc3339_timestamp(
  p_value text,
  p_field text
)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
STRICT
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  parsed_value timestamptz;
BEGIN
  IF p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
    RAISE EXCEPTION '% must be canonical RFC 3339 with an explicit offset', p_field
      USING ERRCODE = '22007';
  END IF;
  parsed_value := p_value::timestamptz;
  IF NOT isfinite(parsed_value) THEN
    RAISE EXCEPTION '% must be finite', p_field USING ERRCODE = '22007';
  END IF;
  RETURN parsed_value;
END;
$function$;

CREATE FUNCTION build_control.assert_exact_record_ref(
  p_ref jsonb,
  p_expected_kind build_control.record_kind,
  p_field text
)
RETURNS void
LANGUAGE plpgsql
STABLE
STRICT
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  PERFORM build_control.validate_ref(p_ref, p_field);
  IF NOT EXISTS (
    SELECT 1
    FROM build_control.record_versions AS rv
    WHERE rv.record_id = p_ref ->> 'record_id'
      AND rv.version = (p_ref ->> 'version')::integer
      AND rv.record_kind = p_expected_kind
  ) THEN
    RAISE EXCEPTION '% references a missing or wrong-kind % record', p_field, p_expected_kind
      USING ERRCODE = '23503';
  END IF;
END;
$function$;

CREATE FUNCTION build_control.assert_owner_exists(
  p_owner_id text,
  p_field text
)
RETURNS void
LANGUAGE plpgsql
STABLE
STRICT
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM build_control.control_owners AS owner
    WHERE owner.owner_id = p_owner_id AND owner.status = 'active'
  ) THEN
    RAISE EXCEPTION '% references a missing or inactive owner', p_field
      USING ERRCODE = '23503';
  END IF;
END;
$function$;

CREATE FUNCTION build_control.validate_current_state_observations(p_observations jsonb)
RETURNS void
LANGUAGE plpgsql
STABLE
STRICT
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  observation jsonb;
  confidence text;
  classification text;
BEGIN
  IF jsonb_typeof(p_observations) <> 'array' THEN
    RAISE EXCEPTION 'current_state observations must be an array'
      USING ERRCODE = '23514';
  END IF;

  FOR observation IN SELECT value FROM jsonb_array_elements(p_observations)
  LOOP
    IF NOT build_control.jsonb_has_only_keys(observation, ARRAY[
      'system', 'resource', 'environment', 'observed_identity',
      'evidence_refs', 'confidence', 'limitations', 'conflicts',
      'classification', 'requirement_refs', 'contract_refs',
      'invalidation_events', 'active_authority_ref', 'notes'
    ]) OR NOT build_control.jsonb_has_required_keys(observation, ARRAY[
      'system', 'resource', 'environment', 'observed_identity',
      'evidence_refs', 'confidence', 'limitations', 'conflicts',
      'classification', 'requirement_refs', 'contract_refs',
      'invalidation_events'
    ]) THEN
      RAISE EXCEPTION 'current_state observation has missing or unknown fields'
        USING ERRCODE = '23514';
    END IF;

    IF jsonb_typeof(observation -> 'system') <> 'string'
      OR jsonb_typeof(observation -> 'resource') <> 'string'
      OR jsonb_typeof(observation -> 'environment') <> 'string'
      OR NOT build_control.jsonb_is_nonempty_scalar_map(observation -> 'observed_identity')
      OR NOT build_control.jsonb_is_string_array(observation -> 'evidence_refs')
      OR NOT build_control.jsonb_is_string_array(observation -> 'limitations')
      OR NOT build_control.jsonb_is_string_array(observation -> 'conflicts')
      OR NOT build_control.jsonb_is_string_array(observation -> 'requirement_refs')
      OR NOT build_control.jsonb_is_string_array(observation -> 'contract_refs')
      OR NOT build_control.jsonb_is_string_array(observation -> 'invalidation_events')
      OR (observation ? 'notes' AND (
        jsonb_typeof(observation -> 'notes') <> 'string'
        OR btrim(observation ->> 'notes') = ''
      ))
    THEN
      RAISE EXCEPTION 'current_state observation field type is invalid'
        USING ERRCODE = '23514';
    END IF;

    confidence := observation ->> 'confidence';
    classification := observation ->> 'classification';
    IF confidence NOT IN ('verified', 'partial', 'unavailable', 'conflicting')
      OR classification NOT IN ('Keep', 'Repair', 'Replace', 'Retire', 'Unknown')
    THEN
      RAISE EXCEPTION 'current_state observation classification is invalid'
        USING ERRCODE = '23514';
    END IF;

    IF observation ? 'active_authority_ref'
      AND observation -> 'active_authority_ref' <> 'null'::jsonb
    THEN
      PERFORM build_control.validate_ref(
        observation -> 'active_authority_ref',
        'observations.active_authority_ref'
      );
    END IF;
  END LOOP;
END;
$function$;

CREATE FUNCTION build_control.validate_record_payload(
  p_kind build_control.record_kind,
  p_payload jsonb
)
RETURNS void
LANGUAGE plpgsql
STABLE
STRICT
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  allowed text[];
  required text[];
  item jsonb;
BEGIN
  IF jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'record payload must be a JSON object'
      USING ERRCODE = '23514';
  END IF;

  IF build_control.payload_has_forbidden_key(p_payload) THEN
    RAISE EXCEPTION 'record payload contains a forbidden secret or Product identifier field'
      USING ERRCODE = '23514';
  END IF;

  IF build_control.payload_has_secret_value(p_payload) THEN
    RAISE EXCEPTION 'record payload appears to contain a secret value'
      USING ERRCODE = '23514';
  END IF;

  CASE p_kind
    WHEN 'program' THEN
      allowed := ARRAY['name', 'purpose', 'scope', 'exclusions', 'start_condition', 'terminal_condition'];
      required := allowed;
    WHEN 'gate' THEN
      allowed := ARRAY['program_ref', 'ordinal', 'outcome', 'dependencies', 'exclusions', 'exit_evidence'];
      required := allowed;
    WHEN 'requirement' THEN
      allowed := ARRAY['class', 'horizon', 'normative_requirement', 'first_proof', 'change_authority'];
      required := allowed;
    WHEN 'architecture_contract' THEN
      allowed := ARRAY[
        'plane', 'purpose', 'inputs_provenance', 'outputs_state_transitions',
        'invariants', 'permissions', 'idempotency_concurrency', 'errors_holds',
        'quality_evaluation', 'evidence_definition', 'compatibility'
      ];
      required := allowed;
    WHEN 'current_state' THEN
      allowed := ARRAY[
        'observed_at', 'user_timezone', 'observer_owner_id', 'observations',
        'active_execution_authority_ref', 'unresolved_unknowns',
        'recommended_next_gate_ref', 'proposed_first_task', 'limitations'
      ];
      required := ARRAY[
        'observed_at', 'user_timezone', 'observer_owner_id', 'observations',
        'unresolved_unknowns', 'limitations'
      ];
    WHEN 'evidence' THEN
      allowed := ARRAY[
        'evidence_type', 'claim', 'source_refs', 'captured_at', 'result',
        'limitations', 'does_not_prove', 'integrity_sha256'
      ];
      required := allowed;
    WHEN 'authorization' THEN
      allowed := ARRAY[
        'issuer_owner_id', 'action_class', 'program_ref', 'gate_ref',
        'systems', 'environments', 'allowed_actions', 'exclusions',
        'limits', 'conditions', 'valid_from', 'expires_at', 'revoked_at',
        'revocation_reason', 'rollback_plan'
      ];
      required := ARRAY[
        'issuer_owner_id', 'action_class', 'systems', 'environments',
        'allowed_actions', 'exclusions', 'limits', 'conditions',
        'valid_from', 'rollback_plan'
      ];
    WHEN 'decision' THEN
      allowed := ARRAY[
        'decision_type', 'question', 'disposition', 'alternatives',
        'rationale', 'evidence_refs', 'impact', 'decision_owner_id',
        'reconsideration_triggers', 'required_evidence', 'due_at', 'decided_at'
      ];
      required := ARRAY[
        'decision_type', 'question', 'disposition', 'alternatives',
        'rationale', 'evidence_refs', 'impact', 'decision_owner_id',
        'reconsideration_triggers', 'required_evidence'
      ];
  END CASE;

  IF NOT build_control.jsonb_has_only_keys(p_payload, allowed)
    OR NOT build_control.jsonb_has_required_keys(p_payload, required)
  THEN
    RAISE EXCEPTION '% payload has missing or unknown fields', p_kind
      USING ERRCODE = '23514';
  END IF;

  IF p_kind = 'program' THEN
    IF jsonb_typeof(p_payload -> 'name') <> 'string'
      OR jsonb_typeof(p_payload -> 'purpose') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'scope')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'exclusions')
      OR jsonb_typeof(p_payload -> 'start_condition') <> 'string'
      OR jsonb_typeof(p_payload -> 'terminal_condition') <> 'string'
    THEN RAISE EXCEPTION 'program payload field type is invalid' USING ERRCODE = '23514'; END IF;
  ELSIF p_kind = 'gate' THEN
    PERFORM build_control.validate_ref(p_payload -> 'program_ref', 'program_ref');
    IF jsonb_typeof(p_payload -> 'ordinal') <> 'number'
      OR (p_payload ->> 'ordinal') !~ '^[1-9][0-9]*$'
      OR jsonb_typeof(p_payload -> 'outcome') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'dependencies')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'exclusions')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'exit_evidence')
    THEN RAISE EXCEPTION 'gate payload field type is invalid' USING ERRCODE = '23514'; END IF;
  ELSIF p_kind = 'requirement' THEN
    IF p_payload ->> 'class' NOT IN ('MUST', 'SHOULD', 'MAY', 'LATER')
      OR p_payload ->> 'horizon' NOT IN (
        'PILOT CORE', 'OPERATIONAL NEXT', 'GROWTH LATER',
        'COMMERCIAL LATER', 'CORE', 'NEXT', 'LATER'
      )
      OR jsonb_typeof(p_payload -> 'normative_requirement') <> 'string'
      OR jsonb_typeof(p_payload -> 'first_proof') <> 'string'
      OR p_payload ->> 'change_authority' NOT IN ('Founder', 'Architecture')
    THEN RAISE EXCEPTION 'requirement payload field value is invalid' USING ERRCODE = '23514'; END IF;
  ELSIF p_kind = 'architecture_contract' THEN
    IF p_payload ->> 'plane' NOT IN ('Build OS', 'Product OS', 'Bridge', 'Portal')
      OR jsonb_typeof(p_payload -> 'purpose') <> 'string'
      OR jsonb_typeof(p_payload -> 'inputs_provenance') <> 'string'
      OR jsonb_typeof(p_payload -> 'outputs_state_transitions') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'invariants')
      OR NOT build_control.jsonb_is_nonempty_string_map(p_payload -> 'permissions')
      OR jsonb_typeof(p_payload -> 'idempotency_concurrency') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'errors_holds')
      OR jsonb_typeof(p_payload -> 'quality_evaluation') <> 'string'
      OR jsonb_typeof(p_payload -> 'evidence_definition') <> 'string'
      OR jsonb_typeof(p_payload -> 'compatibility') <> 'string'
    THEN RAISE EXCEPTION 'architecture_contract payload field type is invalid' USING ERRCODE = '23514'; END IF;
  ELSIF p_kind = 'current_state' THEN
    PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'observed_at', 'observed_at');
    IF jsonb_typeof(p_payload -> 'user_timezone') <> 'string'
      OR jsonb_typeof(p_payload -> 'observer_owner_id') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'unresolved_unknowns')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'limitations')
      OR (p_payload ? 'proposed_first_task' AND (
        jsonb_typeof(p_payload -> 'proposed_first_task') <> 'string'
        OR btrim(p_payload ->> 'proposed_first_task') = ''
      ))
    THEN RAISE EXCEPTION 'current_state payload field type is invalid' USING ERRCODE = '23514'; END IF;
    PERFORM build_control.validate_current_state_observations(p_payload -> 'observations');
    IF p_payload ? 'active_execution_authority_ref' AND p_payload -> 'active_execution_authority_ref' <> 'null'::jsonb THEN
      PERFORM build_control.validate_ref(p_payload -> 'active_execution_authority_ref', 'active_execution_authority_ref');
    END IF;
    IF p_payload ? 'recommended_next_gate_ref' AND p_payload -> 'recommended_next_gate_ref' <> 'null'::jsonb THEN
      PERFORM build_control.validate_ref(p_payload -> 'recommended_next_gate_ref', 'recommended_next_gate_ref');
    END IF;
  ELSIF p_kind = 'evidence' THEN
    PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'captured_at', 'captured_at');
    IF jsonb_typeof(p_payload -> 'evidence_type') <> 'string'
      OR jsonb_typeof(p_payload -> 'claim') <> 'string'
      OR NOT build_control.jsonb_is_source_ref_array(p_payload -> 'source_refs')
      OR jsonb_typeof(p_payload -> 'result') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'limitations')
      OR jsonb_typeof(p_payload -> 'does_not_prove') <> 'string'
      OR (p_payload ->> 'integrity_sha256') !~ '^[0-9a-f]{64}$'
    THEN RAISE EXCEPTION 'evidence payload field type is invalid' USING ERRCODE = '23514'; END IF;
  ELSIF p_kind = 'authorization' THEN
    PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'valid_from', 'valid_from');
    IF p_payload ->> 'action_class' NOT IN ('A', 'B', 'C', 'D', 'E')
      OR jsonb_typeof(p_payload -> 'issuer_owner_id') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'systems')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'environments')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'allowed_actions')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'exclusions')
      OR NOT build_control.jsonb_is_nonempty_scalar_map(p_payload -> 'limits')
      OR NOT build_control.jsonb_is_nonempty_scalar_map(p_payload -> 'conditions')
      OR jsonb_typeof(p_payload -> 'rollback_plan') <> 'string'
    THEN RAISE EXCEPTION 'authorization payload field type is invalid' USING ERRCODE = '23514'; END IF;
    IF p_payload ? 'program_ref' AND p_payload -> 'program_ref' <> 'null'::jsonb THEN
      PERFORM build_control.validate_ref(p_payload -> 'program_ref', 'program_ref');
    END IF;
    IF p_payload ? 'gate_ref' AND p_payload -> 'gate_ref' <> 'null'::jsonb THEN
      PERFORM build_control.validate_ref(p_payload -> 'gate_ref', 'gate_ref');
    END IF;
    IF p_payload ? 'expires_at' AND p_payload -> 'expires_at' <> 'null'::jsonb THEN PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'expires_at', 'expires_at'); END IF;
    IF p_payload ? 'revoked_at' AND p_payload -> 'revoked_at' <> 'null'::jsonb THEN PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'revoked_at', 'revoked_at'); END IF;
  ELSIF p_kind = 'decision' THEN
    IF p_payload ->> 'decision_type' NOT IN ('Founder', 'Architecture', 'Policy')
      OR p_payload ->> 'disposition' NOT IN ('open', 'deferred', 'decided')
      OR jsonb_typeof(p_payload -> 'question') <> 'string'
      OR NOT build_control.jsonb_is_nonempty_string_array(p_payload -> 'alternatives')
      OR jsonb_typeof(p_payload -> 'rationale') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'evidence_refs')
      OR NOT build_control.jsonb_is_nonempty_string_array(p_payload -> 'impact')
      OR jsonb_typeof(p_payload -> 'decision_owner_id') <> 'string'
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'reconsideration_triggers')
      OR NOT build_control.jsonb_is_string_array(p_payload -> 'required_evidence')
    THEN RAISE EXCEPTION 'decision payload field type is invalid' USING ERRCODE = '23514'; END IF;
    IF p_payload ? 'due_at' AND p_payload -> 'due_at' <> 'null'::jsonb THEN PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'due_at', 'due_at'); END IF;
    IF p_payload ? 'decided_at' AND p_payload -> 'decided_at' <> 'null'::jsonb THEN PERFORM build_control.validate_rfc3339_timestamp(p_payload ->> 'decided_at', 'decided_at'); END IF;
  END IF;

  -- Empty strings are not meaningful governing values. Array/object emptiness is
  -- allowed because an explicit empty limitation or dependency set is meaningful.
  FOR item IN SELECT value FROM jsonb_each(p_payload)
  LOOP
    IF jsonb_typeof(item) = 'string' AND btrim(item #>> '{}') = '' THEN
      RAISE EXCEPTION '% payload contains an empty string', p_kind
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
END;
$function$;

CREATE FUNCTION build_control.status_allowed(
  p_kind build_control.record_kind,
  p_status build_control.record_status
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, build_control
AS $function$
  SELECT CASE p_kind
    WHEN 'program' THEN p_status IN ('draft', 'active', 'held', 'completed', 'superseded', 'retired')
    WHEN 'gate' THEN p_status IN ('draft', 'active', 'held', 'passed', 'failed', 'superseded', 'retired')
    WHEN 'requirement' THEN p_status IN ('proposed', 'adopted', 'superseded', 'retired')
    WHEN 'architecture_contract' THEN p_status IN ('draft', 'adopted', 'superseded', 'retired')
    WHEN 'current_state' THEN p_status IN ('verified', 'partial', 'unavailable', 'conflicting', 'superseded')
    WHEN 'evidence' THEN p_status IN ('recorded', 'verified', 'partial', 'failed', 'superseded')
    WHEN 'authorization' THEN p_status IN ('proposed', 'active', 'denied', 'expired', 'revoked', 'superseded')
    WHEN 'decision' THEN p_status IN ('open', 'deferred', 'decided', 'superseded')
    ELSE false
  END;
$function$;

CREATE FUNCTION build_control.reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  RAISE EXCEPTION 'build_control.% is append-only; % is forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$function$;

CREATE FUNCTION build_control.reject_sensitive_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  row_payload jsonb := to_jsonb(NEW);
BEGIN
  IF build_control.payload_has_forbidden_key(row_payload)
    OR build_control.payload_has_secret_value(row_payload)
  THEN
    RAISE EXCEPTION 'build_control.% row contains forbidden secret-sensitive or Product data', TG_TABLE_NAME
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.validate_record_version_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  identity_kind build_control.record_kind;
  owner_is_active boolean;
  head_version integer;
  head_record_sha256 text;
  observation jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.record_id, 0));

  SELECT ri.record_kind INTO identity_kind
  FROM build_control.record_identities AS ri
  WHERE ri.record_id = NEW.record_id
  FOR UPDATE;

  IF identity_kind IS NULL OR identity_kind <> NEW.record_kind THEN
    RAISE EXCEPTION 'record identity missing or kind mismatch for %', NEW.record_id
      USING ERRCODE = '23503';
  END IF;

  SELECT (co.status = 'active')
  INTO owner_is_active
  FROM build_control.control_owners AS co
  WHERE co.owner_id = NEW.owner_id;

  IF owner_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'record owner % is missing or inactive', NEW.owner_id
      USING ERRCODE = '23503';
  END IF;

  SELECT rv.version, rv.record_sha256 INTO head_version, head_record_sha256
  FROM build_control.record_versions AS rv
  WHERE rv.record_id = NEW.record_id
  ORDER BY rv.version DESC
  LIMIT 1;

  IF head_version IS NULL THEN
    IF NEW.version <> 1 OR NEW.supersedes_version IS NOT NULL THEN
      RAISE EXCEPTION 'first version for % must be version 1 with no supersession', NEW.record_id
        USING ERRCODE = '23514';
    END IF;
    NEW.previous_record_sha256 := NULL;
  ELSIF NEW.version <> head_version + 1
    OR NEW.supersedes_version IS DISTINCT FROM head_version
  THEN
    RAISE EXCEPTION 'version for % must supersede head % as version %',
      NEW.record_id, head_version, head_version + 1
      USING ERRCODE = '40001';
  ELSE
    NEW.previous_record_sha256 := head_record_sha256;
  END IF;

  IF NOT build_control.status_allowed(NEW.record_kind, NEW.status) THEN
    RAISE EXCEPTION 'status % is not valid for kind %', NEW.status, NEW.record_kind
      USING ERRCODE = '23514';
  END IF;

  PERFORM build_control.validate_record_payload(NEW.record_kind, NEW.payload);

  IF NEW.record_kind = 'gate' THEN
    PERFORM build_control.assert_exact_record_ref(NEW.payload -> 'program_ref', 'program', 'program_ref');
  ELSIF NEW.record_kind = 'current_state' THEN
    PERFORM build_control.assert_owner_exists(NEW.payload ->> 'observer_owner_id', 'observer_owner_id');
    IF NEW.payload ->> 'observer_owner_id' <> NEW.owner_id THEN
      RAISE EXCEPTION 'current_state observer must match record owner' USING ERRCODE = '42501';
    END IF;
    IF NEW.payload ? 'active_execution_authority_ref'
      AND NEW.payload -> 'active_execution_authority_ref' <> 'null'::jsonb THEN
      PERFORM build_control.assert_exact_record_ref(
        NEW.payload -> 'active_execution_authority_ref', 'authorization', 'active_execution_authority_ref'
      );
    END IF;
    IF NEW.payload ? 'recommended_next_gate_ref'
      AND NEW.payload -> 'recommended_next_gate_ref' <> 'null'::jsonb THEN
      PERFORM build_control.assert_exact_record_ref(
        NEW.payload -> 'recommended_next_gate_ref', 'gate', 'recommended_next_gate_ref'
      );
    END IF;
    FOR observation IN SELECT value FROM jsonb_array_elements(NEW.payload -> 'observations')
    LOOP
      IF observation ? 'active_authority_ref'
        AND observation -> 'active_authority_ref' <> 'null'::jsonb THEN
        PERFORM build_control.assert_exact_record_ref(
          observation -> 'active_authority_ref', 'authorization',
          'observations.active_authority_ref'
        );
      END IF;
    END LOOP;
  ELSIF NEW.record_kind = 'authorization' THEN
    PERFORM build_control.assert_owner_exists(NEW.payload ->> 'issuer_owner_id', 'issuer_owner_id');
    IF NEW.payload ->> 'issuer_owner_id' <> NEW.owner_id THEN
      RAISE EXCEPTION 'authorization issuer must match record owner' USING ERRCODE = '42501';
    END IF;
    IF NEW.payload ? 'program_ref' AND NEW.payload -> 'program_ref' <> 'null'::jsonb THEN
      PERFORM build_control.assert_exact_record_ref(NEW.payload -> 'program_ref', 'program', 'program_ref');
    END IF;
    IF NEW.payload ? 'gate_ref' AND NEW.payload -> 'gate_ref' <> 'null'::jsonb THEN
      PERFORM build_control.assert_exact_record_ref(NEW.payload -> 'gate_ref', 'gate', 'gate_ref');
    END IF;
    IF NEW.payload ? 'expires_at' AND NEW.payload -> 'expires_at' <> 'null'::jsonb
      AND build_control.validate_rfc3339_timestamp(NEW.payload ->> 'expires_at', 'expires_at')
        <= build_control.validate_rfc3339_timestamp(NEW.payload ->> 'valid_from', 'valid_from') THEN
      RAISE EXCEPTION 'authorization expires_at must follow valid_from' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'revoked' AND (
      NOT (NEW.payload ? 'revoked_at') OR NEW.payload -> 'revoked_at' = 'null'::jsonb
      OR NOT (NEW.payload ? 'revocation_reason') OR NEW.payload -> 'revocation_reason' = 'null'::jsonb
    ) THEN
      RAISE EXCEPTION 'revoked authorization requires revoked_at and revocation_reason' USING ERRCODE = '23514';
    ELSIF NEW.status <> 'revoked' AND NEW.payload ? 'revoked_at'
      AND NEW.payload -> 'revoked_at' <> 'null'::jsonb THEN
      RAISE EXCEPTION 'non-revoked authorization cannot contain revoked_at' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.record_kind = 'decision' THEN
    PERFORM build_control.assert_owner_exists(NEW.payload ->> 'decision_owner_id', 'decision_owner_id');
    IF NEW.payload ->> 'decision_owner_id' <> NEW.owner_id THEN
      RAISE EXCEPTION 'decision owner must match record owner' USING ERRCODE = '42501';
    END IF;
    IF (NEW.status = 'decided') <> (NEW.payload ->> 'disposition' = 'decided')
      OR (NEW.status = 'decided' AND (
        NOT (NEW.payload ? 'decided_at') OR NEW.payload -> 'decided_at' = 'null'::jsonb
      ))
      OR (NEW.status <> 'decided' AND NEW.payload ? 'decided_at'
        AND NEW.payload -> 'decided_at' <> 'null'::jsonb)
    THEN
      RAISE EXCEPTION 'decision status/disposition/decided_at mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  NEW.payload_sha256 := encode(sha256(convert_to(NEW.payload::text, 'UTF8')), 'hex');
  NEW.record_sha256 := encode(sha256(convert_to(jsonb_build_object(
    'record_id', NEW.record_id,
    'version', NEW.version,
    'record_kind', NEW.record_kind::text,
    'owner_id', NEW.owner_id,
    'status', NEW.status::text,
    'recorded_at_utc', to_char(NEW.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'effective_at_utc', to_char(NEW.effective_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'supersedes_version', NEW.supersedes_version,
    'supersession_reason', NEW.supersession_reason,
    'payload_sha256', NEW.payload_sha256,
    'previous_record_sha256', NEW.previous_record_sha256
  )::text, 'UTF8')), 'hex');
  RETURN NEW;
END;
$function$;

CREATE FUNCTION build_control.ensure_identity_has_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM build_control.record_versions AS rv
    WHERE rv.record_id = NEW.record_id AND rv.version = 1
  ) THEN
    RAISE EXCEPTION 'record identity % has no version 1', NEW.record_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION build_control.emit_record_version_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  prior_event_id text;
  prior_event_sha256 text;
  prior_event_sequence integer;
  emitted_event_id text;
  emitted_correlation_id text;
  emitted_event_sha256 text;
BEGIN
  IF NEW.version > 1 THEN
    SELECT event.event_id, event.event_sha256, event.aggregate_sequence
    INTO prior_event_id, prior_event_sha256, prior_event_sequence
    FROM build_control.control_events AS event
    WHERE event.aggregate_record_id = NEW.record_id
      AND event.aggregate_version = NEW.version - 1;

    IF prior_event_id IS NULL OR prior_event_sha256 IS NULL THEN
      RAISE EXCEPTION 'event predecessor missing for record % version %',
        NEW.record_id, NEW.version
        USING ERRCODE = '23503';
    END IF;
  END IF;

  emitted_event_id := 'EVT-' || encode(sha256(convert_to(
    NEW.record_id || ':' || NEW.version::text || ':' || NEW.record_sha256,
    'UTF8'
  )), 'hex');
  emitted_correlation_id := 'CORR-' || encode(sha256(convert_to(
    NEW.record_id, 'UTF8'
  )), 'hex');
  emitted_event_sha256 := encode(sha256(convert_to(jsonb_build_object(
    'event_id', emitted_event_id,
    'event_type', 'governing_record.version_appended',
    'contract_version', 1,
    'aggregate_record_id', NEW.record_id,
    'aggregate_version', NEW.version,
    'aggregate_sequence', NEW.version,
    'idempotency_key', 'record-version:' || NEW.record_id || ':' || NEW.version::text,
    'correlation_id', emitted_correlation_id,
    'causation_sequence', prior_event_sequence,
    'causation_event_id', prior_event_id,
    'occurred_at_utc', to_char(
      NEW.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    ),
    'record_sha256', NEW.record_sha256,
    'previous_event_sha256', prior_event_sha256
  )::text, 'UTF8')), 'hex');

  INSERT INTO build_control.control_events (
    event_id,
    event_type,
    contract_version,
    aggregate_record_id,
    aggregate_version,
    aggregate_sequence,
    idempotency_key,
    correlation_id,
    causation_sequence,
    causation_event_id,
    occurred_at,
    record_sha256,
    previous_event_sha256,
    event_sha256
  ) VALUES (
    emitted_event_id,
    'governing_record.version_appended',
    1,
    NEW.record_id,
    NEW.version,
    NEW.version,
    'record-version:' || NEW.record_id || ':' || NEW.version::text,
    emitted_correlation_id,
    prior_event_sequence,
    prior_event_id,
    NEW.recorded_at,
    NEW.record_sha256,
    prior_event_sha256,
    emitted_event_sha256
  );

  INSERT INTO build_control.outbox_events (
    outbox_id,
    event_id,
    topic,
    contract_version,
    idempotency_key,
    correlation_id,
    event_sha256,
    created_at,
    available_at,
    delivery_state
  ) VALUES (
    'OUT-' || encode(sha256(convert_to(emitted_event_id, 'UTF8')), 'hex'),
    emitted_event_id,
    'build_control.governing_record.version_appended.v1',
    1,
    'outbox:' || emitted_event_id,
    emitted_correlation_id,
    emitted_event_sha256,
    NEW.recorded_at,
    NEW.recorded_at,
    'pending'
  );

  RETURN NULL;
END;
$function$;

CREATE FUNCTION build_control.ensure_event_has_outbox()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, build_control
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM build_control.outbox_events AS outbox
    WHERE outbox.event_id = NEW.event_id
      AND outbox.event_sha256 = NEW.event_sha256
      AND outbox.correlation_id = NEW.correlation_id
      AND outbox.created_at = NEW.occurred_at
  ) THEN
    RAISE EXCEPTION 'Build OS event % has no exact outbox row', NEW.event_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION build_control.register_owner(
  p_owner_id text,
  p_owner_kind build_control.owner_kind,
  p_display_name text,
  p_database_principal name
)
RETURNS build_control.control_owners
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  created build_control.control_owners;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id, 0));
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = p_database_principal) THEN
    RAISE EXCEPTION 'database principal % does not exist', p_database_principal
      USING ERRCODE = '23503';
  END IF;
  INSERT INTO build_control.control_owners (
    owner_id, owner_kind, display_name, database_principal
  ) VALUES (
    p_owner_id, p_owner_kind, p_display_name, p_database_principal
  )
  RETURNING * INTO created;
  RETURN created;
END;
$function$;

CREATE FUNCTION build_control.append_record(
  p_record_id text,
  p_record_kind build_control.record_kind,
  p_version integer,
  p_owner_id text,
  p_status build_control.record_status,
  p_effective_at timestamptz,
  p_supersedes_version integer,
  p_supersession_reason text,
  p_payload jsonb
)
RETURNS build_control.record_versions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, build_control
AS $function$
DECLARE
  existing_kind build_control.record_kind;
  bound_owner_id text;
  created build_control.record_versions;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_record_id, 0));

  SELECT owner.owner_id INTO bound_owner_id
  FROM build_control.control_owners AS owner
  WHERE owner.database_principal = session_user
    AND owner.status = 'active';

  IF bound_owner_id IS NULL OR bound_owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'session principal is not bound to owner %', p_owner_id
      USING ERRCODE = '42501';
  END IF;

  IF p_status IN ('passed', 'completed', 'verified', 'adopted', 'decided')
    OR (p_record_kind = 'authorization' AND p_status = 'active')
  THEN
    RAISE EXCEPTION 'authoritative status % requires a dedicated later-gate transition', p_status
      USING ERRCODE = '42501';
  END IF;

  SELECT ri.record_kind INTO existing_kind
  FROM build_control.record_identities AS ri
  WHERE ri.record_id = p_record_id
  FOR UPDATE;

  IF existing_kind IS NULL THEN
    IF p_version <> 1 OR p_supersedes_version IS NOT NULL THEN
      RAISE EXCEPTION 'new record % must begin at version 1', p_record_id
        USING ERRCODE = '23514';
    END IF;
    INSERT INTO build_control.record_identities (
      record_id, record_kind, created_by_owner_id
    ) VALUES (
      p_record_id, p_record_kind, p_owner_id
    );
  ELSIF existing_kind <> p_record_kind THEN
    RAISE EXCEPTION 'record % already exists with kind %', p_record_id, existing_kind
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO build_control.record_versions (
    record_id,
    version,
    record_kind,
    owner_id,
    status,
    effective_at,
    supersedes_version,
    supersession_reason,
    payload
  ) VALUES (
    p_record_id,
    p_version,
    p_record_kind,
    p_owner_id,
    p_status,
    p_effective_at,
    p_supersedes_version,
    p_supersession_reason,
    p_payload
  )
  RETURNING * INTO created;

  RETURN created;
END;
$function$;

CREATE TRIGGER record_versions_validate_insert
BEFORE INSERT ON build_control.record_versions
FOR EACH ROW EXECUTE FUNCTION build_control.validate_record_version_insert();

CREATE TRIGGER record_versions_emit_event
AFTER INSERT ON build_control.record_versions
FOR EACH ROW EXECUTE FUNCTION build_control.emit_record_version_event();

CREATE CONSTRAINT TRIGGER control_events_require_outbox
AFTER INSERT ON build_control.control_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_event_has_outbox();

CREATE CONSTRAINT TRIGGER record_identities_require_version
AFTER INSERT ON build_control.record_identities
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION build_control.ensure_identity_has_version();

DO $block$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'schema_migrations',
    'control_owners',
    'record_identities',
    'record_versions',
    'control_events',
    'outbox_events'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON build_control.%I '
      || 'FOR EACH STATEMENT EXECUTE FUNCTION build_control.reject_mutation()',
      table_name || '_reject_mutation',
      table_name
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT ON build_control.%I '
      || 'FOR EACH ROW EXECUTE FUNCTION build_control.reject_sensitive_row()',
      table_name || '_reject_sensitive',
      table_name
    );
  END LOOP;
END;
$block$;

REVOKE ALL ON SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA build_control FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM PUBLIC;

DO $block$
DECLARE
  exposed_role text;
BEGIN
  FOREACH exposed_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = exposed_role) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA build_control FROM %I', exposed_role);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA build_control FROM %I', exposed_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA build_control FROM %I', exposed_role);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM %I', exposed_role);
    END IF;
  END LOOP;
END;
$block$;

GRANT USAGE ON SCHEMA build_control TO
  veroxa_build_identity_admin,
  veroxa_build_reader,
  veroxa_build_writer;
GRANT SELECT ON build_control.schema_migrations,
  build_control.control_owners,
  build_control.record_identities,
  build_control.record_versions,
  build_control.control_events,
  build_control.outbox_events,
  build_control.record_history,
  build_control.record_heads
TO veroxa_build_reader, veroxa_build_writer;
GRANT EXECUTE ON FUNCTION build_control.register_owner(
  text, build_control.owner_kind, text, name
) TO veroxa_build_identity_admin;
-- append_record is deliberately not granted to a runtime role in CTRL-001.
-- Exact caller-to-owner binding and action-time authority are later gates.

ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_build_owner IN SCHEMA build_control
  REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_build_owner IN SCHEMA build_control
  REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE veroxa_build_owner IN SCHEMA build_control
  REVOKE ALL ON FUNCTIONS FROM PUBLIC;

ALTER SCHEMA build_control OWNER TO veroxa_build_owner;
ALTER TABLE build_control.schema_migrations OWNER TO veroxa_build_owner;
ALTER TABLE build_control.control_owners OWNER TO veroxa_build_owner;
ALTER TABLE build_control.record_identities OWNER TO veroxa_build_owner;
ALTER TABLE build_control.record_versions OWNER TO veroxa_build_owner;
ALTER TABLE build_control.control_events OWNER TO veroxa_build_owner;
ALTER TABLE build_control.outbox_events OWNER TO veroxa_build_owner;
ALTER VIEW build_control.record_history OWNER TO veroxa_build_owner;
ALTER VIEW build_control.record_heads OWNER TO veroxa_build_owner;

ALTER TYPE build_control.owner_kind OWNER TO veroxa_build_owner;
ALTER TYPE build_control.owner_status OWNER TO veroxa_build_owner;
ALTER TYPE build_control.record_kind OWNER TO veroxa_build_owner;
ALTER TYPE build_control.record_status OWNER TO veroxa_build_owner;

ALTER FUNCTION build_control.jsonb_has_only_keys(jsonb, text[]) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.jsonb_has_required_keys(jsonb, text[]) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.jsonb_is_string_array(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.jsonb_is_nonempty_string_array(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.jsonb_is_nonempty_string_map(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.jsonb_is_nonempty_scalar_map(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.jsonb_is_source_ref_array(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.payload_has_forbidden_key(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.payload_has_secret_value(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_ref(jsonb, text) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_rfc3339_timestamp(text, text) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.assert_exact_record_ref(jsonb, build_control.record_kind, text) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.assert_owner_exists(text, text) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_current_state_observations(jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_record_payload(build_control.record_kind, jsonb) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.status_allowed(build_control.record_kind, build_control.record_status) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.reject_mutation() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.reject_sensitive_row() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.validate_record_version_insert() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.ensure_identity_has_version() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.emit_record_version_event() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.ensure_event_has_outbox() OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.register_owner(text, build_control.owner_kind, text, name) OWNER TO veroxa_build_owner;
ALTER FUNCTION build_control.append_record(
  text, build_control.record_kind, integer, text,
  build_control.record_status, timestamptz, integer, text, jsonb
) OWNER TO veroxa_build_owner;
