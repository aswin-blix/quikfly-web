// S3b (docs/interconnect-test-plan.md): staff review a partner application on admin's own screens. A new owner (a new
// number each run, played through `/vendor`, the calls QuikFly Partner makes) fills all six sections and sends them;
// staff find it under Partners → To review, approve five sections, send the insurance back with a note and return
// the application. The partner sees the note and a `vendor.changes` message, sends a new photo; staff approve the
// rest and the application; the partner pays the fee (demo), accepts the agreement and asks for the sticker; staff
// mark it done and the partner and the vehicle are live, with a `vendor.active` message.
import { expect, test } from "@playwright/test";
import { ADMIN, Actor, People, adminSignIn, dayOffset, putPhoto } from "./support";

const NOTE = "The insurance photo is blurry. Please retake it in daylight.";

test("S3b admin: review a partner application, send one section back, approve, go live; the partner's side follows", async ({ page }) => {
  // The partner's side: a new owner fills every section and sends the application.
  const phone = "7" + String(Date.now()).slice(-9);
  const name = `E2E Applicant ${phone.slice(-4)}`;
  const reg = `TN${10 + Math.floor(Math.random() * 89)}QF${1000 + Math.floor(Math.random() * 8999)}`;
  const partner = await Actor.person(phone);
  try {
    await partner.call("PATCH", "/me", { name });
    await partner.call("POST", "/vendor");
    await partner.call("PUT", "/vendor/sections/vehicle", { city: "Chennai", type: "car", fuel: "petrol_diesel", regNumber: reg, purchaseDate: dayOffset(-400) });
    await partner.call("PUT", "/vendor/sections/bank", { holder: name, account: "998877665544", ifsc: "HDFC0001234" });
    await partner.call("PUT", "/vendor/sections/rc", { ownerName: name, validTill: dayOffset(400) });
    await partner.call("PUT", "/vendor/sections/insurance", { insurer: "E2E General", policyNumber: "E2E-55667788", validTill: dayOffset(300) });
    await partner.call("PUT", "/vendor/sections/audit", { date: dayOffset(2), slot: "morning" });
    for (const doc of ["photo", "rc", "insurance"]) await putPhoto(partner, `/vendor/documents/${doc}`);
    expect((await partner.call("POST", "/vendor/submit")).status).toBe("submitted");

    // Staff: Partners → To review → the application.
    await adminSignIn(page, People.staff);
    await page.goto(`${ADMIN}/vendors`);
    await page.getByRole("link").filter({ hasText: name }).click();
    await expect(page).toHaveURL(/\/vendors\/view\?id=/);
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    const section = (label: string) => page.getByRole("region", { name: label });

    // Approve five sections on their cards (the audit's button says "Audit passed").
    for (const [label, button] of [
      ["City & vehicle details", "Approve"], ["Profile photo", "Approve"], ["Bank account details", "Approve"],
      ["Vehicle registration certificate", "Approve"], ["Vehicle audit", "Audit passed"],
    ]) {
      await section(label).getByRole("button", { name: button, exact: true }).click();
      await expect(section(label)).toContainText("Approved");
    }
    // The application can't be approved with a section left.
    await expect(page.getByRole("button", { name: "Approve application" })).toBeDisabled();

    // Send the insurance back with a note, then return the application.
    await section("Vehicle insurance").getByRole("button", { name: "Send back" }).click();
    const sendBack = page.getByRole("alertdialog", { name: "Send back: Vehicle insurance" });
    await sendBack.getByLabel("What needs changing (the partner sees this)").fill(NOTE);
    await sendBack.getByRole("button", { name: "Send back" }).click();
    await expect(section("Vehicle insurance")).toContainText("Sent back");
    await expect(section("Vehicle insurance")).toContainText(`Note to partner: ${NOTE}`);
    await page.getByRole("button", { name: "Return for changes" }).click();
    await page.getByRole("alertdialog", { name: "Return for changes?" }).getByRole("button", { name: "Return to partner" }).click();
    await expect(page.getByRole("status")).toContainText("Returned");
    await expect(page.getByText("Being filled", { exact: true })).toBeVisible();

    // The partner's app: the note on the section and a message saying what to fix (a partner kind, so only
    // QuikFly Partner lists it).
    const back = (await partner.call("GET", "/vendor")).application;
    expect(back.status).toBe("draft");
    expect(back.sections.insurance).toMatchObject({ state: "changes", note: NOTE });
    expect(back.sections.rc.state).toBe("approved");
    const told = ((await partner.call("GET", "/me/notifications")).items as { kind: string; body: string }[]).find((n) => n.kind === "vendor.changes");
    expect(told?.body, "vendor.changes names the insurance").toMatch(/insurance/i);

    // The partner sends a new photo and the application again.
    await putPhoto(partner, "/vendor/documents/insurance");
    expect((await partner.call("POST", "/vendor/submit")).status).toBe("submitted");

    // Staff: the insurance is back to review, the rest stay approved; approve it and the application.
    await page.reload();
    await expect(section("Vehicle insurance")).toContainText("To review");
    await expect(section("Vehicle registration certificate")).toContainText("Approved");
    await section("Vehicle insurance").getByRole("button", { name: "Approve", exact: true }).click();
    await expect(section("Vehicle insurance")).toContainText("Approved");
    await page.getByRole("button", { name: "Approve application" }).click();
    await page.getByRole("alertdialog", { name: "Approve this application?" }).getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Onboarding", { exact: true })).toBeVisible();
    const onboarding = section("Onboarding (step 2)");
    await expect(onboarding).toContainText("Not accepted yet");
    await expect(page.getByRole("button", { name: "Sticker & paint done: go live" })).toBeDisabled();

    // The partner's app: the joining fee (demo), the agreement, the sticker request.
    const app = (await partner.call("GET", "/vendor")).application;
    expect(app.status).toBe("onboarding");
    if (app.onboarding.fee) await partner.call("POST", "/vendor/onboarding/payment");
    await partner.call("POST", "/vendor/onboarding/agreement", { name, accept: true });
    await partner.call("POST", "/vendor/onboarding/sticker");

    // Staff see the agreement and the request, and mark the sticker done: the partner is live.
    await page.reload();
    await expect(onboarding).toContainText(`Accepted by ${name}`);
    await expect(onboarding).toContainText("Requested");
    await page.getByRole("button", { name: "Sticker & paint done: go live" }).click();
    await page.getByRole("alertdialog", { name: "Sticker and paint done?" }).getByRole("button", { name: "Go live" }).click();
    await expect(page.getByRole("status")).toContainText("The partner is live.");
    await expect(page.getByText("Live", { exact: true }).first()).toBeVisible(); // the status badge (the fleet card says Live too)
    await expect(section("Money")).toBeVisible();

    // The partner's app opens the live dashboard: the application and the vehicle are live, and they were told.
    expect((await partner.call("GET", "/vendor")).application.status).toBe("active");
    const fleet = await partner.call("GET", "/vendor/fleet");
    expect(fleet.vehicles.find((v: { regNumber: string }) => v.regNumber === reg)?.status).toBe("active");
    const kinds = ((await partner.call("GET", "/me/notifications")).items as { kind: string }[]).map((n) => n.kind);
    expect(kinds).toContain("vendor.active");
  } finally {
    // A test partner each run: close its account so lists stay readable (the same as smoke-admin).
    await partner.call("POST", "/me/delete", { otp: People.otp }).catch(() => {});
  }
});
