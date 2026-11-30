// S7b (docs/interconnect-test-plan.md): staff handle an SOS and a support ticket on the admin panel's own screens.
// The rider (the world's rider, through the API calls the app makes) presses SOS and opens a ticket; staff see the
// alert, take it on and close it with a note, then reply to the ticket and close it. The reply reaches the rider's
// thread and inbox as a customer `support.reply` (never a `vendor.*` or `driver.*` kind, so QuikFly Partner and
// Captain leave it out).
import { expect, test } from "@playwright/test";
import { ADMIN, Actor, People, adminSignIn } from "./support";

test("S7b admin: SOS taken on and closed, ticket answered and closed; the rider's app side follows", async ({ page }) => {
  const owner = await Actor.staff();
  const rider = await Actor.person(People.rider);
  const tag = `E2E ${Date.now() % 1_000_000}`;

  // The rider's side: an SOS from the safety sheet and a ticket.
  const sos = await rider.call("POST", "/me/sos", { note: `${tag}: driver took a wrong turn` });
  const ticket = await rider.call("POST", "/me/tickets", { topic: "booking", message: `${tag}: my driver was late, please check` });
  let cleanup = true;
  try {
    // Staff were alerted.
    const alerts = await owner.call("GET", "/admin/alerts");
    expect(JSON.stringify(alerts.items)).toContain("sos.raised");

    await adminSignIn(page, People.staff);

    // SOS alerts: the rider's alert, "I'm on it", then closed with what was done.
    await page.goto(`${ADMIN}/sos`);
    const card = page.getByRole("listitem").filter({ hasText: sos.id });
    await expect(card).toContainText("driver took a wrong turn");
    await card.getByRole("button", { name: "I'm on it" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: sos.id })).toHaveCount(0); // moved to "Being handled"
    await page.getByRole("radio", { name: "Being handled" }).or(page.getByRole("button", { name: "Being handled" })).first().click();
    const handling = page.getByRole("listitem").filter({ hasText: sos.id });
    await expect(handling).toContainText("Picked up by");
    await handling.getByRole("button", { name: "Close with a note" }).click();
    await page.getByLabel("What happened").fill("Called the rider: safe, the driver took a diversion.");
    await page.getByRole("button", { name: "Close alert" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: sos.id })).toHaveCount(0);
    expect((await owner.call("GET", `/admin/sos/${sos.id}`)).status).toBe("closed");

    // Support: open the ticket, reply.
    await page.goto(`${ADMIN}/support`);
    const row = page.getByRole("button").filter({ hasText: `${tag}: my driver was late` });
    await row.click();
    const reply = `${tag}: sorry about the delay; we've added credits to your wallet.`;
    await page.getByLabel(/^Reply \(the customer sees it/).fill(reply);
    await page.getByRole("button", { name: "Send reply" }).click();
    await expect(row).toHaveCount(0); // answered: off the open list

    // The rider's app side: the reply in the thread and the inbox, as a customer kind.
    const thread = await rider.call("GET", `/me/tickets/${ticket.id}`);
    expect(JSON.stringify(thread)).toContain(reply);
    const inbox = (await rider.call("GET", "/me/notifications")).items as { kind: string; body?: string }[];
    const note = inbox.find((n) => n.kind === "support.reply");
    expect(note, "support.reply in the rider's inbox").toBeTruthy();
    expect(note!.kind.startsWith("vendor.") || note!.kind.startsWith("driver.")).toBe(false);

    // Staff close it from the Answered tab.
    await page.getByRole("radio", { name: "Answered" }).or(page.getByRole("button", { name: "Answered" })).first().click();
    await page.getByRole("button").filter({ hasText: `${tag}: my driver was late` }).click();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button").filter({ hasText: `${tag}: my driver was late` })).toHaveCount(0);
    expect((await rider.call("GET", `/me/tickets/${ticket.id}`)).status).toBe("closed");
    cleanup = false;
  } finally {
    // Leave nothing open (the smoke test counts open SOS alerts).
    if (cleanup) {
      await owner.call("POST", `/admin/sos/${sos.id}/close`, { reason: "E2E cleanup" }).catch(() => {});
      await owner.call("POST", `/admin/support/${ticket.id}/close`, {}).catch(() => {});
    }
  }
});
