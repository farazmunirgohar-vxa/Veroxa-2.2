\set ON_ERROR_STOP on
SET TIME ZONE 'UTC';
-- Content fingerprint excludes sequence allocation gaps and database-specific OIDs.
-- Principal role OIDs remain stable because restore uses the same disposable cluster.
DO $$ BEGIN IF to_regnamespace('build_action') IS NULL THEN RAISE EXCEPTION 'missing action schema'; END IF; END $$;
CREATE FUNCTION pg_temp.ctrl004_fingerprint() RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; rows jsonb; payload jsonb:='{}'; BEGIN
 FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace='build_action'::regnamespace AND c.relkind='r' ORDER BY c.relname LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM build_action.%I t',r.relname) INTO rows;
  payload:=payload||jsonb_build_object('data:'||r.relname,rows);
 END LOOP;
 SELECT payload||jsonb_build_object('relations',jsonb_agg(jsonb_build_array(c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relowner::regrole::text,c.relacl) ORDER BY c.relname)) INTO payload FROM pg_class c WHERE c.relnamespace='build_action'::regnamespace;
 SELECT payload||jsonb_build_object('columns',jsonb_agg(jsonb_build_array(a.attrelid::regclass::text,a.attname,a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attrelid::regclass::text,a.attnum)) INTO payload FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid IN(SELECT oid FROM pg_class WHERE relnamespace='build_action'::regnamespace AND relkind='r') AND a.attnum>0 AND NOT a.attisdropped;
 SELECT payload||jsonb_build_object('default_acls',coalesce(jsonb_agg(jsonb_build_array(defaclrole::regrole::text,defaclobjtype,defaclacl) ORDER BY defaclobjtype),'[]')) INTO payload FROM pg_default_acl WHERE defaclnamespace='build_action'::regnamespace;
 SELECT payload||jsonb_build_object('functions',jsonb_agg(jsonb_build_array(p.oid::regprocedure::text,pg_get_functiondef(p.oid),p.proowner::regrole::text,p.proacl,p.proconfig) ORDER BY p.oid::regprocedure::text)) INTO payload FROM pg_proc p WHERE p.pronamespace='build_action'::regnamespace;
 SELECT payload||jsonb_build_object('constraints',jsonb_agg(jsonb_build_array(c.conname,c.conrelid::regclass::text,pg_get_constraintdef(c.oid)) ORDER BY c.conname,c.conrelid::regclass::text)) INTO payload FROM pg_constraint c WHERE c.connamespace='build_action'::regnamespace;
 SELECT payload||jsonb_build_object('policies',coalesce(jsonb_agg(jsonb_build_array(polname,polrelid::regclass::text,polcmd,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid)) ORDER BY polname),'[]')) INTO payload FROM pg_policy WHERE polrelid IN(SELECT oid FROM pg_class WHERE relnamespace='build_action'::regnamespace);
 SELECT payload||jsonb_build_object('triggers',jsonb_agg(pg_get_triggerdef(oid) ORDER BY tgrelid::regclass::text,tgname)) INTO payload FROM pg_trigger WHERE tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='build_action'::regnamespace) AND NOT tgisinternal;
 RETURN encode(sha256(convert_to(payload::text,'UTF8')),'hex');
END $$;
SELECT 'ctrl004-fingerprint:'||pg_temp.ctrl004_fingerprint();
