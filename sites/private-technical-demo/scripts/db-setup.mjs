// Applies the source-controlled migrations to the LOCAL D1 emulator only.
// It never contacts a hosted database: `--local` is fixed below, and the
// managed Sites environment (which owns hosted migrations) is skipped.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectRoot } from "./sites-env.mjs";
import { readExecutionProfile } from "./execution-profile.mjs";

export const DEFAULT_LOCAL_STATE = ".wrangler/state";

export function setupLocalDatabase({
  state = process.env.SITES_LOCAL_STATE || DEFAULT_LOCAL_STATE,
  quiet = false,
} = {}) {
  if (readExecutionProfile() === "managed-linux") {
    if (!quiet) console.log("Local database setup skipped in the managed Sites environment.");
    return { skipped: true };
  }
  const result = spawnSync(
    process.execPath,
    [
      path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
      "d1", "migrations", "apply", "site-creator-d1",
      "--local",
      "--persist-to", path.resolve(projectRoot, state),
      "--config", path.join(projectRoot, "scripts/local-d1.wrangler.json"),
    ],
    {
      cwd: projectRoot,
      encoding: "utf8",
      // CI=1 makes Wrangler apply without an interactive confirmation.
      env: {
        ...process.env,
        CI: "1",
        XDG_CONFIG_HOME: path.join(projectRoot, ".sites-runtime/config"),
      },
    },
  );
  if (result.error?.code === "ENOENT" || /Cannot find module/.test(result.stderr ?? "")) {
    throw new Error("Dependencies are not installed. Run `npm run install:ci` first.");
  }
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status !== 0) {
    const hint = /already exists/i.test(output)
      ? `\nThe local database at ${state} has tables that were not created by this command. ` +
        `Stop the app, keep a private backup of that directory (including photos) and retry with SITES_LOCAL_STATE set to a new empty directory.`
      : "";
    throw new Error(`Local database setup failed.${hint}\n${output}`);
  }
  if (!quiet) {
    console.log(/No migrations to apply/i.test(output)
      ? `Local database is up to date (${state}).`
      : `Local database migrations applied (${state}).`);
  }
  return { skipped: false, output };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    setupLocalDatabase();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
