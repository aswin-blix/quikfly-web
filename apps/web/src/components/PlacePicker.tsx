"use client";
// A pickup or drop field: search the places, saved ones first. Used by rides, Quick parcels and saved places.
// With Google Maps on (docs/maps-plan.md), Google's suggestions follow the catalog's; picking one resolves it to a place.
import { useEffect, useRef, useState } from "react";
import { Clock, MapPin } from "lucide-react";
import { MAPS, type Place, type SavedPlace } from "@quikfly/shared";
import { api } from "@/lib/api";
import { useSettings } from "@/components/ConfigProvider";
import { PLACE_SEARCH_DEBOUNCE_MS, googleSearchOn, newSearchSession } from "@/lib/maps";
import { PLACE_ICON } from "./PlaceIcons";

export function PlacePicker({
  icon, placeholder, value, onChange, exclude, autoFocus, saved = [], id, label,
}: { id?: string; label?: string; icon: React.ReactNode; placeholder: string; value: Place | null; onChange: (p: Place | null) => void; exclude?: string; autoFocus?: boolean; saved?: SavedPlace[] }) {
  const [q, setQ] = useState(value?.name ?? "");
  const [open, setOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [results, setResults] = useState<Place[]>([]);
  const [err, setErr] = useState("");
  const google = googleSearchOn(useSettings());
  // One Google session per search: typing plus the pick are billed as one. A new one starts after each pick.
  const session = useRef("");
  useEffect(() => setQ(value?.name ?? ""), [value]);
  const browsing = q === "" || q === value?.name;
  useEffect(() => {
    if (!open) return;
    let live = true;
    const term = browsing ? "" : q;
    if (google && term && !session.current) session.current = newSearchSession();
    const t = setTimeout(() => {
      api.places.search(term, google ? { google: true, session: session.current || undefined } : undefined)
        .then((r) => { if (live) setResults(r.filter((p) => p.id !== exclude)); })
        .catch(() => { if (live) setResults([]); });
    }, term && google ? PLACE_SEARCH_DEBOUNCE_MS : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, open, exclude, browsing, google]);

  const pick = async (p: Place) => {
    setOpen(false);
    setErr("");
    if (!p.resolve) return onChange(p);
    try {
      const place = await api.places.resolve(p.id.slice(MAPS.suggestionPrefix.length), session.current || undefined);
      session.current = "";
      onChange(place);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "We couldn't load that place.");
    }
  };
  const fromGoogle = results.some((p) => p.resolve);
  // Before the rider types, saved places come first.
  const savedHere = browsing ? saved.filter((s) => s.place.id !== exclude) : [];

  return (
    // Closes only when focus leaves the field and its list, so Tab can reach an option and Enter pick it.
    // The delay lets a click land where a button doesn't take focus (Safari).
    <div className="relative"
      onFocus={() => clearTimeout(closing.current)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closing.current = setTimeout(() => setOpen(false), 150); }}>
      <div className="flex items-center gap-3 field !pr-12">
        {icon}
        <input id={id} aria-label={label ?? placeholder} autoComplete="off" className="bg-transparent outline-none flex-1 min-w-0" placeholder={placeholder} value={q} autoFocus={autoFocus && !value}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); if (!e.target.value) onChange(null); }} />
      </div>
      {open && (results.length > 0 || savedHere.length > 0) && (
        <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto scrollbar-thin rounded-xl border border-line bg-coal shadow-2xl">
          {savedHere.map((s) => {
            const Icon = PLACE_ICON[s.kind];
            return (
              <button key={s.id} type="button" onMouseDown={() => { onChange(s.place); setOpen(false); }} onClick={() => { onChange(s.place); setOpen(false); }}
                className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-fg/5 text-left border-b border-line">
                <Icon size={14} className="text-gold" />
                <span><span className="block text-sm font-medium">{s.label}</span><span className="block text-xs text-subtle">{s.place.name}</span></span>
              </button>
            );
          })}
          {results.map((p) => (
            <button key={p.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}
              className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-fg/5 text-left">
              {p.resolve ? <MapPin size={14} className="text-subtle" /> : <Clock size={14} className="text-subtle" />}
              <span><span className="block text-sm">{p.name}</span><span className="block text-xs text-subtle">{p.area ? `${p.area}, Chennai` : "Chennai"}</span></span>
            </button>
          ))}
          {fromGoogle && <p className="px-3 py-1.5 text-[11px] text-subtle text-right border-t border-line">Powered by Google</p>}
        </div>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-danger">{err}</p>}
    </div>
  );
}
