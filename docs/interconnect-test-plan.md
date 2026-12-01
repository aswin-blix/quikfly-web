# Interconnect test plan: the three apps, the website and admin on one API

Owner's request (2026-11-30): make sure QuikFly, QuikFly Partner, QuikFly Captain, the website and the admin panel work **together** as the project needs, and test it end to end.

## What already exists (baseline, 2026-11-30, local API from `main` `4037e25`)

| Layer | Check | Result |
|---|---|---|
| API, customer side | `npm run smoke` | 351 passed |
| API, every staff and partner/captain handoff | `npm run smoke:admin` (partner review → fleet → Captain sign-in → live ride → parcels → support → SOS → team) | 831 passed |
| Notification routing (each kind to its own app) | `npm run check:push` | 26/26 |
| App code and the API's JSON shapes | `flutter analyze`, `flutter test --dart-define=API_URL=…` (contract test) | clean; 147 passed, 1 skipped |
| Website and admin code | `npm run typecheck` | passed |

So every handoff works **at the API**. What no test covers yet is the **real screens**: a rider tapping through the customer app while a driver taps through Captain, a partner registering in the Partner app while staff review in admin, with each client showing the other's change. That's what this plan adds.

## Approach

**One local world, real screens on one side, a script on the other.**
- `apps/api/scripts/e2e/world.mjs` builds a known world in the local D1 through the API, and only locally:
  - a staff owner;
  - a live partner with a car and a bike;
  - a captain linked to a fixed phone number;
  - a rider with wallet money;
  - the switches the scenarios need (`featureLiveDrivers`, `serviceParcel`) on, with simulated captains off so an offer waits for the real one.

  It prints the world as JSON. Running it again reuses what's there.
- **Apps:** Flutter `integration_test` on the iOS Simulator (same code as Android; the phone stays free). Each test drives one app's screens and plays the other people through the API (Dart `http`, the same calls the other app makes). The Simulator reaches the local API at `127.0.0.1:8787`; Captain's GPS is set with `xcrun simctl location`.
- **Website and admin:** Playwright, at 390 px and desktop, with a script playing the other side.
- Each handoff is tested **in both directions** across the scenarios. For example, Captain's screens with a scripted rider, and the customer app's screens with a scripted captain.

Production is never touched: the world, the switches and every test run only against the local API.

## Scenarios

| # | Flow | Screens under test | Played by script | Status |
|---|---|---|---|---|
| S1 | Live ride: offer → accept → arrived → PIN → complete | **Captain** | rider books and pays | ✅ 2026-11-30 (`captain_live_ride_test.dart`, about 1 min) |
| S2 | Live ride, the rider's view: searching → captain coming → on trip → done, receipt | **QuikFly** (customer app) | captain accepts, arrives, starts with the PIN, completes | ✅ 2026-11-30 (`ride_live_rider_test.dart`, about 50 s) |
| S3 | Partner onboarding: a new owner signs up, fills all six sections (photos through a stand-in for the camera and gallery), submits; staff approve five and send the insurance back with a note; the partner sees the note (and gets the inbox message), fixes it, sends again; staff approve; fee, agreement, sticker request; staff mark the sticker; the app opens the live dashboard with the vehicle. **S3b:** the same review on admin's own screens (Partners → To review → the application: approve on each section's card, Send back with a note, Return for changes, Approve application, Sticker & paint done), with a new partner played through `/vendor` following (the note, `vendor.changes`, live, `vendor.active`) | **Partner** app (S3), **admin** (S3b, 390 px and desktop) | staff decisions / the partner | ✅ 2026-11-30 (`partner_onboarding_test.dart`, about 1 min 50 s; a new number each run); S3b ✅ 2026-12-01 (`e2e/web/admin-partner-review.spec.ts`, about 22 s per width) |
| S4 | Captain readiness: the partner takes the captain off the vehicle → Captain says why and won't go online (admin shows the same reason); put back → online; admin and Partner see them online. Partner assigns the driver on screen; its Drivers tab follows Online → On a ride → Online → offline, and Trips lists the ride. **S4c:** admin's Captains page: the same "can't go online" reason as Captain when off the car, then Online (and under the Online filter), On a ride, Online with one more trip today; staff Set offline and Captain's own state follows | **Captain** (S4a), **Partner** (S4b), **admin** (S4c, 390 px and desktop) | the partner / the captain and a rider | ✅ 2026-11-30 (`captain_readiness_test.dart` 33 s, `partner_captain_status_test.dart` 43 s); S4c ✅ 2026-12-01 (`e2e/web/admin-captains.spec.ts`, about 2 s per width) |
| S5 | Quick parcel: booked on the website (signed in on its own dialog), paid by UPI (demo); My Trips shows the simulated captain and the pickup code; "The captain has it (demo)" brings the receiver's code; delivered with it. Staff's parcel queue follows (never the code), the app's API sees the same parcel, and the public tracking page shows the LR and timeline without the receiver's number, the contents or the code | **website**, 390 px and desktop | staff, the app's API | ✅ 2026-11-30 (`e2e/web/quick-parcel.spec.ts`, about 10 s per width) |
| S6 | Bus parcel. **S6a:** booked in the app (signed in at checkout, demo UPI); counter logins at each end (made by the owner, `role: counter`) receive, load, reach, shelve and hand it over through the admin API; the app's parcel screen follows each move (pull to refresh; it re-reads every 30 s by itself), shows the collection code when ready and drops it once collected; a counter can't make the other end's move; a wrong code is refused; the inbox has `parcel.ready` and never the code. **S6b:** the same moves on admin's own screens, each counter in its own browser, with the sender's API following; staff never see the code | **QuikFly** (S6a), **admin** with counter logins (S6b), 390 px and desktop | the counters / the sender | ✅ 2026-11-30 (`parcel_bus_test.dart` 47 s; `e2e/web/admin-counter-parcel.spec.ts` 3 s per width) |
| S7 | Support and SOS. **S7a:** during a live ride (captain scripted) the rider presses SOS on screen; staff see the alert with the ride's real captain and the same reference, take it on and close it; after the ride the rider opens a ticket about that booking (Account → Help centre → My support tickets → New ticket); staff reply; the reply shows in the app's thread, the inbox has a `support.reply` (a customer kind, so Partner and Captain leave it out), and the rider closes it. **S7b:** staff do it on admin's own screens (SOS: I'm on it → Being handled → Close with a note; Support: Send reply → Answered → Close), with the rider's thread and inbox following. Both leave nothing open | **QuikFly** (S7a), **admin** (S7b), 390 px and desktop | staff / the rider and the captain | ✅ 2026-11-30 (`support_sos_test.dart` 59 s; `e2e/web/admin-support-sos.spec.ts` 2 s per width) |
| S8 | Admin controls reach clients. **S8a:** on admin's own screens the owner pauses Holidays (Settings → Review and save), raises the Mini's base fare by ₹7 (Catalog → Ride types and fares) and adds a coupon (Catalog → Offers and coupons); the website shows the paused message on /holidays, prices the Mini at the new fare on /cab and lists the coupon on /offers; Holidays back on reopens the page. **S8b:** staff pause Holidays and add a coupon through the admin API; when the app comes back to the front it drops the Holidays tile and lists the coupon, and after staff undo both the tile is back and the coupon gone. Both put everything back, whatever happens | **admin** and **website** (S8a, 390 px and desktop), **QuikFly** (S8b) | — / staff | ✅ 2026-11-30 (`e2e/web/admin-controls.spec.ts` 4 s per width; `admin_controls_test.dart` 7 s) |
| S9 | Self-drive rental. **S9a:** staff top up the rider's wallet (admin API); the rider books a 24-hour Swift from the wallet (API, so the pickup is within the hour the app lets them start); on screen: My Trips → Start rental → five pickup photos and the odometer → End rental → five return photos, 84 km later and a quarter tank short; staff see the fuel deduction and settle; the rental screen shows the settlement and the rest of the deposit is back in the wallet. **S9b:** the same rental by API, settled on admin's booking page with a ₹300 damage charge and a note; the rider's settlement is itemised, the wallet gets the rest of the deposit, and the rider is told | **QuikFly** (S9a), **admin** (S9b, 390 px and desktop) | staff / the rider | ✅ 2026-11-30 (`rental_self_drive_test.dart` 1 min 10 s; `e2e/web/admin-rental-settle.spec.ts` 2 s per width) |
| S10 | Released apps keep working: a client without `rides=live` / `services=parcel` gets the old behaviour | contract test | — | ✅ (smoke-admin) |

Order: S1, S2 (the switch the owner turns on next is `featureLiveDrivers`), S4, S3, then S5–S9.

## Steps

1. ✅ Baseline (table above).
2. ✅ `world.mjs`, `integration_test` (dev dependency), helpers in `integration_test/support/world.dart`, and the runner `apps/mobile/tool/e2e.sh`. Captain uses a demo location (no GPS on the Simulator).
3. ✅ S1 (and finding 1 fixed) and S2: the customer app's screens during a live ride, with the captain played through `/driver` (`CaptainActor` in `integration_test/support/world.dart`: notice, online at a demo location, pings like the app so dispatch counts it reachable).
4. ✅ S4 (finding 2 fixed) and S3. The camera and gallery are a stand-in in tests (`integration_test/support/photos.dart`: the iOS photo picker is outside Flutter), so the photo itself is the only part not picked by hand.
5. ✅ S5–S9 (Playwright set up: `e2e/`, `npm run e2e:web`; it starts the website on :3200 and admin on :3300), and on 2026-12-01 the two admin pages S3 and S4 had checked only through the API: partner review (S3b) and Captains (S4c).
6. ✅ One command runs everything: `npm run e2e` (`scripts/e2e.sh`: the Simulator tests, then the browser tests; both run even if the first fails). Results below. Every break found so far is fixed (findings 1 and 2); the observations under Findings wait for the owner.

### Resume (next session)

1. Start the local API in the background: `cd apps/api && npx wrangler dev --port 8787 --test-scheduled`.
2. `SIM=CEE0DC2E-31E3-4E22-B771-5828E3A44A94 npm run e2e` (give the full UDID of the iPhone 18 Pro Simulator; the default may pick a new model): the nine Simulator tests (about 12 min with the flavor builds), then the browser tests (about 1.5 min; starts the website and admin itself).
3. What's left is the owner's: the observations under Findings, and a real-phone pass (needs `.e2e` package names first, see "The phone").

Results on 2026-12-01 (`npm run e2e`, branch `e2e/admin-partner-captains` on main `5af0e5c`): Simulator 9/9 (S8b 7 s, S1 49 s, S4a 28 s, S6a 47 s, S4b 38 s, S3 1 min 46 s, S9a 1 min 10 s, S2 44 s, S7a 59 s); browser 14/14 in 1.6 min (S3b, S4c, S5, S6b, S7b, S8a and S9b at 390 px and desktop).

## How to run

```bash
npm run dev:api                                   # local API :8787 (or: cd apps/api && npx wrangler dev --port 8787 --test-scheduled)
apps/mobile/tool/e2e.sh captain_live_ride         # builds or reuses the world, boots a Simulator, runs one test
apps/mobile/tool/e2e.sh                           # every test; SIM=<full udid> picks the Simulator (use the iPhone 18 Pro:
                                                  # the default is the first iPhone listed, which may be a new model)
```

The test's file name says which app it drives (`captain_…`, `partner_…`, anything else = the customer app). The world uses production's offer timing (15 s to answer, 20 s to reach the phone) and saves the settings it changes; `tool/e2e.sh` puts them back after the run (`world.mjs --reset`).

```bash
SIM=<full udid> npm run e2e                       # everything: the Simulator tests (npm run e2e:app), then the browser tests
npm run e2e:web                                   # the website and admin tests at 390 px and desktop; starts the website on :3200, admin on :3300
npx playwright test -c e2e quick-parcel --project=phone   # one file at one width
```

Quick parcels have **no real captain yet**: the API gives each one a simulated captain (`services/parcels/courier.ts`, "Partner drivers don't carry parcels yet"), and the sender confirms the pickup and the delivery on their own screen. S5 tests that demo as the website shows it; parcels through QuikFly Captain would be new work.

**The phone:** the owner's Android phone holds the released apps, signed in to production. A test build has the same package names with a different signing key, so installing one would remove them. A real-device pass needs separate test package names first (for example `com.quikfly.app.e2e`), so test builds sit beside the released ones. That's planned for after S1–S9 on the Simulator.

## Findings

Observations, not fixed (no change asked for yet):
- **The app's parcel screen re-reads only every 30 s** (`ParcelRules.poll`): a sender watching it waits up to half a minute to see a counter's move (pull to refresh shows it at once). S6a.
- **Quick parcels have no real captain yet**: the API gives each a simulated one and the sender confirms both hand-offs (see "How to run"). S5.
- **The website's pickup code** (`components/parcel/CourierSteps.tsx`) puts its spoken label in an `aria-label` on a `<p>`, which screen readers don't announce; the visible "Pickup code" heading above it still reads first. S5.
- **The local D1 holds old open SOS alerts and support tickets** from earlier smoke and contract runs (not from these tests, which close what they open). Close them before `npm run smoke`.


1. ✅ **Fixed and deployed 2026-11-30 (#198; API `3b877df5`, migration `0038`; the 5 s no-push heartbeat ships with the next app release): the time to answer now starts when the offer shows, with a separate time to reach the phone; see [driver-app-plan.md → Offer delivery](driver-app-plan.md#offer-delivery-2026-11-30).** S1 now runs with production's 15 s and passes: the offer showed 5 s after booking. Original finding: **offers can be missed without push** (S1, 2026-11-30). An offer is open for `driverOfferSeconds` (production: **15 s**) from booking. Captain is woken at once by push, but without push (no Firebase file in the build, notifications refused, iPhone builds today) it sees an offer only at its next heartbeat, every `pingIdleSeconds` = **15 s** while waiting. Measured: booked 16:46:20, offer first seen 16:46:35. At production's values a captain without push sees an offer with 0 s left, or never. Options:
   - raise `driverOfferSeconds` to 25–30 s (Admin → Settings, no release; riders wait a little longer when a captain doesn't answer);
   - or lower `pingIdleSeconds` to about 5 s (needs an app release; about 3× the requests per online captain against the free plan's 100,000 a day);
   - or both, moderately: 25 s offers and 8 s heartbeats.
2. ✅ **Fixed 2026-11-30 (ships with the next app release): the Partner home's date range overflowed on a phone** (S4b). Beside the revenue figures the range label ("Mon, 1 Nov – Mon, 30 Nov" and two icons) had about 198 px and ran 21–23 px past the edge (Flutter's yellow-and-black overflow stripe). It now wraps (`RangeBar`, `lib/partner/money_screens.dart`).
