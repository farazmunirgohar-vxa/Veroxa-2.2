// Source inspection complements actual role-specific SQL; it is not database proof.
const readers=['veroxa_build_owner','veroxa_build_reader','veroxa_build_writer'];
const protectedNames=['coordinator_dependency_sha256','coordinator_append_event','coordinator_assert_admission','coordinator_find_event_replay','coordinator_assert_mutation_context'];
const requireTrue=(value,message)=>{if(!value)throw new Error('Runtime view privilege contract: '+message);};
export function runtimeViewSource(source){return source.match(/CREATE VIEW build_control\.coordinator_runtime_state\n[\s\S]*?;/)?.[0]??'';}
export function runtimeReadSource(source){return source.match(/CREATE FUNCTION build_control\.coordinator_runtime_live\(p_lease_id text\)\n([\s\S]*?)AS \$function\$\n([\s\S]*?)\n\$function\$;/);}
export function validateRuntimeViewSource(source){
 const view=runtimeViewSource(source),read=runtimeReadSource(source);requireTrue(view&&read,'missing view or narrow read capability');
 const dependencies=[...view.matchAll(/build_control\.([a-z_][a-z0-9_]*)\s*\(/g)].map(m=>m[1]);requireTrue(JSON.stringify(dependencies)===JSON.stringify(['coordinator_runtime_live']),'view directly invokes a protected or unexpected function');
 requireTrue(view.includes('WITH (security_barrier = true)')&&view.includes('clock_timestamp() >= head.expires_at AS expired'),'view safety and live clock projection');
 const header=read[1],body=read[2];
 for(const line of ['RETURNS boolean','LANGUAGE sql','VOLATILE','STRICT','SECURITY DEFINER','SET search_path = pg_catalog, build_control','SET row_security = off'])requireTrue(header.split('\n').includes(line),'missing fixed read capability setting '+line);
 requireTrue(!/SECURITY INVOKER|STABLE|IMMUTABLE/.test(header),'caller identity or stale clock');
 requireTrue(body.startsWith('SELECT\n')&&body.endsWith('WHERE lease.lease_id = p_lease_id;')&&!/\b(INSERT|UPDATE|DELETE|TRUNCATE|EXECUTE|CALL)\b/i.test(body),'read capability is not one bounded read-only query');
 const calls=[...body.matchAll(/build_control\.([a-z_][a-z0-9_]*)\s*\(/g)].map(m=>m[1]);requireTrue(JSON.stringify(calls)===JSON.stringify(['coordinator_dependency_sha256','coordinator_dependency_sha256']),'unexpected privileged dependency');
 requireTrue(source.includes('ALTER FUNCTION build_control.coordinator_runtime_live(text)\n  OWNER TO veroxa_coordinator_guardian;'),'wrong capability owner');
 const grants=new Map();for(const m of source.matchAll(/GRANT EXECUTE ON FUNCTION\s+([\s\S]*?)\s+TO\s+([^;]+);/g))for(const f of m[1].matchAll(/build_control\.([a-z_][a-z0-9_]*)\s*\(/g))for(const role of m[2].split(',').map(s=>s.trim())){const set=grants.get(f[1])??new Set();set.add(role);grants.set(f[1],set);}
 requireTrue(JSON.stringify([...(grants.get('coordinator_runtime_live')??[])].sort())===JSON.stringify(readers),'read capability execute set must equal the exact view reader set');
 for(const name of protectedNames)requireTrue(!grants.has(name),'protected helper execute grant widened: '+name);
 requireTrue(source.includes('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA build_control FROM PUBLIC;'),'default public denial removed');
 requireTrue(/REVOKE ALL ON FUNCTION[\s\S]*?build_control\.coordinator_runtime_live\(text\),[\s\S]*?FROM veroxa_build_owner, veroxa_build_identity_admin,\n  veroxa_build_reader, veroxa_build_writer;/.test(source),'explicit reset of read capability ACL missing');
 requireTrue((grants.get('task_pass_bundle_is_complete')??new Set()).has('veroxa_coordinator_guardian'),'guardian lacks nested protected dependency');
 return {view_functions:dependencies,capability_functions:calls,execute_roles:readers,protected_helpers:protectedNames};
}
