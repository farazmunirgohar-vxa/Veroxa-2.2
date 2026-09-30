begin;

-- Fresh destination only. Apply after G2-002; no migration may silently adopt
-- pre-existing facts, claims, grants, or policies.
do $preflight$
begin
  if to_regnamespace('veroxa_truth') is not null then
    raise exception 'g2_003_destination_occupied' using errcode='55000';
  end if;
  if to_regclass('veroxa_tenant.object_acl') is null
     or to_regclass('veroxa_tenant.memberships') is null
     or to_regprocedure('pg_catalog.sha256(bytea)') is null then
    raise exception 'g2_003_prerequisite_missing' using errcode='55000';
  end if;
end $preflight$;

create schema veroxa_truth;
revoke all on schema veroxa_truth from public, anon, authenticated, veroxa_product_runtime;
grant usage on schema veroxa_truth to authenticated, veroxa_product_runtime;

-- Revision one is an empty ledger. Only trusted, separately reviewed ingestion
-- can seed a source event. Neither application role can insert/update/delete.
create table veroxa_truth.ledger_head (
  tenant_id text not null check (tenant_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  family text not null default 'data' check (family = 'data'),
  object_id text not null check (object_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  object_ref_sha256 text not null check (object_ref_sha256 ~ '^[0-9a-f]{64}$'
    and object_ref_sha256 = encode(sha256(convert_to(tenant_id || '/data/' || object_id, 'UTF8')), 'hex')),
  revision bigint not null default 1 check (revision > 0),
  primary key (tenant_id, object_id),
  unique (tenant_id, object_ref_sha256),
  foreign key (tenant_id, family, object_id) references veroxa_tenant.object_acl (tenant_id, family, object_id)
    on update restrict on delete restrict
);

create table veroxa_truth.evidence_events (
  tenant_id text not null,
  object_id text not null,
  object_ref_sha256 text not null,
  revision bigint not null check (revision > 1),
  evidence_id text not null check (evidence_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  kind text not null check (kind in ('source','owner_confirmation')),
  record jsonb not null check (jsonb_typeof(record) = 'object'),
  source_evidence_id text,
  source_digest text check (source_digest is null or source_digest ~ '^[0-9a-f]{64}$'),
  principal_ref_sha256 text check (principal_ref_sha256 is null or principal_ref_sha256 ~ '^[0-9a-f]{64}$'),
  identity_evidence_digest text check (identity_evidence_digest is null or identity_evidence_digest ~ '^[0-9a-f]{64}$'),
  context_version bigint,
  confirmed_at bigint,
  claim_valid_from bigint,
  claim_valid_to bigint,
  primary key (tenant_id, object_id, revision),
  check (object_ref_sha256 = encode(sha256(convert_to(tenant_id || '/data/' || object_id, 'UTF8')), 'hex')),
  foreign key (tenant_id, object_id) references veroxa_truth.ledger_head (tenant_id, object_id)
    on update restrict on delete restrict,
  check ((kind = 'source' and source_evidence_id is null and source_digest is null
    and principal_ref_sha256 is null and identity_evidence_digest is null
    and context_version is null and confirmed_at is null
    and claim_valid_from is null and claim_valid_to is null)
    or (kind = 'owner_confirmation' and source_evidence_id is not null and source_digest is not null
      and principal_ref_sha256 is not null and identity_evidence_digest is not null
      and context_version > 0 and confirmed_at > 0
      and claim_valid_to > claim_valid_from))
);

alter table veroxa_truth.ledger_head enable row level security;
alter table veroxa_truth.ledger_head force row level security;
alter table veroxa_truth.evidence_events enable row level security;
alter table veroxa_truth.evidence_events force row level security;
revoke all on veroxa_truth.ledger_head, veroxa_truth.evidence_events
  from public, anon, authenticated, veroxa_product_runtime;

create function veroxa_truth.resolve_ledger(
  requested_tenant text, requested_object text, requested_hash text,
  requested_context bigint, requested_ownership bigint, requested_principal text,
  requested_identity_digest text
)
returns table (tenant_id text, object_ref_sha256 text, revision bigint, events jsonb)
language plpgsql stable security definer
set search_path = pg_catalog, veroxa_truth, veroxa_tenant
set row_security = off
as $fn$
begin
  if requested_hash is distinct from encode(sha256(convert_to(
       requested_tenant || '/data/' || requested_object, 'UTF8')), 'hex')
     or not (
       (exists (select 1 from veroxa_tenant.memberships m
          where m.principal_id = veroxa_tenant.jwt_subject()
            and m.principal_ref_sha256 = requested_principal
            and m.identity_evidence_digest = requested_identity_digest
            and m.tenant_id = requested_tenant and m.context_version = requested_context
            and m.role = 'restaurant_owner' and m.status = 'active'
            and m.expires_at > statement_timestamp())
        and veroxa_tenant.human_access_private(requested_tenant,'data','read',
          requested_object,requested_context,requested_ownership))
       or
       (exists (select 1 from veroxa_tenant.service_bindings s
          where s.principal_id = veroxa_tenant.jwt_subject()
            and s.principal_ref_sha256 = requested_principal
            and s.identity_evidence_digest = requested_identity_digest
            and s.tenant_id = requested_tenant and s.context_version = requested_context
            and s.status = 'active' and s.expires_at > statement_timestamp())
        and veroxa_tenant.service_access_private(requested_tenant,requested_object,
          requested_context,requested_ownership))
     ) then return; end if;
  return query
    select h.tenant_id, h.object_ref_sha256, h.revision,
      coalesce((select jsonb_agg(jsonb_build_object(
        'revision', e.revision, 'evidence_id', e.evidence_id, 'kind', e.kind,
        'record', e.record, 'source_evidence_id', e.source_evidence_id,
        'source_digest', e.source_digest, 'principal_ref_sha256', e.principal_ref_sha256,
        'identity_evidence_digest', e.identity_evidence_digest,
        'context_version', e.context_version, 'confirmed_at', e.confirmed_at,
        'claim_valid_from', e.claim_valid_from, 'claim_valid_to', e.claim_valid_to)
        order by e.revision)
        from veroxa_truth.evidence_events e
        where e.tenant_id=h.tenant_id and e.object_id=h.object_id and e.revision<=h.revision),
        '[]'::jsonb)
    from veroxa_truth.ledger_head h
    where h.tenant_id=requested_tenant and h.object_id=requested_object
      and h.object_ref_sha256=requested_hash;
end $fn$;

create function veroxa_truth.confirm_owner(
  requested_tenant text, requested_object text, requested_hash text,
  requested_context bigint, requested_ownership bigint, requested_revision bigint,
  requested_source_id text, requested_source_digest text, requested_category text,
  requested_wording text, requested_principal text, requested_identity_digest text,
  requested_valid_from bigint, requested_valid_to bigint
)
returns table (tenant_id text, object_ref_sha256 text, expected_revision bigint,
  new_revision bigint, source_digest text)
language plpgsql volatile security definer
set search_path = pg_catalog, veroxa_truth, veroxa_tenant
set row_security = off
as $fn$
declare v_head veroxa_truth.ledger_head%rowtype;
        v_source veroxa_truth.evidence_events%rowtype;
        v_membership veroxa_tenant.memberships%rowtype;
        v_now bigint;
        v_next bigint;
begin
  -- Caller labels are selectors. JWT subject, active owner membership and
  -- current ACL provide authority. The row lock serializes source/revision CAS.
  if requested_hash is distinct from encode(sha256(convert_to(
        requested_tenant || '/data/' || requested_object, 'UTF8')), 'hex')
    or requested_valid_to <= requested_valid_from then return; end if;
  select * into v_membership from veroxa_tenant.memberships m
  where m.principal_id = veroxa_tenant.jwt_subject()
    and m.principal_ref_sha256 = requested_principal
    and m.identity_evidence_digest = requested_identity_digest
    and m.tenant_id = requested_tenant and m.context_version = requested_context
    and m.role = 'restaurant_owner' and m.status = 'active'
    and m.expires_at > statement_timestamp();
  if not found or not veroxa_tenant.human_access_private(requested_tenant,'data','write',
      requested_object,requested_context,requested_ownership) then return; end if;
  select * into v_head from veroxa_truth.ledger_head h
    where h.tenant_id=requested_tenant and h.object_id=requested_object
      and h.object_ref_sha256=requested_hash for update;
  if not found or v_head.revision <> requested_revision then return; end if;
  select * into v_source from veroxa_truth.evidence_events e
    where e.tenant_id=requested_tenant and e.object_id=requested_object
      and e.evidence_id=requested_source_id and e.revision<=requested_revision
    order by e.revision desc limit 1;
  if not found or v_source.kind <> 'source' or v_source.record->>'status' <> 'current'
    or v_source.record->>'source_kind' = 'owner_confirmed'
    or v_source.record->>'digest' is distinct from requested_source_digest
    or v_source.record->>'tenant_id' is distinct from requested_tenant
    or v_source.record->>'object_ref_sha256' is distinct from requested_hash
    or v_source.record->>'category' is distinct from requested_category
    or v_source.record->>'wording' is distinct from requested_wording then return; end if;
  v_now := floor(extract(epoch from statement_timestamp()))::bigint;
  if (v_source.record->>'valid_from')::bigint > requested_valid_from
    or (v_source.record->>'valid_to')::bigint < requested_valid_to
    or (v_source.record->>'observed_at')::bigint > v_now
    or (v_source.record->>'expires_at')::bigint <= v_now
    or (v_source.record->>'verified_at') is not null
       and (v_source.record->>'verified_at')::bigint > v_now then return; end if;
  v_next := requested_revision + 1;
  insert into veroxa_truth.evidence_events(tenant_id,object_id,object_ref_sha256,revision,
    evidence_id,kind,record,source_evidence_id,source_digest,principal_ref_sha256,
    identity_evidence_digest,context_version,confirmed_at,claim_valid_from,claim_valid_to)
  values (requested_tenant,requested_object,requested_hash,v_next,
    'confirmation.' || replace(gen_random_uuid()::text,'-',''),
    'owner_confirmation',v_source.record,requested_source_id,requested_source_digest,
    v_membership.principal_ref_sha256,v_membership.identity_evidence_digest,
    v_membership.context_version,v_now,requested_valid_from,requested_valid_to);
  update veroxa_truth.ledger_head h set revision=v_next
    where h.tenant_id=requested_tenant and h.object_id=requested_object;
  return query select requested_tenant, requested_hash, requested_revision,
    v_next, requested_source_digest;
end $fn$;

alter function veroxa_truth.resolve_ledger(text,text,text,bigint,bigint,text,text) owner to postgres;
alter function veroxa_truth.confirm_owner(text,text,text,bigint,bigint,bigint,text,text,text,text,text,text,bigint,bigint) owner to postgres;
revoke all on all functions in schema veroxa_truth from public, anon, authenticated, veroxa_product_runtime;
grant execute on function veroxa_truth.resolve_ledger(text,text,text,bigint,bigint,text,text)
  to authenticated, veroxa_product_runtime;
grant execute on function veroxa_truth.confirm_owner(text,text,text,bigint,bigint,bigint,text,text,text,text,text,text,bigint,bigint)
  to authenticated;
commit;
