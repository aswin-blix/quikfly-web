# Prompt: complete product and production-readiness audit

Written 2026-11-29 at the owner's request, to start in a new chat (Claude Code, at the repo root, on the owner's Mac). Every path, script and flag below was checked against the repo that day. Paste everything below the line.

---

You are auditing QuikFly before a beta release: an Indian travel super app in one npm-workspaces monorepo (Cloudflare Worker API on D1, a Next.js website and admin panel, three Flutter apps: QuikFly, QuikFly Partner and QuikFly Captain). The audit has three goals:

1. **Find real defects** (security, money, data integrity, privacy, cross-client parity, UI), each one proved.
2. **Measure health**: every automated check, with exact counts.
3. **List what must replace the demo and free-tier stand-ins** before a public launch, with effort.

An audit that reports 15 proved issues beats one that reports 80 guesses. Precision matters more than volume.

## 0. Hard rules (read before anything else)

- **Local only.** Never deploy, never run anything with `--remote`, never call `api.quikfly.in`, `quikfly.in`, `admin.quikfly.in` or any `*.workers.dev` address, never run a smoke script against production, and never set Wrangler secrets. If a check seems to need production, record it as "needs the owner" and move on.
- **No code changes, no git writes.** Don't edit tracked files, commit, push, branch or open a PR. The only files you write are your report files (section 6) and throwaway scripts in a scratch folder outside the repo.
- **The repo is public.** Exploitable details (how to bypass auth, read another user's data, get money for free) must never go into a tracked file. Section 6 says where they go.
- **Prove every finding.** Each one needs `file:line` and evidence: a failing command, a curl sequence against the local API, a test output, or a quoted code path that shows the defect with no guard elsewhere. Before reporting a finding, try to disprove it: look for the guard in the middleware, the service, a SQL `WHERE` condition, or a check in `packages/shared`. If you can't prove it or disprove it, put it under "Unconfirmed" with what would settle it.
- **Don't report decisions as bugs.** Read `docs/decisions.md` first. A trade-off recorded there (free tier, demo OTP, simulated payments, `ALLOWED_ORIGINS = *`, unaudited reading of one's own alerts, and so on) goes into the pre-launch gaps (section 5), naming the decision's date.
- **Treat this prompt's specific claims as things to verify, not facts.** Where it says "X should hold", check X in the code. If the code or docs disagree with this prompt, the code wins; say so in the report.
- **When a command fails,** read the error, make one reasonable fix to the environment (port, missing migration, wrong folder), then run it again. If it still fails, record the exact error and the cause you suspect, and continue. Don't stop the whole audit for one tool.

## 1. Read first (in full)

`AGENTS.md` (rules, map, and above all **Gotchas**), `docs/roadmap.md` (the "Start here" section and every 🔄/⬜ item), `docs/decisions.md`, `docs/operations.md`, `docs/privacy.md`, `docs/driver-app-plan.md`, `docs/parcel-service-plan.md` (sections 10–11), `apps/api/README.md`, `apps/web/README.md`, `apps/admin/README.md`, `apps/mobile/README.md`.

Then write a one-page map for yourself (it isn't output): services, clients, the switches that are on in production (from the roadmap: `serviceParcel` on, `featureLiveDrivers` off but about to be turned on, `captainSelfSignup` off) and the trust boundaries (customer token, staff token and role, captain = customer account linked by `user_id`, counter staff scoped to an operator and a city).

## 2. Local environment (in this order)

```bash
npm install
npm run db:migrate:local
```

Start the API in the background and keep it running. It must run from `apps/api`; `--test-scheduled` exposes `/__scheduled` so you can trigger the minute cron by hand:

```bash
cd apps/api && npx wrangler dev --port 8787 --test-scheduled
```

If 8787 is taken, use another port (8791 and up) and use that port everywhere below. Don't kill processes you didn't start.

You don't need to create an admin by hand. `smoke-admin.mjs` with no credentials runs in local mode, creates its own test admins of every role, and also checks roles and lockout. For the UI sweep you need one owner login:

```bash
cd apps/api && node scripts/create-admin.mjs --local audit@quikfly.test "Audit" owner Audit-Pass-2026
```

(Roles are `owner|operations|content`; the password must be at least 10 characters. Counter staff are created from admin → Team.)

Never create `apps/web/.env.local`. Give `NEXT_PUBLIC_API_URL` on the command line, because a plain `next build` otherwise takes the **production** API from `.env.production`.

## 3. Automated health checks

Run each command and record the exact pass/fail/skip counts, every warning, and how long it took. Save the full output of each run to the scratch folder and quote the relevant lines in the report.

| # | Command (repo root unless stated) | What it proves |
|---|---|---|
| 1 | `npm run typecheck` | TypeScript across shared, api, web and admin; also prints untranslated-string warnings |
| 2 | `npm run i18n:strict` | Translation completeness. **Expected to fail** until the feature freeze (decisions/roadmap): report the counts, not a bug |
| 3 | `node apps/api/scripts/smoke.mjs http://127.0.0.1:8787/v1`, run **twice** | Customer endpoints; the second run shows whether it's re-runnable on an existing database |
| 4 | `node apps/api/scripts/smoke-admin.mjs http://127.0.0.1:8787/v1` (no credentials = local mode) | Admin endpoints, roles, lockout, the counter role's scope, the live-captain flow |
| 5 | `npm run check:push` | The cron's push SQL matches `pushAppsForKind` for every notification kind |
| 6 | `curl -s "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"` twice, then look at the API log | The cron runs cleanly and is idempotent (no duplicate notifications or pushes) |
| 7 | `npm run build` | API dry-run bundle, website and admin static exports (builds against the production URL but makes no requests to it; only build success matters here) |
| 8 | `cd apps/web && npm run build:demo` then `NEXT_PUBLIC_DEMO_PARCELS=1 npm run build:demo` | The single-file demo builds (mock API), with parcels off and on |
| 9 | `npm audit --omit=dev` (root) | Known vulnerabilities in production dependencies; report high and critical with the package path |
| 10 | Flutter, through fvm on this Mac (Flutter **3.47.9**; don't upgrade): `cd apps/mobile && fvm flutter analyze && fvm flutter test --dart-define=API_URL=http://127.0.0.1:8787/v1` | All app tests, including the contract test against the local API, route isolation (`partner_routes_test`, `captain_routes_test`), notification scope and the privacy gate |
| 11 | `cd apps/mobile/android && ./gradlew :app:processCustomerReleaseMainManifest :app:processPartnerReleaseMainManifest :app:processCaptainReleaseMainManifest` (task names may differ: list them with `./gradlew :app:tasks --all \| grep -i manifest`), then search the merged manifests under `app/build/intermediates` | Location permissions and the geolocator service exist **only** in Captain after merging. Source manifests use `tools:node="remove"`, so only the merged ones count |

If a smoke run leaves state that makes the second run fail, that's a finding in the test scripts (Low), not in the product.

## 4. Deep audit

Parallelise where it helps: give independent tracks below (for example 4A+4B, 4C, 4D+4E, 4F, 4G) to subagents with a narrow brief and this prompt's section 0. **You** re-verify every finding a subagent returns before it goes into the report; a subagent's claim alone is not evidence.

For each flow, trace all the layers that apply and note where they disagree: `packages/shared` → `apps/api/src/routes` + `services` (+ migrations) → `apps/web/src/lib/api` (`contract.ts`, `http.ts`, `mock.ts`) and the screens → `apps/admin` → `apps/mobile/lib/api` (`models.dart`, `api.dart`) and the screens.

### 4A. Authorization (highest value: do this thoroughly)

- **Object-level access on every route.** List every route that takes an id (booking, ride, trip, parcel, ticket, rental, saved place, notification, support ticket, SOS, vendor, vehicle, driver, document photo, invoice, share link). For each, show the SQL condition that ties the row to the caller (`user_id = ?`, vendor ownership, `staffScope`), or prove the gap with two local accounts: A creates, B reads, changes or cancels with A's id. Include `/driver/*` (a captain acting on a ride that isn't theirs), partner routes (owner A touching owner B's vehicles or drivers), and public share or track links (guessable ids? what personal data do they show?).
- **Staff routes.** For every file under `apps/api/src/routes/admin/`: each route that changes data uses `requireAdmin("<permission>")` with the right permission from `PERMISSIONS` (`packages/shared/src/admin.ts`), and writes its `audit_log` row with `auditStatement` **inside the same `db.batch()`**. Produce a table: route, permission, audited in batch (yes/no/n.a.). Routes that only read need the right permission and no audit row.
- **Counter role.** It has `parcels.manage` only. Every route it can reach passes `staffScope(c.var.admin)` to the service, and the service applies it in SQL. Try a counter account on another city's parcel locally.
- **`pricing.edit`.** Catalog fields marked `pricing` are refused with 403 without that permission: in the catalog update handler and in bulk or import paths, not only in the UI.
- **Team rules.** Generated password shown once; role change and disable end sessions; you can't change or disable yourself; the last active owner can't be demoted or disabled.
- **Customer auth.** Token hashing and expiry, sign-out everywhere, suspension (403 at sign-in **and** on existing tokens?), soft delete and restore at sign-in. How many OTP requests and wrong codes are allowed per phone, IP or minute? (Demo OTP is a gap; missing limits around it are a finding only if the code claims to have them.)
- **Web client.** Where the website and admin keep their tokens (localStorage?), any `dangerouslySetInnerHTML` or unescaped user text in admin (customer names, ticket text, notes: stored XSS against staff), and the security headers the Workers serve.

### 4B. Money and ledger integrity

- Every wallet debit, credit, refund, admin adjustment, partner earning, daily fee and cancellation penalty runs in **one `db.batch()`** with its `wallet_transactions` or partner ledger row. Search all of `apps/api/src/services/` (not just a few files) for `UPDATE users SET wallet`, `INSERT INTO wallet_transactions` and the partner ledger tables, and list any write outside a batch or any batch without its ledger row.
- **Races.** Each conditional write (`WHERE status = ?`, `offer_seq`, `move_id`) actually guards what it claims. Fire concurrent requests locally (`Promise.all` of 5–10) on: double cancel, cancel during complete, two captains accepting one ride, coupon `maxUses` at its limit, referral applied twice, wallet spend near zero. Report the final balances and ledger rows.
- **The API sets every price.** No booking path accepts an amount from the client; quote expiry (`QUOTE_TTL_MINUTES`) is enforced at booking; `bookings.terms` is what refunds, invoices, settlements and bus changes use, so a later settings change doesn't alter a booked customer's promise (prove it: book, change the setting, cancel).
- Offers: validity window, `maxUses` inside the booking batch, a use given back on cancel, the discount floor, 100% flat offers needing a minimum above the discount.
- Partner pay: commission **or** flat daily fee, never both; `vendor_day_fees` bills once per day; group trips always on commission.
- Rentals: `rentalSettlement()` items (extra km, late return, fuel, damage) are atomic and damage can't exceed `rentals.damage_excess`. Chauffeur, group and outstation tolls: a refund in the batch when actual < estimate; recorded and not collected when more.
- Cash: cash rides, cash on pickup for Quick parcels, the captain cash limit; a cancelled cash booking refunds nothing and says so.

### 4C. Service flows (verify the rule in the code, then exercise it on the local API)

- **Bike taxi and cab:** simulated rides (website and app complete, cancellation tiers); **live dispatch**: only clients that send `Accept: application/json; services=parcel; rides=live` get it, older clients always get a simulated ride; offer → accept or decline → "arrived" within `driverArrivedRadiusKm` → rider PIN (5 tries, then a lock) → complete settles; giving a ride back (penalty only above 0% and only without a valid reason); the rider pays only after a captain accepts; no fee while re-searching; nobody accepts → a labelled simulated captain if `rideSimulateDrivers`, otherwise "no captain" with a full refund. **Run one live ride end to end locally:** turn on `featureLiveDrivers` with the local admin, link a captain (smoke-admin shows how), go online, book from a second account with the live `Accept` header, and walk every transition through `RIDE_TRANSITIONS`. Turning this switch on in production is imminent, so this flow gets the most care.
- **Bus:** seat selection, women-first seats enforced by the API, partial seat cancellation refunds, bus change only via `bus-changes.ts` (LR and price kept, refund tiers counted to the new departure, audited), route fares and peak-date lines.
- **Holidays:** departure capacity, passenger counts, "+ GST" wording, invoice totals.
- **Self-drive:** licence review (and `licenceAutoApprove`), pickup and return photos in R2 served only to the uploading partner and `vendors.review` staff, with no public caching (check the response headers), deposit settlement.
- **Bus parcel:** hidden from clients without `services=parcel`; legs move only through `planLegMove` + `advanceLegs` (search for any other `UPDATE parcels`); weight and bus changes only through `services/parcels/changes.ts`; the release code (lockout, where it's shown, never in notifications, audit rows or booking lines). **Search every parcel notification, audit write and booking-line builder** for the receiver's name or number, the contents and the code. Unclaimed returns.
- **Quick parcel:** no `startsAt` and no booking `ride_id`; ride cancellation rules; `isQuickParcel` in every refund and GST path.
- **Captain sign-up (`captainSelfSignup`, off):** what an owner-driver can reach while it's off.

### 4D. Privacy (DPDP)

- List every table that has a `user_id` (or another personal column: phone, name, licence, address, position) **from the migrations** (`apps/api/migrations/*.sql`, the source of truth), not only from service code. For each, does `exportData()` include it, and does `eraseAccounts()` erase or anonymise it (`services/privacy.ts`)? One table with the gaps marked.
- R2 objects of an erased account. Positions: only the latest kept, no trail anywhere (`driver_state`, `ride_offers`, logs).
- The main notice and `CAPTAIN_NOTICE` are separate: changing one version never asks the other group again.
- Personal data in logs (`console.log` of request bodies, phones or tokens) and in error responses.
- SOS: stored, a receipt returned, the UI honest that no SMS is sent. Support callbacks: `SUPPORT_RULES.callbacksPerDay` enforced by the API.

### 4E. Notifications

`driver.*` only to Captain phones and never in an inbox; `vendor.*` to Partner and Captain phones; everything else to customer phones and browsers; `NotificationScope` in the apps; staff alerts addressed to a permission, counter staff with none. Use the results of `check:push` and `notifications_scope_test` rather than re-deriving them.

### 4F. Robustness and platform limits

- **50 D1 queries per request (free plan):** find request paths whose statement count grows with the data (loops of `prepare` or `run`, N+1 lookups) and estimate the worst case.
- Input validation at the route layer: body size, string lengths, number ranges, enums (compare with `packages/shared/src/rules.ts`); what a malformed JSON body or a missing field returns (500s are findings).
- The cron (`src/scheduled.ts`): idempotent, bounded work per run, safe if a run overlaps or is skipped.
- Settings added after a deploy may be missing for a minute: code that reads `Settings` must not crash on `undefined`.
- Secrets: search tracked files **and git history** (`git log -p -S` for `PRIVATE KEY`, `service_account`, `password`, `token`) for committed secrets. Report only "found / not found" and the commit in the private file.

### 4G. Cross-layer parity

- **TypeScript ↔ Dart:** compare `packages/shared/src/types.ts`, `rules.ts`, `clients.ts` and `driver.ts` with `apps/mobile/lib/api/models.dart`: fields, enum values, limits and the `Accept` service list.
- **Contract ↔ mock ↔ http:** every method in `contract.ts` exists in `http.ts` and `mock.ts`; flag mock stubs that ignore their inputs where the real API validates.
- **README tables:** every route in `apps/api/src/routes` is in `apps/api/README.md`, and the other way round.
- **SPA router:** every page under `apps/web/src/app/` (including nested ones such as `bus/search`, `parcels/track`, `partner/apply`, `holidays/[slug]`, `rent-a-car/[id]`) has an entry in `apps/web/src/spa/SpaApp.tsx`.
- **App isolation:** the customer app's router mounts nothing from `lib/partner` or `lib/captain`; iOS: location keys only in `Runner/Info-captain.plist`, none in `Runner/Info.plist`.

### 4H. UI sweep (local API, built sites, not `next dev`)

`next dev` fails on detail pages that weren't pre-built, so test built exports:

```bash
NEXT_PUBLIC_API_URL=http://localhost:8787/v1 npm run build -w @quikfly/web   && (cd apps/web   && npx wrangler dev --port 8801)
NEXT_PUBLIC_API_URL=http://localhost:8787/v1 npm run build -w @quikfly/admin && (cd apps/admin && npx wrangler dev --port 8802)
```

Seed realistic data first by running the smoke scripts. Then use `node scripts/phone-shot.mjs <url> "<heading text>" <out-prefix>` or Playwright at **390 px and 1280 px, light and dark**. For each page record console errors, failed network requests, `document.documentElement.scrollWidth > innerWidth`, the logo shown through its plate in light mode, error or empty screens, and anything confusing to a first-time user.

- **Website, signed out:** `/`, `/bike-taxi`, `/cab`, `/bus`, `/bus/search?…`, `/holidays`, `/holidays/<slug>`, `/rent-a-car`, `/rent-a-car/<id>`, `/travel-rentals`, `/parcels`, `/parcels/track`, `/partner`, `/partner/apply`, `/captain`, `/privacy`, `/offers`, `/help`, `/track?t=…`, a 404.
- **Website, signed in** (detail pages take query strings, not path segments): `/account`, `/bookings`, `/notifications`, `/checkout?…`, `/booking-confirmed?…`, `/invoice?id=…`, `/ticket?id=…`, `/trip?id=…`.
- **Admin:** `/login`, dashboard, `/bookings` and `/bookings/view?id=…` (including a live ride's dispatch log), `/customers` and `/customers/view?id=…`, `/sos`, `/licences`, `/vendors` and `/vendors/view?id=…`, `/captains`, `/parcels` and `/parcels/view?id=…`, `/support`, `/catalog`, `/catalog/list?…`, `/catalog/edit?…`, `/settings` (every section, search, "Try a fare"), `/team`, `/audit`, `/alerts`. Repeat a few pages signed in as `content`, `operations` and `counter` to confirm that hidden actions match the API's refusals.
- Search `apps/web/src` and `apps/admin/src` for raw hex colours and Tailwind palette classes outside `tokens.css` (rule 3).

## 5. Pre-launch gaps (not bugs)

List every demo or free-tier stand-in that must be replaced for a public launch. For each, give: what it is, where the stand-in lives (`file:line` or setting), the decision that allows it (date in `decisions.md`), what replaces it, a free or paid option with a rough monthly cost in ₹ where you know it (mark costs as estimates and don't search the web for prices unless asked), dependencies, and effort (**S** days · **M** 1–2 weeks · **L** months).

Cover at least these, and add any others you find:

- **Identity and access:** SMS OTP provider with India DLT registration (`DEMO_OTP` in `apps/api/wrangler.jsonc`, `checkOtp` in `services/auth.ts`); rate limits on OTP request and verify, support callbacks, parcel release codes and share links; staff password reset or Cloudflare Access for admin; an owner-password rotation check (**ask the owner**, don't claim either way: you can't see production).
- **Money:** payment gateway (capture, refunds to the original method, deposit holds, settlement reconciliation, webhooks verified on the server); wallet top-up flow; GST and TCS model (pricing step 4, accountant); server-generated GST invoices with numbering (currently print to PDF, `InvoiceScreen.tsx`).
- **Operations data:** real bus inventory (generated timetables); maps, geocoding and routing (`packages/shared/src/geo.ts`, a 0–100 map of Chennai; fixed places); real parcel rates, counter addresses and GST (18% provisional); parcels step 4 and the operators' share; KYC verification (manual review, `licenceAutoApprove`).
- **Live captains rollout:** what must be true before `featureLiveDrivers` goes on for real riders (phone field test, `driverDemoLocation` and `rideSimulateDrivers` off, which city, vehicle types and pilot partners, state aggregator rules and notified fares, working-hour limits, support cover); `captainSelfSignup` timing.
- **Safety:** SOS and contacts with no SMS; parcel receivers with no SMS; the inactivity notice by SMS (privacy.md).
- **Platform:** error monitoring and alerting (Workers observability only); D1, R2 and Workers free-plan limits at beta traffic; a backup, export and restore runbook (D1 Time Travel) rehearsed once; a staging environment, so production smoke runs and test data stop; cleaning existing test data from production; CI (there is no `.github/workflows`); `ALLOWED_ORIGINS`.
- **Distribution:** Play Store (package ids `com.quikfly.app`, `.partner`, `.captain` are permanent once listed; data-safety form; background location declaration and video for Captain; closed testing); Apple Developer Program, APNs, TestFlight (`docs/ios-app-plan.md` step 2+); the Flutter 3.50 move after sign-off.
- **Legal and comms:** lawyer review of the main notice, `CAPTAIN_NOTICE` and the partner agreement (`VENDOR_AGREEMENT_VERSION`); Terms of Use and refund policy pages (only `/privacy` exists); the real Grievance Officer (placeholders in `DEFAULT_SETTINGS`); `info@` and `privacy@quikfly.in` (not set up, `docs/operations.md`) with SPF, DKIM and DMARC; the WhatsApp support number (`whatsappNumber` empty hides the buttons); Tamil and Hindi native review and a TalkBack/VoiceOver pass before `featureLanguages`; domain renewal (Nov 2029), registrar 2-step verification and domain lock.
- **Product scope still open:** family and business profiles (Phase 5 #12, designed, not built); pricing step 8 (owner's approval).

End this section with a **suggested launch order** (what unblocks what) and two options: a narrow beta (which services can launch with the fewest gaps) and the full launch.

## 6. Output

The repo is public, so split the report in two:

- **`audit-out/audit-report.md`**: the full report, including exploitable findings and repro steps. Before writing it, add `audit-out/` to `.git/info/exclude` (local only, not committed) and confirm with `git status` that it doesn't show up.
- **`audit-out/audit-summary-public.md`**: a version safe to commit later: the verification matrix, the counts, non-exploitable findings, the parity results and the pre-launch gaps. Security findings appear only as "N findings, details held privately".

Don't commit either file and don't open a PR; the owner decides.

The report contains:

1. **Verification matrix:** every command in section 3: result (pass/fail/skipped/expected fail), exact counts, time taken, and the reason if skipped or failed.
2. **Findings**, in severity order with numbered IDs (`SEC-1`, `MON-2`, `PAR-3`, `UI-4`…):
   - **Critical:** a stranger can take over an account, read another person's data, or move money without paying, now or as soon as a planned switch goes on.
   - **High:** wrong money or wrong data for real users in a normal flow; a rule in AGENTS.md broken in a way that loses data or privacy.
   - **Medium:** a broken flow with a workaround; parity drift that a user would notice; a missing guard that needs an unlikely sequence.
   - **Low:** cosmetic, docs drift, test-script issues.

   For each: title, `file:line`, what's wrong, **evidence** (the command and its output, or the code path), steps to reproduce on the local API, impact, suggested fix (describe it, don't apply it), confidence (confirmed / likely), and which layers are affected.
3. **Unconfirmed:** suspicions you couldn't settle, with what would settle them.
4. **Checked and fine:** a short list of the areas you verified with no issue, so the owner knows what was covered.
5. **Pre-launch gaps:** section 5, grouped as Must-fix before beta / Feature and parity gaps / Infrastructure, legal and operations, with the launch order.
6. **Where this prompt was wrong:** any claim in this prompt that didn't match the code or docs.

Then reply in chat with: the verification matrix; the Critical and High findings as one line each (the ID, the title and `file:line`; details stay in the file); counts per severity; the top five pre-launch items; and the two report paths.
