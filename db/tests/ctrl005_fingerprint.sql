\set ON_ERROR_STOP on
WITH catalog AS (
  SELECT jsonb_build_object(
    'tables',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity) ORDER BY c.relname)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='build_execution' AND c.relkind='r'),
    'functions',(SELECT jsonb_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='build_execution'),
    'predecessor_adapters',(SELECT jsonb_agg(jsonb_build_object(
        'signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
        'definition_sha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'))
      ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE (n.nspname,p.proname) IN (
        ('build_action','ctrl005_binding_live'),('build_action','ctrl005_settlement_receipt'),
        ('build_control','ctrl005_coordinator_binding_live'),('build_control','ctrl005_successor_planned'),
        ('build_control','ctrl005_outbox_id'),('build_control','ctrl005_outbox_binding'),
        ('build_control','ctrl005_lock_closeout_scope'),('build_control','ctrl005_transition_verified_candidate'))),
    'rows',jsonb_build_object(
      'attempts',(SELECT count(*) FROM build_execution.execution_attempts),
      'journal',(SELECT count(*) FROM build_execution.execution_action_journal),
      'verifications',(SELECT count(*) FROM build_execution.execution_verifications),
      'closeouts',(SELECT count(*) FROM build_execution.execution_closeout_links),
      'receipts',(SELECT count(*) FROM build_execution.successor_outbox_receipts))
  ) payload
)
SELECT 'CTRL005_FINGERPRINT '||encode(sha256(convert_to(payload::text,'UTF8')),'hex')||' '||payload::text FROM catalog;
