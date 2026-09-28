\set ON_ERROR_STOP on
begin;

-- This proof is intended only for a later independently authorized disposable
-- PostgreSQL/Supabase runtime. The source writer never executes it.
create temporary table g2_002_results (label text primary key, passed boolean not null, detail text not null default '') on commit drop;
grant select, insert, update on table pg_temp.g2_002_results to authenticated, veroxa_product_runtime;

insert into veroxa_tenant.memberships
  (principal_id,principal_ref_sha256,identity_evidence_digest,tenant_id,membership_id,role,status,membership_version,context_version,expires_at)
values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',repeat('a',64),repeat('1',64),'tenant.alpha','membership.alpha','restaurant_owner','active',1,7,now()+interval '1 hour'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',repeat('b',64),repeat('2',64),'tenant.beta','membership.beta','restaurant_owner','active',1,11,now()+interval '1 hour');
insert into veroxa_tenant.object_acl(tenant_id,family,object_id,status,ownership_version,context_version,expires_at)
select tenant_id,family,'object.main','active',3,context_version,now()+interval '1 hour'
from (values ('tenant.alpha',7),('tenant.beta',11)) tenants(tenant_id,context_version)
cross join unnest(array['data','storage','prompts','reports','work']) family;
insert into veroxa_tenant.service_bindings
  (principal_id,principal_ref_sha256,identity_evidence_digest,tenant_id,service_class,status,context_version,expires_at)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc',repeat('c',64),repeat('3',64),'tenant.alpha','identity_reader','active',7,now()+interval '1 hour');
insert into veroxa_tenant.objects(tenant_id,family,object_id,context_version,ownership_version,payload)
select tenant_id,family,'object.main',context_version,3,jsonb_build_object('tenant_id',tenant_id,'family',family)
from (values ('tenant.alpha',7),('tenant.beta',11)) tenants(tenant_id,context_version)
cross join unnest(array['data','storage','prompts','reports','work']) family;

-- Exactly two separately granted role-specific entry points. Private delegates
-- are owner-only. Catalog assertions bind owner, security, search path, RLS,
-- ACLs, policy roles, and the absence of caller-role inference.
do $catalog$
declare entry_count integer; definition text;
begin
  select count(*) into entry_count from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname='veroxa_tenant' and p.proname in ('can_access_human','can_access_product_service');
  if entry_count<>2 then raise exception 'g2_002_entry_count'; end if;
  if not has_function_privilege('authenticated','veroxa_tenant.can_access_human(text,text,text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('veroxa_product_runtime','veroxa_tenant.can_access_human(text,text,text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('anon','veroxa_tenant.can_access_human(text,text,text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('authenticated','veroxa_tenant.can_access_product_service(text,text,bigint,bigint)','EXECUTE')
     or not has_function_privilege('veroxa_product_runtime','veroxa_tenant.can_access_product_service(text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('anon','veroxa_tenant.can_access_product_service(text,text,bigint,bigint)','EXECUTE') then raise exception 'g2_002_entry_acl'; end if;
  if has_function_privilege('authenticated','veroxa_tenant.human_access_private(text,text,text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('veroxa_product_runtime','veroxa_tenant.human_access_private(text,text,text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('authenticated','veroxa_tenant.service_access_private(text,text,bigint,bigint)','EXECUTE')
     or has_function_privilege('veroxa_product_runtime','veroxa_tenant.service_access_private(text,text,bigint,bigint)','EXECUTE') then raise exception 'g2_002_private_acl'; end if;
  if exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname='veroxa_tenant' and p.proname in ('human_access_private','service_access_private','can_access_human','can_access_product_service')
      and (p.proowner<>(select oid from pg_catalog.pg_roles where rolname='postgres') or not p.prosecdef
        or not ('search_path=pg_catalog, veroxa_tenant'=any(p.proconfig)) or not ('row_security=off'=any(p.proconfig)))) then
    raise exception 'g2_002_function_catalog';
  end if;
  for definition in select pg_catalog.pg_get_functiondef(p.oid) from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='veroxa_tenant'
    and p.proname in ('human_access_private','service_access_private','can_access_human','can_access_product_service') loop
    if definition~*'\m(current_user|current_role|session_user)\M' or definition~*'current_setting\s*\(\s*''role'
       or definition~*'jwt[^\n]*role' then raise exception 'g2_002_dynamic_role_signal'; end if;
  end loop;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='veroxa_tenant' and tablename='objects'
       and policyname='g2_002_objects_select_human' and roles=array['authenticated'::name])
     or not exists(select 1 from pg_catalog.pg_policies where schemaname='veroxa_tenant' and tablename='objects'
       and policyname='g2_002_objects_select_service' and roles=array['veroxa_product_runtime'::name]) then raise exception 'g2_002_policy_roles'; end if;
end
$catalog$;

set local role authenticated;
do $human_acl_claim$ begin perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true); end $human_acl_claim$;
do $human_acl$ begin
  begin perform veroxa_tenant.can_access_product_service('tenant.alpha','object.main',7,3); raise exception 'g2_002_human_called_service'; exception when insufficient_privilege then null; end;
  begin perform veroxa_tenant.human_access_private('tenant.alpha','data','read','object.main',7,3); raise exception 'g2_002_human_called_private'; exception when insufficient_privilege then null; end;
end $human_acl$;
reset role;
set local role veroxa_product_runtime;
do $service_acl_claim$ begin perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true); end $service_acl_claim$;
do $service_acl$ begin
  begin perform veroxa_tenant.can_access_human('tenant.alpha','data','read','object.main',7,3); raise exception 'g2_002_service_called_human'; exception when insufficient_privilege then null; end;
  begin perform veroxa_tenant.service_access_private('tenant.alpha','object.main',7,3); raise exception 'g2_002_service_called_private'; exception when insufficient_privilege then null; end;
end $service_acl$;
reset role;

-- Exact 20 A->B/B->A family x read/write human-entry denials.
do $matrix$
declare source_tenant text; target_tenant text; principal uuid; family text; action text; allowed boolean;
begin
  foreach source_tenant in array array['tenant.alpha','tenant.beta'] loop
    target_tenant:=case source_tenant when 'tenant.alpha' then 'tenant.beta' else 'tenant.alpha' end;
    principal:=case source_tenant when 'tenant.alpha' then 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid else 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid end;
    perform set_config('request.jwt.claim.sub',principal::text,true);
    foreach family in array array['data','storage','prompts','reports','work'] loop
      foreach action in array array['read','write'] loop
        execute 'set local role authenticated';
        select veroxa_tenant.can_access_human(target_tenant,family,action,'object.main',null,null) into allowed;
        execute 'reset role';
        if allowed then raise exception 'cross_tenant_allowed:%:%:%',source_tenant,family,action; end if;
        insert into pg_temp.g2_002_results(label,passed) values(source_tenant||'->'||target_tenant||':'||family||':'||action,true);
      end loop;
    end loop;
  end loop;
end
$matrix$;

set local role authenticated;
do $human_claim$ begin perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true); end $human_claim$;
do $human$
declare spec text; before_count bigint;
begin
  foreach spec in array array['data:read','data:write','storage:read','storage:write','prompts:read','reports:read','work:read'] loop
    if not veroxa_tenant.can_access_human('tenant.alpha',split_part(spec,':',1),split_part(spec,':',2),'object.main',7,3) then raise exception 'expected_human_permission:%',spec; end if;
  end loop;
  foreach spec in array array['prompts:write','reports:write','work:write'] loop
    if veroxa_tenant.can_access_human('tenant.alpha',split_part(spec,':',1),split_part(spec,':',2),'object.main',7,3) then raise exception 'forbidden_human_permission:%',spec; end if;
  end loop;
  select count(*) into before_count from veroxa_tenant.objects;
  begin insert into veroxa_tenant.objects values('tenant.alpha','prompts','object.new',7,1,'{}'); raise exception 'forbidden_write_succeeded';
  exception when insufficient_privilege or check_violation or foreign_key_violation then null; end;
  if (select count(*) from veroxa_tenant.objects)<>before_count then raise exception 'denied_write_changed_state'; end if;
end
$human$;
reset role;

do $service_claim$ begin perform set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true); end $service_claim$;
set local role veroxa_product_runtime;
do $service$ begin
  if not veroxa_tenant.can_access_product_service('tenant.alpha','object.main',7,3) then raise exception 'service_data_read_denied'; end if;
  if (select count(*) from veroxa_tenant.objects where tenant_id='tenant.alpha' and family='data' and object_id='object.main')<>1 then raise exception 'service_policy_positive_denied'; end if;
  if exists(select 1 from veroxa_tenant.objects where family<>'data') then raise exception 'service_scope_widened'; end if;
end $service$;
reset role;

-- Actual storage.objects RLS DML under both sessions. Every denied mutation is
-- bracketed by a complete to_jsonb row-set comparison after RESET ROLE.
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('veroxa-media','tenant.alpha/object.main/original.jpg','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"tenant":"alpha"}'::jsonb),
 ('veroxa-media','tenant.beta/object.main/original.jpg','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','{"tenant":"beta"}'::jsonb);

do $storage_actual_rls$
declare source_tenant text; target_tenant text; principal uuid; other_principal uuid; bad text;
  visible_count bigint; affected bigint; blocked boolean; before_state jsonb; after_state jsonb;
begin
  foreach source_tenant in array array['tenant.alpha','tenant.beta'] loop
    target_tenant:=case source_tenant when 'tenant.alpha' then 'tenant.beta' else 'tenant.alpha' end;
    principal:=case source_tenant when 'tenant.alpha' then 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid else 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid end;
    other_principal:=case source_tenant when 'tenant.alpha' then 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid else 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid end;
    perform set_config('request.jwt.claim.sub',principal::text,true);

    execute 'set local role authenticated';
    select count(*) into visible_count from storage.objects where bucket_id='veroxa-media' and name=source_tenant||'/object.main/original.jpg';
    execute 'reset role';
    if visible_count<>1 then raise exception 'g2_002_storage_positive_select:%',source_tenant; end if;
    insert into pg_temp.g2_002_results(label,passed) values('g2_002_storage_positive_select:'||source_tenant,true);
    execute 'set local role authenticated';
    insert into storage.objects(bucket_id,name,owner_id,metadata) values('veroxa-media',source_tenant||'/object.main/new.jpg',principal,'{}');
    update storage.objects set name=source_tenant||'/object.main/renamed.jpg',metadata='{"updated":true}'::jsonb where bucket_id='veroxa-media' and name=source_tenant||'/object.main/new.jpg';
    get diagnostics affected=row_count;
    if affected<>1 then raise exception 'g2_002_storage_positive_update:%',source_tenant; end if;
    delete from storage.objects where bucket_id='veroxa-media' and name=source_tenant||'/object.main/renamed.jpg';
    get diagnostics affected=row_count; execute 'reset role';
    if affected<>1 then raise exception 'g2_002_storage_positive_delete:%',source_tenant; end if;

    execute 'set local role authenticated';
    select count(*) into visible_count from storage.objects where bucket_id='veroxa-media' and name=target_tenant||'/object.main/original.jpg';
    execute 'reset role';
    if visible_count<>0 then raise exception 'g2_002_storage_cross_select:%',source_tenant; end if;
    insert into pg_temp.g2_002_results(label,passed) values('g2_002_storage_'||split_part(source_tenant,'.',2)||'_to_'||split_part(target_tenant,'.',2)||'_select',true);

    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into before_state from storage.objects o where bucket_id='veroxa-media';
    blocked:=false; execute 'set local role authenticated';
    begin insert into storage.objects(bucket_id,name,owner_id,metadata) values('veroxa-media',target_tenant||'/object.main/cross.jpg',principal,'{}');
    exception when insufficient_privilege or check_violation then blocked:=true; end; execute 'reset role';
    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into after_state from storage.objects o where bucket_id='veroxa-media';
    if not blocked or after_state<>before_state then raise exception 'g2_002_storage_cross_insert_changed_state:%',source_tenant; end if;

    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into before_state from storage.objects o where bucket_id='veroxa-media';
    execute 'set local role authenticated';
    update storage.objects set metadata='{"forbidden":"old-row"}'::jsonb where bucket_id='veroxa-media' and name=target_tenant||'/object.main/original.jpg';
    get diagnostics affected=row_count; execute 'reset role';
    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into after_state from storage.objects o where bucket_id='veroxa-media';
    if affected<>0 or after_state<>before_state then raise exception 'g2_002_storage_cross_update_old_changed_state:%',source_tenant; end if;

    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into before_state from storage.objects o where bucket_id='veroxa-media';
    blocked:=false; execute 'set local role authenticated';
    begin update storage.objects set name=target_tenant||'/object.main/stolen.jpg' where bucket_id='veroxa-media' and name=source_tenant||'/object.main/original.jpg';
    exception when insufficient_privilege or check_violation then blocked:=true; end; execute 'reset role';
    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into after_state from storage.objects o where bucket_id='veroxa-media';
    if not blocked or after_state<>before_state then raise exception 'g2_002_storage_cross_update_new_changed_state:%',source_tenant; end if;

    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into before_state from storage.objects o where bucket_id='veroxa-media';
    execute 'set local role authenticated'; delete from storage.objects where bucket_id='veroxa-media' and name=target_tenant||'/object.main/original.jpg';
    get diagnostics affected=row_count; execute 'reset role';
    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into after_state from storage.objects o where bucket_id='veroxa-media';
    if affected<>0 or after_state<>before_state then raise exception 'g2_002_storage_cross_delete_changed_state:%',source_tenant; end if;

    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into before_state from storage.objects o where bucket_id='veroxa-media';
    blocked:=false; execute 'set local role authenticated';
    begin insert into storage.objects(bucket_id,name,owner_id,metadata) values('veroxa-media',source_tenant||'/object.main/owner-mismatch.jpg',other_principal,'{}');
    exception when insufficient_privilege or check_violation then blocked:=true; end; execute 'reset role';
    select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into after_state from storage.objects o where bucket_id='veroxa-media';
    if not blocked or after_state<>before_state then raise exception 'g2_002_storage_owner_mismatch_changed_state:%',source_tenant; end if;

    foreach bad in array array[source_tenant||'/object.main',source_tenant||'/object.main/',source_tenant||'//x.jpg',
      source_tenant||'/object.main/../x.jpg',source_tenant||'/object.main/%2e%2e/x.jpg',
      source_tenant||'/object.main/%2E%2E/x.jpg',source_tenant||'/object.main/.%2e/x.jpg',
      source_tenant||'/object.main/x%2f../secret.jpg',source_tenant||'/object.main/x%5C../secret.jpg',
      source_tenant||'/object.main/%252e%252e/secret.jpg',source_tenant||'/object.main\\x.jpg'] loop
      select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into before_state from storage.objects o;
      blocked:=false; execute 'set local role authenticated';
      begin insert into storage.objects(bucket_id,name,owner_id,metadata) values('veroxa-media',bad,principal,'{}');
      exception when insufficient_privilege or check_violation then blocked:=true; end; execute 'reset role';
      select coalesce(jsonb_agg(to_jsonb(o) order by o.id::text),'[]'::jsonb) into after_state from storage.objects o;
      if not blocked or after_state<>before_state then raise exception 'g2_002_storage_path_changed_state:%:%',source_tenant,bad; end if;
    end loop;
  end loop;
end
$storage_actual_rls$;

update veroxa_tenant.memberships set context_version=8 where principal_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
do $stale_claim$ begin perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true); end $stale_claim$;
do $stale$ begin
  if veroxa_tenant.can_access_human('tenant.alpha','data','read','object.main',7,3) then raise exception 'stale_context_allowed'; end if;
end $stale$;
reset role;

do $final$ begin
  if (select count(*) from pg_temp.g2_002_results where label like 'tenant.%->%' and passed)<>20 then raise exception 'cross_tenant_matrix_incomplete'; end if;
  if not exists(select 1 from pg_temp.g2_002_results where label='g2_002_storage_positive_select:tenant.alpha')
     or not exists(select 1 from pg_temp.g2_002_results where label='g2_002_storage_positive_select:tenant.beta')
     or not exists(select 1 from pg_temp.g2_002_results where label='g2_002_storage_alpha_to_beta_select')
     or not exists(select 1 from pg_temp.g2_002_results where label='g2_002_storage_beta_to_alpha_select') then raise exception 'storage_matrix_incomplete'; end if;
end $final$;

rollback;
