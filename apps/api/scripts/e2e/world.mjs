// The interconnect tests' world (docs/interconnect-test-plan.md): a known set of people and vehicles in the LOCAL D1,
// built through the API exactly as the apps and admin would build it. Running it again reuses what's there.
//   node apps/api/scripts/e2e/world.mjs [baseUrl]          prints the world as JSON on stdout (progress on stderr)
//   node apps/api/scripts/e2e/world.mjs --reset [baseUrl]  puts back the settings the world changed (tool/e2e.sh does
//                                                          this after the tests, so smoke and contract tests see the usual ones)
// Local only: it creates a staff owner straight in D1 and flips switches, so it refuses any other address.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const RESET = process.argv.includes("--reset");
const BASE = (process.argv.filter((a) => a !== "--reset")[2] || "http://127.0.0.1:8787/v1").replace(/\/$/, "");
/** The settings as they were before the world changed them (local .wrangler state, never committed). */
const SAVED = new URL("../../.wrangler/e2e-settings-before.json", import.meta.url);
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(BASE)) {
  console.error("world.mjs runs against a local API only (http://127.0.0.1:<port>/v1).");
  process.exit(2);
}

/** Fixed people, so a test can sign in to any app by number. The demo OTP is the local API's DEMO_OTP. */
export const WORLD_PEOPLE = {
  staff: { email: "e2e-owner@quikfly.test", password: "E2eOwner-12345", name: "E2E Owner" },
  partner: { phone: "9111100001", name: "E2E Partner" },
  captain: { phone: "9111100003", name: "E2E Captain" },
  rider: { phone: "9111100002", name: "E2E Rider" },
  otp: "1234",
};
const P = WORLD_PEOPLE;
const ACCEPT = "application/json; services=parcel; rides=live";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(256).fill(7)]);
const log = (m) => console.error(`world: ${m}`);
const dayOffset = (days) => new Date(Date.now() + 330 * 60_000 + days * 86_400_000).toISOString().slice(0, 10);
const reg = (letters) => `TN09${letters}${String(1000 + Math.floor(Math.random() * 8999))}`;

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", Accept: ACCEPT, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
/** A call that must work: anything else stops the build with the API's message. */
async function must(name, method, path, body, token, ok = [200, 201]) {
  const r = await call(method, path, body, token);
  if (!ok.includes(r.status)) throw new Error(`${name}: ${r.status} ${JSON.stringify(r.json)?.slice(0, 300)}`);
  return r.json;
}
const upload = (path, token) => fetch(BASE + path, { method: "PUT", headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${token}` }, body: JPEG });
const signIn = async (phone, name) => {
  const { token } = await must(`sign in ${phone}`, "POST", "/auth/verify", { phone, otp: P.otp });
  const me = await must("me", "GET", "/auth/me", null, token);
  if (me.name !== name) await must("name", "PATCH", "/me", { name }, token);
  return token;
};

// Staff owner: straight in D1 (there is no staff sign-up), then a normal login.
const made = spawnSync("node", ["scripts/create-admin.mjs", "--local", P.staff.email, P.staff.name, "owner", P.staff.password],
  { cwd: new URL("../..", import.meta.url), stdio: ["ignore", "ignore", "inherit"] });
if (made.status !== 0) throw new Error("create-admin failed");
const T = (await must("staff login", "POST", "/admin/auth/login", { email: P.staff.email, password: P.staff.password })).token;

// Switches the scenarios need; simulated captains off so an offer waits for the real one.
const WORLD_SETTINGS = {
  featureLiveDrivers: true, liveRideBike: true, liveRideAuto: true, liveRideCab: true, rideSimulateDrivers: false, serviceParcel: true,
  // Production's offer timing: the Simulator has no push, so this also proves offers reach a phone without it.
  driverOfferSeconds: 15, driverOfferReachSeconds: 20,
};
if (RESET) {
  if (existsSync(SAVED)) {
    await must("restore settings", "PATCH", "/admin/settings", JSON.parse(readFileSync(SAVED, "utf8")), T);
    rmSync(SAVED);
    log("settings put back");
  }
  process.exit(0);
}
if (!existsSync(SAVED)) {
  const before = (await must("config", "GET", "/config")).settings;
  writeFileSync(SAVED, JSON.stringify(Object.fromEntries(Object.keys(WORLD_SETTINGS).filter((k) => k in before).map((k) => [k, before[k]]))));
}
await must("settings", "PATCH", "/admin/settings", WORLD_SETTINGS, T);

// Partner: an application with a car, reviewed and live.
const PV = await signIn(P.partner.phone, P.partner.name);
let vendor = (await call("GET", "/vendor", null, PV)).json;
let vid = vendor?.application?.id ?? vendor?.id;
const status = () => vendor?.application?.status ?? vendor?.status;
if (status() !== "active") {
  log("registering the partner");
  if (!vendor || vendor.application === null) await call("POST", "/vendor", null, PV);
  await must("vehicle", "PUT", "/vendor/sections/vehicle", { city: "Chennai", type: "car", fuel: "petrol_diesel", regNumber: reg("EA"), purchaseDate: dayOffset(-400) }, PV);
  await must("bank", "PUT", "/vendor/sections/bank", { holder: P.partner.name, account: "998877665544", ifsc: "HDFC0001234" }, PV);
  await must("rc", "PUT", "/vendor/sections/rc", { ownerName: P.partner.name, validTill: dayOffset(700) }, PV);
  await must("insurance", "PUT", "/vendor/sections/insurance", { insurer: "E2E General", policyNumber: "E2E-100200", validTill: dayOffset(300) }, PV);
  await must("audit", "PUT", "/vendor/sections/audit", { date: dayOffset(2), slot: "morning" }, PV);
  for (const d of ["photo", "rc", "insurance"]) {
    const r = await upload(`/vendor/documents/${d}`, PV);
    if (r.status === 409) throw new Error("R2 isn't available to this API; run it with wrangler dev (local R2).");
  }
  const sent = await must("submit", "POST", "/vendor/submit", null, PV);
  vid = sent.id;
  for (const s of ["vehicle", "photo", "bank", "rc", "insurance", "audit"]) await must(`approve ${s}`, "POST", `/admin/vendors/${vid}/sections/${s}`, { decision: "approve" }, T);
  await must("approve", "POST", `/admin/vendors/${vid}/review`, { decision: "approve" }, T);
  await must("fee", "POST", "/vendor/onboarding/payment", null, PV);
  await must("agreement", "POST", "/vendor/onboarding/agreement", { name: P.partner.name, accept: true }, PV);
  await must("sticker request", "POST", "/vendor/onboarding/sticker", null, PV);
  await must("sticker done", "POST", `/admin/vendors/${vid}/sticker`, null, T);
  vendor = (await call("GET", "/vendor", null, PV)).json;
}

// The captain: the partner's driver with their own number, approved and on the car.
let fleet = await must("fleet", "GET", "/vendor/fleet", null, PV);
const car = fleet.vehicles.find((v) => v.type === "car" && v.status === "active");
if (!car) throw new Error("the partner has no live car");
let driver = fleet.drivers.find((d) => d.phone === `+91 ${P.captain.phone}`);
if (!driver) {
  log("adding the captain");
  fleet = await must("driver", "POST", "/vendor/drivers",
    { name: P.captain.name, phone: P.captain.phone, dlNumber: `TN09${new Date().getFullYear() - 4}${String(Date.now()).slice(-7)}`, dlValidTill: dayOffset(900) }, PV);
  driver = fleet.drivers.find((d) => d.phone === `+91 ${P.captain.phone}`);
}
if (driver.status !== "active") {
  await upload(`/vendor/drivers/${driver.id}/documents/dl`, PV);
  await must("approve driver", "POST", `/admin/vendors/${vid}/drivers/${driver.id}/review`, { decision: "approve", policeVerified: true, trainingDone: true }, T);
}
if (car.driverId !== driver.id) await must("assign", "POST", `/vendor/drivers/${driver.id}/assign`, { vehicleId: car.id }, PV);

// The rider: signed up once (the welcome credit is their wallet).
const RT = await signIn(P.rider.phone, P.rider.name);
const rider = await must("rider", "GET", "/auth/me", null, RT);

const world = {
  api: BASE,
  people: P,
  partner: { vendorId: vid, carId: car.id, carReg: car.regNumber },
  captain: { driverId: driver.id },
  rider: { id: rider.id, wallet: rider.walletBalance ?? rider.wallet },
  places: (await must("config", "GET", "/config")).places.slice(0, 4).map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y })),
};
log(`ready: partner ${vid}, car ${car.regNumber}, captain ${driver.id}`);
console.log(JSON.stringify(world, null, 2));
