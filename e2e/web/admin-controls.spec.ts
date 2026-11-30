// S8a (docs/interconnect-test-plan.md): what staff change in the admin panel reaches the website. On admin's own
// screens the owner pauses Holidays, raises the Mini's base fare and adds a coupon; the website then shows the paused
// message, charges the new fare and lists the offer (each within the 30 s cache, as admin promises). Everything is put
// back at the end, whatever happens.
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, Actor, People, WEB, adminSignIn } from "./support";

const PAUSED = "This service is paused for now. Please check back soon.";

/** Reloads [page] until [check] passes: clients see admin changes within the 30 s cache. */
async function eventually(page: Page, check: () => Promise<void>, timeout = 45_000) {
  await expect(async () => {
    await page.reload();
    await check();
  }).toPass({ timeout, intervals: [2_000, 3_000, 5_000] });
}

test("S8a admin → website: a paused service, a new fare and a new offer reach customers", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await Actor.staff();
  const rider = await Actor.person(People.rider);
  const mini = ((await owner.call("GET", "/admin/catalog/rideOption")) as { id: string; data: { name: string; baseFare: number } }[]).find((o) => o.data.name === "Mini")!;
  const code = `E2E${Date.now() % 1_000_000}`;
  // The website's cab page starts from T. Nagar; the test drops at Chennai Central (p3 → p1) and prices the same route.
  const fareOf = async () => ((await rider.call("POST", "/rides/quote", { pickupId: "p3", dropId: "p1", service: "car" })) as { option: { id: string }; fare: number }[]).find((q) => q.option.id === mini.id)!.fare;
  const fareBefore = await fareOf();
  let offerId: string | undefined;

  const admin = await (await browser.newContext()).newPage();
  const site = await (await browser.newContext()).newPage();
  try {
    await adminSignIn(admin, People.staff);

    // 1. Settings → Services: Holidays off, reviewed and saved.
    await admin.goto(`${ADMIN}/settings`);
    await admin.getByRole("tab", { name: /^Services/ }).click().catch(() => {});
    await admin.getByRole("switch", { name: "Holidays" }).click();
    await admin.getByRole("button", { name: "Review and save" }).click();
    await admin.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
    await expect(admin.getByText("Saved. Customers see it within 30 seconds.")).toBeVisible();
    await site.goto(`${WEB}/holidays`);
    await eventually(site, () => expect(site.getByText(PAUSED)).toBeVisible());

    // 2. Catalog → Ride types and fares → Mini: base fare up by ₹7.
    await admin.goto(`${ADMIN}/catalog/edit?kind=rideOption&id=${mini.id}`);
    const base = admin.locator("#f-baseFare");
    await expect(base).toHaveValue(String(mini.data.baseFare));
    await base.fill(String(mini.data.baseFare + 7));
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin).toHaveURL(/\/catalog\/list/);
    await expect.poll(fareOf, { timeout: 45_000, intervals: [2_000, 3_000, 5_000] }).toBeGreaterThan(fareBefore);
    const fareAfter = await fareOf();
    // The website's cab page charges it.
    await site.goto(`${WEB}/cab`);
    await expect(site.getByPlaceholder("Pickup location")).toHaveValue("T. Nagar");
    await site.getByPlaceholder("Where to?").fill("Central");
    await site.getByRole("button", { name: /^Chennai Central/ }).click();
    // The API already prices it (polled above), so the fares the page asks for now carry it.
    await expect(site.getByRole("button", { name: /^Mini/ }).first()).toContainText(`₹${fareAfter.toLocaleString("en-IN")}`);

    // 3. Catalog → Offers and coupons → a new code, visible to customers.
    await admin.goto(`${ADMIN}/catalog/edit?kind=offer`);
    await admin.locator("#f-code").fill(code);
    await admin.locator("#f-title").fill("E2E test offer");
    await admin.locator("#f-description").fill("Made by the interconnect test; removed at the end.");
    await admin.locator("#f-service").selectOption("all");
    await admin.locator("#f-percent").fill("10");
    await admin.locator("#f-maxDiscount").fill("50");
    await admin.locator("#f-minAmount").fill("100");
    await admin.locator("#f-hue").fill("40");
    const visible = admin.getByRole("switch", { name: "Visible to customers" });
    if ((await visible.getAttribute("aria-checked")) !== "true") await visible.click();
    await admin.getByRole("button", { name: "Add offer" }).click();
    await expect(admin).toHaveURL(/\/catalog\/list/);
    offerId = ((await owner.call("GET", "/admin/catalog/offer")) as { id: string; data: { code: string } }[]).find((o) => o.data.code === code)?.id;
    expect(offerId, "the offer was saved").toBeTruthy();
    await site.goto(`${WEB}/offers`);
    await eventually(site, () => expect(site.getByText(code)).toBeVisible());

    // 4. Holidays back on from admin: the website offers it again.
    await admin.goto(`${ADMIN}/settings`);
    await admin.getByRole("tab", { name: /^Services/ }).click().catch(() => {});
    await admin.getByRole("switch", { name: "Holidays" }).click();
    await admin.getByRole("button", { name: "Review and save" }).click();
    await admin.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
    await site.goto(`${WEB}/holidays`);
    await eventually(site, () => expect(site.getByText(PAUSED)).toHaveCount(0));
  } finally {
    // Put everything back through the API, whatever happened above.
    await owner.call("PATCH", "/admin/settings", { serviceTours: true }).catch(() => {});
    await owner.call("PUT", `/admin/catalog/rideOption/${mini.id}`, { data: { ...mini.data, baseFare: mini.data.baseFare } }).catch(() => {});
    if (offerId) await owner.call("DELETE", `/admin/catalog/offer/${offerId}`).catch(() => {});
  }
  await expect.poll(fareOf, { timeout: 45_000, intervals: [2_000, 3_000, 5_000] }).toBe(fareBefore);
});
