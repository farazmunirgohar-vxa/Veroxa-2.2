// Fails with a clear instruction when dependencies are missing, instead of a
// module-resolution stack trace from the first test that needs one.
import { existsSync } from "node:fs";

const required = ["jpeg-js", "fast-png", "wrangler"];
const missing = required.filter(
  (name) => !existsSync(new URL(`../node_modules/${name}/package.json`, import.meta.url)),
);
if (missing.length) {
  console.error(`Dependencies are not installed (missing: ${missing.join(", ")}). Run \`npm run install:ci\` first.`);
  process.exit(1);
}
