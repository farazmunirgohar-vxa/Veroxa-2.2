# PROPOSAL ONLY: never execute before exact review and parent runtime admission.
# One private child session, bounded deadline, process-table-only cleanup verification.
import json, os, pathlib, signal, subprocess, sys, time
BASE=pathlib.Path('<WORKSPACE>')
PROPOSAL=BASE/'stored-media-local-proof-proposal-r2-20261011'
OUT=BASE/'stored-media-local-proof-20261011-bf958fd.launcher'
OUT.mkdir()  # Existing attempt is a stop, never a retry.
node='/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node'
(OUT/'started.json').write_text(json.dumps({'at':time.time(),'launcher_pid':os.getpid(),'node':node})+'\n')
p=None
received_signals=[]
cleanup_started=False
result=None

def interrupted(signum, frame):
    # Do not raise between Popen's child creation and assignment to p.
    # Main wait notices this within 0.2 seconds; cleanup is invoked only in finally.
    received_signals.append(signum)

signal.signal(signal.SIGTERM, interrupted)
signal.signal(signal.SIGINT, interrupted)

def members(pgid):
    found=[]
    for entry in pathlib.Path('/proc').iterdir():
        if not entry.name.isdigit(): continue
        try:
            raw=(entry/'stat').read_text(); fields=raw[raw.rfind(')')+2:].split()
            if int(fields[2])==pgid and int(fields[3])==pgid:
                found.append({'pid':int(entry.name),'state':fields[0],'ppid':int(fields[1]),'pgrp':int(fields[2]),'session':int(fields[3]),'start_ticks':int(fields[19])})
        except FileNotFoundError: pass
        except ProcessLookupError: pass
    return sorted(found,key=lambda x:x['pid'])

def cleanup(code, error):
    global cleanup_started, result
    if cleanup_started: return result
    cleanup_started=True
    before=members(p.pid) if p is not None else []
    after=before
    cleanup_error=None
    try:
        if p is not None and (p.poll() is None or before):
            try: os.killpg(p.pid,signal.SIGTERM)
            except ProcessLookupError: pass
            deadline=time.monotonic()+5
            while members(p.pid) and time.monotonic()<deadline: time.sleep(.1)
            if members(p.pid):
                try: os.killpg(p.pid,signal.SIGKILL)
                except ProcessLookupError: pass
            try: p.wait(timeout=5)
            except subprocess.TimeoutExpired: pass
        after=members(p.pid) if p is not None else []
    except Exception as exc:
        cleanup_error=repr(exc)
    result={'exit':code,'error':error,'signals':received_signals,'leftovers_before_cleanup':before,
            'leftovers_after_cleanup':after,'cleanup_error':cleanup_error,
            'teardown_pass':code==0 and not error and not received_signals and not before and not after and not cleanup_error}
    (OUT/'result.json').write_text(json.dumps(result,indent=2)+'\n')
    return result

def reject_node_startup_options(environment):
    # Presence only: Node processes preloads before its driver can inspect environment.
    # Never read, clear or override the value or any platform routing setting.
    if 'NODE_OPTIONS' in environment:
        raise RuntimeError('NODE_OPTIONS is present; stop before Node startup without inspecting its value.')

code='not-started'
error=None
try:
    with (OUT/'stdout.log').open('xb') as out,(OUT/'stderr.log').open('xb') as err:
        if received_signals: raise RuntimeError('Interrupted before child start')
        reject_node_startup_options(os.environ)
        p=subprocess.Popen([node,str(PROPOSAL/'proposed-runtime.mjs')],cwd=BASE,stdin=subprocess.DEVNULL,stdout=out,stderr=err,start_new_session=True)
        (OUT/'owned-session.json').write_text(json.dumps({'leader_pid':p.pid,'pgrp':p.pid,'session':p.pid})+'\n')
        deadline=time.monotonic()+540
        while True:
            if received_signals: code='launcher-interrupted'; break
            remaining=deadline-time.monotonic()
            if remaining<=0: code='outer-timeout'; break
            try: code=p.wait(timeout=min(.2,remaining)); break
            except subprocess.TimeoutExpired: pass
except BaseException as exc:
    error=repr(exc)
finally:
    cleanup(code,error)
sys.exit(0 if result and result['teardown_pass'] else 1)
