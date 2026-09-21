\set ON_ERROR_STOP on
SELECT 'CTRL008_FINGERPRINT '||encode(sha256(convert_to(jsonb_build_object(
  'tables',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,
    'owner',pg_get_userbyid(c.relowner),'acl',coalesce(c.relacl::text,'[]')) ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='build_execution' AND c.relname LIKE 'terminal_%'),
  'columns',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'ordinal',a.attnum,
    'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
    'default',coalesce(pg_get_expr(d.adbin,d.adrelid),'')) ORDER BY c.relname,a.attnum)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname='build_execution' AND c.relname LIKE 'terminal_%'),
  'constraints',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,
    'definition',pg_get_constraintdef(k.oid,true)) ORDER BY c.relname,k.conname)
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='build_execution' AND c.relname LIKE 'terminal_%'),
  'functions',(SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,
    'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,
    'acl',coalesce(p.proacl::text,'[]'),'definition',pg_get_functiondef(p.oid))
    ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='build_execution' AND (p.proname LIKE '%terminal%' OR p.proname LIKE 'ctrl008%')),
  'views',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,
    'owner',pg_get_userbyid(c.relowner),'definition',pg_get_viewdef(c.oid,true)) ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='build_execution' AND c.relkind='v' AND c.relname LIKE 'terminal_%'),
  'triggers',(SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'table',c.relname,
    'name',t.tgname,'definition',pg_get_triggerdef(t.oid,true)) ORDER BY n.nspname,c.relname,t.tgname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT t.tgisinternal AND (t.tgname LIKE 'ctrl008%' OR
      (n.nspname='build_execution' AND c.relname LIKE 'terminal_%'))),
  'migration',(SELECT checksum_sha256 FROM build_control.schema_migrations
    WHERE migration_id='008_build_control_terminal_control'))::text,'UTF8')),'hex');
