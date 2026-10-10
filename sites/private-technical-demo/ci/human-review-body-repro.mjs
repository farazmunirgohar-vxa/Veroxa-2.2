import {spawn} from 'node:child_process';
import{writeFileSync,readFileSync,mkdirSync,mkdtempSync}from'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const site=fileURLToPath(new URL('../',import.meta.url));
const root=mkdtempSync(join(tmpdir(),'veroxa-body-repro-')), wr=join(site,'node_modules/wrangler/bin/wrangler.js');
mkdirSync(join(root,'assets'));writeFileSync(join(root,'assets/index.html'),'synthetic body refusal reproduction');
const source=readFileSync(join(site,'worker/index.js'),'utf8');const helper='const CAP=200000;'+source.slice(source.indexOf('async function finishRefusedBody'),source.indexOf('const HEADERS=',source.indexOf('async function finishRefusedBody')));
for(const mode of ['small','large','slow']){
 writeFileSync(root+'/worker.mjs',helper+`export default {async fetch(request){await finishRefusedBody(request);return new Response('denied',{status:403})}}`);
 writeFileSync(root+'/wrangler.json',JSON.stringify({name:'body-repro',main:'worker.mjs',compatibility_date:'2026-05-15',no_bundle:true,assets:{directory:'./assets'}}));
 let logs='';const p=spawn(process.execPath,[wr,'dev','--config',root+'/wrangler.json','--local','--port','8797','--inspector-port','0','--log-level','debug'],{cwd:root,env:{...process.env,CLOUDFLARE_CF_FETCH_ENABLED:'false',WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',XDG_CONFIG_HOME:root+'/config',WRANGLER_REGISTRY_PATH:root+'/registry',MINIFLARE_REGISTRY_PATH:root+'/mfregistry'},detached:true,stdio:['ignore','pipe','pipe']});
 try{await new Promise((res,rej)=>{const t=setTimeout(()=>rej(Error('timeout')),40000);for(const s of [p.stdout,p.stderr])s.on('data',b=>{logs+=b;if(logs.includes('Ready on')){clearTimeout(t);res()}});p.once('exit',c=>{clearTimeout(t);rej(Error('exit '+c))})});
 const results=[];for(let i=0;i<12;i++){
 const body=mode==='slow'?new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('x'));setTimeout(()=>{try{c.enqueue(new TextEncoder().encode('tail'));c.close()}catch{}},150)}}):'x'.repeat(mode==='large'?400000:600);
 for(const [kind,b] of [['trigger',body],['followup','{}']]){try{const r=await fetch('http://127.0.0.1:8797/api/reject',{method:'POST',body:b,duplex:'half',signal:AbortSignal.timeout(5000)});results.push({kind,status:r.status,body:await r.text()})}catch(e){results.push({kind,error:e.message})}}
 }

 await new Promise(r=>setTimeout(r,500));console.log(JSON.stringify({mode,results,errors:(logs.match(/Can't read from request stream after response has been sent/g)||[]).length}));
 }finally{process.kill(-p.pid,'SIGTERM');await new Promise(r=>p.once('exit',r));writeFileSync(root+'/bounded-'+mode+'.log',logs)}
}
