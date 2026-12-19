import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readExecutionProfile } from "./execution-profile.mjs";

await import('./package-response-reader.mjs');

const [command, ...args] = process.argv.slice(2);
if (!["dev", "build"].includes(command)) throw new Error("Expected dev or build.");
const managedLinux = readExecutionProfile() === "managed-linux";

if (!managedLinux && command === "dev") {
  // Local sign-in is a synthetic fixture, not a network-accessible service.
  // Do not accept flags that could change the loopback bind.
  if (args.length && (args.length !== 2 || args[0] !== "--port" ||
      !/^[0-9]+$/.test(args[1]) || Number(args[1]) < 1 || Number(args[1]) > 65535)) {
    throw new Error("Only --port <number> is allowed for the local demo.");
  }
}

if (managedLinux && command === "build") {
  const result = spawnSync("bash", [
    fileURLToPath(new URL("./build-verified.sh", import.meta.url)), ...args,
  ], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

// Import in this process so the preview owner retains its PID and signals.
const cli = new URL(managedLinux
  ? "../node_modules/vite/bin/vite.js"
  : "../node_modules/vinext/dist/cli.js", import.meta.url);
process.argv = [process.execPath, fileURLToPath(cli), command,
  ...(!managedLinux && command === "dev" ? ["--hostname", "127.0.0.1", "--port", args[1] ?? "5173"] : args)];
await import(cli.href);
