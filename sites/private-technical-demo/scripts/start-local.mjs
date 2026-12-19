// Serves the BUILT Worker locally, the way a person would use it:
//   1. applies pending migrations to the local D1 emulator;
//   2. runs the built Worker in workerd on a private loopback port;
//   3. fronts it with the same local sign-in stand-in the dev server uses.
// The stand-in lives in this Node process. It is not part of the Worker bundle,
// and identity headers sent by a client are stripped before they reach the Worker.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { projectRoot } from "./sites-env.mjs";
import { DEFAULT_LOCAL_STATE, setupLocalDatabase } from "./db-setup.mjs";
import { LOCAL_AUTH_EMAIL, localAuthMiddleware } from "../build/local-auth.mjs";
import { readExecutionProfile } from "./execution-profile.mjs";

if (readExecutionProfile() !== "portable") {
  console.error("Local sign-in is disabled in the managed Sites execution profile.");
  process.exit(77);
}

const args = process.argv.slice(2);
const allowed = args.filter((arg, index) => arg === "--skip-db-setup" || arg === "--port" || args[index - 1] === "--port");
if (allowed.length !== args.length || args.filter(arg => arg === "--port").length > 1 ||
    (args.includes("--port") && !/^\d+$/.test(args[args.indexOf("--port") + 1] ?? ""))) {
  console.error("Only --port <number> and --skip-db-setup are accepted.");
  process.exit(64);
}
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const port = Number(option("--port", process.env.PORT || "8787"));
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("Expected --port to be a TCP port number.");
  process.exit(64);
}
const state = process.env.SITES_LOCAL_STATE || DEFAULT_LOCAL_STATE;
const skipSetup = args.includes("--skip-db-setup");
const HOST = "127.0.0.1";

const built = path.join(projectRoot, "dist/server/wrangler.json");
if (!existsSync(built)) {
  console.error("No build found. Run `npm run build` first.");
  process.exit(66);
}
if (!skipSetup) {
  try {
    setupLocalDatabase({ state });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, HOST, () => {
    const { port: free } = probe.address();
    probe.close(() => resolve(free));
  });
});
const workerPort = await freePort();

const { createPilot } = await import("../pilot/server.mjs");
const pilot = createPilot({state:path.resolve(projectRoot,state), port});

const worker = spawn(process.execPath, [
  "--import", path.join(projectRoot, "scripts/sites-env.mjs"),
  path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
  "dev", "--config", built, "--local",
  "--persist-to", path.resolve(projectRoot, state),
  "--ip", HOST, "--port", String(workerPort), "--inspector-port", "0",
], {
  cwd: projectRoot,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, XDG_CONFIG_HOME: path.join(projectRoot, ".sites-runtime/config") },
});

let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  server.close();
  server.closeAllConnections?.();
  pilot.close();
  if (worker.exitCode === null) worker.kill("SIGTERM");
  process.exitCode = code;
};
worker.once("exit", (code) => {
  if (!stopping) console.error(`Local Worker exited unexpectedly (${code}).`);
  stop(stopping ? process.exitCode ?? 0 : 1);
});
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop(0));

const authenticate = localAuthMiddleware({ secure: false, pilotPort: port });
const server = http.createServer((request, response) => {
  authenticate(request, response, async () => {
    if (/^\/pilot(?:[/?]|$)/.test(request.url)) {
      try { await pilot(request, response); }
      catch {
        if (!response.headersSent) response.writeHead(500, {"Cache-Control":"no-store"});
        response.end();
      }
      return;
    }
    // rawHeaders carries the stand-in's edits and keeps the browser's Host, so
    // the Worker sees the public origin and its same-origin checks hold.
    const upstream = http.request({
      host: HOST, port: workerPort, method: request.method, path: request.url,
      headers: request.rawHeaders,
    }, (reply) => {
      response.writeHead(reply.statusCode ?? 502, reply.rawHeaders);
      reply.pipe(response);
    });
    upstream.once("error", () => {
      if (!response.headersSent) response.writeHead(502, { "Cache-Control": "private, no-store" });
      response.end();
    });
    request.pipe(upstream);
  });
});

const ready = new Promise((resolve, reject) => {
  let seen = "";
  const timer = setTimeout(() => reject(new Error("Local Worker did not become ready in 60 seconds.")), 60_000);
  const watch = (chunk) => {
    seen += chunk;
    if (seen.includes(`Ready on http://${HOST}:${workerPort}`)) {
      clearTimeout(timer);
      resolve();
    }
  };
  worker.stdout.on("data", watch);
  worker.stderr.on("data", watch);
  worker.once("exit", () => {
    clearTimeout(timer);
    reject(new Error(`Local Worker failed to start.\n${seen}`));
  });
});
// Worker logs (including sanitized unexpected-error markers) go to this terminal.
worker.stdout.pipe(process.stderr, { end: false });
worker.stderr.pipe(process.stderr, { end: false });

try {
  await ready;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, resolve);
  });
  console.log(`Ready on http://${HOST}:${port}`);
  console.log(`Restaurant pilot http://${HOST}:${port}/pilot`);
  console.log(`Local sign-in stand-in: ${LOCAL_AUTH_EMAIL} (this machine only).`);
} catch (error) {
  console.error(error.code === "EADDRINUSE" ? `Port ${port} is already in use. Pass --port <number>.` : error.message);
  stop(1);
}
