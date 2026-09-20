\set ON_ERROR_STOP on
DO $$
DECLARE n integer;
DECLARE body text;
BEGIN
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
  WHERE s.nspname='build_execution' AND c.relname IN
    ('principals','candidates','evidence_manifests','evidence_items','verifications','action_journal','pass_envelopes','pass_receipts');
  IF n<>8 THEN RAISE EXCEPTION 'CTRL005 table set incomplete'; END IF;
  IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace JOIN pg_roles r ON r.oid=c.relowner
    WHERE s.nspname='build_execution' AND c.relkind='r' AND r.rolname<>'veroxa_execution_guardian')
  THEN RAISE EXCEPTION 'CTRL005 ownership mismatch'; END IF;
  IF has_schema_privilege('public','build_execution','USAGE')
    OR has_function_privilege('public','build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)','EXECUTE')
    OR has_function_privilege('veroxa_executor','build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)','EXECUTE')
    OR NOT has_function_privilege('veroxa_verifier','build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)','EXECUTE')
  THEN RAISE EXCEPTION 'CTRL005 executor/verifier ACL separation failed'; END IF;
  IF position('close_task_pass_atomic' in pg_get_functiondef('build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)'::regprocedure))=0
    OR position('release_coordinator_lease' in pg_get_functiondef('build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)'::regprocedure))=0
  THEN RAISE EXCEPTION 'CTRL005 atomic inherited close/release binding missing'; END IF;
  body:=pg_get_functiondef('build_execution.commit_pass_atomic(text,text,text,text,text,integer,text,integer,text,bigint,text,integer,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text,bigint,bigint,bigint,text,integer,text,text,text,text)'::regprocedure);
  IF position('release_coordinator_lease' in body)>=position('verified_candidate' in body)
    OR position('verified_candidate' in body)>=position('close_task_pass_atomic' in body)
    OR position('later.decision_sequence>v.decision_sequence' in replace(body,' ',''))=0
    OR position('count(DISTINCT state)<>6' in body)=0
  THEN RAISE EXCEPTION 'CTRL005 release/verify/close or completeness order invalid'; END IF;
  IF position('pg_advisory_xact_lock(hashtextextended(''ctrl005:''||p_task_id,0))' in replace(body,' ',''))=0
    OR position('existing.request_payload<>request_payload' in body)=0
    OR position('existing.request_sha256<>request_sha' in body)=0
    OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='build_execution' AND table_name='pass_receipts' AND column_name='request_payload' AND data_type='jsonb')
    OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='build_execution' AND table_name='pass_receipts' AND column_name='request_sha256')
  THEN RAISE EXCEPTION 'CTRL005 task lock or exact replay binding missing'; END IF;
  IF has_table_privilege('veroxa_executor','build_execution.verifications','INSERT')
    OR has_table_privilege('veroxa_executor','build_execution.pass_receipts','INSERT')
    OR has_table_privilege('veroxa_verifier','build_execution.candidates','INSERT')
    OR has_table_privilege('veroxa_verifier','build_execution.action_journal','INSERT')
    OR has_table_privilege('veroxa_executor','build_control.task_versions','INSERT')
    OR has_table_privilege('veroxa_verifier','build_control.task_versions','INSERT')
    OR has_table_privilege('public','build_execution.evidence_items','SELECT')
  THEN RAISE EXCEPTION 'CTRL005 direct mutation privilege leak'; END IF;
  IF NOT has_table_privilege('veroxa_execution_guardian','build_control.task_versions','INSERT')
    OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='build_execution' AND table_name='verifications' AND column_name='decision_sequence')
    OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='build_execution' AND table_name='evidence_items' AND column_name='evidence_version')
    OR NOT EXISTS(SELECT FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace s ON s.oid=c.relnamespace
      WHERE s.nspname='build_execution' AND c.relname='verifications' AND t.tgname='verifications_immutable' AND NOT t.tgisinternal)
  THEN RAISE EXCEPTION 'CTRL005 guarded bridge/history/immutability catalog incomplete'; END IF;
END $$;
SELECT 'ctrl005-catalog-contract-ok';
