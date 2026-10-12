# Pure isolated AST fragment checks. Never import/run the launcher, driver or application.
import ast, hashlib, json, pathlib, types
ROOT=pathlib.Path(__file__).parent
source=(ROOT/'proposed-launch.py').read_text()
tree=ast.parse(source)
function=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='reject_node_startup_options')
spawn_nodes=[]
for n in ast.walk(tree):
    if isinstance(n,ast.Assign) and isinstance(n.value,ast.Call) and isinstance(n.value.func,ast.Attribute):
        if isinstance(n.value.func.value,ast.Name) and n.value.func.value.id=='subprocess' and n.value.func.attr=='Popen': spawn_nodes.append(n)
assert len(spawn_nodes)==1
spawn=spawn_nodes[0]
container=next(n for n in ast.walk(tree) if isinstance(n,ast.With) and spawn in n.body)
previous=container.body[container.body.index(spawn)-1]
assert isinstance(previous,ast.Expr) and isinstance(previous.value,ast.Call)
assert isinstance(previous.value.func,ast.Name) and previous.value.func.id=='reject_node_startup_options'
assert ast.dump(previous.value.args[0])==ast.dump(ast.parse('os.environ',mode='eval').body)
assert not previous.value.keywords
# Both nodes are extracted from the actual admitted launch boundary; only Popen is mocked.
fragment=ast.Module(body=[function,previous,spawn],type_ignores=[])
ast.fix_missing_locations(fragment)
compiled=compile(fragment,'<isolated-proposed-launch-boundary>','exec')
class NamesOnly(dict):
    def __init__(self,keys):
        dict.__init__(self,{key:object() for key in keys})
        self.presence_reads=[]
        self.value_reads=0
        self.mutations=0
    def __contains__(self,key):
        self.presence_reads.append(key)
        return dict.__contains__(self,key)
    def __getitem__(self,key):
        self.value_reads+=1
        raise AssertionError('Environment value read')
    def __setitem__(self,key,value):
        self.mutations+=1
        raise AssertionError('Environment mutation')
    def __delitem__(self,key):
        self.mutations+=1
        raise AssertionError('Environment mutation')
    def get(self,*args):
        self.value_reads+=1
        raise AssertionError('Environment value read')
    def pop(self,*args):
        self.mutations+=1
        raise AssertionError('Environment mutation')
results=[]
for name,keys,should_block in [
    ('absent options reaches only mocked Popen',[],False),
    ('present options prevents all mocked spawning',['NODE_OPTIONS'],True),
    ('platform routing name is preserved',['NODE_USE_ENV_PROXY'],False),
    ('preload name blocks with routing present',['NODE_USE_ENV_PROXY','NODE_OPTIONS'],True),
    ('unrelated name does not grant or block startup',['UNRELATED_SYNTHETIC_NAME'],False),
    ('preload name blocks before any credential-bearing value is read',['CLOUDFLARE_API_TOKEN','NODE_OPTIONS'],True),
]:
    env=NamesOnly(keys)
    original_items=list(dict.items(env))
    calls=[]
    marker=object()
    def fake_popen(*args,**kwargs):
        calls.append({'args':args,'kwargs':kwargs})
        return marker
    globals_={'__builtins__':__builtins__,'os':types.SimpleNamespace(environ=env),
              'subprocess':types.SimpleNamespace(Popen=fake_popen,DEVNULL=object()),
              'node':'synthetic-node','PROPOSAL':pathlib.Path('/synthetic/proposal'),
              'BASE':pathlib.Path('/synthetic'),'out':object(),'err':object()}
    blocked=False
    try:
        exec(compiled,globals_)
    except RuntimeError as error:
        blocked=True
        assert str(error)=='NODE_OPTIONS is present; stop before Node startup without inspecting its value.'
    assert blocked==should_block
    assert len(calls)==(0 if should_block else 1)
    assert env.presence_reads==['NODE_OPTIONS']
    assert env.value_reads==0 and env.mutations==0
    assert list(dict.items(env))==original_items
    if not should_block:
        assert globals_['p'] is marker
        assert 'env' not in calls[0]['kwargs'] # Original inherited environment is not replaced.
        assert calls[0]['kwargs']['start_new_session'] is True
    results.append({'name':name,'pass':True,'mock_Popen_calls':len(calls),'actual_spawns':0,'environment_value_reads':0,'environment_mutations':0})
original=(ROOT.parent/'stored-media-local-proof-proposal-20261011/proposed-runtime.mjs').read_text()
revised=(ROOT/'proposed-runtime.mjs').read_text()
expected=original.replace("const PROPOSAL=BASE+'/stored-media-local-proof-proposal-20261011';","const PROPOSAL=BASE+'/stored-media-local-proof-proposal-r2-20261011';").replace("'NODE_USE_ENV_PROXY',",'')
assert revised==expected
assert "'NODE_OPTIONS'," in revised
assert 'NODE_USE_ENV_PROXY' not in revised
results.append({'name':'driver change is exact proposal path plus removal of routing-name rejection only','pass':True})
# Verify the checked guard itself reads only a key's presence, with no value lookup or mutation.
assert isinstance(function.body[0],ast.If)
assert ast.dump(function.body[0].test)==ast.dump(ast.parse("'NODE_OPTIONS' in environment",mode='eval').body)
assert len(function.body)==1 and len(function.body[0].body)==1 and isinstance(function.body[0].body[0],ast.Raise)
results.append({'name':'actual guard AST is presence-only and precedes the sole Popen','pass':True})
output={'status':'PASS_PURE_MOCKED_NO_SPAWN_REGRESSIONS','passed':len(results),'failed':0,
 'launcher_sha256':hashlib.sha256(source.encode()).hexdigest(),
 'driver_sha256':hashlib.sha256(revised.encode()).hexdigest(),
 'guard_fragment_sha256':hashlib.sha256(ast.get_source_segment(source,function).encode()).hexdigest(),
 'application_driver_launcher_imports':0,'actual_spawns':0,'environment_values_read':False,'environment_mutations':0,'cases':results}
(ROOT/'isolated-launch-guard-results.json').write_text(json.dumps(output,indent=2)+'\n')
print(json.dumps(output,indent=2))
