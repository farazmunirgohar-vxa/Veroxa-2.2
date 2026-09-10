\set ON_ERROR_STOP on
CREATE FUNCTION pg_temp.assert_true(p boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF p IS DISTINCT FROM true THEN RAISE EXCEPTION 'assertion failed: %',label; END IF; END $$;
CREATE FUNCTION pg_temp.snapshot() RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record; rows jsonb; all_rows jsonb:='{}'; BEGIN
 FOR r IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN('build_control','build_action') AND c.relkind='r' ORDER BY n.nspname,c.relname LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM %I.%I t',r.nspname,r.relname) INTO rows;
  all_rows:=all_rows||jsonb_build_object(r.nspname||'.'||r.relname,rows);
 END LOOP;
 RETURN encode(sha256(convert_to(all_rows::text,'UTF8')),'hex');
END $$;
CREATE FUNCTION pg_temp.expect_failure(statement text,pattern text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE before_hash text; msg text; code text; BEGIN
 before_hash:=pg_temp.snapshot();
 BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT,code=RETURNED_SQLSTATE;
  IF (code||':'||msg)!~pattern THEN RAISE EXCEPTION 'unexpected failure [%] %',code,msg; END IF;
  PERFORM pg_temp.assert_true(before_hash=pg_temp.snapshot(),'exception changed protected rows'); RETURN;
 END;
 RAISE EXCEPTION 'statement unexpectedly succeeded';
END $$;
CREATE FUNCTION pg_temp.assert_denied(p jsonb,label text,expected text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE before_hash text; result jsonb; BEGIN
 before_hash:=pg_temp.snapshot(); result:=build_action.decide(p);
 PERFORM pg_temp.assert_true(result->>'state' IN('denied','expired','revoked'),'denial expected: '||label);
 IF expected IS NOT NULL THEN PERFORM pg_temp.assert_true(result->>'error'=expected,'wrong error: '||label); END IF;
 PERFORM pg_temp.assert_true(before_hash=pg_temp.snapshot(),'denial mutated protected rows: '||label);
END $$;
CREATE FUNCTION pg_temp.base_grant(p_id text,p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
SELECT jsonb_build_object('authorization_id',p_id,'version',1,'issuer_id','PRINCIPAL-TEST-ISSUER','actor_id','PRINCIPAL-TEST-ACTOR','program_id',l.program_id,'gate_id','GATE-840','task_id',l.task_id,'task_version',l.task_version,'wave_id',l.wave_id,'control_epoch',l.control_epoch,'environment','disposable','system','disposable-build-test','scope','fixture:proof','allowed_actions',jsonb_build_array('synthetic.inspect','synthetic.prepare','synthetic.checkpoint'),'excluded_actions','[]'::jsonb,'budget_limit',p_limit,'valid_from',to_char(clock_timestamp()-interval '1 minute','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'expires_at',to_char(clock_timestamp()+interval '8 minutes','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'coordinator',jsonb_build_object('lease_id',l.lease_id,'attempt_id',l.attempt_id,'runtime_generation',l.runtime_generation,'leader_fence_token',l.leader_fence_token,'fence_token',l.fence_token,'authorization_id',l.authorization_record_id,'authorization_version',l.authorization_version,'action_class',l.action_class,'lock_set_sha256',l.lock_set_sha256,'source_commit',a.source_commit,'source_tree',a.source_tree),'rollback','cancel-reservation-no-external-effect')
FROM build_control.coordinator_leases l JOIN build_control.coordinator_authority_admissions a USING(admission_id) WHERE l.task_id='CTRL-840' AND l.leader_lease_id IS NULL ORDER BY l.runtime_generation DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.base_request(p_id text,p_request text,p_action text DEFAULT 'synthetic.inspect',p_consent text DEFAULT 'NONE') RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
SELECT jsonb_build_object('request_id',p_request,'authorization_id',g.authorization_id,'version',g.version,'issuer_id',g.issuer_id,'program_id',g.program_id,'gate_id',g.gate_id,'task_id',g.task_id,'task_version',g.task_version,'wave_id',g.wave_id,'control_epoch',g.control_epoch,'environment',g.environment,'system',g.system_name,'scope',g.scope,'action_name',p_action,'action_class',CASE p_action WHEN 'synthetic.inspect' THEN 'A' WHEN 'synthetic.prepare' THEN 'B' ELSE 'C' END,'parameters',jsonb_build_object('fixture_sha256',repeat('a',64)),'condition_version',1,'consent_id',p_consent,'coordinator',g.coordinator) FROM build_action.grants g WHERE authorization_id=p_id ORDER BY version DESC LIMIT 1 $$;
