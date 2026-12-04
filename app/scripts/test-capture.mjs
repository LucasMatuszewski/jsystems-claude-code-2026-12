// `npm run test:capture -- <filters>`: preflight, then integration project in capture mode.
import { spawnSync } from "node:child_process";

const shell = process.platform === "win32";
const pre = spawnSync(process.execPath, ["scripts/test-preflight.mjs"], { stdio: "inherit" });
if (pre.status !== 0) process.exit(pre.status ?? 1);

const filters = process.argv.slice(2);
const run = spawnSync("npx", ["vitest", "run", "--project", "integration", ...filters], {
  stdio: "inherit",
  shell,
  env: { ...process.env, RECORD_MODE: "capture" },
});
process.exit(run.status ?? 1);
