# QuikFly API

One REST API for the website (`apps/web`) and the mobile app (`apps/mobile`).

Cloudflare Workers · Hono · D1 (SQLite) · TypeScript. Types and catalog data come from `@quikfly/shared`.

## Run locally

From the repo root, after `npm install`:

```bash
npm run db:migrate:local   # create the local database (first time, and after new migrations)
npm run dev:api            # http://localhost:8787/v1
npm run smoke              # end-to-end check of every endpoint against the local API
```

`node scripts/smoke.mjs <baseUrl> <otp>` runs the same checks against any deployment.

## Layout

```
src/
  index.ts        app, CORS, error handler, route mounting under /v1
  config.ts       tunable values: fares, surge hours, session length, bus timetable
  env.ts          bindings declared in wrangler.jsonc
  routes/         HTTP layer: parse and validate input, call a service
  services/       business logic and SQL
  middleware/     bearer-token auth
  lib/            errors, validation helpers, ids and hashing
migrations/       D1 schema
scripts/smoke.mjs endpoint tests
```

## Endpoints

All paths are under `/v1`. Errors are `{ "message": "..." }` with a 4xx/5xx status. Routes marked 🔒 need `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | liveness check |
| GET | `/config` | everything the apps load at start-up: `{ settings, places, rideOptions, cities, busOperators, popularRoutes, groupDestinations, offers, faqs, surgeRules, fareCalendar, push }` (`fareCalendar`: peak and festival dates that haven't ended; `push`: `{ vapidPublicKey }` for browser push, or null while the VAPID secrets aren't set) (visible items only; offers only within their `validFrom`–`validUntil` dates) |
| POST | `/auth/otp` | `{ phone }` → `{ sent }` (no SMS yet) |
| POST | `/auth/verify` | `{ phone, otp }` → `{ token, user, isNew, restored }`. Creates the user on first login (₹500 welcome credit, referral code); `isNew` stays true until a name is saved; signing in within 30 days of deleting restores the account (`restored`) |
| POST | `/auth/logout` | ends the session for the bearer token (always succeeds) |
| GET 🔒 | `/auth/me` | the signed-in user |
| PATCH 🔒 | `/me` | any of `{ name, email, gender, dob, gst: { gstin, name }, autoShareRides: off\|night\|always, ridePin: "1234"\|null, autoShareNightRides }`; `null` clears. Saving a name completes sign-up. Safety Preferences: `autoShareRides` shares rides with emergency contacts automatically; `ridePin` (4 digits) becomes the ride OTP on every ride. `autoShareNightRides` is kept for older apps (true = night) and is returned as true whenever sharing is on |
| POST 🔒 | `/me/phone/otp` | `{ phone }`: checks the new number is free (OTP is the demo code) |
| POST 🔒 | `/me/phone` | `{ phone, otp }` → user with the new number |
| POST 🔒 | `/me/logout-all` | ends every session for the account |
| POST 🔒 | `/me/delete` | `{ otp }`: schedules deletion (30-day grace), ends all sessions. After the grace period the cron erases the account (see Privacy below) |
| GET | `/privacy` | the privacy notice (`PrivacyNotice`: `version`, `updated`, `summary`, `sections`, `contact` = the Grievance Officer from Settings). Text in `packages/shared/src/privacy.ts` |
| GET | `/privacy/captain` | QuikFly Captain's own notice for drivers (`CaptainNotice`: `version` = `captain-…`, `updated`, `title`, `summary`, `sections`): location while online, offers, trips. Captains agree with `POST /driver/notice`; customers never see it in their app (`captainNotice()` in `packages/shared/src/privacy.ts`) |
| POST 🔒 | `/me/consent` | `{ version }` → user with `privacyConsent` set; 400 unless it's the current `PRIVACY_NOTICE.version`. Every consent is kept in `privacy_consents` |
| GET 🔒 | `/me/export` | everything held about the account (`DataExport`: `{ exportedAt, noticeVersion, data: { table: rows } }`), sent as a `quikfly-data-YYYY-MM-DD.json` attachment, `no-store`. Session hashes and share tokens are left out; document photo keys become "on file" |
| POST 🔒 | `/me/referral` | `{ code }`: once per account; both users get ₹100 (`REFERRAL_BONUS`) |
| PUT 🔒 | `/me/licence` | `{ number, expiry }`: driving licence for self-drive; `pending` until an admin approves or rejects it (`licence.note` holds the reason), or `verified` at once when the `licenceAutoApprove` setting is on |
| GET / POST 🔒 | `/me/places` | saved places; POST `{ kind: home\|work\|other, placeId, label? }` (Home and Work replace) |
| DELETE 🔒 | `/me/places/:id` | remove a saved place |
| GET / POST 🔒 | `/me/travellers` | saved co-travellers; POST `{ name, age, gender }` |
| DELETE 🔒 | `/me/travellers/:id` | remove a traveller |
| GET / POST 🔒 | `/me/contacts` | emergency contacts (max 3); POST `{ name, phone, relation? }` |
| DELETE 🔒 | `/me/contacts/:id` | remove a contact |
| GET 🔒 | `/me/notifications` | `{ items, unread }`: the newest 50 (`NOTIFICATIONS_PAGE`); kinds `parcel.moved`, `parcel.ready`, `parcel.collected`, `parcel.unclaimed` (to the sender only; never the collection code), `booking.confirmed`, `booking.cancelled`, `booking.cancelled_by_staff`, `booking.deposit_returned`, `licence.approved`, `licence.rejected`, `ride.reminder`, `credits.earned`, `support.reply`, `privacy.inactive`, `vendor.*` (NOTIFICATION_KINDS in `packages/shared`) |
| POST 🔒 | `/me/notifications/read` | `{ ids? }` (up to 100; none = all) → `{ unread }` |
| POST 🔒 | `/me/push-devices` | `{ token, platform: android\|ios\|web, app?: customer\|partner }`: registers a phone's Firebase token, or a browser's `PushSubscription` JSON as the token with platform `web`, for push (201); a phone sends `app` and then gets only that app's kinds (`vendor.*` to QuikFly Partner, the rest to QuikFly; `PUSH_APPS`), a browser sends none and gets every kind; `token` up to `PUSH_TOKEN_MAX` chars; a token already on another account moves to this one |
| DELETE 🔒 | `/me/push-devices/:token` | forget a device (sign-out, or notifications turned off); a browser sends its subscription JSON URL-encoded |
| GET 🔒 | `/me/credits` | `{ balance, nextExpiry: { amount, expiresAt } \| null, items }`: QuikFly Credits, newest 100 entries (`earned`, `spent`, `returned`, `expired`). `GET /auth/me` carries `creditBalance` |
| GET / POST 🔒 | `/me/tickets` | the customer's support tickets and callbacks (newest activity first, first message only); POST `{ topic, message, bookingId? }` opens a ticket (201; at most 5 open; the booking must be theirs) |
| GET 🔒 | `/me/tickets/:id` | one ticket with its whole thread (`messages`: author customer/staff, staff first name) |
| POST 🔒 | `/me/tickets/:id/messages` | `{ body }` the customer replies (status back to `open`; 409 when closed) |
| POST 🔒 | `/me/tickets/:id/close` | the customer closes it |
| POST 🔒 | `/me/pass` | buy a QuikFly Pass from the wallet (201 → `{ passUntil }`): `passPrice` for `passDays` days, added after the end of a pass still running; 409 when `featureRidePass` is off, there's no surge to waive, or the wallet is short. `GET /auth/me` carries `passUntil` (null when none is running) |
| GET 🔒 | `/me/wallet` | wallet history, newest first: `welcome`, `payment`, `refund`, `referral`, `opening`, `adjustment` (a staff credit or debit; the note says why) |
| POST 🔒 | `/me/sos` | SOS from the safety sheet: `{ rideId?, bookingId?, lat?, lng?, note? }` → 201 `SosReceipt` `{ id, createdAt, status: "open" }`. A record for the QuikFly safety desk (admin → SOS); nothing is dispatched or sent automatically yet. The ride or booking must be the caller's (404); at most 3 open alerts per person (409) |
| GET | `/places?q=&google=1&session=` | place autocomplete: visible catalog places (with `lat/lng`), then, with `google=1` and Google Maps on, Google suggestions (`resolve: true`, id `gq:<Google id>`). `session` = the client's search UUID. Released apps don't send `google=1` and see the catalog only |
| POST | `/places/resolve` | `{ googleId, session? }` → a picked Google suggestion as a `Place` with a `gp_` id (stored once, refused outside the service area); 409 while Google Maps is off |
| GET | `/places/route?ids=a,b,c` | the road through 2–4 places in order: `{ km, min, path: [{lat,lng}] }`, cached with the fare's distance; `null` while Google Maps is off |
| POST | `/rides/quote` | `{ service, pickupId, dropId, scheduledFor?, stopIds? }` → fares for each visible ride option (through up to 2 `stopIds`, in order: distance is the sum of the legs, plus `rideStopMinutes` of waiting per stop), each with its `surge`. Women-only ride types (`riders: "women"`, e.g. Bike Pink) are returned only to signed-in riders whose profile gender is female, while `featureWomenOnlyRides` is on; `POST /rides` refuses them otherwise (409) and gives them a woman captain from the roster (drivers with `gender: "female"`). With a bearer token whose QuikFly Pass covers the pickup time, fares carry no surge (`surge` 1) and `passSaving` says how many ₹ that took off. Fares follow `rideBaseFare()` and `rideQuotes()` in `packages/shared/src/pricing.ts`: base + per km after the ride type's `includedKm` + per minute (trip minutes at its `speedKmh`, `rideBilledPickupMinutes`, stop waits), at least its `minFare`, times the surge (the everyday Settings surge or the highest matching `surgeRule` by ride type, weekday and hour, within `surgeCap`), plus `nightCharge` (`rideNightPercent` during `rideNightHours`) and `airportFee` (`rideAirportFee` when the pickup or drop place has `airport: "yes"`), both included in `fare` and returned for disclosure. `scheduledFor` (local `YYYY-MM-DDTHH:mm`, India) prices a ride booked ahead at its pickup hour and weekday; it must be `rideScheduleMinMinutes`–`rideScheduleMaxDays` ahead (400 otherwise) (1 = none; never above the `surgeCap` setting, MVAG 2025) |
| POST 🔒 | `/rides` | `{ optionId, pickupId, dropId, payment, scheduledFor?, stopIds? }` → ride with driver, OTP and `stops`; `scheduledFor` books ahead (fare locked at booking). **Live ride**: a client that sends `Accept: application/json; services=parcel; rides=live`, with `featureLiveDrivers` on for the ride type and no `scheduledFor`, gets `driver: null` and `live: { phase: "searching" }`; the nearest free captain is offered it at once (services/dispatch.ts) |
| GET 🔒 | `/rides/:id` | the rider's ride. A live ride's search moves on with each poll (`DRIVER_RULES.searchPollSeconds`), and it carries `live { phase, captain (map point), etaMin }`: `searching` → `arriving` → `arrived` → `ontrip` → `done`, or `unmatched` (nobody took it: `NO_CAPTAIN`, refunded if paid) or `cancelled`. With `rideSimulateDrivers` on, a ride nobody takes gets a simulated captain instead (then no `live`). A client that didn't declare `rides=live` gets 409 while a live ride has no captain |
| GET 🔒 | `/rides/:id` | the rider's own ride (with `scheduledFor`, null for ride-now) |
| POST 🔒 | `/rides/:id/start` | start a scheduled ride: allowed from 15 min (`RIDE_SCHEDULE.startWindowMinutes`) before pickup (409 earlier or if cancelled); the share link counts from then |
| POST 🔒 | `/rides/:id/cancel` | cancel a ride |
| POST 🔒 | `/rides/:id/share` | `{ token, expiresAt }`: a 24-hour link to follow the ride (same link if one is live) |
| GET | `/share/:token` | public, no sign-in: the shared ride (first name, driver, vehicle, route, start time, status). A live ride also carries `phase`, has `driver: null` until a captain accepts, and `captain` (the captain's point on the city map) from acceptance to the drop |
| GET | `/tickets/:token` | public, no sign-in: a bus m-ticket (the QR code opens it): `{ pnr, status: valid\|expired\|cancelled\|completed, title, subtitle, startsAt, seats, details, travellers }` with first names only. `expired` once departure is more than `TICKET_VALID_HOURS_AFTER_DEPARTURE` (12) hours ago and staff haven't closed the booking |
| GET | `/parcels/options?from=&to=` | public: `{ departures, declaration }`. Departures are the buses of operators with a counter in both cities whose hand-in cut-off hasn't passed (next 7 days), each with `busId`, `departAt`, `cutoffAt`, `readyAt` and both counters. `declaration` is `{ version, text, prohibited }`; send the version back when booking. 409 while `serviceParcel` is off |
| GET | `/track/:lr` | public: a parcel by LR number (`PublicTracking`): route, times, timeline, collection counter, first names only. No numbers, contents, value, staff notes or code. 404 for anything else. Works while the service is off |
| POST | `/support/callbacks` | anyone asks for a callback: `{ name, phone, topic, preferredTime, message?, ref? }` → the request (201). A bearer token links it to the account. At most `SUPPORT_RULES.callbacksPerDay` (3) per phone in 24 h (409) |
| GET | `/buses?from=&to=&date=` | bus search (same search, same results). A route listed in the `busRoute` catalog is priced by distance (km × AC/non-AC per km, either direction), others by the Settings base fares; `fareCalendar` entries for the date move the fare by their %; `busRandomExtraMax` sets the per-bus variation |
| GET | `/buses/:id/seats?from=&to=&date=` | seat layout, availability and each seat's price (the bus is regenerated from its route and date) |
| GET | `/tours` | holiday packages, each with `departures`: upcoming group departures `{ id, date, fromCity, seats, seatsLeft, price }` (bookable from tomorrow; seats left = seats − travellers on active bookings). Empty = the package starts any date |
| GET | `/tours/:slug` | one package with its `departures` (404 if hidden or missing) |
| GET | `/rentals/cars?city=` | self-drive / chauffeur cars |
| GET | `/rentals/cars/:id` | one car |
| GET | `/rentals/travel-vehicles` | group vehicles |
| POST | `/quotes` | prices a booking: `{ service: "bus", busId, from, to, date, seatIds, genders? }`, `{ service: "tours", tourId, adults, kids, start, departureId? }` (a package with upcoming departures needs `departureId`; its date and price apply, 409 when too few seats are left), `{ service: "rent", carId, mode, start, end, kmPlan, protection, doorstep }` or `{ service: "rentals", vehicleId, trip (local \| outstation \| oneway), destinationId?, days, start }` (`start` = YYYY-MM-DD) → `{ id, service, lines, total, expiresAt }`. Bus: `genders` lines up with `seatIds`; a women-only seat (its pair is held by a woman) needs `"female"` (400 otherwise), a held seat is 409. Valid 30 min, usable once. The quote also records when the trip starts, which the booking copies for its cancellation policy. Holidays, cars and group trips get a peak line (e.g. "Pongal (+20%)", before GST) when a `fareCalendar` entry covers the start date; a group trip to a destination with a `tollEstimate` gets a "Tolls (estimate)" line (twice for a round trip) |
| POST | `/quotes` (parcels) | `{ service: "parcel", mode: "intercity", from, to, busId, departAt, pickup: "counter", delivery: "counter", category, weightBand: "2"\|"5"\|"10"\|"20", size: backpack\|box, declaredValue }` or `{ service: "parcel", mode: "city", pickupId, dropId, category, weightBand, size, declaredValue }` → the quote plus `parcel: { liability, departure }`. Bus parcel = max(`parcelIntercityMinCharge`, the route's `parcelRate` or per kg) + handling + GST. 400 above `parcelMaxKg` or `parcelMaxDeclaredValue`, past the cut-off, for a bus that doesn't run, and for `"door"` (step 4) |
| POST 🔒 | `/offers/check` | `{ code, quoteId }` or `{ code, rideId }` → `{ code, discount, total }`; 400 says why a code can't be used (other service, expired, below minimum, per-customer limit, unknown). On a ride the discount stops at `rideMaxDiscountPercent` of the fare (MVAG floor), and credits at booking get only the room left |
| GET 🔒 | `/bookings` | the signed-in user's bookings, newest first. Each has `startsAt` (from the quote; null for rides and older bookings), `deposit` (refundable self-drive deposit inside `amount`, else 0) `refundAmount` (set when cancelled, or the deposit when staff complete a rental) and `terms`: the settings it was sold under (cancellation policy, ride fee, bus change, GST rate, self-drive rates; `packages/shared/src/terms.ts`), which refunds, settlements and invoices use; null for bookings made before 2026-11-20 (today's settings apply) |
| POST 🔒 | `/bookings` | `{ service, title, subtitle, payment, lines, quoteId \| rideId, couponCode?, tripOf?, useCredits? }` → booking. `useCredits: true` pays up to `creditsMaxRedeemPercent` of what's left after the coupon with QuikFly Credits (never the deposit; soonest-expiring credits first, in the same transaction); the booking carries `creditsUsed`, a `QuikFly Credits` line, and `amount` is the rest. `tripOf` (one of the customer's bookings, not cancelled: 404/409) puts both in the same trip: every booking in it carries `tripId` = the id of the booking the trip started from. Bus seats are held in `bus_seat_holds` in the same transaction (409 if someone took one meanwhile) and released on cancel. **The API sets the amount** from the quote (bus, tours, rent, rentals) or the ride (bike, car), minus the coupon; any `amount` sent is ignored. A quote or ride books once (409 after). `payment: "wallet"` is deducted in the same transaction and refused (400) if the balance is too low, which also gives the quote back |
| POST 🔒 | `/bookings` (parcels) | a parcel `quoteId` plus `receiver: { name, phone }`, `contents` (3–80 chars) and `declaration` (the version from `/parcels/options`). The API writes the title, subtitle and lines (no personal data in them); a `GSTIN` line in the request only asks for a GST invoice, and its value is read from the sender's profile. 400 for an old declaration, and for cash on a bus parcel; a Quick parcel takes cash on pickup while `featureCashRides` is on (409 otherwise); 409 past the cut-off. A bus parcel's cancel follows `cancelPolicyParcel` as sold, a Quick parcel's the ride cancellation rules (`{ reason }` as for rides; unpaid cash refunds 0); 409 once it is on the bus or with the captain |
| GET 🔒 | `/bookings/:id/parcel` | needs the parcel `Accept` (see "Services a client can show"); the sender's parcel (`Parcel`): legs, events, receiver, and `collectOtp` while it is ready. 404 for everyone else, the receiver's account included |
| POST 🔒 | `/bookings/:id/parcel/handover` | Quick parcel, demo: `{ otp }` = the sender's `pickupOtp` → the parcel, with the captain (`in_transit`) and now holding the receiver's `collectOtp`. 409 while `parcelSimulateTransit` is off (staff confirm pickups then) |
| POST 🔒 | `/bookings/:id/parcel/deliver` | Quick parcel, demo: `{ otp }` = the receiver's code → delivered, completed, credits earned. Same limits as at the counter (5 wrong, then 429 for 15 min) |
| GET 🔒 | `/bookings/:id` | one booking (for invoices) |
| POST 🔒 | `/bookings/:id/cancel` | optional `{ reason }` (a `RIDE_CANCEL_REASONS` key, else 400). Rides: a rider cancelling after the free minutes without a valid (driver-side) reason pays the cancellation fee (% of the fare, capped; settings), kept from a wallet refund or recorded as owed; a live ride: never while it is looking for a new captain after the last one gave it back, and refused (409) once the trip has started; `cancelReason` and `cancelFee` are stored. Others: cancel; refunds the share the service's cancellation policy allows for the notice given (settings `cancelPolicyBus/Tours/Rent/Group`; rides and bookings without `startsAt` get it all; a `deposit` always comes back in full), to the wallet if paid from it, in the same transaction; `refundAmount` records it; 409 if already cancelled or completed |
| POST 🔒 | `/bookings/:id/complete` | mark a finished **ride** (called by the website and app when a simulated ride ends). A live ride: 409, its captain ends it. Other services: 409, staff close them |
| POST 🔒 | `/bookings/:id/cancel-seats` | bus tickets: `{ seatIds }` cancels some seats (not all: cancel the booking for that). Their share of what was paid (by seat price) comes back at the bus policy's rate, with the same share of credits and coupon; the seats go back on sale; the Seats and Traveller names lines drop them → the booking |
| POST 🔒 | `/bookings/:id/reschedule` | bus tickets, once, until `busRescheduleHours` before departure: `{ quoteId, subtitle, lines }` moves the booking to a new bus quote on the same route with one seat per traveller (same genders). The fare difference plus `busRescheduleFee` is paid now (from the wallet for wallet bookings; 400 if short), or the difference comes back → `{ booking, charged, refunded }`. `lines` replaces Date/Departure/Arrival |
| GET 🔒 | `/bookings/:id/rental` | a self-drive booking's rental (`Rental` in `packages/shared/src/rental.ts`): state `booked` → `on_trip` → `returned` → `settled`, booked pickup and current return time (local India), km plan, deposit, pickup and return readings, photo sides uploaded per stage, extensions, settlement. 404 for other bookings |
| PUT / GET 🔒 | `/bookings/:id/rental/photos/:stage/:side` | checklist photo (`pickup` or `return`; `front`, `back`, `left`, `right`, `odometer`): raw JPEG/PNG/WebP up to 2 MB, replaces an earlier one; pickup photos only before the start, return photos only while on trip. GET serves it privately |
| POST 🔒 | `/bookings/:id/rental/start` | `{ odometerKm, fuel }` (fuel in eighths, 0–8) once all five pickup photos are in, from `RENTAL_RULES.startEarlyMinutes` before pickup until the return time → the rental; the booking becomes `ongoing` and can no longer be cancelled by the customer |
| GET 🔒 | `/bookings/:id/rental/extension?hours=N` | the price of extending: `{ lines, total, endsAt }` (booked hourly rate × hours, plus protection for any extra day). 409 after the return time, past `rentExtendMaxHours` or the 30-day limit |
| POST 🔒 | `/bookings/:id/rental/extend` | `{ hours }` → `{ rental, lines, total }`: moves the return time, adds the amount to the booking (and a "Return (extended)" line); paid from the wallet in the same batch for wallet bookings (409 if short), otherwise by the booking's method (demo) |
| POST 🔒 | `/bookings/:id/rental/return` | `{ odometerKm, fuel }` once all five return photos are in (odometer not below pickup) → the rental, now `returned` and waiting for staff to settle the deposit |

### Partner (`/vendor/*`, QuikFly Partner app; customer login)

| Method | Path | What it does |
|---|---|---|
| GET 🔒 | `/vendor` | `{ application }`, null before one is started |
| POST 🔒 | `/vendor` | start (or return) the application → 201 |
| PUT 🔒 | `/vendor/sections/:section` | save `vehicle` `{ city, type, fuel, regNumber, purchaseDate }`, `bank` `{ holder, account, ifsc }`, `rc` `{ ownerName, validTill }`, `insurance` `{ insurer, policyNumber, validTill }` or `audit` `{ date, slot }`; only while `draft`. Rules in `packages/shared/src/vendor.ts` (registration format, vehicle age from settings, one vehicle per registration number, audit up to 30 days ahead) |
| PUT 🔒 | `/vendor/documents/:kind` | raw JPEG/PNG/WebP body (≤ 2 MB, file signature checked) for `photo`, `rc` or `insurance`; stored in R2, replaces the old photo. 409 when R2 isn't bound |
| GET 🔒 | `/vendor/documents/:kind` | the partner's own document photo |
| POST 🔒 | `/vendor/reset` | clear a draft that was never sent (photos too) |
| POST 🔒 | `/vendor/submit` | send for review (every section filled) |
| POST 🔒 | `/vendor/onboarding/payment` | joining fee: **demo, nothing is collected** (no payment gateway) |
| POST 🔒 | `/vendor/onboarding/agreement` | `{ name, accept: true }` after the fee |
| POST 🔒 | `/vendor/onboarding/sticker` | ask for sticker & paint after the agreement; staff mark it done |
| GET 🔒 | `/vendor/fleet` | `{ vehicles, drivers }` (each driver's `captain: { status, seenAt }` once they have signed in to QuikFly Captain). Every fleet call below returns this. Changes need a live partner (409 otherwise) |
| POST 🔒 | `/vendor/vehicles` | `{ type, fuel, regNumber, purchaseDate }` → a `draft` vehicle (201) A `bike` runs on petrol or electric only (`fuelsFor`; 400 otherwise). |
| PUT 🔒 | `/vendor/vehicles/:id/:part` | `details`, `rc`, `insurance`, `audit` while `draft`; `rc`/`insurance` on a live vehicle is a **renewal** (`docsPending`, staff check it) |
| PUT / GET 🔒 | `/vendor/vehicles/:id/documents/:kind` | RC or insurance photo (`rc`, `insurance`) |
| POST 🔒 | `/vendor/vehicles/:id/submit` | send a complete draft for review |
| PATCH 🔒 | `/vendor/vehicles/:id` | `{ active }`: on or off duty (live, not blocked) |
| DELETE 🔒 | `/vendor/vehicles/:id` | remove a draft or rejected vehicle |
| POST 🔒 | `/vendor/drivers` | `{ name, phone, dlNumber, dlValidTill }` or `{ self: true, dlNumber, dlValidTill }` → `submitted` (201); one licence per driver across QuikFly |
| PUT 🔒 | `/vendor/drivers/:id/licence` | correct (back to review) or renew (live driver: `docsPending`) |
| PUT / GET 🔒 | `/vendor/drivers/:id/documents/dl` | licence photo |
| POST 🔒 | `/vendor/drivers/:id/assign` | `{ vehicleId \| null }`: an approved driver onto a live vehicle (one driver per vehicle; the previous one comes off) |
| DELETE 🔒 | `/vendor/drivers/:id` | remove a driver |
| GET 🔒 | `/vendor/trips?from=&to=` | trips on the partner's vehicles booked in the range (India dates, default last 7 days), newest first; each with collection, GST, fare, commission, TDS and earning in **paise** (`estimate` until completed) |
| GET 🔒 | `/vendor/summary?from=&to=` | completed trips in the range: totals (gross, cash, online, discount, earnings) and per vehicle / per driver |
| GET 🔒 | `/vendor/money` | balance (positive: QuikFly owes the partner), minimum payout, open request, monthly statements (all months), last 100 ledger entries, payouts |
| POST 🔒 | `/vendor/payouts` | request a payout of the whole balance (≥ `vendorMinPayout`, bank account on file, one open request) → 201 |
| POST 🔒 | `/vendor/payments` | settle a negative balance: **demo, nothing is collected** |

### Captain (`/driver/*`, QuikFly Captain app; customer login)

A captain is a partner's driver record whose mobile number matches the signed-in account; the first `GET /driver` links them. Live rides reach captains only while `featureLiveDrivers` is on (and `liveRideAuto` / `liveRideCab` for the type), and only for riders whose client declares `rides=live` (docs/driver-app-plan.md, steps 1 and 2 of 8). Every answer is `Cache-Control: no-store`. **State** = `{ duty, offer, ride }`: `offer` (or null) is the ride offered to this captain (full trip, `pickupKm`, `money` split under the earning model, `expiresAt`, `secondsLeft`; never the PIN); `ride` (or null) is the ride they are on (`phase` arriving/arrived/ontrip, rider's first name, rider's number until the trip starts, `booked`, `collectCash`, `pinTriesLeft`, `pinLockedUntil`).

| Method | Path | What it does |
|---|---|---|
| GET 🔒 | `/driver` | `{ captain }`: driver, vehicle, owner, `blocker` (what stops them going online, or null; the last check is the captains' notice), `notice` (`{ version, agreedAt }`: agreedAt null until they agree), `duty` and `rules` (the live "How it works" values: offer seconds, arrival radius, PIN tries and lock, give-back penalty and reasons, earning model, demo location). `{ captain: null, reason, selfSignup }` when the number has no driver record (`selfSignup`: setting `captainSelfSignup`, the app may offer owner-driver registration through `/vendor`) |
| POST 🔒 | `/driver/notice` | `{ version }` (from `GET /privacy/captain`) → `{ captain }`: agrees to the captains' notice, kept in `privacy_consents` beside the main notice's. An old version → 400; not a captain → 403. Until then `/driver/duty` online → 409 |
| POST 🔒 | `/driver/duty` | `{ online, position?: { lat, lng } \| { x, y } }` → state. Online needs no blocker and a position: a GPS fix is placed on the city map (outside the city → 409); a map point is a demo location (setting `driverDemoLocation`). Offline during a ride → 409. Not a captain → 403 |
| POST 🔒 | `/driver/ping` | `{ position? }` → state: the heartbeat while online (`DRIVER_RULES.pingIdleSeconds`, `pingBusySeconds` with an offer or a ride). Also moves on the two oldest searches nobody is polling. A bad fix keeps the last position; offline it changes nothing. A captain silent for `driverStaleSeconds` is set offline |
| GET 🔒 | `/driver/trips` | the captain's last 50 completed trips, newest first: `{ bookingId, completedAt, title, subtitle, payment, paidPaise, earningPaise }` |
| GET 🔒 | `/driver/summary` | the captain's India day: `{ day, trips, earningPaise, cashPaise }` (cash they collected and hold for the owner) |
| POST 🔒 | `/driver/offers/:rideId/accept` | takes the offer while it is still theirs (409 when it timed out, was declined or the rider cancelled): the rider's card shows this captain and vehicle; a booking already paid now earns for this vehicle → state |
| POST 🔒 | `/driver/offers/:rideId/decline` | always free (no score, no penalty); the next captain is asked at once → state |
| POST 🔒 | `/driver/rides/:id/arrived` | only within `driverArrivedRadiusKm` of the pickup (0 = no check), else 409 with the distance → state |
| POST 🔒 | `/driver/rides/:id/start` | `{ otp }`: the rider's PIN. Needs `arrived` and the rider's booking (409 before they pay). Wrong → 400 with the tries left; 5 wrong lock it for 15 minutes (409). The booking becomes `ongoing` → state |
| POST 🔒 | `/driver/rides/:id/complete` | ends the trip: completes the booking and settles the vehicle's earning in one batch (`completeBookingRow`), frees the captain → state + `done { rideId, earningPaise, collectCash }` |
| POST 🔒 | `/driver/rides/:id/cancel` | `{ reason }` (`CAPTAIN_RELEASE_REASONS`): gives the ride back before the trip starts. The rider pays nothing; the ride goes back to searching and they are told. Without a valid reason the owner is charged `driverCancelPenaltyPercent` of the fare (max ₹100) as a `penalty` ledger row → state |

### Admin (`/admin/*`, staff only)

Staff sign in with email + password (accounts come from `scripts/create-admin.mjs`; there is no sign-up). 🛡 = admin bearer token; the permission in brackets is checked against the role (`PERMISSIONS` in `@quikfly/shared`), 403 when the role lacks it. Every change writes an `audit_log` row.

| Method | Path | Notes |
|---|---|---|
| POST | `/admin/auth/login` | `{ email, password }` → `{ token, admin }`. 401 for a wrong email or password (same message for both); 429 after 5 failures (locked 15 min) |
| POST 🛡 | `/admin/auth/logout` | ends the session |
| GET 🛡 | `/admin/auth/me` | the signed-in admin |
| GET 🛡 | `/admin/stats?days=` | dashboard numbers for the last 1–90 days (default 7, India time): totals, by service, by day, queues (pending licences, pending deletions, returned cars to settle), latest bookings `[dashboard.view]` |
| GET 🛡 | `/admin/alerts` | `{ items, unread, push }`: the newest 50 **staff alerts** this role can act on (`sos.raised`, `support.ticket`, `support.reply`, `support.callback`, `vendor.applied`, `vendor.fleet`, `vendor.payout`, `licence.submitted`, `parcel.unclaimed`; each addressed to a permission, `STAFF_ALERT_PERMISSION`; read marks are per admin; never a customer's name, number, a receiver or a code), and `push` = `{ vapidPublicKey }` for browser push or null `[alerts.view]` |
| POST 🛡 | `/admin/alerts/read` | `{ ids? }` (up to 100; none = everything this admin can see) → `{ unread }`. Not audited: it changes only this admin's own read marks `[alerts.view]` |
| POST 🛡 | `/admin/push-devices` | `{ token, platform: web\|android\|ios }`: this staff browser's `PushSubscription` JSON (or a phone's Firebase token) so alerts reach it when the panel is closed (201); not audited `[alerts.view]` |
| DELETE 🛡 | `/admin/push-devices/:token` | forget it (sign-out, or push turned off) `[alerts.view]` |
| GET 🛡 | `/admin/settings` | current business settings (defaults in `@quikfly/shared` `settings.ts`) `[dashboard.view]` |
| PATCH 🛡 | `/admin/settings` | change settings; only known keys with the right type `[settings.edit]` |
| GET 🛡 | `/admin/audit?page=&entity=&entityId=&key=` | audit log, newest first, 25 per page `[audit.view]`. `key` (a setting key; anything else is 400) keeps only settings changes that set it: the admin Settings page's per-setting History |
| GET 🛡 | `/admin/catalog` | each catalog kind with item counts and whether this admin can edit it `[dashboard.view]` |
| GET 🛡 | `/admin/catalog/:kind` | all items of a kind, hidden ones included. Kinds and fields: `packages/shared/src/catalog-kinds.ts` `[the kind's permission]` |
| POST 🛡 | `/admin/catalog/:kind` | `{ data, active?, sort? }` → new item; `data` is validated against the kind's fields (incl. cross-field rules: a ride type needs a fare, a flat offer needs a minimum above its discount, a departure's `tourId` must exist); unique fields (tour slug, offer code, city name...) give 409. Setting a price field (`pricing: true` in catalog-kinds.ts) or creating a visible offer needs `[pricing.edit]`, else 403 |
| PUT 🛡 | `/admin/catalog/:kind/:id` | change `data`, `active` (show/hide) and/or `sort`; changing a price field, or showing/hiding an offer, needs `[pricing.edit]` (403 names the fields) |
| DELETE 🛡 | `/admin/catalog/:kind/:id` | remove an item (bookings keep their own copy of what was bought) |
| POST 🛡 | `/admin/catalog/reset` | replace the whole catalog with the seed (demo reset) `[settings.edit]` |
| GET 🛡 | `/admin/bookings?q=&status=&service=&from=&to=&page=` | all customers' bookings, newest first, 25 per page; `q` matches booking id, title, customer name or phone; dates are India time `[bookings.view]` |
| GET 🛡 | `/admin/bookings/:id` | `{ booking (with customer), wallet entries, coupon, refundIfCancelled ({ amount, percent } while active), history (staff actions) }` `[bookings.view]`; `dispatch` (a live ride's offers in order: captain, offered at, `km` from the pickup, outcome, decided at, give-back `reason`; shown to `drivers.view`) |
| POST 🛡 | `/admin/bookings/:id/cancel` | `{ reason }` (5–300 chars) → cancels an active booking; the policy's share of a wallet payment is refunded to the customer's wallet in the same transaction; 409 if already finished `[bookings.manage]` |
| GET 🛡 | `/admin/parcels?city=&state=&date=&q=&page=` | the queue (`Page<AdminParcelRow>`, never the code): `city` is either counter's, `state` is `open` (the default: neither collected nor cancelled), a parcel state or `all`, `date` is the bus's India date. `q` is an LR, a booking id or digits of either person's number, and searches all states unless `state` is given. Soonest bus first. `no-store` `[parcels.manage]` |
| GET 🛡 | `/admin/parcels/:id` | one `AdminParcel`: the parcel without its code, sender, payment, `refundIfCancelled` and who made each move. `no-store` `[parcels.manage]` |
| POST 🛡 | `/admin/parcels/:id/legs/:seq` | `{ to: active\|done\|failed, note?, otp? }`: one move from `PARCEL_TRANSITIONS` → the `AdminParcel`, without the code. Starting a leg ends the counter leg before it. The last leg's `done` needs the 6-digit code (5 wrong tries lock it 15 min, 429); its `failed` (unclaimed) only after the hold; the first leg's `failed` refuses the parcel on sight (`note` required, full refund). 409 when it already moved. Audited in the same batch (`parcel.move`, `parcel.refuse`, `parcel.code_wrong`). `/admin/bookings/:id/complete` refuses parcels `[parcels.manage]` |
| GET 🛡 | `/admin/parcels/:id/buses` | departures it can still move to (same operator and counters; not on the bus yet) `[parcels.change]` |
| POST 🛡 | `/admin/parcels/:id/bus` | `{ busId, departAt, note }` → the `AdminParcel` on that bus: same LR and price, lines and timeline updated, refund tiers count to the later departure. Sender told, audited (`parcel.bus`) `[parcels.change]` |
| GET 🛡 | `/admin/parcels/:id/weight?band=` | `{ weightBand, charge, refund }`: the difference between the two bands at today's tariff and the GST it was sold at; a refund is only the share that was paid in money (a coupon or credits paid the rest); 409 for a linked return `[parcels.change]` |
| POST 🛡 | `/admin/parcels/:id/weight` | `{ weightBand, charge, refund, senderAgreed }` as previewed (409 when different). More is charged only to a wallet-paid parcel, with `senderAgreed` and enough balance (else 409: refuse it). Audited (`parcel.weight`) `[parcels.change]` |
| POST 🛡 | `/admin/parcels/:id/return` | `{ lr }`: closes an unclaimed parcel as returned against a bus parcel the same sender booked on the reversed route, for at least the weight, not left yet and not another's return (all re-checked as the link is written). From then on that return can't be cancelled, refused or re-weighed (409) `[parcels.change]` |
| GET 🛡 | `/admin/support?status=open\|answered\|closed` | callbacks and tickets (open: oldest first) with the first message and `customerId` `[support.manage]` |
| GET 🛡 | `/admin/support/:id` | one with its thread `[support.manage]` |
| POST 🛡 | `/admin/support/:id/reply` | `{ body }` → status `answered`; the customer is notified (`support.reply`); audited `[support.manage]` |
| POST 🛡 | `/admin/support/:id/close` | `{ note? }` (added to the thread) → closed; audited `[support.manage]` |
| GET 🛡 | `/admin/customers?q=&status=&page=` | customers, newest first (`Page<AdminCustomer>`): name, phone, email, wallet, bookings count, `status` active / suspended / deleting (the customer scheduled deletion) / erased, licence and partner status. `q` matches name, email, id or phone digits `[customers.view]` |
| GET 🛡 | `/admin/customers/:id` | `AdminCustomerDetail`: the customer, wallet history (100), newest 10 bookings, staff actions (audit `customer` entity) and live session count `[customers.view]` |
| POST 🛡 | `/admin/customers/:id/wallet` | `{ amount, reason }` (₹, negative to debit, within ±`walletAdjustMax`; a debit can't take the balance below zero, 409): one batch with the `adjustment` wallet row the customer sees (the reason is its note); audited `customer.wallet_credit/debit` `[customers.manage]` |
| POST 🛡 | `/admin/customers/:id/suspend` | `{ reason }`: ends every session; sign-in answers 403 "This account is suspended" until lifted; 409 if already suspended; audited `[customers.manage]` |
| POST 🛡 | `/admin/customers/:id/unsuspend` | `{ reason }` → active again; audited `[customers.manage]` |
| POST 🛡 | `/admin/customers/:id/sign-out` | `{ reason }`: ends every session (lost phone); audited `customer.sign_out_all` `[customers.manage]` |
| POST 🛡 | `/admin/customers/:id/cancel-deletion` | `{ reason }`: clears a deletion the customer scheduled (409 when none, or already erased); audited `[customers.manage]` |
| POST 🛡 | `/admin/bookings/:id/notes` | `{ body }` (`noteMin`–`noteMax` chars) → 201 the booking's notes. Internal; never shown to customers; also in `GET /admin/bookings/:id` as `notes`; audited `booking.note` `[bookings.manage]` |
| GET 🛡 | `/admin/bookings/export.csv?q=&status=&service=&from=&to=` | the booking list's filters as a CSV download (newest first, up to `exportMaxRows` 5000 rows; `Content-Disposition: attachment`); audited `bookings.export` with the filters and row count Parcel rows also fill `parcel_lr`, `parcel_mode`, `parcel_state`, `parcel_max_kg` (nothing of the receiver or contents) `[bookings.view]` |
| GET 🛡 | `/admin/captains` | QuikFly Captain: `{ readiness, captains }`. Readiness: approved drivers on autos and cars, signed in to Captain, online, on a ride, and the `featureLiveDrivers` / `driverDemoLocation` / `rideSimulateDrivers` switches. Each captain (signed in at least once): partner, vehicle, `status` (`onRide` · `online` · `silent` = marked online but not heard from in `driverStaleSeconds` · `offline`, `captainLiveStatus` in shared), last seen, map position (`demo`), the app's own `blocker` words, today's trips and earning `[drivers.view]` |
| POST 🛡 | `/admin/captains/:id/offline` | set a captain offline (not on a ride: 409; already offline: 409); audited on the partner as `vendor.captain.offline` → the list again `[drivers.manage]` |
| GET 🛡 | `/admin/sos?status=open` | SOS alerts in one status (`open` default, `acknowledged`, `closed`), newest first: customer, ride (driver, vehicle, route) when there was one, shared location, note, who handled it `[sos.manage]` |
| GET 🛡 | `/admin/sos/:id` | one alert `[sos.manage]` |
| POST 🛡 | `/admin/sos/:id/acknowledge` | `{ note? }` → `acknowledged` (someone is on it); 409 if already; audited `[sos.manage]` |
| POST 🛡 | `/admin/sos/:id/close` | `{ reason }` (what was done; required) → `closed`; 409 if closed; audited `[sos.manage]` |
| GET 🛡 | `/admin/team` | staff accounts (`TeamMember[]`: role, last sign-in, `disabledAt`, `lockedUntil`) `[team.manage]` (owners) |
| POST 🛡 | `/admin/team` | `{ email, name, role }` → 201 `{ member, password }`: the password is generated, shown once and never stored in clear; 409 for a known email; audited `team.create` `[team.manage]` |
| PATCH 🛡 | `/admin/team/:id` | `{ role?, name?, disabled? }`: a role change or disabling ends the person's sessions; never your own role or account (409); the last active owner can't be demoted or disabled (409); audited `team.update` `[team.manage]` |
| POST 🛡 | `/admin/team/:id/reset-password` | → `{ member, password }`: new one-time password, lockout cleared, sessions ended; audited `[team.manage]` |
| POST 🛡 | `/admin/bookings/:id/complete` | marks an active booking completed; a self-drive deposit paid from the wallet goes back to the customer in the same transaction (recorded as `refundAmount` and in the audit row either way) 409 for a self-drive car the customer has returned (settle it instead). `{ tollsActual }` (₹): required for a group trip whose quote had a toll estimate (`tollEstimate` in the booking detail); less than quoted comes back (to the wallet for wallet bookings), more is recorded as owed (not collected), and the booking gets a "Tolls" line `[bookings.manage]` |
| GET 🛡 | `/admin/bookings/:id/rental` | the rental with the customer's name `[bookings.view]`; photos at `/admin/bookings/:id/rental/photos/:stage/:side` |
| GET 🛡 | `/admin/bookings/:id/rental/settlement?damage=₹` | what settling would deduct now: extra km (limited plan: `rentLimitedKmPerDay` × days), late return (started hours past the return time beyond `rentLateGraceMinutes`, at `rentLateFeePercent` of the hourly rate), fuel (`rentFuelChargePerEighth` per eighth less), damage; deposit back and anything owed beyond it `[bookings.manage]` |
| POST 🛡 | `/admin/bookings/:id/rental/settle` | `{ damage, damageNote }` (a note is required with damage; damage can't exceed the rental's `damageExcess`, the protection plan's excess stored at booking, else 400) → records the itemised settlement, returns the rest of the deposit (to the wallet for wallet bookings, with the deductions in the wallet note), completes the booking and notifies the customer; audited `rental.settle` `[bookings.manage]` |
| GET 🛡 | `/admin/vendors?status=` | partner applications: `submitted` (default, oldest first), `draft`, `onboarding`, `active`, `rejected`, `blocked`; deleted accounts left out `[vendors.review]` |
| GET 🛡 | `/admin/vendors/:id` | `{ application, bankAccount, customerId }`: the full bank account number is staff-only `[vendors.review]` |
| GET 🛡 | `/admin/vendors/:id/documents/:kind` | a document photo (`photo`, `rc`, `insurance`), private, not cached `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/sections/:section` | `{ decision: approve\|changes, note? }`: approve one section or send it back (note required; the partner sees it). The `audit` section records the audit as passed or failed `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/review` | `{ decision: approve\|changes\|reject, note? }`: approve (all sections approved; onboarding opens, the joining fee is fixed), return for changes (at least one section sent back), or reject (note required) `[vendors.review]` |
| GET 🛡 | `/admin/vendors/payouts?status=` | payout requests (`requested` default, `paid`, `rejected`) with the partner's bank account `[vendors.review]` |
| POST 🛡 | `/admin/vendors/payouts/:pid` | `{ decision: paid\|rejected, reference?, note? }`: paid needs the bank reference (UTR) and writes the ledger row; rejected needs a reason `[vendors.review]` |
| GET 🛡 | `/admin/vendors/assignable-vehicles` | live partner cars, tempo travellers and buses with an approved driver `[vendors.review]` |
| POST 🛡 | `/admin/bookings/:id/vendor` | `{ vehicleId \| null }`: give an active group-travel booking to a partner vehicle (or take it back); the partner is notified `[bookings.manage]` |
| GET 🛡 | `/admin/vendors/fleet-queue` | live partners' vehicles and drivers waiting for staff (new vehicle, sticker, renewal, new driver), oldest first `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/vehicles/:vid/review` | `{ decision: approve\|changes\|reject, note? }` for a submitted vehicle (approve = audit passed) `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/vehicles/:vid/sticker` | approved → live `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/vehicles/:vid/docs` | `{ decision: approve\|changes, note? }` a renewal; accepting lifts an expiry block when everything is valid `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/vehicles/:vid/block` | `{ block, note? }` (reason required to block); unblocking needs valid documents `[vendors.review]` |
| GET 🛡 | `/admin/vendors/:id/vehicles/:vid/documents/:kind`, `/admin/vendors/:id/drivers/:did/documents/dl` | document photos `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/drivers/:did/review` | `{ decision: approve\|reject, note?, policeVerified, trainingDone, gender? }`: approve needs both ticks and the licence photo `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/drivers/:did/gender` | `{ gender: female\|male\|other\|null }` as on the driver's documents (women-only rides will go only to women captains) `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/drivers/:did/docs`, `/admin/vendors/:id/drivers/:did/block` | renewal check; block (taken off the vehicle) / unblock `[vendors.review]` |
| POST 🛡 | `/admin/vendors/:id/sticker` | sticker & paint done (after the agreement): the partner and vehicle go live `[vendors.review]` |
| GET 🛡 | `/admin/licences?status=` | licence queue: `pending` (default, oldest first), `rejected` or `verified` `[licences.review]` |
| POST 🛡 | `/admin/licences/:userId/approve` | pending → verified `[licences.review]` |
| POST 🛡 | `/admin/licences/:userId/reject` | `{ reason }` → rejected; the customer sees the reason (`licence.note`) and can submit again `[licences.review]` |

## Services a client can show

A client says which newer services it can show in `Accept: application/json; services=parcel` (`packages/shared/src/clients.ts`). It is a parameter of `Accept` so browsers send it cross-origin to an older API too. Without it:

- `GET /bookings` leaves those bookings out; `/bookings/:id` and everything under it is 404 with "Update QuikFly to see this booking…"; `POST /bookings` for that service is 409.
- `/me/notifications` leaves out that service's kinds and the `booking.*` ones about its bookings, in the list, the unread count and "mark all read".
- Wallet history, credits, support replies and the data export still include them. The public `/parcels/options` and `/track/:lr` need no declaration.

## Parcels

**Counter logins** (staff role `counter`, migration 0030): `admin_users.scope` = `{ operatorId, city }`, set with `counter` on `POST`/`PATCH /admin/team` (a real counter; changing it signs the person out). Such an account has `parcels.manage` only: the queue, a parcel and its moves answer for that operator's bus parcels to or from that city (404 otherwise), each move only at its own end (403), and without a refund preview. Bus, weight and returns need `parcels.change` (owner, operations).

`services/parcels/`: `parcels.ts` (departures, prices, booking rows, reads), `changes.ts` (bus and weight, before it leaves), `courier.ts` (a Quick parcel's captain, kept as a `rides` row with status `parcel` that can't be booked as a ride), `legs.ts` (`advanceLegs`, the one writer of a move) and `carriers.ts` (staff and the simulated carrier). The rules are in `packages/shared/src/parcel.ts`. While `parcelSimulateTransit` is on, the every-minute cron moves up to `PARCEL_SIM_BATCH` (20) due parcels one step each with set-based statements, so it costs the same few queries whatever the number. It never hands a parcel over: that needs staff and the code, or for a Quick parcel the sender playing the captain (demo). A Quick parcel is one `bike` leg and never moves by the cron. Any new statement in the cron must keep the worst run within 50 queries (40 at step 1).

## Settings (`wrangler.jsonc` → `vars`)

| Name | Purpose |
|---|---|
| `DEMO_OTP` | Fixed login code while there is no SMS provider. Every number signs in with it. |
| `ALLOWED_ORIGINS` | Comma-separated website origins allowed by CORS, or `*`. |
| `DOCS` (R2 binding) | Bucket `quikfly-docs` for partner document photos (private; only the partner and `vendors.review` staff can open them). Create it once with `npx wrangler r2 bucket create quikfly-docs` before deploying. Missing binding = uploads answer 409. |
| `FCM_SERVICE_ACCOUNT` | **Secret**, optional: the Firebase service-account JSON. Unset = no phone push (the inbox still works). Set it with `npx wrangler secret put FCM_SERVICE_ACCOUNT`, never in `vars`. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | **Secrets**, optional, all three together: the Web Push keys for browser notifications (website and admin). `node scripts/vapid-keys.mjs [mailto:…]` makes a pair and prints the three `secret put` commands. Unset = browser push off (`/config` and `/admin/alerts` return `push: null`). Rotating them ends every browser subscription. |

**Notifications.** Events write rows to `notifications` (`services/notifications.ts`, one per user/kind/ref, so retries don't duplicate). A cron trigger (`triggers.crons`, every minute, `src/scheduled.ts`) adds `ride.reminder` rows when a scheduled ride's start window opens and sends rows not yet pushed (newer than `PUSH_MAX_AGE_MINUTES`, `PUSH_BATCH` per run) to each of the user's devices: a token starting with `{` is a browser's `PushSubscription` and goes out as a Web Push message encrypted and VAPID-signed in the Worker (`services/webpush.ts`, `@block65/webcrypto-web-push`, when the `VAPID_*` secrets are set); any other token is a phone's and goes through FCM HTTP v1 (`services/push.ts`, when `FCM_SERVICE_ACCOUNT` is set, on the apps' `quikfly_updates` channel with `data: { id, kind, bookingId }`). Dead tokens (404/410 from a push service, 404/400 from FCM) are removed. A row counts as pushed once any device took it; failures retry each minute until the row is older than an hour.

**Staff alerts** (`services/admin/alerts.ts`, table `staff_alerts`): an SOS press, a new ticket, a customer's reply or a callback request, a partner application, a vehicle or driver sent for review, a payout request, a licence to review and an unclaimed parcel each write one alert in the event's own `db.batch()`, addressed to the permission that acts on it (`STAFF_ALERT_PERMISSION` in `packages/shared/src/admin.ts`; `UNIQUE (kind, ref)` stops repeats). `GET /admin/alerts` shows an admin the kinds its role covers with its own read marks (`staff_alert_reads`); content and counter roles have none (`alerts.view` is owner and operations). Alert text never carries a customer's name or number, a receiver or a collection code: the linked page has the details. The cron's `pushStaff` sends new alerts to the staff devices in `admin_push_devices` whose admin's role covers them, over the same two channels.

**Service and feature switches** (`packages/shared/src/switches.ts`, owner-only settings `service*`, `servicePausedMessage`, `feature*`). `switchError()` is checked by `POST /quotes`, ride quotes and `POST /rides`, `POST /bookings` and `POST /me/referral`; a refusal is **409 with the customer-facing message** (the owner's paused message for a paused service). Bookings made before a switch went off carry on; scheduled rides still start. SOS and trip sharing have no switch.

**Partner trips and money** (`services/partner-trips.ts`): `POST /rides` gives a cab ride (or the Auto option) to a free live partner vehicle of that type with an approved driver, least recently used first, else a simulated driver; the booking carries `vendor_id`/`vendor_vehicle_id`/`vendor_driver_id`. Staff assign group-travel bookings. On completion the trip settles in the same batch (`vendor_trips`, `vendor_ledger`): fare without GST (`gstRate`), less `vendorCommissionPercent` (max 20) and 0.1% TDS (`TDS_194O_PERCENT`). With `vendorFlatDailyFee` on, city rides (bike, car) carry no commission (`onDailyFee`); instead a driver's first completed ride of the India day charges `vendorDailyFee` once: a `vendor_day_fees` row (driver + day) and a `fee` ledger row in the same batch, and `/vendor/money` statements carry `feePaise`. Group travel keeps the commission; coupons and credits are QuikFly's cost; for cash the driver's collection is a negative ledger row. Amounts in paise. No payment gateway: payouts are paid by staff and recorded with the reference; partner payments are simulated.

**Privacy** (`services/privacy.ts`, `scheduled.ts` → `privacySweep`; full write-up in [docs/privacy.md](../../docs/privacy.md)): every cron run closes accounts unused for the `inactivityEraseDays` setting (0 = off; `last_active_at` is touched at sign-in and at most daily, `ACTIVITY_TOUCH_HOURS`), with a `privacy.inactive` notification, skipping wallet money, confirmed bookings and partners past draft. It then erases up to `ERASE_BATCH` accounts deleted more than `DELETION_GRACE_DAYS` ago: R2 documents deleted, personal lists and tickets deleted, the user row anonymised (`erased_at`; phone becomes `erased:<id>`), bookings and money records kept. Both reads use partial indexes, so a run with nothing to do costs almost nothing.

**Partner document expiry** (`scheduled.ts` → `documentExpiry`): once per document and validity date, a `vendor.document` notification when an RC, insurance or driving licence is within `vendorExpiryWarnDays`; on the expiry date the vehicle or driver is blocked with reason `Expired: …` (the driver comes off their vehicle) until staff accept a renewal.

**QuikFly Credits** (`services/credits.ts`, rules in `packages/shared/src/credits.ts`) live in the `credits` table, apart from the wallet. A completed booking (rider ends a ride, or staff complete it) earns its service's % of what was paid, deposit and credits excluded, up to `creditsCap`, once per booking, with a `credits.earned` notification; credits expire after `creditsExpiryDays`. Cancelling returns credits in the same share as the refund, with a fresh expiry. Balances always ignore expired rows; the cron only writes the `expired` history rows. Locally, `wrangler dev --test-scheduled` and `GET /__scheduled?cron=*+*+*+*+*` run the cron once.

Business settings that staff change at runtime (fares, surge and its cap, rider cancellation fee, bus fares, GST rates, bonuses, rental fees and km plan, chauffeur night charge, self-drive documents, roadside-assistance toggle, deposit-return window, cancellation policies, company details, licence auto-approve, QuikFly Credits rates, cap, expiry and redeem share) live in the `settings` table, read through `services/settings.ts`; keys, defaults and allowed values are in `packages/shared/src/settings.ts`. The catalog lives in `catalog_items` (`services/catalog.ts`), filled from the seed in `packages/shared/src/catalog.ts` on first use. Both are cached for 30 seconds per Worker isolate, so an admin edit can take up to 30 s to show everywhere. Prices are computed by `packages/shared/src/pricing.ts` (`services/quotes.ts`, `services/rides.ts`).

Sessions are random bearer tokens; only their SHA-256 hash is stored, and they expire after `SESSION_TTL_DAYS` (`src/config.ts`). Admin sessions work the same way (`admin_sessions`, 12 hours). Admin passwords are PBKDF2-SHA256 hashes (`lib/password.ts`).

## Admin accounts

```bash
node scripts/create-admin.mjs --local  owner@example.com "Your Name" owner        # local D1, prints a generated password
node scripts/create-admin.mjs --remote owner@example.com "Your Name" owner        # production
node scripts/create-admin.mjs --remote ops@example.com "Ops Person" operations "ChosenPassword123"
```

Roles: `owner` (everything), `operations` (bookings, licences, catalog and prices), `content` (catalog text, offer wording, FAQs; not prices: `pricing.edit` is owner and operations only). Running the script again for the same email resets the password and clears a lockout.

## Deploy (free tier)

Live at **https://api.quikfly.in/v1** (also still at https://quikfly-api.quikfly-api.workers.dev/v1, which apps up to 0.1.18 use). The D1 database `quikfly-db` already exists and its id is in `wrangler.jsonc`.

```bash
npx wrangler login          # once per machine
npm run db:migrate:remote   # only when migrations/ has a new file
npm run deploy
node scripts/smoke.mjs https://api.quikfly.in/v1   # leaves one test user (+91 9000000001)
node scripts/smoke-admin.mjs https://api.quikfly.in/v1 <owner email> <password>   # admin endpoints
```

Locally, `node scripts/smoke-admin.mjs http://localhost:8787/v1` creates its own test admins and also checks roles and lockout.

`ALLOWED_ORIGINS` is `*` for now. To lock it down, set it to the website origin plus `http://localhost:3000`. The Flutter app is not affected, because CORS only applies to browsers.

## Not yet built

Real SMS OTP, payments, live rides with real captains (in progress: docs/driver-app-plan.md; the API runs the whole live ride behind `featureLiveDrivers`, off in production; the Captain app and the riders' live screens are steps 3 and 4), real bus inventory (the timetable is generated). Phone push needs the owner's Firebase project (`FCM_SERVICE_ACCOUNT`) and browser push the VAPID secrets; both server sides are ready and stay silent until then (docs/operations.md → Push notifications).
