\set ON_ERROR_STOP on
DO $test$
BEGIN
  IF to_regnamespace('build_control') IS NOT NULL THEN
    RAISE EXCEPTION 'failed bootstrap left build_control schema behind';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname LIKE 'veroxa_build_%') THEN
    RAISE EXCEPTION 'failed bootstrap left build-control roles behind';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
      AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole
           OR rolinherit OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'exposed-role test fixture is not hardened';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_auth_members AS membership
    JOIN pg_roles AS granted_role ON granted_role.oid = membership.roleid
    JOIN pg_roles AS member_role ON member_role.oid = membership.member
    WHERE granted_role.rolname IN ('anon', 'authenticated', 'service_role')
       OR member_role.rolname IN ('anon', 'authenticated', 'service_role')
  ) THEN
    RAISE EXCEPTION 'failed bootstrap left an exposed-role membership behind';
  END IF;
END;
$test$;
SELECT 'rollback-clean' AS failure_rollback_result;
