/// <reference types="google.maps" />
// Google Maps on the website (docs/maps-plan.md). Search goes through the API (its server key); only the map itself
// loads Google's script, with the browser key below. Off or no key = catalog places and the demo map.
import { DEFAULT_SETTINGS, type Settings } from "@quikfly/shared";

/** Browser key (Maps JavaScript API only, restricted to our sites). Empty = the demo map. */
export const GOOGLE_MAPS_BROWSER_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "";
/** Map style id from Google Cloud (needed for advanced markers). Google's demo id works until one is made. */
export const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || "DEMO_MAP_ID";
/** How long the place search waits after the last key press (ms), so Google isn't asked on every letter. */
export const PLACE_SEARCH_DEBOUNCE_MS = 250;
/** Map zoom with only one point to show. */
export const MAP_SINGLE_POINT_ZOOM = 14;
/** Padding (px) around the points when the map fits them. */
export const MAP_FIT_PADDING = 48;

/** Place search asks the API for Google suggestions (the API also needs its key; without it, catalog only). */
export const googleSearchOn = (s: Settings | undefined) => (s ?? DEFAULT_SETTINGS).featureGoogleMaps === true;
/** The map is Google's: the switch is on and this build has a browser key. */
export const googleMapOn = (s: Settings | undefined) => googleSearchOn(s) && GOOGLE_MAPS_BROWSER_KEY !== "";

/** A new search session token (one per search, ended by picking a place). */
export const newSearchSession = () => crypto.randomUUID();

let loading: Promise<typeof google.maps> | null = null;

/** Loads the Maps JavaScript API once, with the marker library. */
export function loadGoogleMaps(): Promise<typeof google.maps> {
  if (typeof window === "undefined") return Promise.reject(new Error("No window"));
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  loading ??= new Promise((resolve, reject) => {
    const cb = "__quikflyMapsReady";
    (window as unknown as Record<string, () => void>)[cb] = () => resolve(window.google.maps);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_BROWSER_KEY)}&v=weekly&libraries=marker&loading=async&callback=${cb}`;
    s.async = true;
    s.onerror = () => { loading = null; reject(new Error("Google Maps didn't load.")); };
    document.head.appendChild(s);
  });
  return loading;
}
