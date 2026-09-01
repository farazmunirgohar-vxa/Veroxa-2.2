\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
WITH facts AS (
  SELECT 'object:' || n.nspname || ':' || c.relname || ':' || c.relkind AS fact
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema'
  UNION ALL
  SELECT 'role:' || rolname || ':' || rolcanlogin || ':' || rolsuper || ':' || rolinherit
  FROM pg_roles WHERE rolname LIKE 'veroxa_build_%'
  UNION ALL
  SELECT 'membership:' || granted.rolname || ':' || member.rolname
  FROM pg_auth_members AS membership
  JOIN pg_roles AS granted ON granted.oid = membership.roleid
  JOIN pg_roles AS member ON member.oid = membership.member
  WHERE granted.rolname LIKE 'veroxa_build_%' OR member.rolname LIKE 'veroxa_build_%'
)
SELECT 'catalog-fingerprint:' || md5(COALESCE(string_agg(fact, E'\n' ORDER BY fact), ''))
FROM facts;
