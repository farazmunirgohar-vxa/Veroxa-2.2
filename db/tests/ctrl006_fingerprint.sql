\set ON_ERROR_STOP on
WITH catalog AS(
  SELECT jsonb_build_object(
    'tables',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,'owner',pg_get_userbyid(c.relowner)) ORDER BY c.relname)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='build_execution' AND c.relkind='r'
        AND (c.relname LIKE 'recovery_%' OR c.relname='action_reconciliations')),
    'functions',(SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
      'definition_sha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')) ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE (n.nspname='build_execution' AND (p.proname LIKE '%recovery%' OR p.proname LIKE 'ctrl006_%'))
        OR (n.nspname='build_control' AND p.proname='ctrl006_recovery_snapshot')
        OR (n.nspname='build_action' AND p.proname='ctrl006_unsettled_request_binding')),
    'rows',jsonb_build_object(
      'cases',(SELECT count(*) FROM build_execution.recovery_cases),
      'events',(SELECT count(*) FROM build_execution.recovery_events),
      'reconciliations',(SELECT count(*) FROM build_execution.action_reconciliations),
      'handoffs',(SELECT count(*) FROM build_execution.recovery_handoff_links))
  ) payload
)
SELECT 'CTRL006_FINGERPRINT '||encode(sha256(convert_to(payload::text,'UTF8')),'hex')||' '||payload::text FROM catalog;
