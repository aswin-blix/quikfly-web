# Moving Cloudflare to the client's account

Owner's request (2026-11-30): everything on Cloudflare runs in the developer's personal account. Move it to an account the client owns. Status: **planned, not started**. Tick the steps here as they're done.

## What moves

| Thing | Today (personal account) | How it moves |
|---|---|---|
| D1 `quikfly-db` (≈3 MB, APAC) | migrations up to `0037` | `wrangler d1 export` → `wrangler d1 execute --file` into a new database (the `d1_migrations` table comes along) |
| R2 `quikfly-docs` (≈120 objects, ≈2 MB) | partner documents, rental photos | R2 → Data Migration (Super Slurper) in the client account, with the old bucket as an S3-compatible source |
| Workers `quikfly-api`, `quikfly-web`, `quikfly-admin` | code from `main` | `npm run deploy` with the client's `account_id` in each `wrangler.jsonc` |
| API secrets | `FCM_SERVICE_ACCOUNT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Can't be read back, and the owner kept no copy: **new** VAPID keys (`scripts/vapid-keys.mjs`), a **new** Firebase private key (Firebase → Project settings → Service accounts). Later: `GOOGLE_MAPS_SERVER_KEY`. |
| DNS zone `quikfly.in` | Cloudflare free plan; registrar GoDaddy | Add the zone in the client account; change the two nameservers at GoDaddy |
| Zone settings | www → root redirect rule (query string kept), Always Use HTTPS | Set again by hand in the client account (see operations.md → Domain) |
| Old address `quikfly-api.quikfly-api.workers.dev` | API for apps 0.1.18 and older | **Can't move** (the workers.dev name belongs to the account). Stays in the personal account as a forwarder: `workers/api-forwarder.mjs` |
| Old addresses `quikfly-web/-admin.quikfly-api.workers.dev` | 301 to quikfly.in | Stay in the personal account as they are (they hold no data) |

Unaffected: GitHub Releases (the APKs), Firebase projects, Google Maps keys (they're restricted by domain and package, not by account), the GoDaddy registration, staff and customer logins (they're rows in D1 and move with it).

**Side effects to expect:**
- **Browsers re-subscribe to notifications.** New VAPID keys end every browser subscription; people turn notifications on again when they next visit. Phone push carries on.
- **Writes are briefly refused.** During the database copy (about 5 minutes) the API answers 503 "moving to a new server". No write is lost.
- **HTTPS can flicker.** While the nameservers spread (minutes to a few hours), a visitor may hit either account, but both serve the same code and both API paths reach the one new database. HTTPS for the custom domains can fail for a few minutes after the zone activates, until the client account issues its certificates.

## Who does what

- **Owner, once (client account):**
  1. Create the Cloudflare account with the client's Gmail. Turn on 2-factor on the Gmail and on Cloudflare, and give the client the password and recovery codes.
  2. Choose the workers.dev subdomain (Workers → it asks the first time).
  3. Switch on R2 with the client's card (free tier).
  4. **Members → invite the developer's own Cloudflare email as Administrator.** The developer's `wrangler login` then sees both accounts, and the client can remove the access later.
- **Developer:** everything else below, with the owner's "go" before the freeze (step 5) and the nameserver change (step 6). Only the owner can change the nameservers at GoDaddy (2-step login).

## Steps

1. 🔄 **Client account ready** (owner, above). 2026-11-30: account created, the developer invited and accepted. **On hold:** R2 waits for the client's card (owner, later). The developer needs to run `npx wrangler login` again so the login sees the new account. Still to record here: the client account id and workers.dev subdomain.
2. ⬜ **Code (one PR):**
   - `account_id` (the client's) in the three `wrangler.jsonc`. With two accounts on one login, wrangler must be told which, and the default must be the client's from now on.
   - The new `database_id`.
   - Docs: operations.md (account, workers.dev names, the forwarder), AGENTS.md gotcha, roadmap.
   - `TARGET_ORIGIN` in `workers/api-forwarder.jsonc` = `https://quikfly-api.<client subdomain>.workers.dev`.
3. ⬜ **Rehearsal in the client account (no customer sees it):**
   - `wrangler d1 create quikfly-db` (APAC). Import a trial export.
   - `wrangler r2 bucket create quikfly-docs`. Copy the objects with Super Slurper.
   - Set the four secrets (new values).
   - Deploy the three Workers **without `routes`** (the zone isn't active there yet). Check on the client's workers.dev addresses: the smoke test once, the admin login, a partner document photo opens.
   - Recreate the database empty for the real copy (`d1 delete` + `d1 create`, then update `database_id`), so rehearsal bookings don't reach production.
4. ⬜ **Zone in the client account:**
   - Add `quikfly.in` (free plan). It stays *pending* and shows two nameservers: record them.
   - Recreate the www redirect rule and Always Use HTTPS.
   - No DNS records are needed by hand (custom domains create their own; there's no email yet).
5. ⬜ **Freeze and copy** (owner's "go", a quiet time; about 5 minutes):
   1. Deploy the forwarder to the personal account with `MAINTENANCE: "1"`. Writes stop and the old cron stops (`triggers.crons: []`). The custom domain `api.quikfly.in` stays attached, so the website gets the 503 too.
   2. `wrangler d1 export quikfly-db --remote --output final.sql` (personal) → `wrangler d1 execute quikfly-db --remote --file final.sql` (client). Compare row counts of `users`, `bookings`, `wallet_transactions` on both.
   3. R2: run Super Slurper again (copies only what's new).
   4. Deploy the forwarder with `MAINTENANCE: "0"`. From now on every API request, by any address, lands on the client's database.
   5. Quick check through `https://api.quikfly.in/v1` (it still goes through the old account): `GET /config` and a sign-in.
6. ⬜ **Nameservers** (owner, at GoDaddy): replace `jo/jakub.ns.cloudflare.com` with the two from step 4. When the client zone says **Active**:
   - put the `routes` back and deploy api → web → admin in the client account (custom domains and certificates);
   - wait until each hostname answers from the client account;
   - production smoke test once;
   - admin smoke.
7. ⬜ **Tidy the personal account** (after a week with no problems, owner's word):
   - remove the old `quikfly.in` zone, the old D1 and R2 (keep `final.sql` offline until then);
   - keep the forwarder `quikfly-api` and the two redirect Workers until no supported app is 0.1.18 or older.
   - Owner: remove the developer from the client account's members when the work ends, if wanted.

## Rollback

- **Before step 6:** deploy the real API again to the personal account (`npm run deploy -w @quikfly/api` with the personal `account_id`, as before). It still has its database, missing only what was written since step 5.4: copy that back the same way if anything was.
- **After step 6:** set GoDaddy's nameservers back to `jo/jakub` and do the same.
