"use client";
// Motion stays where it explains a change: a live price tweens to its new value.
// Content is visible at rest; no scroll reveals, tilt, parallax or marquees (docs/decisions.md, 2026-12-07).
import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";

/** Tweens a number whenever `value` changes (GSAP). Good for live prices. */
export function TweenNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(value);
  useGSAP(() => {
    const o = { v: last.current };
    gsap.to(o, {
      v: value, duration: 0.4, ease: "power2.out",
      onUpdate: () => { if (ref.current) ref.current.textContent = format(o.v); },
      onComplete: () => { last.current = value; },
    });
  }, { dependencies: [value] });
  return <span ref={ref} className={className}>{format(value)}</span>;
}
