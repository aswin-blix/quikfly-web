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
| S1 | Live ride: offer → accept → arrived → PIN → complete | **Captain** | rider books and pays | ⬜ |
| S2 | Live ride, the rider's view: searching → captain coming → on trip → done, receipt | **QuikFly** (customer app) | captain accepts, moves, completes | ⬜ |
| S3 | Partner onboarding: register, documents, staff send a section back, fix, approval, joining fee, agreement, live | **Partner** app, then **admin** | staff decisions / partner steps | ⬜ |
| S4 | Captain readiness: staff assign the driver, Captain signs in, notice, goes online; admin Captains page shows them online; Partner fleet shows "on a ride" | **Captain**, **admin**, **Partner** | the ride | ⬜ |
| S5 | Quick parcel: book on the website, captain picks up and delivers with the code, tracking updates | **website** | captain | ⬜ |
| S6 | Bus parcel: book in the app, counter staff move it in admin, the app's tracking and notifications follow | **QuikFly**, **admin** (counter login) | the other side | ⬜ |
| S7 | Support and SOS: ticket and SOS from the app, staff reply and close in admin, the reply reaches the right inbox only (not Partner/Captain) | **QuikFly**, **admin** | the other side | ⬜ |
| S8 | Admin controls reach clients: a service switched off, a price changed, an offer added → website and app show it after the cache | **admin**, then **website** and **QuikFly** | — | ⬜ |
| S9 | Self-drive rental: book, checklist photos, staff settle the deposit, wallet refund | **QuikFly**, **admin** | — | ⬜ |
| S10 | Released apps keep working: a client without `rides=live` / `services=parcel` gets the old behaviour | contract test | — | ✅ (smoke-admin) |

Order: S1, S2 (the switch the owner turns on next is `featureLiveDrivers`), S4, S3, then S5–S9.

## Steps

1. ✅ Baseline (table above).
2. ⬜ `world.mjs` + the `integration_test` setup (dev dependency, a Simulator runner script, Captain's location).
3. ⬜ S1 and S2.
4. ⬜ S4 and S3.
5. ⬜ S5–S9 (website and admin with Playwright).
6. ⬜ One command to run everything (`npm run e2e`), the results here, and every break found fixed in its own PR.

## How to run (filled in as steps land)

```bash
npm run dev:api                        # local API :8787 (with --test-scheduled for the cron)
node apps/api/scripts/e2e/world.mjs    # builds or reuses the local test world
```
