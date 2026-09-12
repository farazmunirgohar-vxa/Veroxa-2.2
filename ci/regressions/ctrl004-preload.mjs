// Install the live boundary before loading inherited capture code, so its saved
// native process calls retain the new authority check even for direct-FD output.
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';
import * as fs from 'node:fs';
const nativeSync=cp.spawnSync,nativeSpawn=cp.spawn;
let authorityCapture;
const runner=new URL('../../scripts/test-ctrl004-postgres.mjs',import.meta.url);
function boundary(){
 if(process.env.CTRL004_LIVE_CHILD!=='YES'||!Number.isSafeInteger(Number(process.env.CTRL004_WORK_DEADLINE_EPOCH_MS))||Date.now()>=Number(process.env.CTRL004_WORK_DEADLINE_EPOCH_MS))throw Error('no live child authority or deadline');
 const r=authorityCapture.spawnSync(process.execPath,[runner.pathname,'--authority-read'],{env:{...process.env,CTRL003_CAPTURE_HOOK:'NO'},encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
 if(r.status!==0||r.error||r.signal)throw Error('live boundary authority denied: '+(r.stderr??''));
 const v=JSON.parse(r.stdout);if(v.body_sha256!==process.env.CTRL004_ADMITTED_GRANT_SHA256)throw Error('authority identity drift');
 if(Date.now()>=Number(process.env.CTRL004_WORK_DEADLINE_EPOCH_MS)||Date.now()>=Date.parse(v.grant.expires_at))throw Error('deadline elapsed during authority read');
}
const target=c=>['psql','docker'].includes(c);
cp.spawnSync=(c,a,o)=>{if(target(c))boundary();return nativeSync(c,a,o);};
cp.spawn=(c,a,o)=>{if(target(c))boundary();return nativeSpawn(c,a,o);};syncBuiltinESMExports();
const old=await import('../../scripts/test-ctrl003-r1-runtime.mjs');
authorityCapture=old.createBoundaryCapture(join(process.env.CTRL003_BOUNDARY_DIR,'authority'));
old.installBoundaryCapture(process.env.CTRL003_BOUNDARY_DIR);
