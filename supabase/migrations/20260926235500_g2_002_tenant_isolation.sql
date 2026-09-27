begin;

-- G2-002 is intentionally a fresh, forward-only boundary.  Refuse occupied
-- destinations rather than silently replacing policy, function, bucket, or
-- table semantics owned by another migration.
do $g2_preflight$
begin
  if to_regnamespace('veroxa_tenant') is not null then
    raise exception 'g2_002_destination_occupied:schema' using errcode = '55000';
  end if;
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise exception 'g2_002_storage_prerequisite_missing' using errcode = '55000';
  end if;
  if exists (select 1 from storage.buckets where id = 'veroxa-media') then
    raise exception 'g2_002_destination_occupied:bucket' using errcode = '55000';
  end if;
  if exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = any (array[
        'g2_002_storage_select', 'g2_002_storage_insert',
        'g2_002_storage_update', 'g2_002_storage_delete',
        'g2_002_objects_select_human', 'g2_002_objects_select_service',
        'g2_002_objects_insert', 'g2_002_objects_update', 'g2_002_objects_delete'
      ])
  ) then
    raise exception 'g2_002_destination_occupied:policy' using errcode = '55000';
  end if;
end
$g2_preflight$;

do $g2_roles$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    raise exception 'g2_002_role_missing:authenticated' using errcode = '55000';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    raise exception 'g2_002_role_missing:anon' using errcode = '55000';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'veroxa_product_runtime') then
    raise exception 'g2_002_destination_occupied:role' using errcode = '55000';
  end if;
end
$g2_roles$;

create role veroxa_product_runtime
  nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;

create schema veroxa_tenant;
revoke all on schema veroxa_tenant from public, anon, authenticated;
grant usage on schema veroxa_tenant to authenticated, veroxa_product_runtime;

create table veroxa_tenant.memberships (
  principal_id uuid not null,
  principal_ref_sha256 text not null unique check (principal_ref_sha256 ~ '^[0-9a-f]{64}$'),
  identity_evidence_digest text not null check (identity_evidence_digest ~ '^[0-9a-f]{64}$'),
  tenant_id text not null check (tenant_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  membership_id text not null unique check (membership_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  role text not null check (role = 'restaurant_owner'),
  status text not null check (status in ('active', 'revoked')),
  membership_version bigint not null check (membership_version > 0),
  context_version bigint not null check (context_version > 0),
  expires_at timestamptz not null,
  primary key (principal_id, tenant_id),
  unique (principal_id)
);

create table veroxa_tenant.object_acl (
  tenant_id text not null,
  family text not null check (family in ('data', 'storage', 'prompts', 'reports', 'work')),
  object_id text not null check (object_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  status text not null check (status in ('active', 'revoked')),
  ownership_version bigint not null check (ownership_version > 0),
  context_version bigint not null check (context_version > 0),
  expires_at timestamptz not null,
  primary key (tenant_id, family, object_id)
);

create table veroxa_tenant.service_bindings (
  principal_id uuid primary key,
  principal_ref_sha256 text not null unique check (principal_ref_sha256 ~ '^[0-9a-f]{64}$'),
  identity_evidence_digest text not null check (identity_evidence_digest ~ '^[0-9a-f]{64}$'),
  tenant_id text not null check (tenant_id ~ '^[a-z][a-z0-9._:-]{2,63}$'),
  service_class text not null check (service_class in ('identity_reader','identity_verifier')),
  status text not null check (status in ('active', 'revoked')),
  context_version bigint not null check (context_version > 0),
  expires_at timestamptz not null
);

create table veroxa_tenant.objects (
  tenant_id text not null,
  family text not null check (family in ('data', 'storage', 'prompts', 'reports', 'work')),
  object_id text not null,
  context_version bigint not null check (context_version > 0),
  ownership_version bigint not null check (ownership_version > 0),
  payload jsonb not null default '{}'::jsonb,
  primary key (tenant_id, family, object_id),
  foreign key (tenant_id, family, object_id)
    references veroxa_tenant.object_acl (tenant_id, family, object_id)
    on update restrict on delete restrict
);

alter table veroxa_tenant.memberships enable row level security;
alter table veroxa_tenant.memberships force row level security;
alter table veroxa_tenant.object_acl enable row level security;
alter table veroxa_tenant.object_acl force row level security;
alter table veroxa_tenant.service_bindings enable row level security;
alter table veroxa_tenant.service_bindings force row level security;
alter table veroxa_tenant.objects enable row level security;
alter table veroxa_tenant.objects force row level security;

create function veroxa_tenant.jwt_subject()
returns uuid
language sql
stable
security invoker
set search_path = pg_catalog
as $fn$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$fn$;

create function veroxa_tenant.current_tenant_id()
returns text
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select m.tenant_id
  from veroxa_tenant.memberships as m
  where m.principal_id = veroxa_tenant.jwt_subject()
    and m.status = 'active'
    and m.role = 'restaurant_owner'
    and m.expires_at > statement_timestamp()
  limit 1
$fn$;

create function veroxa_tenant.storage_path_valid(candidate text)
returns boolean
language sql
immutable
strict
security invoker
set search_path = pg_catalog
as $fn$
  select candidate !~ E'[\\\\]'
    and candidate !~ '(^|/)(\.|\.\.)($|/)'
    and candidate !~ '(^|/)(%2e|%2f|%5c)' collate "C"
    and candidate !~ '//'
    and candidate ~ '^[a-z][a-z0-9._:-]{2,63}/[a-z][a-z0-9._:-]{2,63}/[^/].*$'
$fn$;

create function veroxa_tenant.resolve_context(requested_principal_ref text, requested_evidence_digest text)
returns table (
  schema_version text,
  principal_kind text,
  principal_ref_sha256 text,
  identity_evidence_digest text,
  tenant_id text,
  tenant_status text,
  context_version bigint,
  membership_id text,
  membership_version bigint,
  role text,
  service_class text,
  permissions text[],
  feature_flags jsonb,
  expires_at bigint
)
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select 'product.tenant/server-context/v1', 'human', m.principal_ref_sha256, m.identity_evidence_digest, m.tenant_id, 'active',
         m.context_version, m.membership_id, m.membership_version, m.role, null::text,
         array['data:read','data:write','storage:read','storage:write','prompts:read','reports:read','work:read']::text[],
         '{"multi_membership":false,"multi_location":false,"maximum_memberships":1,"maximum_locations":1}'::jsonb,
         extract(epoch from m.expires_at)::bigint
  from veroxa_tenant.memberships m
  where m.principal_ref_sha256 = requested_principal_ref
    and m.identity_evidence_digest = requested_evidence_digest
    and m.principal_id = veroxa_tenant.jwt_subject()
    and m.status = 'active' and m.expires_at > statement_timestamp()
  union all
  select 'product.tenant/server-context/v1', 'product_service', s.principal_ref_sha256, s.identity_evidence_digest, s.tenant_id, 'active',
         s.context_version, null::text, null::bigint, null::text, s.service_class,
         array['data:read']::text[],
         '{"multi_membership":false,"multi_location":false,"maximum_memberships":1,"maximum_locations":1}'::jsonb,
         extract(epoch from s.expires_at)::bigint
  from veroxa_tenant.service_bindings s
  where s.principal_ref_sha256 = requested_principal_ref
    and s.identity_evidence_digest = requested_evidence_digest
    and s.principal_id = veroxa_tenant.jwt_subject()
    and s.status = 'active' and s.expires_at > statement_timestamp()
$fn$;

create function veroxa_tenant.resolve_ownership(
  requested_tenant text,
  requested_family text,
  requested_object text,
  requested_context bigint,
  requested_principal_ref text
)
returns table (
  schema_version text,
  tenant_id text,
  family text,
  object_id text,
  status text,
  ownership_version bigint,
  context_version bigint,
  expires_at bigint
)
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select 'product.tenant/object-ownership/v1', a.tenant_id, a.family, a.object_id, a.status, a.ownership_version,
         a.context_version, extract(epoch from a.expires_at)::bigint
  from veroxa_tenant.object_acl a
  where a.tenant_id = requested_tenant and a.family = requested_family
    and a.object_id = requested_object and a.context_version = requested_context
    and a.status = 'active' and a.expires_at > statement_timestamp()
    and (
      exists (select 1 from veroxa_tenant.memberships m
        where m.principal_ref_sha256 = requested_principal_ref
          and m.principal_id = veroxa_tenant.jwt_subject()
          and m.tenant_id = a.tenant_id and m.context_version = a.context_version
          and m.status = 'active' and m.expires_at > statement_timestamp())
      or exists (select 1 from veroxa_tenant.service_bindings s
        where s.principal_ref_sha256 = requested_principal_ref
          and s.principal_id = veroxa_tenant.jwt_subject()
          and s.tenant_id = a.tenant_id and s.context_version = a.context_version
          and s.status = 'active' and s.expires_at > statement_timestamp())
    )
$fn$;

create function veroxa_tenant.human_access_private(
  requested_tenant text,
  requested_family text,
  requested_action text,
  requested_object text,
  requested_context bigint default null,
  requested_ownership bigint default null
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select requested_action = case
      when requested_family in ('data', 'storage') then requested_action
      when requested_family in ('prompts', 'reports', 'work') then 'read'
      else '__deny__'
    end
    and requested_action in ('read', 'write')
    and requested_tenant = veroxa_tenant.current_tenant_id()
    and exists (
      select 1
      from veroxa_tenant.memberships m
      join veroxa_tenant.object_acl a on a.tenant_id = m.tenant_id
      where m.principal_id = veroxa_tenant.jwt_subject()
        and m.tenant_id = requested_tenant
        and m.status = 'active' and m.role = 'restaurant_owner'
        and m.expires_at > statement_timestamp()
        and a.family = requested_family and a.object_id = requested_object
        and a.status = 'active' and a.expires_at > statement_timestamp()
        and a.context_version = m.context_version
        and (requested_context is null or a.context_version = requested_context)
        and (requested_ownership is null or a.ownership_version = requested_ownership)
    )
$fn$;

create function veroxa_tenant.service_access_private(
  requested_tenant text,
  requested_object text,
  requested_context bigint default null,
  requested_ownership bigint default null
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select requested_tenant = (
      select s.tenant_id from veroxa_tenant.service_bindings s
      where s.principal_id = veroxa_tenant.jwt_subject()
        and s.status = 'active' and s.expires_at > statement_timestamp()
        and (requested_context is null or s.context_version = requested_context)
    )
    and exists (
      select 1
      from veroxa_tenant.object_acl a
      join veroxa_tenant.service_bindings s on s.tenant_id = a.tenant_id
      where a.tenant_id = requested_tenant
        and s.principal_id = veroxa_tenant.jwt_subject()
        and s.status = 'active' and s.expires_at > statement_timestamp()
        and a.family = 'data' and a.object_id = requested_object
        and a.status = 'active' and a.expires_at > statement_timestamp()
        and a.context_version = s.context_version
        and (requested_context is null or a.context_version = requested_context)
        and (requested_ownership is null or a.ownership_version = requested_ownership)
    )
$fn$;

create function veroxa_tenant.can_access_human(
  requested_tenant text,
  requested_family text,
  requested_action text,
  requested_object text,
  requested_context bigint default null,
  requested_ownership bigint default null
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select veroxa_tenant.human_access_private(
    requested_tenant, requested_family, requested_action, requested_object,
    requested_context, requested_ownership
  )
$fn$;

create function veroxa_tenant.can_access_product_service(
  requested_tenant text,
  requested_object text,
  requested_context bigint default null,
  requested_ownership bigint default null
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, veroxa_tenant
set row_security = off
as $fn$
  select veroxa_tenant.service_access_private(
    requested_tenant, requested_object, requested_context, requested_ownership
  )
$fn$;

alter function veroxa_tenant.jwt_subject() owner to postgres;
alter function veroxa_tenant.current_tenant_id() owner to postgres;
alter function veroxa_tenant.storage_path_valid(text) owner to postgres;
alter function veroxa_tenant.resolve_context(text,text) owner to postgres;
alter function veroxa_tenant.resolve_ownership(text,text,text,bigint,text) owner to postgres;
alter function veroxa_tenant.human_access_private(text,text,text,text,bigint,bigint) owner to postgres;
alter function veroxa_tenant.service_access_private(text,text,bigint,bigint) owner to postgres;
alter function veroxa_tenant.can_access_human(text,text,text,text,bigint,bigint) owner to postgres;
alter function veroxa_tenant.can_access_product_service(text,text,bigint,bigint) owner to postgres;
revoke all on all functions in schema veroxa_tenant from public, anon, authenticated, veroxa_product_runtime;
grant execute on function veroxa_tenant.jwt_subject() to authenticated;
grant execute on function veroxa_tenant.current_tenant_id() to authenticated;
grant execute on function veroxa_tenant.storage_path_valid(text) to authenticated;
grant execute on function veroxa_tenant.resolve_context(text,text) to authenticated, veroxa_product_runtime;
grant execute on function veroxa_tenant.resolve_ownership(text,text,text,bigint,text) to authenticated, veroxa_product_runtime;
grant execute on function veroxa_tenant.can_access_human(text,text,text,text,bigint,bigint)
  to authenticated;
grant execute on function veroxa_tenant.can_access_product_service(text,text,bigint,bigint)
  to veroxa_product_runtime;
grant execute on function veroxa_tenant.jwt_subject() to veroxa_product_runtime;

create policy g2_002_objects_select_human on veroxa_tenant.objects
for select to authenticated
using (veroxa_tenant.can_access_human(
  tenant_id, family, 'read', object_id, context_version, ownership_version
));

create policy g2_002_objects_select_service on veroxa_tenant.objects
for select to veroxa_product_runtime
using (
  family = 'data'
  and veroxa_tenant.can_access_product_service(
    tenant_id, object_id, context_version, ownership_version
  )
);

create policy g2_002_objects_insert on veroxa_tenant.objects
for insert to authenticated
with check (veroxa_tenant.can_access_human(
  tenant_id, family, 'write', object_id, context_version, ownership_version
));

create policy g2_002_objects_update on veroxa_tenant.objects
for update to authenticated
using (veroxa_tenant.can_access_human(
  tenant_id, family, 'write', object_id, context_version, ownership_version
))
with check (veroxa_tenant.can_access_human(
  tenant_id, family, 'write', object_id, context_version, ownership_version
));

create policy g2_002_objects_delete on veroxa_tenant.objects
for delete to authenticated
using (veroxa_tenant.can_access_human(
  tenant_id, family, 'write', object_id, context_version, ownership_version
));

grant select, insert, update, delete on veroxa_tenant.objects to authenticated;
grant select on veroxa_tenant.objects to veroxa_product_runtime;
revoke all on veroxa_tenant.memberships, veroxa_tenant.object_acl, veroxa_tenant.service_bindings
  from public, anon, authenticated, veroxa_product_runtime;
revoke all on veroxa_tenant.objects from public, anon;

insert into storage.buckets (id, name, public)
values ('veroxa-media', 'veroxa-media', false);

create policy g2_002_storage_select on storage.objects
for select to authenticated
using (
  bucket_id = 'veroxa-media'
  and veroxa_tenant.storage_path_valid(name)
  and owner_id::text = veroxa_tenant.jwt_subject()::text
  and split_part(name, '/', 1) = veroxa_tenant.current_tenant_id()
  and veroxa_tenant.can_access_human(
    split_part(name, '/', 1), 'storage', 'read', split_part(name, '/', 2), null, null
  )
);

create policy g2_002_storage_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'veroxa-media'
  and veroxa_tenant.storage_path_valid(name)
  and owner_id::text = veroxa_tenant.jwt_subject()::text
  and split_part(name, '/', 1) = veroxa_tenant.current_tenant_id()
  and veroxa_tenant.can_access_human(
    split_part(name, '/', 1), 'storage', 'write', split_part(name, '/', 2), null, null
  )
);

create policy g2_002_storage_update on storage.objects
for update to authenticated
using (
  bucket_id = 'veroxa-media'
  and veroxa_tenant.storage_path_valid(name)
  and owner_id::text = veroxa_tenant.jwt_subject()::text
  and split_part(name, '/', 1) = veroxa_tenant.current_tenant_id()
  and veroxa_tenant.can_access_human(
    split_part(name, '/', 1), 'storage', 'write', split_part(name, '/', 2), null, null
  )
)
with check (
  bucket_id = 'veroxa-media'
  and veroxa_tenant.storage_path_valid(name)
  and owner_id::text = veroxa_tenant.jwt_subject()::text
  and split_part(name, '/', 1) = veroxa_tenant.current_tenant_id()
  and veroxa_tenant.can_access_human(
    split_part(name, '/', 1), 'storage', 'write', split_part(name, '/', 2), null, null
  )
);

create policy g2_002_storage_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'veroxa-media'
  and veroxa_tenant.storage_path_valid(name)
  and owner_id::text = veroxa_tenant.jwt_subject()::text
  and split_part(name, '/', 1) = veroxa_tenant.current_tenant_id()
  and veroxa_tenant.can_access_human(
    split_part(name, '/', 1), 'storage', 'write', split_part(name, '/', 2), null, null
  )
);

revoke all on storage.objects from anon, veroxa_product_runtime;
revoke insert, update, delete on storage.objects from veroxa_product_runtime;

-- Product roles cannot rewrite role/session authority at runtime.
revoke set on parameter role from authenticated, veroxa_product_runtime;
revoke set on parameter session_authorization from authenticated, veroxa_product_runtime;

commit;
