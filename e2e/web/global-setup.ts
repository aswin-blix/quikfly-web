// Builds (or reuses) the local world before the browser tests: people, a live partner, a captain, the switches.
import { execFileSync } from "node:child_process";
import { API, assertLocal } from "./support";

export default async function globalSetup() {
  assertLocal();
  const res = await fetch(`${API}/config`).catch(() => null);
  if (!res?.ok) throw new Error(`No API at ${API}: start it with npm run dev:api`);
  execFileSync("node", ["../apps/api/scripts/e2e/world.mjs", API], { cwd: __dirname + "/..", stdio: ["ignore", "ignore", "inherit"] });
}
