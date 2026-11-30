// Puts back the settings the world changed, so the smoke and contract tests see the usual ones.
import { execFileSync } from "node:child_process";
import { API } from "./support";

export default async function globalTeardown() {
  execFileSync("node", ["../apps/api/scripts/e2e/world.mjs", "--reset", API], { cwd: __dirname + "/..", stdio: ["ignore", "ignore", "inherit"] });
}
