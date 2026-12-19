// Bare synthetic fixture Worker: clients may inject identity, so never bind it
// beyond loopback or use it in managed Sites. Use `npm start` for interactive use.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { projectRoot } from "./sites-env.mjs";
import { readExecutionProfile } from "./execution-profile.mjs";
import { DEFAULT_LOCAL_STATE } from "./db-setup.mjs";

if (readExecutionProfile() !== "portable") {
  console.error("The raw local fixture Worker is disabled in the managed Sites execution profile.");
  process.exit(77);
}
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--port")) {
  console.error("Only --port <number> is allowed for the local fixture Worker.");
  process.exit(64);
}
const port = Number(args[1] ?? process.env.PORT ?? "8787");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("Expected a TCP port number.");
  process.exit(64);
}
const built = path.join(projectRoot, "dist/server/wrangler.json");
if (!existsSync(built)) {
  console.error("No build found. Run npm run build first.");
  process.exit(66);
}
const worker = spawn(process.execPath, [
  "--import", path.join(projectRoot, "scripts/sites-env.mjs"),
  path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
  "dev", "--config", built, "--local",
  "--persist-to", path.resolve(projectRoot, process.env.SITES_LOCAL_STATE || DEFAULT_LOCAL_STATE),
  "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0",
], { cwd: projectRoot, stdio: "inherit",
  env: { ...process.env, XDG_CONFIG_HOME: path.join(projectRoot, ".sites-runtime/config") } });
worker.once("error", () => { console.error("Unable to start local fixture Worker."); process.exitCode = 1; });
worker.once("exit", (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => worker.kill(signal));
