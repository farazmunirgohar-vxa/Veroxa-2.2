// Current inventory of the PR202 and PR204 reconciliation. The archived
// manifests retain their original meaning; this inventory describes the new
// source bytes and modes, not CI or deployment results.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const manifest="INTEGRATION-SOURCE.json";
const paths=[...new Set(execFileSync("git",["ls-files","-z","--cached","--others","--exclude-standard"],{
  cwd:root,encoding:"utf8",maxBuffer:8*1024*1024
}).split("\0").filter(Boolean))].filter(name=>name!==manifest).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
const content={
  schema:"veroxa-source-successor/v1",
  repair_start_commit:"b1bb06154965486b2321f7802c699573034fd73f",
  repair_start_tree:"b8ffdd25b620f368559e8e4f20edea9c3def6c8e",
  incoming_commit:"4205000d9875ceee302312d9b3f2d0d8497fb83f",
  incoming_tree:"a3c29a1246ca12a735996b8ba16a82b85556623e",
  scope:"PR202 and PR204 integration with a local synthetic restaurant pilot. No deployment or release verdict.",
  self_excluded:manifest,
  files:paths.map(name=>{
    const file=path.join(root,name),stat=lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink())throw new Error("Unexpected source file type: "+name);
    const bytes=readFileSync(file);
    return {path:name,mode:stat.mode&0o111?"100755":"100644",bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")};
  })
};
const encoded=JSON.stringify(content,null,2)+"\n";
if(process.argv[2]==="--write")writeFileSync(path.join(root,manifest),encoded);
else if(process.argv[2]==="--check"){
  if(readFileSync(path.join(root,manifest),"utf8")!==encoded){
    console.error("Successor source manifest mismatch; inspect source changes before regenerating.");
    process.exitCode=1;
  }else console.log("Successor source manifest verified: "+paths.length+" files (manifest itself excluded).");
}else{console.error("Usage: node ci/source-manifest.mjs --write|--check");process.exitCode=64;}
