// S5 (docs/interconnect-test-plan.md): a Quick parcel booked on the website. The sender books it, hands it to the
// captain with the pickup code, and delivers it with the receiver's code (the demo's simulated captain, played on the
// sender's screen, as the website shows it). Staff see it in admin's parcel queue, the customer app's API sees the same
// parcel, and the public tracking page shows the timeline without the receiver's number, the contents or the code.
import { expect, test } from "@playwright/test";
import { Actor, People, signIn } from "./support";

test("S5 website: Quick parcel booked → handed over → delivered; staff, app and public tracking follow", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const staff = await Actor.staff();
  const sender = await Actor.person(People.rider);
  const contents = `E2E shirts ${Date.now() % 100000}`;
  const receiver = { name: "E2E Receiver", phone: "9111100009" };

  await page.goto("/parcels");
  await signIn(page, People.rider, "E2E Rider");

  // The form: Quick parcel, Chennai Central → T. Nagar, clothes worth ₹1,500.
  await page.getByRole("button", { name: /^Quick parcel/ }).click();
  await page.getByRole("textbox", { name: "Pickup" }).fill("Central");
  await page.getByRole("button", { name: /^Chennai Central/ }).click();
  await page.getByRole("textbox", { name: "Drop" }).fill("Nagar");
  await page.getByRole("button", { name: /^T\. Nagar/ }).click();
  await page.getByRole("group", { name: "Category" }).getByRole("button", { name: "Clothes" }).click();
  await page.getByRole("textbox", { name: "What it's worth (₹)" }).fill("1500");
  await page.getByRole("textbox", { name: "What's inside" }).fill(contents);
  await page.getByRole("textbox", { name: "Receiver's name" }).fill(receiver.name);
  await page.getByRole("textbox", { name: "Receiver's mobile" }).fill(receiver.phone);
  await page.getByRole("checkbox", { name: /described the contents truthfully/ }).check();
  const price = page.getByRole("complementary", { name: "Price" });
  await expect(price.getByText("Total")).toBeVisible();
  await price.getByRole("button", { name: "Continue" }).click();

  // Checkout: UPI (demo), pay.
  // A parcel's details were given on the form, so checkout may open on step 2 straight away.
  const pay = page.getByRole("button", { name: /^Pay ₹/ });
  const toPayment = page.getByRole("button", { name: "Continue to payment" });
  await expect(pay.or(toPayment)).toBeVisible();
  if (await toPayment.isVisible()) await toPayment.click();
  await expect(page.getByRole("button", { name: /^UPI/ })).toHaveAttribute("aria-pressed", "true");
  await pay.click();

  // Booking confirmed, then My Trips: the simulated captain and the pickup code on the sender's screen.
  await expect(page.getByRole("heading", { name: "Booking confirmed!" })).toBeVisible({ timeout: 30_000 });
  const bookingId = (await page.getByText(/^QF[A-Z0-9]{8,}$/).first().innerText()).trim();
  const booking = { id: bookingId };
  await page.getByRole("link", { name: "View my trips" }).click();
  // The new booking's card (opened, or opened by a tap), with the captain and the pickup code the API holds.
  const cardButton = page.getByRole("button", { name: new RegExp(bookingId) });
  await expect(cardButton).toBeVisible();
  if ((await cardButton.getAttribute("aria-expanded")) !== "true") await cardButton.click();
  let parcel = await sender.call("GET", `/bookings/${booking.id}/parcel`);
  expect(parcel.contents ?? contents).toBe(contents);
  await expect(page.getByText("Captain (simulated)")).toBeVisible();
  await expect(page.getByText("Pickup code", { exact: true })).toBeVisible();
  await expect(page.getByText(parcel.pickupOtp, { exact: true })).toBeVisible();

  // Staff see it in admin's queue, without the code.
  const queue = await staff.call("GET", `/admin/parcels?q=${encodeURIComponent(parcel.lr)}`);
  const row = (queue.items as { bookingId: string; state: string }[]).find((r) => r.bookingId === booking.id);
  expect(row, "admin parcel queue lists it").toBeTruthy();
  expect(JSON.stringify(queue)).not.toContain(parcel.pickupOtp);

  // The captain has it: the receiver's code appears for the sender to pass on.
  await page.getByRole("button", { name: "The captain has it (demo)" }).click();
  const deliverBox = page.getByLabel(/type the receiver's code to deliver/i);
  await expect(deliverBox).toBeVisible();
  parcel = await sender.call("GET", `/bookings/${booking.id}/parcel`);
  expect(parcel.state).toBe("in_transit");
  const code = parcel.collectOtp as string;
  expect(code, "the sender holds the receiver's code").toBeTruthy();
  await expect(page.getByText(code, { exact: true }).first()).toBeVisible();

  // Public tracking while it's on the way: the LR, the timeline and first names; no number, contents or code.
  const track = await page.context().newPage();
  await track.goto(`/parcels/track?lr=${encodeURIComponent(parcel.lr)}`);
  await expect(track.getByRole("heading", { name: "Quick parcel in Chennai" })).toBeVisible();
  await expect(track.getByText(parcel.lr, { exact: true })).toBeVisible();
  await expect(track.getByRole("listitem").filter({ hasText: "With the captain" })).not.toContainText("(not yet)");
  const publicText = await track.locator("main").innerText();
  for (const secret of [receiver.phone, contents, code]) expect(publicText).not.toContain(secret);
  await track.close();

  // Deliver with the code: delivered, and the booking completed everywhere.
  await deliverBox.fill(code);
  await page.getByRole("button", { name: "Mark delivered" }).click();
  await expect(deliverBox).toHaveCount(0);
  const delivered = page.getByRole("list", { name: "Parcel timeline" }).getByRole("listitem").filter({ hasText: "Delivered" });
  await expect(delivered).not.toContainText("(not yet)");
  expect((await sender.call("GET", `/bookings/${booking.id}`)).status).toBe("completed");
  expect((await sender.call("GET", `/bookings/${booking.id}/parcel`)).state).toBe("delivered");
  const done = await staff.call("GET", `/admin/parcels?q=${encodeURIComponent(parcel.lr)}&state=all`);
  expect((done.items as { bookingId: string; state: string }[]).find((r) => r.bookingId === booking.id)?.state).toBe("delivered");
  expect(pageErrors, "no uncaught errors on the page").toEqual([]);
});
