// S4c (docs/interconnect-test-plan.md): the admin Captains page follows the world's captain. The partner (through
// `/vendor`) takes the captain off the car: the page gives the same "can't go online" reason QuikFly Captain shows.
// Put back and online (through `/driver`): Online. A rider books a live ride and the captain accepts: On a ride.
// The trip ends: Online again, with one more trip today. Staff set the captain offline from the page, and Captain's
// own state follows.
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, Actor, CaptainActor, People, adminSignIn, bookLiveRide } from "./support";

const CAPTAIN_PHONE = `+91 ${People.captain}`;

test("S4c admin: Captains shows the blocker, Online, On a ride, a trip today; staff set the captain offline", async ({ page }) => {
  const owner = await Actor.staff();
  const partner = await Actor.person(People.partner);
  const rider = await Actor.person(People.rider);
  const captain = await CaptainActor.signIn();

  // The partner's fleet: the world's car and its captain.
  const fleet = await partner.call("GET", "/vendor/fleet");
  const car = fleet.vehicles.find((v: { type: string; status: string }) => v.type === "car" && v.status === "active");
  const driver = fleet.drivers.find((d: { phone: string }) => d.phone === CAPTAIN_PHONE);
  if (!car || !driver) throw new Error("The world has no live car or captain: run world.mjs");
  const assign = (vehicleId: string | null) => partner.call("POST", `/vendor/drivers/${driver.id}/assign`, { vehicleId });
  const central = (await Actor.request("GET", "/config")).places.find((p: { name: string }) => p.name === "Chennai Central");
  const tripsBefore = (await owner.call("GET", "/admin/captains")).captains.find((c: { phone: string }) => c.phone === CAPTAIN_PHONE).tripsToday as number;

  await captain.goOffline();
  await assign(null);
  let rideId: string | undefined;
  let finished = false;
  try {
    await adminSignIn(page, People.staff);
    await page.goto(`${ADMIN}/captains`);
    const card = page.getByRole("listitem").filter({ hasText: CAPTAIN_PHONE });

    // Off the car: the same reason Captain gives, on the captain's card.
    const blocker = (await captain.profile()).blocker as string | null;
    expect(blocker, "Captain says why it can't go online").toBeTruthy();
    await refresh(page);
    await expect(card).toContainText(`Can't go online: ${blocker}`);
    await expect(card).toContainText("No vehicle");
    await expect(card).toContainText("Offline");

    // Back on the car and online at Chennai Central: Online, under the Online filter too.
    await assign(car.id);
    await captain.goOnline(central.x, central.y);
    await refresh(page);
    await expect(card).not.toContainText("Can't go online");
    await expect(card.getByText("Online", { exact: true })).toBeVisible();
    await filter(page, /^Online \(/);
    await expect(card).toBeVisible();
    await filter(page, /^All \(/);

    // A rider books and the captain accepts: On a ride.
    const ride = await bookLiveRide(rider);
    rideId = ride.id as string;
    await captain.waitFor((s) => s.offer?.rideId === rideId, "the offer");
    await captain.post(`/offers/${rideId}/accept`);
    await rider.call("POST", "/bookings", { service: "car", title: "E2E live ride", subtitle: `E2E S4c ${Date.now()}`, payment: "upi", lines: [], rideId });
    await refresh(page);
    await expect(card.getByText("On a ride", { exact: true })).toBeVisible();
    await filter(page, /^On a ride \(/);
    await expect(card).toBeVisible();
    await filter(page, /^All \(/);

    // The trip: arrived, the PIN, done. Online again, one more trip today.
    await captain.post(`/rides/${rideId}/arrived`);
    await captain.post(`/rides/${rideId}/start`, { otp: ride.otp });
    await captain.post(`/rides/${rideId}/complete`);
    finished = true;
    await captain.ping();
    await refresh(page);
    await expect(card.getByText("Online", { exact: true })).toBeVisible();
    await expect(card).toContainText(`Today: ${tripsBefore + 1} trip`);

    // Staff set the captain offline from the page (a phone left open in a parked car): Captain's state follows.
    await card.getByRole("button", { name: "Set offline" }).click();
    await page.getByRole("alertdialog", { name: "Set E2E Captain offline?" }).getByRole("button", { name: "Set offline" }).click();
    await expect(card.getByText("Offline", { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Set offline" })).toHaveCount(0);
    expect((await captain.profile()).duty.online, "Captain is offline").toBe(false);
  } finally {
    // Leave the world as it was: no ride, the captain offline and on the car.
    if (!finished && rideId) await rider.call("POST", `/rides/${rideId}/cancel`).catch(() => {});
    await captain.goOffline();
    await assign(car.id).catch(() => {});
  }
});

/** The page re-reads every 15 s; a person in a hurry presses Refresh. */
async function refresh(page: Page) {
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();
}

/** Picks one of the status filters above the list. */
async function filter(page: Page, name: RegExp) {
  await page.getByRole("radio", { name }).or(page.getByRole("button", { name })).first().click();
}
