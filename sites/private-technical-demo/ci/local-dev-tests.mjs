// Source-mode startup must use the same isolated D1 emulator as predev.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

test("npm run dev starts on loopback, signs in, and reads the automatically migrated local D1", {timeout:120000}, async ()=>{
  const state=mkdtempSync(path.join(os.tmpdir(),"veroxa-dev-smoke-"));
  const port=await new Promise((resolve,reject)=>{
    const s=net.createServer();s.once("error",reject);
    s.listen(0,"127.0.0.1",()=>{const {port}=s.address();s.close(()=>resolve(port));});
  });
  const origin="http://127.0.0.1:"+port;
  const child=spawn("npm",["run","dev","--","--port",String(port)],{
    env:{...process.env,SITES_LOCAL_STATE:state},stdio:["ignore","pipe","pipe"],detached:true
  });
  let output="";let exited=false;
  child.stdout.on("data",chunk=>{output+=chunk;});
  child.stderr.on("data",chunk=>{output+=chunk;});
  child.once("exit",()=>{exited=true;});
  try {
    let signedOut;
    for(let i=0;i<80&&!exited;i++){
      try { signedOut=await fetch(origin+"/",{headers:{Accept:"text/html"},signal:AbortSignal.timeout(5000)});break; } catch { await sleep(1000); }
    }
    assert.ok(signedOut,"dev failed to become available: "+output);
    assert.equal(signedOut.status,401);
    assert.match(await signedOut.text(),/not signed in/i);
    const signIn=await fetch(origin+"/signin-with-chatgpt?return_to=%2F",{redirect:"manual",signal:AbortSignal.timeout(15000)});
    assert.equal(signIn.status,302);
    const cookie=signIn.headers.get("set-cookie").split(";")[0];
    const list=await fetch(origin+"/api/sessions",{headers:{Cookie:cookie},signal:AbortSignal.timeout(15000)});
    assert.equal(list.status,200,output);
    assert.deepEqual(await list.json(),{sessions:[],synthetic:true});
  } finally {
    if(!exited){
      const stopped=new Promise(resolve=>child.once("exit",resolve));
      try{process.kill(-child.pid,"SIGTERM");}catch{child.kill("SIGTERM");}
      const timer=setTimeout(()=>{try{process.kill(-child.pid,"SIGKILL");}catch{}},5000);
      await stopped;clearTimeout(timer);
    }
    rmSync(state,{recursive:true,force:true});
  }
});
