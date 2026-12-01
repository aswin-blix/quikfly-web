// The browser tests' other side: the world's fixed people, and the API calls their apps or admin make
// (the same people as apps/api/scripts/e2e/world.mjs and apps/mobile/integration_test/support/world.dart).
import { expect, type Page } from "@playwright/test";

export const API = process.env.E2E_API ?? "http://127.0.0.1:8787/v1";
export const WEB = process.env.E2E_WEB ?? "http://localhost:3200";
export const ADMIN = process.env.E2E_ADMIN ?? "http://localhost:3300";

export const People = {
  otp: "1234",
  rider: "9111100002",
  partner: "9111100001",
  captain: "9111100003",
  staff: { email: "e2e-owner@quikfly.test", password: "E2eOwner-12345" },
};

/** Interconnect tests run against a local API only. */
export function assertLocal() {
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(API)) throw new Error(`Interconnect tests run against a local API only, not ${API}`);
}

const ACCEPT = "application/json; services=parcel; rides=live";

/** Someone the screen under test talks to, played through the API. */
export class Actor {
  constructor(readonly token: string) {}

  static async person(phone: string) {
    assertLocal();
    const r = await Actor.request("POST", "/auth/verify", { phone, otp: People.otp });
    return new Actor(r.token);
  }

  static async staff() {
    assertLocal();
    const r = await Actor.request("POST", "/admin/auth/login", People.staff);
    return new Actor(r.token);
  }

  call(method: string, path: string, body?: unknown) {
    return Actor.request(method, path, body, this.token);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static async request(method: string, path: string, body?: unknown, token?: string): Promise<any> {
    const res = await fetch(API + path, {
      method,
      headers: { Accept: ACCEPT, ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
}

/** Signs in on the website's own dialog: Login → number → OTP (the privacy notice and the name step if asked). */
export async function signIn(page: Page, phone: string, name = "E2E Person") {
  await page.getByRole("button", { name: "Login", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Login or sign up" });
  await dialog.getByRole("textbox", { name: "Mobile number" }).fill(phone);
  await dialog.getByRole("button", { name: "Send OTP" }).click();
  await page.getByRole("textbox", { name: "OTP" }).fill(People.otp);
  const verify = page.getByRole("button", { name: "Verify & continue" });
  if (await verify.isEnabled().catch(() => false)) await verify.click().catch(() => {});
  // Whatever comes next: a name for a new number, the privacy notice, or nothing.
  for (let i = 0; i < 3; i++) {
    const nameBox = page.getByRole("textbox", { name: "Full name" });
    const agree = page.getByRole("button", { name: "I agree, continue" });
    await expect(nameBox.or(agree).or(page.getByRole("dialog")).first()).toBeVisible({ timeout: 4_000 }).catch(() => {});
    if (await agree.isVisible().catch(() => false)) await agree.click();
    else if (await nameBox.isVisible().catch(() => false)) {
      await nameBox.fill(name);
      await page.getByRole("button", { name: "Create my account" }).click();
    } else break;
  }
  await expect(page.getByRole("dialog", { name: /Login or sign up|Verify OTP|Complete your profile/ })).toHaveCount(0);
}

/** A counter login for one operator and one city, made by the world's owner as an owner sets up a real counter
 *  (POST /admin/team, role `counter`). A new account each run: the password is shown only once. */
export async function counterLogin(owner: Actor, operatorId: string, city: string) {
  const email = `e2e-counter-${city.toLowerCase()}-${Date.now()}@quikfly.test`;
  const made = await owner.call("POST", "/admin/team", { email, name: `E2E Counter ${city}`, role: "counter", counter: { operatorId, city: city.toLowerCase() } });
  return { email, password: made.password as string };
}

/** Signs in to the admin panel with a work email and password. */
export async function adminSignIn(page: Page, who: { email: string; password: string }) {
  await page.goto(`${ADMIN}/login`);
  await page.getByRole("textbox", { name: "Work email" }).fill(who.email);
  await page.getByRole("textbox", { name: "Password" }).fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** The world's rider books a bus parcel Chennai → Coimbatore on the first departure, as the apps do. */
export async function bookBusParcel(sender: Actor, contents: string) {
  const options = await Actor.request("GET", "/parcels/options?from=Chennai&to=Coimbatore");
  const bus = options.departures[0];
  const quote = await Actor.request("POST", "/quotes", {
    service: "parcel", mode: "intercity", from: "Chennai", to: "Coimbatore", busId: bus.busId, departAt: bus.departAt,
    pickup: "counter", delivery: "counter", category: "documents", weightBand: "2", size: "backpack", declaredValue: 500,
  });
  const booking = await sender.call("POST", "/bookings", {
    service: "parcel", title: "x", subtitle: "x", payment: "upi", lines: [], quoteId: quote.id,
    receiver: { name: "E2E Collector", phone: "9111100008" }, contents, declaration: options.declaration.version,
  });
  return { booking, parcel: await sender.call("GET", `/bookings/${booking.id}/parcel`) };
}

/** A small real JPEG (24×24) for photo uploads: the same picture as the apps' stand-in picker. */
export const TEST_JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAGKADAAQAAAABAAAAGAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAGAAYAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAv/aAAwDAQACEQMRAD8A94ooor/PM/eAooooA//Q94ooor/PM/eAooooA//Z", "base64");

/** Uploads a raw photo as the apps do (PUT with the image as the body). */
export async function putPhoto(actor: Actor, path: string) {
  const res = await fetch(API + path, { method: "PUT", headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${actor.token}` }, body: TEST_JPEG });
  if (!res.ok) throw new Error(`PUT ${path} → ${res.status} ${await res.text()}`);
}

/** India-time "YYYY-MM-DDTHH:mm", [minutes] from now. */
export const indiaTime = (minutes: number) => new Date(Date.now() + (330 + minutes) * 60_000).toISOString().slice(0, 16);

/** A date [days] from today, "YYYY-MM-DD" (validity and audit dates in a partner application). */
export const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** The world's captain, played through `/driver` (the calls QuikFly Captain makes). */
export class CaptainActor {
  constructor(readonly api: Actor) {}

  static async signIn() {
    return new CaptainActor(await Actor.person(People.captain));
  }

  /** What Captain shows: the profile (vehicle, owner, the "why can't I go online" blocker, duty). */
  async profile() {
    const me = (await this.api.call("GET", "/driver")).captain;
    if (!me) throw new Error(`${People.captain} is not a captain: run world.mjs`);
    return me;
  }

  /** Agrees to the captains' notice if needed, gives back a ride a failed run left, then goes online at a demo place. */
  async goOnline(x: number, y: number) {
    const me = await this.profile();
    if (!me.notice?.agreedAt) {
      const notice = await Actor.request("GET", "/privacy/captain");
      await this.api.call("POST", "/driver/notice", { version: notice.version });
    }
    const left = (await this.ping()).ride;
    if (left) await this.post(`/rides/${left.rideId}/${left.phase === "ontrip" ? "complete" : "cancel"}`, { reason: "rider_asked" }).catch(() => {});
    return this.api.call("POST", "/driver/duty", { online: true, position: { x, y } });
  }

  ping() {
    return this.api.call("POST", "/driver/ping", {});
  }

  post(path: string, body: unknown = {}) {
    return this.api.call("POST", `/driver${path}`, body);
  }

  /** Pings every 2 s until [test] holds for the state the app would get; returns that state. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async waitFor(test: (state: any) => boolean, what: string, timeoutMs = 45_000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const s = await this.ping();
      if (test(s)) return s;
      await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`Timed out waiting for the captain: ${what}`);
  }

  goOffline() {
    return this.api.call("POST", "/driver/duty", { online: false }).catch(() => {});
  }
}

/** A rider books a live cab Chennai Central (p1) → T. Nagar (p3), as the apps do; returns the ride (with its PIN). */
export async function bookLiveRide(rider: Actor) {
  const ride = await rider.call("POST", "/rides", { optionId: "mini", pickupId: "p1", dropId: "p3", payment: "upi" });
  if (ride.live?.phase !== "searching") throw new Error(`The ride is not live (featureLiveDrivers off?): ${JSON.stringify(ride)}`);
  return ride;
}
