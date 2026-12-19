// Runs the original raw fixture smoke and confirms persisted readback after a
// fresh Worker process. State is unique to this invocation.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, createWriteStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
const state = mkdtempSync(path.join(os.tmpdir(), "veroxa-runtime-smoke-"));
const env = { ...process.env, SITES_LOCAL_STATE: state, XDG_CONFIG_HOME: process.cwd()+"/.sites-runtime/config" };
mkdirSync("evidence", { recursive: true });
const log = createWriteStream("evidence/local-runtime-r3-same-process.log");
let child;
const freePort = () => new Promise((resolve,reject) => {
  const probe=net.createServer();probe.once("error",reject);
  probe.listen(0,"127.0.0.1",()=>{const {port}=probe.address();probe.close(()=>resolve(port));});
});
async function launch() {
  const port=await freePort();
  const origin="http://127.0.0.1:"+port;
  child=spawn("npm",["run","start:worker","--","--port",String(port)],{
    cwd:process.cwd(),env,stdio:["ignore","pipe","pipe"],detached:true,
  });
  await new Promise((resolve,reject)=>{
    let seen="";const timer=setTimeout(()=>reject(Error("Local runtime readiness timeout\n"+seen)),60000);
    const output=chunk=>{log.write(chunk);seen+=chunk;if(seen.includes("Ready on "+origin)){clearTimeout(timer);resolve();}};
    child.stdout.on("data",output);child.stderr.on("data",output);
    child.once("error",error=>{clearTimeout(timer);reject(error);});
    child.once("exit",code=>{clearTimeout(timer);reject(Error("Local runtime exited "+code+"\n"+seen));});
  });
  return origin;
}
async function halt() {
  if(!child || child.exitCode!==null || child.signalCode!==null) return;
  const stopped=new Promise(resolve=>child.once("exit",resolve));
  try { process.kill(-child.pid,"SIGTERM"); } catch { child.kill("SIGTERM"); }
  const timer=setTimeout(()=>{try{process.kill(-child.pid,"SIGKILL");}catch{}},5000);
  await stopped;clearTimeout(timer);
}
try {
  const setup=spawnSync(process.execPath,["scripts/db-setup.mjs"],{cwd:process.cwd(),env,encoding:"utf8"});
  assert.equal(setup.status,0,setup.stdout+setup.stderr);
  process.env.VEROXA_RUNTIME_ORIGIN=await launch();
  await import("./local-runtime-smoke.mjs");
  const report=JSON.parse(readFileSync("evidence/r3-local-runtime-smoke.json","utf8"));
  await halt();
  const restarted=await launch();
  const response=await fetch(restarted+"/api/review?session="+encodeURIComponent(report.binding.session_id),{
    headers:{"oai-authenticated-user-id":"local-runtime-synthetic-user"},signal:AbortSignal.timeout(15000)
  });
  assert.equal(response.status,200);
  const review=await response.json();
  assert.equal(review.history.length,1);
  assert.equal(review.technical_status,"TECHNICALLY_APPROVED");
  assert.equal(review.publication_approval,"NOT_GRANTED");
  console.log("Raw Worker smoke and persisted review after restart: PASS (local synthetic fixture).");
} finally {
  await halt();
  log.end();
  delete process.env.VEROXA_RUNTIME_ORIGIN;
  rmSync(state,{recursive:true,force:true});
}
