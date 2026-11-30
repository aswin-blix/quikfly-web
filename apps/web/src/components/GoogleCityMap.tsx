"use client";
// The ride map on Google Maps (docs/maps-plan.md): the same props as the demo CityMap. Positions arrive on the city map
// (x/y) and are converted with toLatLng, so simulated and live captains move on the real map. The road comes from
// GET /places/route (cached with the fare); before it arrives, or with no route, straight lines join the points.
import { useEffect, useRef, useState } from "react";
import { CITY_CENTER, placeLatLng, toLatLng, type LatLng, type Place } from "@quikfly/shared";
import { api } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";
import { GOOGLE_MAP_ID, MAP_FIT_PADDING, MAP_SINGLE_POINT_ZOOM, loadGoogleMaps } from "@/lib/maps";
import type { Pt } from "./CityMap";

type Props = {
  pickup?: Place | null; drop?: Place | null; stops?: Place[]; vehicle?: Pt | null; vehicleFrom?: Pt | null;
  showRoute?: boolean; searching?: boolean; kind?: "bike" | "car"; onFail: () => void;
};

/** A token colour (tokens.css) as a string Google's canvas can use. */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A round or square pin drawn with token colours; `text` goes inside (a stop's number, the vehicle's mark). */
function pin(shape: "round" | "square", fill: string, text = "", size = 18): HTMLElement {
  const el = document.createElement("div");
  Object.assign(el.style, {
    width: `${size}px`, height: `${size}px`, background: `var(${fill})`, border: "3px solid var(--map-pin-outline)",
    borderRadius: shape === "round" ? "999px" : "4px", boxShadow: "0 1px 4px rgba(0,0,0,.35)", display: "grid", placeItems: "center",
    color: "var(--on-brand)", font: "700 11px/1 var(--font-sans, sans-serif)", boxSizing: "content-box",
  });
  el.textContent = text;
  return el;
}

export function GoogleCityMap({ pickup, drop, stops = [], vehicle, vehicleFrom, showRoute, searching, kind = "car", onFail }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [maps, setMaps] = useState<{ g: typeof google.maps; map: google.maps.Map } | null>(null);
  const { theme } = useTheme();
  const [road, setRoad] = useState<{ key: string; path: LatLng[] } | null>(null);

  // The map, made again when the theme changes (Google's colour scheme is fixed when a map is created).
  useEffect(() => {
    let live = true;
    loadGoogleMaps().then((g) => {
      if (!live || !box.current) return;
      const map = new g.Map(box.current, {
        center: CITY_CENTER, zoom: 12, mapId: GOOGLE_MAP_ID, disableDefaultUI: true, zoomControl: true, clickableIcons: false,
        gestureHandling: "cooperative", colorScheme: theme === "dark" ? g.ColorScheme.DARK : g.ColorScheme.LIGHT,
      });
      setMaps({ g, map });
    }).catch(() => live && onFail());
    return () => { live = false; setMaps(null); };
  }, [theme, onFail]);

  const ids = [pickup, ...stops, drop].filter((p): p is Place => !!p).map((p) => p.id);
  const routeKey = pickup && drop ? ids.join(">") : "";

  // The road for this pickup, stops and drop.
  useEffect(() => {
    if (!routeKey) return;
    let live = true;
    api.places.route(routeKey.split(">")).then((r) => { if (live && r) setRoad({ key: routeKey, path: r.path }); }).catch(() => {});
    return () => { live = false; };
  }, [routeKey]);

  // Pins and lines: drawn again when anything moves; the view fits the trip only when the trip itself changes.
  const fitted = useRef("");
  useEffect(() => {
    if (!maps) return;
    const { g, map } = maps;
    const drawn: { setMap(m: google.maps.Map | null): void }[] = [];
    const marker = (at: LatLng, content: HTMLElement, title: string, z = 1) => {
      const m = new g.marker.AdvancedMarkerElement({ map, position: at, content, title, zIndex: z });
      drawn.push({ setMap: (x) => { m.map = x; } });
    };
    const line = (path: LatLng[], color: string, opts: Partial<google.maps.PolylineOptions> = {}) =>
      drawn.push(new g.Polyline({ map, path, strokeColor: color, strokeWeight: 5, strokeOpacity: 0.9, ...opts }));

    const points = [pickup, ...stops, drop].filter((p): p is Place => !!p);
    if (showRoute && pickup && drop) {
      const path = road?.key === routeKey ? road.path : points.map(placeLatLng);
      line(path, token("--accent"));
    }
    if (vehicleFrom && pickup) line([toLatLng(vehicleFrom), placeLatLng(pickup)], token("--success"), { strokeOpacity: 0.5, strokeWeight: 3 });
    if (pickup) marker(placeLatLng(pickup), pin("round", "--success", "", searching ? 22 : 16), `Pickup: ${pickup.name}`, 3);
    stops.forEach((s, i) => marker(placeLatLng(s), pin("round", "--accent", String(i + 1), 18), `Stop ${i + 1}: ${s.name}`, 2));
    if (drop) marker(placeLatLng(drop), pin("square", "--brand", "", 16), `Drop: ${drop.name}`, 3);
    if (vehicle) marker(toLatLng(vehicle), pin("round", "--brand", kind === "bike" ? "B" : "C", 20), kind === "bike" ? "Your bike" : "Your cab", 4);

    if (fitted.current !== ids.join(">") && points.length) {
      fitted.current = ids.join(">");
      if (points.length === 1) { map.setCenter(placeLatLng(points[0])); map.setZoom(MAP_SINGLE_POINT_ZOOM); }
      else {
        const b = new g.LatLngBounds();
        points.forEach((p) => b.extend(placeLatLng(p)));
        map.fitBounds(b, MAP_FIT_PADDING);
      }
    }
    return () => drawn.forEach((d) => d.setMap(null));
    // ids/routeKey are derived from the places listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maps, pickup, drop, stops, vehicle, vehicleFrom, showRoute, searching, kind, road]);

  return <div ref={box} className="relative w-full h-full min-h-[320px] overflow-hidden rounded-[1.25rem] border border-line bg-[var(--map-bg)]" aria-label="Map" />;
}
