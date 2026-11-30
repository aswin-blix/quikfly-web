// S6b (docs/interconnect-test-plan.md): counter staff move a bus parcel through the admin panel's own screens, each at
// their own end (real `counter` logins). The sender (the world's rider, booking through the API as the app does) sees
// every move, gets the collection code when it's ready, and the parcel is handed over for that code.
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, Actor, People, adminSignIn, bookBusParcel, counterLogin } from "./support";

test("S6b admin: counters receive, load, reach, shelve and hand over a bus parcel; the sender follows", async ({ browser }) => {
  const owner = await Actor.staff();
  const sender = await Actor.person(People.rider);
  const { booking, parcel } = await bookBusParcel(sender, `E2E papers ${Date.now() % 100000}`);
  const operatorId = parcel.legs.find((l: { kind: string }) => l.kind === "bus").operatorId as string;
  const state = async () => (await sender.call("GET", `/bookings/${booking.id}/parcel`)).state as string;

  // Each counter in its own browser, as two people at two counters.
  const origin = await (await browser.newContext()).newPage();
  const destination = await (await browser.newContext()).newPage();
  await adminSignIn(origin, await counterLogin(owner, operatorId, parcel.from));
  await adminSignIn(destination, await counterLogin(owner, operatorId, parcel.to));

  // The sending counter finds it in its queue by LR.
  await origin.goto(`${ADMIN}/parcels`);
  await origin.getByRole("textbox", { name: "Search parcels" }).fill(parcel.lr);
  await origin.getByRole("link").filter({ hasText: parcel.lr }).first().click();
  await expect(origin.getByRole("heading", { name: "Counter actions" })).toBeVisible();

  const act = async (page: Page, label: string, code?: string) => {
    await page.getByRole("button", { name: label, exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    if (code) await dialog.getByLabel("Receiver's code").fill(code);
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };

  await act(origin, "Receive at counter");
  expect(await state()).toBe("at_counter");
  await act(origin, "Load on bus");
  expect(await state()).toBe("on_bus");
  await expect(origin.getByText("The other counter makes the next move.")).toBeVisible();

  // The collecting counter: off the bus, on the shelf.
  await destination.goto(`${ADMIN}/parcels/view?id=${encodeURIComponent(booking.id)}`);
  await expect(destination.getByRole("button", { name: "Load on bus", exact: true })).toHaveCount(0);
  await act(destination, "Mark reached");
  expect(await state()).toBe("reached");
  await act(destination, "Ready for collection");
  const ready = await sender.call("GET", `/bookings/${booking.id}/parcel`);
  expect(ready.state).toBe("ready");
  expect(ready.collectOtp, "the sender holds the code").toBeTruthy();
  // Staff never see the code.
  await expect(destination.getByText(ready.collectOtp, { exact: true })).toHaveCount(0);

  // A wrong code is refused; the right one hands it over.
  await destination.getByRole("button", { name: "Hand over", exact: true }).click();
  const dialog = destination.getByRole("alertdialog");
  await dialog.getByLabel("Receiver's code").fill(ready.collectOtp === "000000" ? "111111" : "000000");
  await dialog.getByRole("button", { name: "Hand over", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That code isn't right.");
  await dialog.getByLabel("Receiver's code").fill(ready.collectOtp);
  await dialog.getByRole("button", { name: "Hand over", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(destination.getByText("Nothing left to do.")).toBeVisible();

  expect(await state()).toBe("collected");
  expect((await sender.call("GET", `/bookings/${booking.id}`)).status).toBe("completed");
  const inbox = (await sender.call("GET", "/me/notifications")).items as { kind: string; body: string }[];
  for (const kind of ["parcel.ready", "parcel.collected"]) expect(inbox.some((n) => n.kind === kind), `inbox: ${kind}`).toBe(true);
  expect(JSON.stringify(inbox)).not.toContain(ready.collectOtp);
});
