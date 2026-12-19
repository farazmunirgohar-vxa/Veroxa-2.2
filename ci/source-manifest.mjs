// Successor source manifest for the PR203 local-only repair. The archived
// manifests retain their original meaning; this inventory describes the new
// source bytes and modes, not CI or deployment results.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const manifest="PR203-SOURCE.json";
const paths=[...new Set(execFileSync("git",["ls-files","-z","--cached","--others","--exclude-standard"],{
  cwd:root,encoding:"utf8",maxBuffer:8*1024*1024
}).split("\0").filter(Boolean))].filter(name=>name!==manifest).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b)));
const content={
  schema:"veroxa-source-successor/v1",
  repair_start_commit:"abf8101eabae3081697cd4a18692d6e5ebe575f6",
  repair_start_tree:"381a66ef657e15cfbfd64cd633d4a9f8042fef46",
  scope:"PR203 synthetic demo source repair; no deployment or test verdict implied",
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
