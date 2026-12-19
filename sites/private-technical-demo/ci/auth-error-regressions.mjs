import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/index.js";

test("app auth helper rejects normalized external return paths and allows a local path", async () => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return next(["next/headers", "next/navigation"].includes(specifier) ? specifier + ".js" : specifier, context);
    },
  });
  try {
    const { chatGPTSignInPath, chatGPTSignOutPath } = await import("../app/chatgpt-auth.ts");
    for (const getPath of [chatGPTSignInPath, chatGPTSignOutPath]) {
      for (const returnTo of ["/a/..//example.invalid", "/%2e%2e//example.invalid", "//example.invalid"]) {
        assert.equal(new URL(getPath(returnTo), "https://app.local").searchParams.get("return_to"), "/");
      }
      assert.equal(new URL(getPath("/safe?one=1#two"), "https://app.local").searchParams.get("return_to"), "/safe?one=1#two");
    }
  } finally { hooks.deregister(); }
});

test("an internal identity hashing error is not disguised as a sign-in requirement or logged verbatim", async () => {
  const digest = crypto.subtle.digest;
  const log = console.error;
  const logs = [];
  try {
    crypto.subtle.digest = async () => { throw Object.assign(new Error("private synthetic diagnostic example"), { code: "private_detail", status: 418 }); };
    console.error = (...args) => logs.push(args);
    const response = await worker.fetch(new Request("https://app.local/", {
      headers: { accept: "text/html", "oai-authenticated-user-id": "synthetic" },
    }), {});
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "temporarily_unavailable", synthetic: true });
    assert.deepEqual(logs, [["demo_unexpected_error"]]);
  } finally {
    crypto.subtle.digest = digest;
    console.error = log;
  }
});

test("managed execution profile refuses the local startup commands before spawning a Worker", () => {
  const fixture=mkdtempSync(path.join(os.tmpdir(),"veroxa-managed-auth-"));
  const source=fileURLToPath(new URL("../",import.meta.url));
  try {
    mkdirSync(path.join(fixture,"scripts"));mkdirSync(path.join(fixture,"build"));
    mkdirSync(path.join(fixture,".sites-runtime"));
    for(const file of ["start-local.mjs","start-worker-local.mjs","db-setup.mjs","sites-env.mjs","execution-profile.mjs"]){
      cpSync(path.join(source,"scripts",file),path.join(fixture,"scripts",file));
    }
    cpSync(path.join(source,"build/local-auth.mjs"),path.join(fixture,"build/local-auth.mjs"));
    writeFileSync(path.join(fixture,".sites-runtime/execution-profile.json"),JSON.stringify({executionProfile:"managed-linux"}));
    for(const name of ["start-local.mjs","start-worker-local.mjs"]){
      // No installed dependencies or build in the fixture: role refusal must occur first.
      const result=spawnSync(process.execPath,["scripts/"+name],{cwd:fixture,encoding:"utf8",timeout:10000});
      assert.equal(result.status,77,result.stderr);
      assert.match(result.stderr,/disabled in the managed Sites execution profile/);
    }
  }finally{rmSync(fixture,{recursive:true,force:true});}
});

test("raw fixture Worker rejects configurable network binding", () => {
  const result=spawnSync(process.execPath,["scripts/start-worker-local.mjs","--ip","0.0.0.0"],{cwd:fileURLToPath(new URL("../",import.meta.url)),encoding:"utf8",timeout:10000});
  assert.equal(result.status,64,result.stderr);
  assert.match(result.stderr,/Only --port/);
});
