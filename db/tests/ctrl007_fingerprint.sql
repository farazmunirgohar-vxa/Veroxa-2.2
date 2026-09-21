\set ON_ERROR_STOP on
SELECT 'CTRL007_FINGERPRINT '||encode(sha256(convert_to(jsonb_build_object(
  'tables',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,
    'owner',pg_get_userbyid(c.relowner)) ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='build_execution' AND c.relname LIKE 'guard_%'),
  'functions',(SELECT jsonb_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_execution' AND (p.proname LIKE '%guard%' OR p.proname LIKE 'ctrl007%')),
  'migration',(SELECT checksum_sha256 FROM build_control.schema_migrations
    WHERE migration_id='007_build_control_liveness_progress_guard'))::text,'UTF8')),'hex');
