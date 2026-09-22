\set ON_ERROR_STOP on
SET ROLE veroxa_terminal_guardian;
DO $$
BEGIN
  IF build_execution.sha256_json('{"repair":"CTRL008"}'::jsonb)
      IS DISTINCT FROM '0e1a5006573f485924792c81fc5ac476db8e75e1cc0c19951dfe9fc483bf315f'
    OR build_execution.exact_keys('{"alpha":1,"beta":2}'::jsonb,ARRAY['alpha','beta']) IS DISTINCT FROM true
    OR build_execution.execution_journal_complete('EXEC-ATTEMPT-CTRL008-NOT-PRESENT') IS DISTINCT FROM false
    OR has_any_column_privilege(current_user,'build_action.revocations','SELECT')
    OR has_any_column_privilege(current_user,'build_execution.guard_policies','SELECT') THEN
    RAISE EXCEPTION 'terminal guardian exact predecessor helpers execute without raw predecessor access';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE name text; owner_name text; rls boolean; projection_row record; wave_program text; adapter_acl_detail text;
BEGIN
  FOREACH name IN ARRAY ARRAY['terminal_requests','terminal_revocations','terminal_records','terminal_events',
    'terminal_shutdown_outbox','terminal_shutdown_receipts','terminal_authorities'] LOOP
    SELECT pg_get_userbyid(c.relowner),c.relrowsecurity INTO owner_name,rls
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='build_execution' AND c.relname=name AND c.relkind='r';
    IF owner_name IS DISTINCT FROM 'veroxa_terminal_guardian' OR rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'CTRL008 table ownership/RLS mismatch: %',name;
    END IF;
    IF has_table_privilege('public',format('build_execution.%I',name),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') THEN
      RAISE EXCEPTION 'PUBLIC table privilege on %',name;
    END IF;
  END LOOP;
  IF to_regprocedure('build_execution.ctrl008_terminal_program(text,text)') IS NULL
    OR to_regprocedure('build_execution.ctrl008_lock_transition(text,text,text,text)') IS NULL
    OR to_regprocedure('build_execution.admit_terminal_authority(jsonb)') IS NULL
    OR to_regprocedure('build_execution.admit_terminal_request(jsonb)') IS NULL
    OR to_regprocedure('build_execution.ctrl008_accepted_pass_evidence()') IS NULL
    OR to_regprocedure('build_execution.apply_terminal_control(text,jsonb)') IS NULL
    OR to_regprocedure('build_execution.record_terminal_shutdown_receipt(jsonb)') IS NULL
    OR to_regprocedure('build_execution.ctrl008_deny_after_terminal()') IS NULL
    OR to_regprocedure('build_action.ctrl008_action_authority_revoked(text)') IS NULL
    OR to_regprocedure('build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)') IS NULL
    OR to_regprocedure('build_execution.ctrl008_guard_policy_terminal_denied(text)') IS NULL THEN
    RAISE EXCEPTION 'CTRL008 function missing';
  END IF;
  IF has_function_privilege('public','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')
    OR has_function_privilege('public','build_execution.ctrl008_accepted_pass_evidence()','EXECUTE')
    OR has_function_privilege('public','build_execution.ctrl008_lock_transition(text,text,text,text)','EXECUTE')
    OR has_function_privilege('public','build_execution.admit_terminal_authority(jsonb)','EXECUTE')
    OR has_function_privilege('public','build_execution.admit_terminal_request(jsonb)','EXECUTE')
    OR has_function_privilege('public','build_execution.apply_terminal_control(text,jsonb)','EXECUTE')
    OR has_function_privilege('public','build_execution.record_terminal_shutdown_receipt(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'PUBLIC function privilege remains';
  END IF;
  -- Exact adapter ACL: PostgreSQL gives the owner inherent grant options, but
  -- does not mark that implicit power in ACL metadata.  The owner and the two
  -- delegates therefore have ordinary direct EXECUTE rows without grant option.
  IF (SELECT p.proowner FROM pg_proc p
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)
      IS DISTINCT FROM 'veroxa_terminal_guardian'::regrole
    OR (SELECT count(*) FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure)<>3
    OR EXISTS(SELECT FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure
        AND (acl.grantor<>p.proowner OR acl.privilege_type<>'EXECUTE' OR NOT (
          (acl.grantee='veroxa_terminal_guardian'::regrole AND NOT acl.is_grantable)
          OR (acl.grantee='veroxa_coordinator_guardian'::regrole AND NOT acl.is_grantable)
          OR (acl.grantee='veroxa_execution_guardian'::regrole AND NOT acl.is_grantable)))) THEN
    SELECT left(coalesce(string_agg(format('grantor=%s,grantee=%s,privilege=%s,is_grantable=%s',
        CASE WHEN acl.grantor=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantor) END,
        CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,
        acl.privilege_type,acl.is_grantable),';' ORDER BY acl.grantor,acl.grantee,acl.privilege_type,acl.is_grantable),'<none>'),2048)
      INTO adapter_acl_detail
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure;
    RAISE EXCEPTION 'CTRL008 terminal program adapter ACL is not the exact three-role effective set'
      USING DETAIL=format('owner=%s;acl_rows=%s',coalesce((SELECT pg_get_userbyid(p.proowner) FROM pg_proc p
        WHERE p.oid='build_execution.ctrl008_terminal_program(text,text)'::regprocedure),'<missing>'),adapter_acl_detail);
  END IF;
  -- Role membership is a privilege path even when the target role is
  -- NOINHERIT: a member can still SET ROLE.  Limit this assertion to roles
  -- authorized for the adapter so unrelated owner/system memberships remain
  -- outside CTRL008's bounded catalog proof.
  IF EXISTS(SELECT FROM pg_catalog.pg_auth_members membership
      JOIN pg_catalog.pg_roles granted ON granted.oid=membership.roleid
      JOIN pg_catalog.pg_roles member ON member.oid=membership.member
      WHERE granted.rolname IN ('veroxa_coordinator_guardian','veroxa_terminal_guardian','veroxa_execution_guardian')) THEN
    RAISE EXCEPTION 'CTRL008 adapter-authorized guardian has a role-membership SET ROLE bridge';
  END IF;
  IF NOT has_function_privilege('veroxa_action_issuer','build_execution.admit_terminal_authority(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_issuer','build_execution.admit_terminal_request(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_issuer','build_execution.apply_terminal_control(text,jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_action_attestor','build_execution.record_terminal_shutdown_receipt(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'CTRL008 role boundary missing';
  END IF;
  IF NOT has_schema_privilege('veroxa_action_issuer','build_execution','USAGE')
    OR NOT has_schema_privilege('veroxa_action_attestor','build_execution','USAGE')
    OR has_any_column_privilege('veroxa_action_issuer','build_control.coordinator_leases','SELECT')
    OR has_any_column_privilege('veroxa_action_issuer','build_action.grants','SELECT')
    OR has_any_column_privilege('veroxa_action_issuer','build_action.revocations','SELECT')
    OR has_any_column_privilege('veroxa_action_issuer','build_execution.terminal_authorities','SELECT')
    OR has_any_column_privilege('veroxa_action_issuer','build_execution.terminal_requests','SELECT')
    OR has_any_column_privilege('veroxa_action_attestor','build_execution.terminal_shutdown_outbox','SELECT')
    OR has_any_column_privilege('veroxa_action_attestor','build_execution.terminal_shutdown_receipts','SELECT') THEN
    RAISE EXCEPTION 'CTRL008 API callers require schema usage without raw predecessor access';
  END IF;
  -- The terminal guardian retains the task-identity columns needed by its
  -- canonical program adapter, but has no raw access at all to the two
  -- RLS-protected predecessor relations.  Revocation and guard-policy facts
  -- cross only fixed-search-path owner-backed Boolean functions.
  IF NOT has_column_privilege('veroxa_terminal_guardian','build_control.task_identities','task_id','SELECT')
    OR NOT has_column_privilege('veroxa_terminal_guardian','build_control.task_identities','gate_id','SELECT')
    OR NOT has_function_privilege('veroxa_terminal_guardian','build_execution.sha256_json(jsonb)','EXECUTE')
    OR NOT has_function_privilege('veroxa_terminal_guardian','build_execution.exact_keys(jsonb,text[])','EXECUTE')
    OR NOT has_function_privilege('veroxa_terminal_guardian','build_execution.execution_journal_complete(text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_terminal_guardian','build_action.ctrl008_action_authority_revoked(text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_terminal_guardian','build_execution.ctrl008_guard_policy_terminal_denied(text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_coordinator_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_terminal_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_execution.ctrl008_terminal_program(text,text)','EXECUTE')
    OR NOT has_table_privilege('veroxa_terminal_guardian','build_control.ctrl008_wave_source','SELECT')
    OR NOT has_table_privilege('veroxa_execution_guardian','build_control.ctrl008_wave_source','SELECT')
    OR NOT has_function_privilege('veroxa_execution_guardian','build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)','EXECUTE') THEN
    RAISE EXCEPTION 'CTRL008 wave projection or owner-backed predicate privilege chain is missing';
  END IF;
  SELECT s.program_id INTO wave_program FROM build_control.ctrl008_wave_source s
    WHERE s.task_id='CTRL-008' LIMIT 1;
  IF wave_program IS DISTINCT FROM 'VEROXA-2.2' THEN
    RAISE EXCEPTION 'terminal guardian cannot execute the wave projection program adapter';
  END IF;
  IF has_table_privilege('veroxa_terminal_guardian','build_control.task_identities','SELECT')
    OR has_table_privilege('veroxa_terminal_guardian','build_action.revocations','SELECT')
    OR has_table_privilege('veroxa_terminal_guardian','build_execution.guard_policies','SELECT')
    OR has_function_privilege('veroxa_terminal_guardian','build_execution.entry_sha(text,integer,text,text,text,text,text,timestamp with time zone)','EXECUTE')
    OR has_function_privilege('veroxa_terminal_guardian','build_execution.stage_payload_valid(build_execution.execution_attempts,build_execution.journal_stage,jsonb)','EXECUTE')
    OR has_function_privilege('veroxa_terminal_guardian','build_execution.execution_journal_binding_sha256(text)','EXECUTE')
    OR has_function_privilege('veroxa_action_issuer','build_execution.execution_journal_complete(text)','EXECUTE')
    OR has_function_privilege('veroxa_action_attestor','build_execution.execution_journal_complete(text)','EXECUTE')
    OR has_column_privilege('veroxa_terminal_guardian','build_control.task_identities','wave_id','SELECT')
    OR has_any_column_privilege('veroxa_terminal_guardian','build_action.revocations','SELECT')
    OR has_any_column_privilege('veroxa_terminal_guardian','build_execution.guard_policies','SELECT')
    OR has_table_privilege('veroxa_terminal_guardian','build_control.task_identities','INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_table_privilege('veroxa_terminal_guardian','build_action.revocations','INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_table_privilege('veroxa_terminal_guardian','build_execution.guard_policies','INSERT,UPDATE,DELETE,TRUNCATE') THEN
    RAISE EXCEPTION 'terminal guardian predecessor privilege is broader than admitted';
  END IF;
  IF EXISTS(SELECT FROM pg_proc p WHERE p.oid IN (
      'build_execution.execution_journal_complete(text)'::regprocedure,
      'build_execution.entry_sha(text,integer,text,text,text,text,text,timestamp with time zone)'::regprocedure,
      'build_execution.stage_payload_valid(build_execution.execution_attempts,build_execution.journal_stage,jsonb)'::regprocedure)
    AND (pg_get_userbyid(p.proowner)<>'veroxa_execution_guardian'
      OR p.prosecdef IS DISTINCT FROM true
      OR NOT EXISTS(SELECT FROM unnest(p.proconfig) config
        WHERE config LIKE 'search_path=pg_catalog, build_execution%'))) THEN
    RAISE EXCEPTION 'execution journal helper ownership or security boundary mismatch';
  END IF;
  IF has_function_privilege('public','build_action.ctrl008_action_authority_revoked(text)','EXECUTE')
    OR has_function_privilege('public','build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)','EXECUTE')
    OR has_function_privilege('public','build_execution.ctrl008_guard_policy_terminal_denied(text)','EXECUTE')
    OR (SELECT pg_get_userbyid(proowner) FROM pg_proc
        WHERE oid='build_action.ctrl008_action_authority_revoked(text)'::regprocedure)<>'veroxa_action_guardian'
    OR (SELECT pg_get_userbyid(proowner) FROM pg_proc
        WHERE oid='build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)'::regprocedure)<>'veroxa_terminal_guardian'
    OR (SELECT pg_get_userbyid(proowner) FROM pg_proc
        WHERE oid='build_execution.ctrl008_guard_policy_terminal_denied(text)'::regprocedure)<>'veroxa_execution_guardian'
    OR EXISTS(SELECT FROM pg_proc WHERE oid IN (
        'build_action.ctrl008_action_authority_revoked(text)'::regprocedure,
        'build_execution.ctrl008_wave_terminal_revoked(text,text,text,bigint)'::regprocedure,
        'build_execution.ctrl008_guard_policy_terminal_denied(text)'::regprocedure)
      AND (prosecdef IS DISTINCT FROM true OR proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog','row_security=off'])) THEN
    RAISE EXCEPTION 'owner-backed predecessor Boolean projection boundary mismatch';
  END IF;
  IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE t.tgname='ctrl008_terminal_fence' AND NOT t.tgisinternal
        AND (n.nspname,c.relname) IN (('build_control','coordinator_leases'),('build_action','decisions'),
          ('build_execution','execution_attempts'),('build_execution','recovery_cases'),
          ('build_execution','guard_incidents')))<>5 THEN
    RAISE EXCEPTION 'exact terminal admission fences missing';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='build_execution'
      AND table_name='terminal_projection')<>23 THEN
    RAISE EXCEPTION 'terminal projection must expose exact 23-column shape';
  END IF;
  SELECT p.terminal_record_id,p.terminal_state,p.program_id,p.gate_id,p.wave_id,p.control_epoch,
    p.terminal_mode,p.requester_principal_id,p.accepted_pass_evidence_sha256,p.live_lease_count,
    p.unresolved_action_count,p.incomplete_execution_count,p.unconsumed_successor_count,
    p.open_recovery_count,p.retry_incident_count,p.unknown_resource_count,
    p.final_evidence_manifest_sha256,p.current_state_invalidation_sha256,
    p.lock_release_disposition_sha256,p.retry_condition_sha256,p.outbox_id,p.receipt_sha256,
    p.created_at
    INTO projection_row FROM build_execution.terminal_projection p LIMIT 0;
END $$;
SET ROLE veroxa_execution_guardian;
DO $$
DECLARE wave_program text;
BEGIN
  SELECT s.program_id INTO wave_program FROM build_control.ctrl008_wave_source s
    WHERE s.task_id='CTRL-008' LIMIT 1;
  IF wave_program IS DISTINCT FROM 'VEROXA-2.2' THEN
    RAISE EXCEPTION 'execution guardian cannot execute the wave projection program adapter';
  END IF;
END $$;
RESET ROLE;
SELECT 'ctrl008-catalog-readback-ok';
