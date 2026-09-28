\set ON_ERROR_STOP on
begin;
-- Disposable proof only. Entire fixture, revision history and role context
-- are rolled back; no public or provider state is touched.
insert into veroxa_tenant.memberships
 (principal_id,principal_ref_sha256,identity_evidence_digest,tenant_id,membership_id,role,status,membership_version,context_version,expires_at)
values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',repeat('a',64),repeat('1',64),'tenant.alpha','membership.alpha','restaurant_owner','active',1,7,now()+interval '1 hour'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',repeat('b',64),repeat('2',64),'tenant.beta','membership.beta','restaurant_owner','active',1,11,now()+interval '1 hour');
insert into veroxa_tenant.object_acl(tenant_id,family,object_id,status,ownership_version,context_version,expires_at)
values ('tenant.alpha','data','object.truth','active',3,7,now()+interval '1 hour'),
       ('tenant.beta','data','object.truth','active',5,11,now()+interval '1 hour');
insert into veroxa_truth.ledger_head(tenant_id,object_id,object_ref_sha256,revision)
select tenant_id, 'object.truth', encode(sha256(convert_to(tenant_id||'/data/object.truth','UTF8')),'hex'),2
from (values ('tenant.alpha'),('tenant.beta')) t(tenant_id);
insert into veroxa_truth.evidence_events(tenant_id,object_id,object_ref_sha256,revision,evidence_id,kind,record)
select tenant_id,'object.truth',object_ref_sha256,2,'evidence.menu','source',
 jsonb_build_object('tenant_id',tenant_id,'object_ref_sha256',object_ref_sha256,
   'evidence_id','evidence.menu','category','hours','wording','09:00 to 17:00',
   'status','current','source_kind','authorized_first_party',
   'valid_from',extract(epoch from now()-interval '10 minutes')::bigint,
   'valid_to',extract(epoch from now()+interval '10 minutes')::bigint,
   'observed_at',extract(epoch from now()-interval '5 minutes')::bigint,
   'expires_at',extract(epoch from now()+interval '10 minutes')::bigint,
   'verified_at',extract(epoch from now()-interval '4 minutes')::bigint,
   'digest',repeat(case tenant_id when 'tenant.alpha' then 'a' else 'b' end,64))
from veroxa_truth.ledger_head;

-- Catalog, grant and RLS assertions detect any accidental general row access.
do $catalog$
begin
  if has_table_privilege('authenticated','veroxa_truth.ledger_head','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','veroxa_truth.evidence_events','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('veroxa_product_runtime','veroxa_truth.evidence_events','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','veroxa_truth.resolve_ledger(text,text,text,bigint,bigint,text,text)','EXECUTE')
    or has_function_privilege('anon','veroxa_truth.confirm_owner(text,text,text,bigint,bigint,bigint,text,text,text,text,text,text,bigint,bigint)','EXECUTE')
    or has_function_privilege('veroxa_product_runtime','veroxa_truth.confirm_owner(text,text,text,bigint,bigint,bigint,text,text,text,text,text,text,bigint,bigint)','EXECUTE')
    or not has_function_privilege('authenticated','veroxa_truth.confirm_owner(text,text,text,bigint,bigint,bigint,text,text,text,text,text,text,bigint,bigint)','EXECUTE')
    or exists(select 1 from pg_catalog.pg_policies where schemaname='veroxa_truth')
    or exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      where n.nspname='veroxa_truth' and c.relname in ('ledger_head','evidence_events')
        and (not c.relrowsecurity or not c.relforcerowsecurity)) then
      raise exception 'g2_003_catalog_boundary';
  end if;
end $catalog$;

set local role authenticated;
do $alpha$
declare h text; n integer; r record; 
begin
  perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
  h:=encode(sha256(convert_to('tenant.alpha/data/object.truth','UTF8')),'hex');
  select count(*) into n from veroxa_truth.resolve_ledger('tenant.alpha','object.truth',h,7,3,repeat('a',64),repeat('1',64));
  if n<>1 then raise exception 'alpha_positive_read'; end if;
  select count(*) into n from veroxa_truth.resolve_ledger('tenant.beta','object.truth',
    encode(sha256(convert_to('tenant.beta/data/object.truth','UTF8')),'hex'),11,5,repeat('a',64),repeat('1',64));
  if n<>0 then raise exception 'alpha_cross_read'; end if;
  select * into r from veroxa_truth.confirm_owner('tenant.alpha','object.truth',h,7,3,2,
    'evidence.menu',repeat('a',64),'hours','09:00 to 17:00',repeat('a',64),repeat('1',64),
    extract(epoch from now()-interval '1 minute')::bigint,extract(epoch from now()+interval '1 minute')::bigint);
  if r.new_revision<>3 or r.expected_revision<>2 or r.source_digest<>repeat('a',64) then
    raise exception 'alpha_positive_cas'; end if;
  select count(*) into n from veroxa_truth.confirm_owner('tenant.alpha','object.truth',h,7,3,2,
    'evidence.menu',repeat('a',64),'hours','09:00 to 17:00',repeat('a',64),repeat('1',64),
    extract(epoch from now()-interval '1 minute')::bigint,extract(epoch from now()+interval '1 minute')::bigint);
  if n<>0 then raise exception 'replay_allowed'; end if;
  select count(*) into n from veroxa_truth.confirm_owner('tenant.alpha','object.truth',h,7,3,3,
    'evidence.menu',repeat('f',64),'hours','09:00 to 17:00',repeat('a',64),repeat('1',64),
    extract(epoch from now()-interval '1 minute')::bigint,extract(epoch from now()+interval '1 minute')::bigint);
  if n<>0 then raise exception 'source_digest_mismatch_allowed'; end if;
  select count(*) into n from veroxa_truth.confirm_owner('tenant.beta','object.truth',
    encode(sha256(convert_to('tenant.beta/data/object.truth','UTF8')),'hex'),11,5,2,
    'evidence.menu',repeat('b',64),'hours','09:00 to 17:00',repeat('a',64),repeat('1',64),
    extract(epoch from now()-interval '1 minute')::bigint,extract(epoch from now()+interval '1 minute')::bigint);
  if n<>0 then raise exception 'alpha_cross_append'; end if;
  begin
    insert into veroxa_truth.evidence_events(tenant_id,object_id,object_ref_sha256,revision,evidence_id,kind,record)
      values ('tenant.alpha','object.truth',h,4,'evidence.forged','source','{}');
    raise exception 'direct_dml_allowed';
  exception when insufficient_privilege then null; end;
end $alpha$;
reset role;
-- Identity evidence rotation at the same context version revokes old read scope.
update veroxa_tenant.memberships set identity_evidence_digest=repeat('9',64)
  where tenant_id='tenant.alpha';
set local role authenticated;
do $rotated_digest$
declare n integer;
begin
  perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
  select count(*) into n from veroxa_truth.resolve_ledger('tenant.alpha','object.truth',
    encode(sha256(convert_to('tenant.alpha/data/object.truth','UTF8')),'hex'),7,3,
    repeat('a',64),repeat('1',64));
  if n<>0 then raise exception 'rotated_digest_read_allowed'; end if;
end $rotated_digest$;
reset role;
set local role authenticated;
do $beta$
declare h text; n integer;
begin
  perform set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
  h:=encode(sha256(convert_to('tenant.beta/data/object.truth','UTF8')),'hex');
  select count(*) into n from veroxa_truth.resolve_ledger('tenant.beta','object.truth',h,11,5,repeat('b',64),repeat('2',64));
  if n<>1 then raise exception 'beta_positive_read'; end if;
  select count(*) into n from veroxa_truth.resolve_ledger('tenant.alpha','object.truth',
    encode(sha256(convert_to('tenant.alpha/data/object.truth','UTF8')),'hex'),7,3,repeat('b',64),repeat('2',64));
  if n<>0 then raise exception 'beta_cross_read'; end if;
  select count(*) into n from veroxa_truth.confirm_owner('tenant.alpha','object.truth',
    encode(sha256(convert_to('tenant.alpha/data/object.truth','UTF8')),'hex'),7,3,3,
    'evidence.menu',repeat('a',64),'hours','09:00 to 17:00',repeat('b',64),repeat('2',64),
    extract(epoch from now()-interval '1 minute')::bigint,extract(epoch from now()+interval '1 minute')::bigint);
  if n<>0 then raise exception 'beta_cross_append'; end if;
end $beta$;
reset role;

do $history$
declare n integer;
begin
  select count(*) into n from veroxa_truth.evidence_events
    where tenant_id='tenant.alpha' and object_id='object.truth';
  if n<>2 or not exists(select 1 from veroxa_truth.evidence_events
    where tenant_id='tenant.alpha' and revision=2 and kind='source')
    or not exists(select 1 from veroxa_truth.evidence_events
    where tenant_id='tenant.alpha' and revision=3 and kind='owner_confirmation')
    or (select revision from veroxa_truth.ledger_head where tenant_id='tenant.alpha')<>3 then
      raise exception 'history_or_revision_lost';
  end if;
end $history$;
rollback;
