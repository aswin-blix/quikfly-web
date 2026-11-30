// Places: the catalog's landmarks, plus Google places riders pick from search (docs/maps-plan.md). Every flow loads a
// place by id (placeById), so a stored Google place (`gp_…`) works wherever a catalog place does.
import {
  MAPS, RIDE_MAX_STOPS, decodePolyline, isGooglePlaceId, placeLatLng, toMapPoint, type Place, type RoadRoute, type Settings,
} from "@quikfly/shared";
import { badRequest, conflict } from "../lib/errors";
import { uid } from "../lib/random";
import { visible, visibleById } from "./catalog";
import { getSettings } from "./settings";
import { MapsError, autocomplete, computeRoute, mapsConfigured, placeDetails } from "./google-maps";

/** A catalog place with its real position added, so every client can put it on a real map. */
const withLatLng = (p: Place): Place => ({ ...p, ...placeLatLng(p) });

interface GeoRow { id: string; google_id: string; name: string; area: string; lat: number; lng: number; x: number; y: number }
const fromRow = (r: GeoRow): Place => ({ id: r.id, name: r.name, area: r.area, x: r.x, y: r.y, lat: r.lat, lng: r.lng });

/** Google features run only with the owner's switch on and the server key set. */
export const googleOn = (settings: Settings) => settings.featureGoogleMaps === true && mapsConfigured();

/**
 * Catalog places matching `q`, then (for a client that asks with `google` and when Google is on) Google's suggestions,
 * marked `resolve` with a `gq:` id. Released apps don't ask, so they see only the catalog, as before. A Google failure
 * leaves the catalog's matches.
 */
export async function searchPlaces(db: D1Database, q: string, opts: { google?: boolean; session?: string } = {}): Promise<Place[]> {
  const places = (await visible(db, "place")).map(withLatLng);
  const s = q.trim().toLowerCase();
  const local = s ? places.filter((p) => `${p.name} ${p.area}`.toLowerCase().includes(s)) : places;
  if (!opts.google || s.length < MAPS.minSearchChars || !googleOn(await getSettings(db))) return local;
  try {
    const found = await autocomplete(q.trim(), opts.session);
    const names = new Set(local.map((p) => p.name.toLowerCase()));
    return [...local, ...found.filter((f) => !names.has(f.name.toLowerCase())).map((f): Place => ({
      id: `${MAPS.suggestionPrefix}${f.googleId}`, name: f.name, area: f.area, x: 0, y: 0, resolve: true,
    }))];
  } catch (e) {
    console.error("places: Google search failed", e instanceof Error ? e.message : e);
    return local;
  }
}

/**
 * A picked Google suggestion as a place: stored once per Google place (the next rider who picks it costs no call), and
 * only if it is inside the service area. Ends the search session, so Google bills the typing as one Place Details.
 */
export async function resolvePlace(db: D1Database, googleId: string, session?: string): Promise<Place> {
  if (!googleOn(await getSettings(db))) throw conflict("Map search is switched off. Pick a place from the list.");
  const known = await db.prepare("SELECT * FROM geo_places WHERE google_id = ?").bind(googleId).first<GeoRow>();
  if (known) return fromRow(known);
  let found: Awaited<ReturnType<typeof placeDetails>>;
  try {
    found = await placeDetails(googleId, session);
  } catch (e) {
    if (!(e instanceof MapsError)) throw e;
    console.error("places: Google details failed", e.message);
    throw conflict("We couldn't load that place. Please try again, or pick another.");
  }
  const at = toMapPoint(found);
  if (!at) throw badRequest("That place is outside the area we serve. Pick a place in Chennai.");
  // INSERT OR IGNORE then read: two riders resolving the same place at once end up with one row.
  await db.prepare("INSERT OR IGNORE INTO geo_places (id, google_id, name, area, lat, lng, x, y, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(uid(MAPS.placePrefix), googleId, found.name, found.area, found.lat, found.lng, at.x, at.y, new Date().toISOString()).run();
  return fromRow((await db.prepare("SELECT * FROM geo_places WHERE google_id = ?").bind(googleId).first<GeoRow>())!);
}

/** A catalog place (visible) or a stored Google place. */
export async function placeById(db: D1Database, id: string): Promise<Place> {
  if (!isGooglePlaceId(id)) return withLatLng(await visibleById(db, "place", id));
  const row = await db.prepare("SELECT * FROM geo_places WHERE id = ?").bind(id).first<GeoRow>();
  if (!row) throw badRequest("Unknown place.");
  return fromRow(row);
}

/** Many places by id at once (saved places): catalog ones from the cached catalog, Google ones in one query. Missing ids are left out. */
export async function placesByIds(db: D1Database, ids: string[]): Promise<Map<string, Place>> {
  const out = new Map((await visible(db, "place")).map((p) => [p.id, withLatLng(p)]));
  const google = [...new Set(ids.filter(isGooglePlaceId))];
  if (google.length) {
    const { results } = await db.prepare("SELECT * FROM geo_places WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(google)).all<GeoRow>();
    for (const r of results) out.set(r.id, fromRow(r));
  }
  return out;
}

/** Pickup, up to RIDE_MAX_STOPS stops, and the drop. */
const MAPS_ROUTE_MAX_POINTS = RIDE_MAX_STOPS + 2;

const routeKey = (points: Place[]) => points.map((p) => p.id).join(">");

/** The cached road route through `points`, asking Google when there's none or it's older than MAPS.routeCacheDays. */
async function cachedRoute(db: D1Database, points: Place[]): Promise<{ km: number; min: number; polyline: string } | null> {
  const key = routeKey(points);
  const since = new Date(Date.now() - MAPS.routeCacheDays * 86_400_000).toISOString();
  const hit = await db.prepare("SELECT km, min, polyline FROM geo_routes WHERE route_key = ? AND created_at > ?").bind(key, since)
    .first<{ km: number; min: number; polyline: string }>();
  if (hit) return hit;
  try {
    const r = await computeRoute(points.map(placeLatLng));
    await db.prepare("INSERT OR REPLACE INTO geo_routes (route_key, km, min, polyline, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(key, r.km, r.min, r.polyline, new Date().toISOString()).run();
    return r;
  } catch (e) {
    console.error("places: Google route failed, using the straight line", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Road km and minutes for a fare (rideQuotes' `road`), or null: Google off, or Google failed (the straight line is used). */
export async function roadFor(db: D1Database, settings: Settings, points: Place[]): Promise<{ km: number; min: number } | null> {
  if (!googleOn(settings)) return null;
  const r = await cachedRoute(db, points);
  return r && { km: r.km, min: r.min };
}

/** GET /places/route: the road through these places, to draw on a map; null while Google is off. */
export async function routeBetween(db: D1Database, ids: string[]): Promise<RoadRoute | null> {
  if (ids.length < 2 || ids.length > MAPS_ROUTE_MAX_POINTS) throw badRequest(`Give 2 to ${MAPS_ROUTE_MAX_POINTS} place ids.`);
  const settings = await getSettings(db);
  if (!googleOn(settings)) return null;
  const points = await Promise.all(ids.map((id) => placeById(db, id)));
  const r = await cachedRoute(db, points);
  return r && { km: Math.round(r.km * 10) / 10, min: Math.round(r.min), path: r.polyline ? decodePolyline(r.polyline) : points.map(placeLatLng) };
}
