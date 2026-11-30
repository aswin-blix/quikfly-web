# Google Maps plan

Owner's decision (2026-11-30): **Google Maps Platform is the only maps provider.** It handles map display, place search, place details and road distance. It replaces the demo map of Chennai (a 0–100 grid, `packages/shared/src/geo.ts`) for the beta. Recorded in [decisions.md](decisions.md).

## Goals

- Riders search real places (shops, streets, buildings), not only the ~30 catalog landmarks.
- Fares use road distance and time, not straight-line distance on the grid.
- The website and the apps show a real map with pickup, drop, stops, the route and the captain.
- Nothing breaks for released apps (0.1.21 and older), and everything still works with no key (the demo map stays as a fallback).
- Costs stay inside Google's free monthly calls for the beta. Keys are locked down, with quotas and a budget alert.

## Design

### One owner's switch, three keys

| What | Where | Who uses it |
|---|---|---|
| `featureGoogleMaps` (setting, default **off**) | Admin → Settings → Features | Every client and the API. Off = the demo map and catalog search, as before. |
| Server key `GOOGLE_MAPS_SERVER_KEY` (Wrangler secret) | API | Places Autocomplete, Place Details and Routes, from the Worker only. Restricted to those two APIs. |
| Browser key `NEXT_PUBLIC_GOOGLE_MAPS_KEY` (build-time) | Website | Maps JavaScript API only. Restricted to the `quikfly.in` and `localhost` referrers. |
| Android key `GOOGLE_MAPS_KEY` (`--dart-define`) | Apps | Maps SDK for Android only. Restricted to each flavor's package name and signing SHA-1. |

The Google features turn on only when the switch is on **and** the client has its key. A client without a key keeps the demo map. With the switch on but no server key, search falls back to the catalog and fares fall back to straight-line distance.

### Places keep their ids

Every flow (ride quotes, bookings, Quick parcels, saved places, the captain's offer) loads a place by **id** (`placeById`). Google places get the same treatment:

1. `GET /places?q=…&google=1&session=<uuid>` returns catalog matches first, then Google suggestions. A suggestion carries `resolve: true` and the id `gq:<Google place id>`. Without `google=1` (released apps), only catalog places come back, exactly as before.
2. When the rider picks a suggestion, the client calls `POST /places/resolve { googleId, session }`. The API calls Place Details once, checks the point is inside the service area, and stores it in `geo_places` with a short id (`gp_…`). It returns a normal `Place` with `x`, `y`, `lat` and `lng`. The same Google place always gets the same id, so a second rider costs no extra call.
3. `placeById` looks in `geo_places` for `gp_` ids and in the catalog for everything else. Nothing else changes.

`Place` gains optional `lat` and `lng`. `x` and `y` stay (computed from lat/lng with `toMapPoint`), so released apps, dispatch, the captain's distance checks and the simulated rides keep working unchanged. Catalog places get `lat` and `lng` from `toLatLng`.

The **service area** stays the grid's square, about 32 km across, centred on Chennai (`CITY_CENTER`). Autocomplete is restricted to that rectangle, and resolve refuses a point outside it. A second city needs real coordinates stored everywhere: that's a later step, not this one.

### Road distance for fares

`rideQuotes` (pricing.ts) takes an optional `road: { km, min }`. When it's given, the fare uses the road distance and the road time (traffic-unaware) instead of the grid's straight line and fixed speeds. All the other maths (surge, night, airport, minimum fare) stays the same.

The API gets the road from the Routes API (`computeRoutes`, DRIVE, `TRAFFIC_UNAWARE`, Essentials). It caches each route in `geo_routes` by its place ids for `MAPS.routeCacheDays`. Two reasons:

- **The quote and the booking match.** Booking re-quotes; the cache gives the same km.
- **Cost.** Each route is paid for once per cache period.

If Google fails or times out (`MAPS.timeoutMs`), the fare uses the straight line, as today, and the failure is logged.

`GET /places/route?ids=a,b,c` returns the cached route (km, minutes and the decoded path) so the maps can draw the real road. It costs nothing extra because it reads the same cache row.

### Maps on screen

- **Website:** `CityMap` keeps its props. With Google on, it renders `GoogleCityMap` (Maps JavaScript API, loaded on demand), with markers for pickup, stops, drop and the vehicle, the road path, and a light or dark map matching the site's theme. Every position is converted from `x/y` with `toLatLng`, so the simulated and live captains move on the real map.
- **Apps:** `CityMap` does the same with `google_maps_flutter` when the build has `GOOGLE_MAPS_KEY` and the switch is on. Captain's "Directions" button opens the Google Maps app at the place's real `lat/lng` (free, no Navigation SDK).

## Cost (estimates; check Google's pricing page and the India prices before going live)

| API (SKU) | Used for | Free each month | After that |
|---|---|---|---|
| Maps SDK for Android | App maps | Unlimited | Free |
| Maps JavaScript API (Dynamic Maps) | Website maps | 10,000 loads | ~$7 / 1,000 |
| Places Autocomplete (New) | Typing a search | Free inside a session that ends in Place Details | ~$2.83 / 1,000 otherwise |
| Place Details (New), Pro (`displayName`) | Picking a suggestion, once per new place | 5,000 | ~$17 / 1,000 |
| Routes: Compute Routes, Essentials | Road distance, once per route per cache period | 10,000 | ~$5 / 1,000 |

Beta of 200–1,000 users: **₹0–3,000 a month**. Caching places and routes keeps paid calls low. Google needs a billing account with a card even at ₹0.

**Guard rails (owner, in Google Cloud):**

- one key per client, restricted as in the table above;
- daily quotas: Place Details 300, Routes 500, Maps JS 1,000;
- a budget alert at ₹1,000.

## Steps

1. ✅ **Plan and decision** (this file, decisions.md).
2. ✅ **Shared:**
   - `Place.lat/lng` and `resolve`;
   - `featureGoogleMaps`;
   - `MAPS` limits;
   - `serviceBounds()`;
   - `road` in `rideQuotes`;
   - `decodePolyline`.
3. ✅ **API:**
   - migration `0037_geo.sql` (`geo_places`, `geo_routes`);
   - `services/google-maps.ts` (the only file that calls Google);
   - search, resolve and route in `services/places.ts`;
   - `placeById` for `gp_` ids;
   - road distance in ride and Quick-parcel quotes;
   - the endpoints, the README and smoke checks.
4. ✅ **Website and admin:**
   - contract, http and mock;
   - `PlacePicker` (session, resolve);
   - `GoogleCityMap`;
   - the admin toggle.
5. ✅ **Apps:**
   - models and api;
   - place search (session, resolve);
   - `GoogleCityMap` with `google_maps_flutter`;
   - the key from `--dart-define` into the Android manifest;
   - Captain directions at the real position;
   - the contract test.
6. ⬜ **Owner:**
   - create the Google Cloud project, billing, the three keys and the quotas (see "Owner setup" in [operations.md](operations.md#google-maps));
   - set the secret;
   - rebuild the website and the apps with the keys;
   - turn on `featureGoogleMaps`.
7. ⬜ **Later:**
   - set real lat/lng on the catalog places (today they are grid positions);
   - real coordinates in storage for a second city;
   - captain GPS shown as-is instead of snapped to the grid;
   - the iPhone key (`AppDelegate`) when iOS returns.

## Privacy

`geo_places` holds public places (Google's id, name, address and position) with **no user id**. A rider's home is linked to them only through `saved_places`, which export and erasure already cover. Searches go from our server to Google with no user id, phone or name. **Before the switch goes on in production**, the main notice must name Google Maps among the companies that run our systems, and its version must be bumped (everyone agrees again): the owner's call, so this change leaves the notice as it is.
