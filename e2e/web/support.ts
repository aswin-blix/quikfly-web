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
