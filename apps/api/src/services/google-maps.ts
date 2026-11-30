// The only file that calls Google Maps Platform (docs/maps-plan.md): Places Autocomplete, Place Details and Routes.
// Each call has a timeout; callers decide what to do when Google fails (search: catalog only; fares: straight line).
import { MAPS, serviceBounds, type LatLng } from "@quikfly/shared";
import { GOOGLE_MAPS } from "../config";
import type { Env } from "../env";

/** The server key and hosts, the same for every request of this Worker, so they're kept once per isolate. */
let conf: { key: string; places: string; routes: string } | null = null;

/** Called on each request (index.ts) with the Worker's env. */
export function configureMaps(env: Pick<Env, "GOOGLE_MAPS_SERVER_KEY" | "GOOGLE_MAPS_API_BASE">) {
  const key = env.GOOGLE_MAPS_SERVER_KEY?.trim();
  const base = env.GOOGLE_MAPS_API_BASE?.trim();
  conf = key ? { key, places: base || GOOGLE_MAPS.placesBase, routes: base || GOOGLE_MAPS.routesBase } : null;
}

/** True when the server key is set (the setting is checked separately). */
export const mapsConfigured = () => conf !== null;

export class MapsError extends Error {}

async function call<T>(url: string, mask: string, body?: unknown): Promise<T> {
  if (!conf) throw new MapsError("Google Maps isn't configured.");
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": conf.key, "X-Goog-FieldMask": mask },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(MAPS.timeoutMs),
  });
  if (!res.ok) throw new MapsError(`Google Maps answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}

const area = (text: string, name: string) =>
  text.split(",").map((s) => s.trim()).filter((s) => s && s !== name && !GOOGLE_MAPS.areaNoise.test(s))[0] ?? "";

export interface Suggestion { googleId: string; name: string; area: string }

/** Places Autocomplete (New), inside the service area. `session` groups the typing with the Place Details that ends it. */
export async function autocomplete(input: string, session?: string): Promise<Suggestion[]> {
  const { low, high } = serviceBounds();
  const ll = (p: LatLng) => ({ latitude: p.lat, longitude: p.lng });
  const r = await call<{ suggestions?: { placePrediction?: { placeId: string; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } }[] }>(
    `${conf?.places}/v1/places:autocomplete`, GOOGLE_MAPS.autocompleteMask,
    { input, sessionToken: session, includedRegionCodes: GOOGLE_MAPS.regionCodes, locationRestriction: { rectangle: { low: ll(low), high: ll(high) } } },
  );
  return (r.suggestions ?? []).flatMap((s) => {
    const p = s.placePrediction;
    const name = p?.structuredFormat?.mainText?.text?.trim();
    return p?.placeId && name ? [{ googleId: p.placeId, name, area: area(p.structuredFormat?.secondaryText?.text ?? "", name) }] : [];
  }).slice(0, MAPS.maxSuggestions);
}

/** Place Details (New): the name and position of one Google place. */
export async function placeDetails(googleId: string, session?: string): Promise<{ name: string; area: string; lat: number; lng: number }> {
  const qs = session ? `?sessionToken=${encodeURIComponent(session)}` : "";
  const r = await call<{ displayName?: { text: string }; shortFormattedAddress?: string; location?: { latitude: number; longitude: number } }>(
    `${conf?.places}/v1/places/${encodeURIComponent(googleId)}${qs}`, GOOGLE_MAPS.detailsMask,
  );
  const name = r.displayName?.text?.trim() || r.shortFormattedAddress?.split(",")[0]?.trim();
  if (!name || !r.location) throw new MapsError("Google returned a place without a name or position.");
  return { name, area: area(r.shortFormattedAddress ?? "", name), lat: r.location.latitude, lng: r.location.longitude };
}

/** Routes API: road km, driving minutes (no traffic) and the encoded polyline through `points` in order. */
export async function computeRoute(points: LatLng[]): Promise<{ km: number; min: number; polyline: string }> {
  const wp = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  const r = await call<{ routes?: { distanceMeters?: number; duration?: string; polyline?: { encodedPolyline?: string } }[] }>(
    `${conf?.routes}/directions/v2:computeRoutes`, GOOGLE_MAPS.routesMask,
    {
      origin: wp(points[0]), destination: wp(points[points.length - 1]), intermediates: points.slice(1, -1).map(wp),
      travelMode: "DRIVE", routingPreference: "TRAFFIC_UNAWARE", units: "METRIC",
    },
  );
  const route = r.routes?.[0];
  if (!route?.distanceMeters) throw new MapsError("Google found no road route.");
  return { km: route.distanceMeters / 1000, min: parseFloat(route.duration ?? "0") / 60, polyline: route.polyline?.encodedPolyline ?? "" };
}
