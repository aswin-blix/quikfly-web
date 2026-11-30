// S9b (docs/interconnect-test-plan.md): staff settle a self-drive deposit on the admin panel's own booking page. The
// rider (the world's rider, through the API calls the app makes) books from the wallet after a staff top-up, takes the
// five pickup photos, drives 84 km, returns with the five return photos; staff compare the photos, add a damage charge
// with a note and settle. The rider's rental shows the itemised settlement and the rest of the deposit is back in the
// wallet.
import { expect, test } from "@playwright/test";
import { ADMIN, Actor, People, adminSignIn, indiaTime, putPhoto } from "./support";

const SIDES = ["front", "back", "left", "right", "odometer"];

test("S9b admin: a returned rental settled with a damage charge; the rider's rental and wallet follow", async ({ page }) => {
  const owner = await Actor.staff();
  const rider = await Actor.person(People.rider);

  // The rider's side: top-up by staff, a 24-hour Swift from the wallet, the pickup and return checklists.
  const quote = await Actor.request("POST", "/quotes", { service: "rent", carId: "rc1", mode: "self", start: indiaTime(10), end: indiaTime(10 + 24 * 60), kmPlan: "limited", protection: "standard", doorstep: false });
  let me = await rider.call("GET", "/auth/me");
  if (me.walletBalance < quote.total) await owner.call("POST", `/admin/customers/${me.id}/wallet`, { amount: quote.total - me.walletBalance + 100, reason: "E2E test: rental top-up" });
  const booking = await rider.call("POST", "/bookings", { service: "rent", title: "Maruti Swift · self-drive", subtitle: "E2E rental", payment: "wallet", lines: [], quoteId: quote.id });
  let settled = false;
  try {
    for (const side of SIDES) await putPhoto(rider, `/bookings/${booking.id}/rental/photos/pickup/${side}`);
    await rider.call("POST", `/bookings/${booking.id}/rental/start`, { odometerKm: 30000, fuel: 8 });
    for (const side of SIDES) await putPhoto(rider, `/bookings/${booking.id}/rental/photos/return/${side}`);
    await rider.call("POST", `/bookings/${booking.id}/rental/return`, { odometerKm: 30084, fuel: 8 });
    const walletBefore = (await rider.call("GET", "/auth/me")).walletBalance as number;

    // Staff: the booking page shows both checklists and the settlement form.
    await adminSignIn(page, People.staff);
    await page.goto(`${ADMIN}/bookings/view?id=${encodeURIComponent(booking.id)}`);
    await expect(page.getByRole("heading", { name: "Settle the deposit" })).toBeVisible();
    await expect(page.getByText("30,084").or(page.getByText("30084")).first()).toBeVisible();
    await page.getByLabel(/^Damage \(₹/).fill("300");
    await page.getByLabel("What for (shown to the customer)").fill("New scratch on the rear bumper");
    await page.getByRole("button", { name: "Settle and complete" }).click();
    await expect(page.getByText("Deposit settled and booking completed.")).toBeVisible();
    settled = true;

    // The rider: an itemised settlement with the damage, the rest of the deposit in the wallet, the booking completed.
    const rental = await rider.call("GET", `/bookings/${booking.id}/rental`);
    expect(rental.state).toBe("settled");
    expect(rental.settlement.kmDriven).toBe(84);
    expect(rental.settlement.damageNote).toBe("New scratch on the rear bumper");
    expect(JSON.stringify(rental.settlement.lines)).toContain("300");
    expect(rental.settlement.depositReturned).toBe(rental.settlement.deposit - rental.settlement.deductions);
    me = await rider.call("GET", "/auth/me");
    expect(me.walletBalance).toBe(walletBefore + rental.settlement.depositReturned);
    expect((await rider.call("GET", `/bookings/${booking.id}`)).status).toBe("completed");
    const inbox = (await rider.call("GET", "/me/notifications")).items as { kind: string }[];
    expect(inbox.some((n) => n.kind === "booking.deposit_returned"), "the rider is told").toBe(true);
  } finally {
    // A failed run mustn't leave a rental waiting (a booked one can still be cancelled).
    if (!settled) await rider.call("POST", `/bookings/${booking.id}/cancel`, {}).catch(() => {});
  }
});
