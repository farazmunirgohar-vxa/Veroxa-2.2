\set ON_ERROR_STOP on
begin;

-- Disposable PostgreSQL-only fixture. It models only the Supabase-owned
-- objects required by the frozen G2-002 migration and executable proof.
do $guard$
begin
  if to_regnamespace('storage') is not null
     or exists (select 1 from pg_catalog.pg_roles where rolname in ('anon','authenticated','veroxa_product_runtime'))
     or to_regnamespace('veroxa_tenant') is not null then
    raise exception 'g2_002_disposable_destination_occupied' using errcode = '55000';
  end if;
end
$guard$;

create role anon
  nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
create role authenticated
  nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;

create schema storage authorization postgres;
revoke all on schema storage from public, anon, authenticated;
grant usage on schema storage to authenticated;

create table storage.buckets (
  id text primary key,
  name text not null unique,
  public boolean not null default false
);
alter table storage.buckets owner to postgres;
revoke all on storage.buckets from public, anon, authenticated;

create table storage.objects (
  id bigint generated always as identity primary key,
  bucket_id text not null references storage.buckets(id) on update restrict on delete restrict,
  name text not null,
  owner_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  unique (bucket_id, name)
);
alter table storage.objects owner to postgres;
alter table storage.objects enable row level security;
alter table storage.objects force row level security;
revoke all on storage.objects from public, anon;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage, select on sequence storage.objects_id_seq to authenticated;

commit;
