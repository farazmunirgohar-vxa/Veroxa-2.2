-- Run inside the existing synthetic transaction, after the unchanged owner live assertion.
-- The caller of the view must be able to evaluate every directly exposed function.
RESET ROLE;
DO $view_acl$
DECLARE capability pg_catalog.pg_proc; reader_role text; dependency record;
BEGIN
  SELECT * INTO STRICT capability FROM pg_catalog.pg_proc
  WHERE oid='build_control.coordinator_runtime_live(text)'::regprocedure;
  IF capability.proowner <> 'veroxa_coordinator_guardian'::regrole
    OR NOT capability.prosecdef OR NOT capability.proisstrict
    OR capability.provolatile <> 'v' OR capability.proretset
    OR capability.prorettype <> 'boolean'::regtype OR capability.pronargs <> 1
    OR capability.proargtypes[0] <> 'text'::regtype
    OR capability.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, build_control','row_security=off']
  THEN RAISE EXCEPTION 'live read capability ownership, type, clock or fixed settings changed'; END IF;
  IF (SELECT array_agg(role.rolname::text ORDER BY role.rolname)
      FROM pg_catalog.aclexplode(capability.proacl) acl
      LEFT JOIN pg_catalog.pg_roles role ON role.oid=acl.grantee
      WHERE acl.privilege_type='EXECUTE') IS DISTINCT FROM ARRAY[
        'veroxa_build_owner','veroxa_build_reader','veroxa_build_writer','veroxa_coordinator_guardian']
    OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(capability.proacl) acl
      WHERE acl.grantee=0 OR acl.is_grantable OR acl.privilege_type<>'EXECUTE')
  THEN RAISE EXCEPTION 'live read capability ACL is not exactly its three readers and guardian'; END IF;
  FOREACH reader_role IN ARRAY ARRAY['veroxa_build_owner','veroxa_build_reader','veroxa_build_writer'] LOOP
    FOR dependency IN
      WITH RECURSIVE exposed_views(oid) AS (
        SELECT 'build_control.coordinator_runtime_state'::regclass::oid
        UNION
        SELECT d.refobjid FROM exposed_views v
        JOIN pg_catalog.pg_rewrite rw ON rw.ev_class=v.oid
        JOIN pg_catalog.pg_depend d ON d.classid='pg_catalog.pg_rewrite'::regclass AND d.objid=rw.oid
        JOIN pg_catalog.pg_class c ON d.refclassid='pg_catalog.pg_class'::regclass AND c.oid=d.refobjid AND c.relkind='v'
      )
      SELECT DISTINCT d.refobjid AS function_oid FROM exposed_views v
      JOIN pg_catalog.pg_rewrite rw ON rw.ev_class=v.oid
      JOIN pg_catalog.pg_depend d ON d.classid='pg_catalog.pg_rewrite'::regclass AND d.objid=rw.oid
      WHERE d.refclassid='pg_catalog.pg_proc'::regclass
    LOOP
      IF NOT has_function_privilege(reader_role,dependency.function_oid,'EXECUTE') THEN
        RAISE EXCEPTION 'reader % cannot execute exposed view dependency %',reader_role,dependency.function_oid::regprocedure;
      END IF;
    END LOOP;
  END LOOP;
  IF has_function_privilege('veroxa_build_identity_admin',capability.oid,'EXECUTE') THEN
    RAISE EXCEPTION 'identity administrator received a new read capability'; END IF;
END;
$view_acl$;
SELECT encode(sha256(convert_to(jsonb_build_object(
  'leases',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id) FROM build_control.coordinator_leases x),
  'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM build_control.coordinator_lease_events x),
  'locks',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id,lock_identity) FROM build_control.coordinator_lock_claims x)
)::text,'UTF8')),'hex') AS completion_view_before \gset

SET ROLE veroxa_build_owner;
SELECT pg_temp.assert_true(current_user='veroxa_build_owner'
  AND (SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=3,
  'veroxa_build_owner reads actual live leader and children');
SELECT pg_temp.assert_true(build_control.coordinator_runtime_live(:'leader_lease_id') IS TRUE
  AND build_control.coordinator_runtime_live('COORD-LEASE-'||repeat('0',64)) IS NOT TRUE
  AND build_control.coordinator_runtime_live(NULL::text) IS NOT TRUE,
  'veroxa_build_owner narrow read cannot invent an unknown or NULL live lease');
SELECT pg_temp.expect_failure($deny$SELECT build_control.coordinator_dependency_sha256('CTRL-810')$deny$,
  '42501:.*permission denied for function coordinator_dependency_sha256');
DO $protected_helpers$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_control' AND p.proname IN ('coordinator_dependency_sha256','coordinator_append_event',
      'coordinator_assert_admission','coordinator_find_event_replay','coordinator_assert_mutation_context')
      AND has_function_privilege(current_user,p.oid,'EXECUTE')) THEN
    RAISE EXCEPTION 'direct protected coordinator helper was exposed to %',current_user;
  END IF;
END;
$protected_helpers$;
RESET ROLE;

SET ROLE veroxa_build_reader;
SELECT pg_temp.assert_true(current_user='veroxa_build_reader'
  AND (SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=3,
  'veroxa_build_reader reads actual live leader and children');
SELECT pg_temp.assert_true(build_control.coordinator_runtime_live(:'leader_lease_id') IS TRUE
  AND build_control.coordinator_runtime_live('COORD-LEASE-'||repeat('0',64)) IS NOT TRUE
  AND build_control.coordinator_runtime_live(NULL::text) IS NOT TRUE,
  'veroxa_build_reader narrow read cannot invent an unknown or NULL live lease');
SELECT pg_temp.expect_failure($deny$SELECT build_control.coordinator_dependency_sha256('CTRL-810')$deny$,
  '42501:.*permission denied for function coordinator_dependency_sha256');
DO $protected_helpers$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_control' AND p.proname IN ('coordinator_dependency_sha256','coordinator_append_event',
      'coordinator_assert_admission','coordinator_find_event_replay','coordinator_assert_mutation_context')
      AND has_function_privilege(current_user,p.oid,'EXECUTE')) THEN
    RAISE EXCEPTION 'direct protected coordinator helper was exposed to %',current_user;
  END IF;
END;
$protected_helpers$;
DO $mutator_denial$
DECLARE routine record; arguments text;
BEGIN
  FOR routine IN SELECT p.* FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_control' AND p.proname IN ('acquire_coordinator_leader','acquire_coordinator_task_lease',
      'heartbeat_coordinator_lease','checkpoint_coordinator_lease','pause_coordinator','release_coordinator_lease',
      'resume_coordinator','admit_coordinator_wave_policy','admit_coordinator_authority','revoke_coordinator_authority')
  LOOP
    SELECT string_agg('NULL::'||pg_catalog.format_type(t.oid,NULL),',' ORDER BY ordinal) INTO arguments
    FROM unnest(routine.proargtypes::oid[]) WITH ORDINALITY t(oid,ordinal);
    PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',routine.proname,arguments),
      '42501:.*permission denied for function');
  END LOOP;
END;
$mutator_denial$;
RESET ROLE;

SET ROLE veroxa_build_writer;
SELECT pg_temp.assert_true(current_user='veroxa_build_writer'
  AND (SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=3,
  'veroxa_build_writer reads actual live leader and children');
SELECT pg_temp.assert_true(build_control.coordinator_runtime_live(:'leader_lease_id') IS TRUE
  AND build_control.coordinator_runtime_live('COORD-LEASE-'||repeat('0',64)) IS NOT TRUE
  AND build_control.coordinator_runtime_live(NULL::text) IS NOT TRUE,
  'veroxa_build_writer narrow read cannot invent an unknown or NULL live lease');
SELECT pg_temp.expect_failure($deny$SELECT build_control.coordinator_dependency_sha256('CTRL-810')$deny$,
  '42501:.*permission denied for function coordinator_dependency_sha256');
DO $protected_helpers$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_control' AND p.proname IN ('coordinator_dependency_sha256','coordinator_append_event',
      'coordinator_assert_admission','coordinator_find_event_replay','coordinator_assert_mutation_context')
      AND has_function_privilege(current_user,p.oid,'EXECUTE')) THEN
    RAISE EXCEPTION 'direct protected coordinator helper was exposed to %',current_user;
  END IF;
END;
$protected_helpers$;
DO $mutator_denial$
DECLARE routine record; arguments text;
BEGIN
  FOR routine IN SELECT p.* FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_control' AND p.proname IN ('acquire_coordinator_leader','acquire_coordinator_task_lease',
      'heartbeat_coordinator_lease','checkpoint_coordinator_lease','pause_coordinator','release_coordinator_lease',
      'resume_coordinator','admit_coordinator_wave_policy','admit_coordinator_authority','revoke_coordinator_authority')
  LOOP
    SELECT string_agg('NULL::'||pg_catalog.format_type(t.oid,NULL),',' ORDER BY ordinal) INTO arguments
    FROM unnest(routine.proargtypes::oid[]) WITH ORDINALITY t(oid,ordinal);
    PERFORM pg_temp.expect_failure(format('SELECT build_control.%I(%s)',routine.proname,arguments),
      '42501:.*permission denied for function');
  END LOOP;
END;
$mutator_denial$;
RESET ROLE;
SELECT pg_temp.assert_true(encode(sha256(convert_to(jsonb_build_object(
  'leases',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id) FROM build_control.coordinator_leases x),
  'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY event_id) FROM build_control.coordinator_lease_events x),
  'locks',(SELECT jsonb_agg(to_jsonb(x) ORDER BY lease_id,lock_identity) FROM build_control.coordinator_lock_claims x)
)::text,'UTF8')),'hex')=:'completion_view_before','read capability and denied calls leave no persisted coordinator changes');

SAVEPOINT completion_view_revocation;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority('TEST-AUTH-COORD-B',1,'CTRL-811',repeat('7',64));
SET ROLE veroxa_build_owner;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=2,'veroxa_build_owner sees CTRL-811 revocation immediately');
SET ROLE veroxa_build_reader;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=2,'veroxa_build_reader sees CTRL-811 revocation immediately');
SET ROLE veroxa_build_writer;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=2,'veroxa_build_writer sees CTRL-811 revocation immediately');
RESET ROLE;
ROLLBACK TO SAVEPOINT completion_view_revocation;

SAVEPOINT completion_view_revocation;
SET ROLE veroxa_build_identity_admin;
SELECT build_control.revoke_coordinator_authority('TEST-AUTH-COORD-A',1,'CTRL-810',repeat('7',64));
SET ROLE veroxa_build_owner;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=0,'veroxa_build_owner sees CTRL-810 revocation immediately');
SET ROLE veroxa_build_reader;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=0,'veroxa_build_reader sees CTRL-810 revocation immediately');
SET ROLE veroxa_build_writer;
SELECT pg_temp.assert_true((SELECT count(*) FROM build_control.coordinator_runtime_state WHERE program_id='PROGRAM-COORD-A' AND runtime_generation=1 AND live)=0,'veroxa_build_writer sees CTRL-810 revocation immediately');
RESET ROLE;
ROLLBACK TO SAVEPOINT completion_view_revocation;
SET ROLE veroxa_build_owner;
SELECT 'ctrl003-completion-view-roles-ok' AS result;
