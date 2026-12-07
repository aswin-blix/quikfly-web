"use client";
import { motion } from "framer-motion";
import { useRef } from "react";
import {
  ArrowRight, BadgePercent, Download, Headphones, IndianRupee, MapPin, PhoneCall, Route, ShieldCheck, Share2, Smartphone, Timer, UserCheck, Wallet,
} from "lucide-react";
import { BookingWidget } from "@/components/BookingWidget";
import { Logo } from "@/components/Logo";
import { SceneArt } from "@/components/SceneArt";
import { Accordion, GhostLink, SectionTitle } from "@/components/ui";
import { inr, todayISO } from "@/lib/format";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/gsap";
import { Link, qs } from "@/lib/nav";
import { serviceByKey, SERVICES } from "@/lib/services";
import { ANDROID_APP } from "@/lib/site";
import { useApp } from "@/components/AppProvider";
import { useConfig, useSettings } from "@/components/ConfigProvider";
import { useTours } from "@/components/catalog-hooks";
import { useOpenServices, useServiceOn } from "@/components/ServiceGate";

// The home page. Its look follows the redesign of 2026-12-07 (docs/decisions.md): one accent (gold) used sparingly,
// no gradient text, glows or looping motion, every section visible at rest, and no figures we can't stand behind
// (ratings, ride counts and reviews come back only as real numbers after launch).

export function HomeScreen() {
  return (
    <>
      <Hero />
      <ServicesGrid />
      <Offers />
      <Popular />
      <Safety />
      <AppDownload />
      <FaqTeaser />
    </>
  );
}

/* ── Hero: what QuikFly does on the left, the booking widget (with its route preview) on the right ── */
function Hero() {
  const ref = useRef<HTMLElement>(null);
  // The page's one entrance: a short fade and rise, text first, then the widget.
  useGSAP(() => {
    if (prefersReducedMotion()) return;
    gsap.from(".hero-in", { y: 8, opacity: 0, duration: 0.4, stagger: 0.05, ease: "power3.out" });
  }, { scope: ref });

  return (
    <section ref={ref} className="max-w-7xl mx-auto px-4 pt-12 pb-16 sm:pt-20 lg:pb-24 grid grid-cols-1 [&>*]:min-w-0 lg:grid-cols-[1fr_1.05fr] gap-10 lg:gap-14 items-center">
      <div>
        <h1 className="hero-in font-display text-[2.5rem] leading-[1.06] sm:text-6xl tracking-tight text-balance">
          Bike, cab, bus and holiday. <span className="text-gold">One wallet</span>
        </h1>
        <p className="hero-in text-muted text-lg mt-5 max-w-lg">
          Bike taxis in minutes, cabs across town, sleeper buses between cities, holidays abroad and rentals for the whole gang. One login, one wallet.
        </p>
        <div className="hero-in flex flex-wrap gap-3 mt-8">
          <Link href="/cab" className="btn-gold rounded-xl px-5 h-12 text-base inline-flex items-center gap-2">Book a ride <ArrowRight size={18} /></Link>
          <GhostLink href="/holidays" className="text-base h-12 py-0">Plan a holiday</GhostLink>
        </div>
        <ul className="hero-in flex flex-wrap gap-x-6 gap-y-2 mt-8 text-sm text-muted">
          {["Fare shown before you book", "Refunds go to your QuikFly wallet"].map((t) => (
            <li key={t} className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-gold" />{t}</li>
          ))}
        </ul>
      </div>
      <div className="hero-in"><BookingWidget /></div>
    </section>
  );
}

function ServicesGrid() {
  const open = useOpenServices();
  return (
    <section className="max-w-7xl mx-auto px-4 py-12">
      <SectionTitle eyebrow="Our services" title="Where do you want to go today?" />
      <div className={`grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 ${open.length > 6 ? "lg:grid-cols-4 xl:grid-cols-7" : "lg:grid-cols-6"}`}>
        {open.map((s) => (
          <Link key={s.key} href={s.href} className="group panel overflow-hidden transition-colors hover:border-line-strong">
            <img src={s.image} alt={s.action} className="w-full aspect-[3/2] object-cover" />
            <div className="p-3">
              <p className="flex items-center gap-2 text-sm font-medium group-hover:text-gold transition-colors"><s.icon size={16} strokeWidth={1.5} className="text-muted group-hover:text-gold transition-colors" />{s.action}</p>
              <p className="text-xs text-subtle mt-1">{s.tagline}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ── Offers: draggable carousel (Framer Motion drag) ── */
function Offers() {
  const isOn = useServiceOn();
  const OFFERS = useConfig()?.offers ?? [];
  const wrap = useRef<HTMLDivElement>(null);
  const { toast } = useApp();
  return (
    <section className="max-w-7xl mx-auto px-4 py-12">
      <div className="flex items-end justify-between">
        <SectionTitle eyebrow="Offers" title="Deals worth the trip" />
        <Link href="/offers" className="text-gold text-sm mb-8 hidden sm:flex items-center gap-1">View all <ArrowRight size={14} /></Link>
      </div>
      <div ref={wrap} className="overflow-hidden -mx-4 px-4">
        <motion.div drag="x" dragConstraints={wrap} className="flex gap-4 w-max cursor-grab active:cursor-grabbing">
          {OFFERS.filter((o) => o.service === "all" || isOn(o.service)).map((o) => {
            const s = SERVICES.find((x) => x.key === o.service);
            return (
              <div key={o.id} className="w-[300px] sm:w-[340px] rounded-2xl p-6 border border-line bg-coal select-none">
                <BadgePercent size={18} strokeWidth={1.5} className="text-gold" />
                <p className="font-display text-xl mt-4 leading-tight">{o.title}</p>
                <p className="text-sm text-muted mt-2">{o.description}</p>
                <div className="flex items-center justify-between mt-6">
                  <button onClick={() => { try { navigator.clipboard.writeText(o.code); } catch { /* ignore */ } toast(`Code ${o.code} copied`); }}
                    className="font-mono text-sm border border-dashed border-line-strong px-3 py-1.5 rounded-md hover:bg-smoke transition-colors">{o.code}</button>
                  {s && <Link href={s.href} className="text-xs text-soft hover:text-gold">Use on {s.nav} →</Link>}
                </div>
              </div>
            );
          })}
        </motion.div>
      </div>
      <p className="text-xs text-faint mt-3">Drag to see more →</p>
    </section>
  );
}

function Popular() {
  const TOURS = useTours() ?? [];
  const settings = useSettings();
  const POPULAR_ROUTES = (useConfig()?.popularRoutes ?? []).map((r) => [r.from, r.to] as [string, string]);
  return (
    <section className="max-w-7xl mx-auto px-4 py-12 grid lg:grid-cols-2 gap-8">
      <div className="panel p-6 h-full">
          <p className="text-sm text-gold mb-1">Popular bus routes</p>
          <h3 className="font-display text-2xl mb-5">Book your next intercity trip</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            {POPULAR_ROUTES.map(([a, b]) => (
              <Link key={a + b} href={`/bus/search${qs({ from: a, to: b, date: todayISO(1) })}`}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 h-11 rounded-lg border border-line hover:border-line-strong hover:bg-smoke transition-colors text-sm">
                <span>{a}</span><RouteLine /><span>{b}</span>
              </Link>
            ))}
          </div>
      </div>
      <div className="panel p-6 h-full">
          <p className="text-sm text-gold mb-1">Trending holidays</p>
          <h3 className="font-display text-2xl mb-5">Where everyone is heading</h3>
          <div className="grid grid-cols-2 gap-3">
            {TOURS.slice(0, 4).map((t) => (
              <Link key={t.id} href={`/holidays/${t.slug}`} className="on-media group relative rounded-xl overflow-hidden aspect-[4/3]">
                <SceneArt tour={t} className="absolute inset-0 w-full h-full" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                <div className="absolute bottom-0 p-3"><p className="text-sm font-semibold leading-tight">{t.title}</p><p className="text-xs text-gold">from {inr(t.price)}{settings.gstTours ? " + GST" : ""}</p></div>
              </Link>
            ))}
          </div>
      </div>
    </section>
  );
}

/** QuikFly's route line: pickup dot, dotted gold line, drop pin. Used wherever a trip from A to B is listed. */
function RouteLine() {
  return (
    <span aria-hidden className="relative h-2 flex items-center">
      <span className="w-2 h-2 rounded-full bg-success shrink-0" />
      <span className="flex-1 border-t border-dashed border-gold mx-1" />
      <span className="w-2 h-2 rounded-[2px] bg-gold shrink-0" />
    </span>
  );
}

function Safety() {
  const items: [typeof ShieldCheck, string, string][] = [
    [UserCheck, "Verified drivers", "Background-checked partners with police verification and training."],
    [Share2, "Share live trip", "Family can follow your ride in real time with one tap."],
    [PhoneCall, "24×7 SOS", "Emergency button connects you to our safety team and local police."],
    [ShieldCheck, "Ride insurance", "Every trip is insured for you and your belongings."],
  ];
  return (
    <section className="max-w-7xl mx-auto px-4 py-16 grid lg:grid-cols-2 gap-12 items-center">
      <div>
        <SectionTitle eyebrow="Safety first" title="Built so your family sleeps easy" sub="Safety isn't a feature we bolted on. It's in every ride, every bus and every rental." />
        <div className="relative pl-8">
          <span className="absolute left-[11px] top-2 bottom-2 w-px bg-line" />
          <div className="space-y-6">
            {items.map(([I, t, d]) => (
              <div key={t} className="relative">
                <span className="absolute -left-8 top-0 w-6 h-6 rounded-full bg-ink border border-line grid place-items-center"><I size={12} strokeWidth={1.75} className="text-gold" /></span>
                <p className="font-medium">{t}</p><p className="text-sm text-muted mt-0.5">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="relative rounded-2xl overflow-hidden border border-line">
          <img src={serviceByKey("bike").image} alt="" className="w-full aspect-[4/3] object-cover" />
          <div className="absolute bottom-4 left-4 right-4 sm:right-auto panel p-4 flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-success/15 text-success grid place-items-center"><ShieldCheck size={20} strokeWidth={1.5} /></span>
            <div><p className="text-sm font-medium">Trip shared with Amma</p><p className="text-xs text-muted">Live location · ETA 12 min</p></div>
          </div>
      </div>
    </section>
  );
}

function AppDownload() {
  return (
    <section className="max-w-7xl mx-auto px-4 py-16">
      <div className="panel overflow-hidden grid lg:grid-cols-2 items-center">
        <div className="p-8 sm:p-12">
          <Smartphone className="text-gold" size={24} strokeWidth={1.5} />
          <h2 className="font-display text-3xl sm:text-4xl mt-4">Your next trip is one tap away</h2>
          <p className="text-muted mt-3">Live tracking, instant OTP, wallet cashback and app-only offers. The Android app is ready to try. On an iPhone, use this website in Safari (Share → Add to Home Screen) until the iPhone app arrives.</p>
          <ul className="mt-6 space-y-2 text-sm text-soft">
            {[[Timer, "Rides in under 5 minutes"], [Wallet, "QuikFly wallet with instant refunds"], [Headphones, "In-app 24×7 support"]].map(([I, t]) => {
              const Icon = I as typeof Timer;
              return <li key={t as string} className="flex items-center gap-2"><Icon size={16} strokeWidth={1.5} className="text-gold" />{t as string}</li>;
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-3 mt-8">
            <a href={ANDROID_APP.downloadUrl} download
              className="btn-gold flex items-center gap-2.5 px-5 py-3 rounded-xl text-sm">
              <Download size={18} />
              <span className="text-left leading-tight">Download for Android<span className="block text-[11px] font-normal opacity-80">APK · {ANDROID_APP.size} · {ANDROID_APP.minAndroid}</span></span>
            </a>
            <span className="flex items-center gap-2 px-4 py-3 rounded-xl border border-line text-sm text-muted"><Smartphone size={16} />iPhone: coming later</span>
          </div>
          <p className="text-xs text-subtle mt-3">
            Not on Google Play yet, so Android asks you to allow the install.{" "}
            <a href={ANDROID_APP.releaseUrl} target="_blank" rel="noopener noreferrer" className="text-gold hover:underline">Install steps and older phones</a>
          </p>
        </div>
        <div className="relative h-[420px] flex items-end justify-center overflow-hidden bg-smoke">
          <div className="w-[230px]"><PhoneMock /></div>
        </div>
      </div>
    </section>
  );
}

function PhoneMock() {
  return (
    <div className="on-media w-[230px] h-[460px] rounded-[2.4rem] border-[6px] border-line bg-ink shadow-lg overflow-hidden mx-auto translate-y-16">
      <div className="h-6 flex justify-center"><span className="w-20 h-4 bg-line rounded-b-xl" /></div>
      <div className="p-3 space-y-2">
        <Logo alt="" className="w-full" imgClassName="w-full h-auto" />
        <div className="grid grid-cols-3 gap-1.5">
          {/* The app: it has no parcels until step 5 of docs/parcel-service-plan.md. */}
          {SERVICES.filter((s) => s.key !== "parcel").map((s) => <div key={s.key} className="rounded-lg overflow-hidden border border-line"><img src={s.image} alt="" className="aspect-square object-cover" /><p className="text-[8px] text-center py-0.5">{s.nav}</p></div>)}
        </div>
        <div className="rounded-lg bg-smoke p-2 text-[9px] space-y-1">
          <p className="flex items-center gap-1"><MapPin size={9} className="text-success" />T. Nagar</p>
          <p className="flex items-center gap-1"><Route size={9} className="text-gold" />Chennai Airport</p>
        </div>
        <div className="btn-gold rounded-lg text-[10px] text-center py-1.5 flex items-center justify-center gap-1"><IndianRupee size={9} />Book Mini · ₹313</div>
      </div>
    </div>
  );
}

function FaqTeaser() {
  const FAQS = useConfig()?.faqs ?? [];
  const items = FAQS.filter((_, i) => [0, 3, 6, 8].includes(i));
  return (
    <section className="max-w-4xl mx-auto px-4 py-16">
      <SectionTitle center eyebrow="Questions" title="Good to know" />
      <Accordion items={items.map((f) => ({ q: f.q, a: f.a }))} defaultOpen={0} />
      <p className="text-center mt-6"><Link href="/help" className="text-gold text-sm">Visit the help centre →</Link></p>
    </section>
  );
}

