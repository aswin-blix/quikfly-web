"use client";
// The ride map. With Google Maps on and a browser key (docs/maps-plan.md) it is GoogleCityMap; otherwise the
// stylised demo map below. The props (pickup, drop, vehicle position on the city map) are the same for both.
import { useCallback, useState } from "react";
import type { Place } from "@quikfly/shared";
import { useConfig } from "@/components/ConfigProvider";
import { cx } from "@/lib/format";
import { googleMapOn } from "@/lib/maps";
import { GoogleCityMap } from "./GoogleCityMap";

export type Pt = { x: number; y: number };

/** Point on the curved route between a and b at t (0..1). */
export function routePoint(a: Pt, b: Pt, t: number): Pt {
  const c = control(a, b);
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}
/** Where the simulated driver starts before heading to the pickup. */
export const driverStartFor = (pickup: Pt): Pt => ({ x: Math.max(4, pickup.x - 14), y: Math.min(96, pickup.y + 12) });

/**
 * Point on the route through `points` (pickup, stops…, drop) at t (0..1): t is shared out
 * by each leg's straight-line length, and each leg follows the same curve as routePoint.
 */
export function routeVia(points: Pt[], t: number): Pt {
  if (points.length < 2) return points[0];
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let left = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] || i === lens.length - 1) return routePoint(points[i], points[i + 1], lens[i] ? Math.min(1, left / lens[i]) : 1);
    left -= lens[i];
  }
  return points[points.length - 1];
}

/** Simulated vehicle position for a ride phase, with t = progress through that phase (0..1). */
export function vehiclePosition(phase: "arriving" | "ontrip" | "done", pickup: Pt, drop: Pt, t: number, stops: Pt[] = []): Pt {
  if (phase === "done") return drop;
  if (phase === "ontrip") return routeVia([pickup, ...stops, drop], t);
  const s = driverStartFor(pickup);
  return { x: s.x + (pickup.x - s.x) * t, y: s.y + (pickup.y - s.y) * t };
}

function control(a: Pt, b: Pt): Pt {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  return { x: mx - dy * 0.25, y: my + dx * 0.25 };
}

type MapProps = {
  pickup?: Place | null; drop?: Place | null; stops?: Place[]; vehicle?: Pt | null; vehicleFrom?: Pt | null;
  showRoute?: boolean; searching?: boolean; kind?: "bike" | "car";
  /** A small, still preview of the route (the home page's booking widget): always the demo map, framed on the
   *  route, no animation. Its container sets the size. */
  preview?: boolean;
};

/** Width ÷ height of the preview frame; the container should use the same aspect ratio. */
export const PREVIEW_ASPECT = 2.6;

export function CityMap(props: MapProps) {
  const config = useConfig();
  // If Google's script fails to load (offline, blocked key), fall back to the demo map.
  const [failed, setFailed] = useState(false);
  const onFail = useCallback(() => setFailed(true), []);
  if (!props.preview && googleMapOn(config?.settings) && !failed) return <GoogleCityMap {...props} onFail={onFail} />;
  return <DemoCityMap {...props} />;
}

/** The preview's viewBox: the full map width, cropped vertically around the route (wider if the route is tall). */
function previewBox(a: Pt, b: Pt): string {
  const margin = 10; // room for the pins' labels above and below
  const top = Math.min(a.y, b.y) - margin, bottom = Math.max(a.y, b.y) + margin;
  const w = Math.max(100, (bottom - top) * PREVIEW_ASPECT), h = w / PREVIEW_ASPECT;
  const y = Math.min(Math.max((top + bottom) / 2 - h / 2, 0), Math.max(0, 100 - h));
  return `${50 - w / 2} ${y} ${w} ${h}`;
}

function DemoCityMap({ pickup, drop, stops = [], vehicle, vehicleFrom, showRoute, searching, kind = "car", preview }: MapProps) {
  const PLACES = useConfig()?.places ?? [];
  // The route as one path: a curved leg from each point to the next (pickup → stops → drop).
  const routeD = pickup && drop
    ? [pickup, ...stops, drop].slice(1).reduce((d, p, i, legs) => {
        const from = i === 0 ? pickup : legs[i - 1];
        const k = control(from, p);
        return `${d} Q ${k.x} ${k.y} ${p.x} ${p.y}`;
      }, `M${pickup.x} ${pickup.y}`)
    : null;
  const onRoute = (id: string) => pickup?.id === id || drop?.id === id || stops.some((s) => s.id === id);
  return (
    <div className={cx("relative w-full h-full overflow-hidden border border-line bg-[var(--map-bg)]", preview ? "rounded-lg" : "min-h-[320px] rounded-[1.25rem]")}>
      <svg viewBox={preview && pickup && drop ? previewBox(pickup, drop) : "0 0 100 100"} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 w-full h-full">
        <defs>
          <pattern id="grid" width="6" height="6" patternUnits="userSpaceOnUse">
            <path d="M6 0H0V6" fill="none" stroke="var(--map-grid)" strokeWidth="0.35" />
          </pattern>
          <linearGradient id="sea" x1="0" x2="1">
            <stop offset="0" stopColor="var(--map-water-from)" /><stop offset="1" stopColor="var(--map-water-to)" />
          </linearGradient>
          <filter id="glow"><feGaussianBlur stdDeviation="0.8" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        <rect x="-100" y="-100" width="300" height="300" fill="url(#grid)" />
        {/* Bay of Bengal */}
        <path d="M88 0 C 86 20, 90 35, 87 50 S 92 80, 95 100 L100 100 L100 0 Z" fill="url(#sea)" />
        {/* Parks */}
        <circle cx="40" cy="70" r="5" fill="var(--map-park)" />
        <circle cx="36" cy="22" r="3" fill="var(--map-park)" />
        {/* Rivers */}
        <path d="M0 33 C 20 30, 40 40, 60 36 S 80 40, 88 42" stroke="var(--map-river)" strokeWidth="1.4" fill="none" />
        <path d="M10 70 C 30 62, 55 66, 72 62 S 84 60, 88 60" stroke="var(--map-river)" strokeWidth="1.6" fill="none" />
        {/* Arterial roads */}
        {[
          "M0 50 C 25 48, 50 52, 88 46", "M30 0 C 34 30, 40 60, 30 100", "M60 0 C 58 30, 54 60, 58 100",
          "M10 100 C 30 70, 60 40, 88 20", "M45 55 C 60 70, 75 85, 84 100", "M0 20 C 30 25, 60 22, 88 28",
        ].map((d) => <path key={d} d={d} stroke="var(--map-road)" strokeWidth="1.3" fill="none" />)}
        {[
          "M0 50 C 25 48, 50 52, 88 46", "M30 0 C 34 30, 40 60, 30 100", "M10 100 C 30 70, 60 40, 88 20",
        ].map((d) => <path key={d + "c"} d={d} stroke="var(--map-road-line)" strokeWidth="0.3" strokeDasharray="1.5 1.5" fill="none" />)}

        {/* Landmarks */}
        {PLACES.map((p) => (
          <g key={p.id} opacity={onRoute(p.id) ? 0 : 0.6}>
            <circle cx={p.x} cy={p.y} r="0.7" fill="var(--map-landmark)" />
            <text x={p.x + 1.4} y={p.y + 0.8} fontSize="2.2" fill="var(--map-landmark-text)">{p.name.split(" ")[0]}</text>
          </g>
        ))}

        {/* Route */}
        {routeD && showRoute && (
          <>
            <path d={routeD} stroke="var(--accent)" strokeOpacity="0.25" strokeWidth="2.2" fill="none" strokeLinecap="round" />
            <path d={routeD} stroke="var(--accent)" strokeWidth="0.8" fill="none" strokeDasharray="2 2" className={preview ? undefined : "route-dash"} strokeLinecap="round" filter={preview ? undefined : "url(#glow)"} />
          </>
        )}
        {/* Stops: numbered pins */}
        {stops.map((s, i) => (
          <g key={`${s.id}-${i}`}>
            <circle cx={s.x} cy={s.y} r="2" fill="var(--accent)" stroke="var(--map-pin-outline)" strokeWidth="0.7" />
            <text x={s.x} y={s.y + 0.8} fontSize="2.2" textAnchor="middle" fill="var(--on-brand)" fontWeight="700">{i + 1}</text>
            <Label p={s} color="var(--accent)" text={s.name} dy={pickup && s.y >= pickup.y ? 5.5 : -5.5} />
          </g>
        ))}
        {vehicleFrom && pickup && (
          <path d={`M${vehicleFrom.x} ${vehicleFrom.y} L ${pickup.x} ${pickup.y}`} stroke="var(--success)" strokeOpacity="0.4" strokeWidth="0.5" strokeDasharray="1 1.2" />
        )}

        {/* Pins */}
        {pickup && (
          <g>
            {searching && <circle cx={pickup.x} cy={pickup.y} r="4" fill="var(--success)" fillOpacity="0.35" className="pulse-ring" />}
            <circle cx={pickup.x} cy={pickup.y} r="2" fill="var(--success)" stroke="var(--map-pin-outline)" strokeWidth="0.8" />
            <Label p={pickup} color="var(--success)" text={pickup.name} dy={pickup.y < (drop?.y ?? 0) ? -5.5 : 5.5} />
          </g>
        )}
        {drop && (
          <g>
            <rect x={drop.x - 1.8} y={drop.y - 1.8} width="3.6" height="3.6" fill="var(--brand)" stroke="var(--map-pin-outline)" strokeWidth="0.8" />
            <Label p={drop} color="var(--brand)" text={drop.name} dy={pickup && drop.y <= pickup.y ? -5.5 : 5.5} />
          </g>
        )}
        {vehicle && (
          <g transform={`translate(${vehicle.x} ${vehicle.y})`} filter="url(#glow)">
            <circle r="3.2" fill="var(--map-pin-outline)" stroke="var(--brand)" strokeWidth="0.6" />
            {kind === "bike" ? (
              <g fill="none" stroke="var(--brand)" strokeWidth="0.45"><circle cx="-1.2" cy="0.6" r="0.9" /><circle cx="1.2" cy="0.6" r="0.9" /><path d="M-1.2 .6 L0 -1 L1.2 .6 M0 -1 L.8 -1.2" /></g>
            ) : (
              <g fill="var(--brand)"><rect x="-1.7" y="-0.9" width="3.4" height="1.6" rx="0.5" /><rect x="-1" y="-1.6" width="2" height="0.9" rx="0.3" /><circle cx="-1" cy="0.8" r="0.45" fill="var(--map-pin-outline)" stroke="var(--brand)" strokeWidth="0.25" /><circle cx="1" cy="0.8" r="0.45" fill="var(--map-pin-outline)" stroke="var(--brand)" strokeWidth="0.25" /></g>
            )}
          </g>
        )}
      </svg>
      {!preview && <div className="absolute left-3 bottom-3 text-[10px] text-muted bg-ink/70 px-2 py-1 rounded-md">Demo map · Chennai</div>}
    </div>
  );
}

function Label({ p, color, text, dy }: { p: Pt; color: string; text: string; dy: number }) {
  const t = text.length > 26 ? text.slice(0, 25) + "…" : text;
  const w = t.length * 1.25 + 3;
  const x = Math.min(99 - w, Math.max(1, p.x - w / 2));
  const y = p.y + dy;
  return (
    <g>
      <rect x={x} y={y - 2.5} width={w} height="5" rx="1.2" fill="var(--map-label-bg)" stroke={color} strokeWidth="0.3" />
      <text x={x + 1.5} y={y + 0.9} fontSize="2.4" fill="var(--map-label-text)" fontWeight="600">{t}</text>
    </g>
  );
}
