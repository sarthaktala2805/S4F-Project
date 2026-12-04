import Link from "next/link";
import { getApiBaseUrl } from "@/lib/vehiclesApi";
import {
  BatteryCharging,
  Compass,
  Database,
  Globe2,
  ShieldCheck,
  Zap,
} from "lucide-react";

interface CorePillar {
  id: string;
  title: string;
  description: string;
  badge: string;
  icon: typeof Database;
  href?: string;
  ctaLabel?: string;
}

const CORE_PILLARS: ReadonlyArray<CorePillar> = [
  {
    id: "ev-explorer",
    title: "Global EV Provenance Across 8 Categories",
    description:
      "Verified specifications across cars, 2-wheelers, 3-wheelers, buses, trucks, vans, pickups, and commercial EVs with source citations and explicit unknown/unavailable handling.",
    badge: "Module 1 • Zero Invented Values",
    icon: Database,
    href: "/vehicles",
    ctaLabel: "Explore Global EV Database →",
  },
  {
    id: "energy-estimator",
    title: "Physics vs. Real-Data ML Energy Estimation",
    description:
      "Deterministic longitudinal vehicle dynamics separated from empirical ML models trained strictly on real-world open telemetry, with clear category-coverage disclosures.",
    badge: "Modules 2–3 • Honest Modeling",
    icon: Zap,
    href: "/estimate",
    ctaLabel: "Launch Energy & Range Estimator →",
  },
  {
    id: "navigate",
    title: "India Static Charger Discovery & 2D/3D Navigation",
    description:
      "Decoupled OSRM/ORS routing, India charging station finder separating static records from verified live status, and interactive MapLibre + Three.js 3D navigation.",
    badge: "Modules 4–7 • 2D & 3D Map",
    icon: Compass,
    href: "/navigate",
    ctaLabel: "Launch 2D/3D Smart Navigation →",
  },
  {
    id: "sdg17-hub",
    title: "SDG 17 Collaboration Hub",
    description:
      "Open ecosystem connecting EV OEMs, charging operators, universities, researchers, and renewable energy partners to accelerate sustainable mobility.",
    badge: "Module 9 • Open Partnerships",
    icon: Globe2,
    href: "/sdg-hub",
    ctaLabel: "Open SDG 17 Collaboration Hub →",
  },
];

export default function HomePage() {
  const apiBaseUrl = getApiBaseUrl();

  return (
    <div id="overview" className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
      <section className="relative overflow-hidden rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-slate-900/90 via-[#081028] to-[#050816] p-8 shadow-2xl sm:p-12">
        <div className="grid items-center gap-10 lg:grid-cols-[1.25fr_0.75fr]">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-cyan-300">
              <ShieldCheck className="h-4 w-4" />
              <span>VoltPath Ecosystem • Open &amp; Verifiable EV Mobility</span>
            </div>

            <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              VoltPath
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Transparent Electric Vehicle intelligence, physics and real-data ML trip energy
              estimation, battery range analysis, and interactive 2D/3D smart navigation tailored
              for global EV fleets and Indian charging corridors.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/navigate"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition-all hover:brightness-110"
              >
                <Compass className="h-4 w-4" />
                <span>Open India 2D/3D Map</span>
              </Link>
              <Link
                href="/vehicles"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:border-cyan-400/60 hover:text-cyan-200"
              >
                <Database className="h-4 w-4 text-cyan-300" />
                <span>Browse 53+ EVs</span>
              </Link>
              <Link
                href="/estimate"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:border-emerald-400/60 hover:text-emerald-200"
              >
                <Zap className="h-4 w-4 text-emerald-300" />
                <span>Estimate Energy</span>
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
              <span className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-1.5">
                53+ Verified Global EVs
              </span>
              <span className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-1.5">
                Physics + Empirical ML
              </span>
              <span className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-1.5">
                14-Category OSM POIs &amp; Chargers
              </span>
              <span className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-1.5">
                MapLibre 2D/3D + Three.js GLB
              </span>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-slate-800/90 bg-[#050816]/80 p-8 text-center">
            <img
              src="/VoltPath_Neon_Emblem.png"
              alt="VoltPath official emblem"
              width={160}
              height={160}
              className="h-36 w-36 object-contain drop-shadow-[0_0_24px_rgba(34,211,238,0.35)] sm:h-40 sm:w-40"
            />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-cyan-300">VoltPath Platform</p>
              <p className="text-xs text-slate-400">
                API Endpoint:{" "}
                <code className="rounded bg-slate-900 px-1.5 py-0.5 text-cyan-200">
                  {apiBaseUrl}
                </code>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-12 grid gap-6 md:grid-cols-2">
        {CORE_PILLARS.map((pillar) => {
          const Icon = pillar.icon;
          return (
            <article
              key={pillar.id}
              id={pillar.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-800/80 bg-slate-900/50 p-6 transition-colors hover:border-cyan-500/40"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full border border-slate-700 bg-slate-950/70 px-3 py-1 text-xs font-medium text-slate-300">
                    {pillar.badge}
                  </span>
                </div>

                <h2 className="text-xl font-bold text-slate-50">{pillar.title}</h2>
                <p className="text-sm leading-relaxed text-slate-300">{pillar.description}</p>
              </div>

              {pillar.href && pillar.ctaLabel ? (
                <div className="mt-6 border-t border-slate-800/80 pt-4">
                  <Link
                    href={pillar.href}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
                  >
                    <span>{pillar.ctaLabel}</span>
                  </Link>
                </div>
              ) : null}
            </article>
          );
        })}
      </section>

      <section className="mt-12 rounded-2xl border border-slate-800/80 bg-slate-900/40 p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <BatteryCharging className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                VoltPath Mobility &amp; Ecosystem Platform Active
              </h2>
              <p className="text-sm text-slate-400">
                Manage your EV garage, saved India routes, logged journeys, and SDG 17 collaborations backed by{" "}
                <code className="text-slate-200">{apiBaseUrl}/health</code>.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
            >
              Open User Dashboard →
            </Link>
            <Link
              href="/auth"
              className="inline-flex items-center rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-cyan-400/60 hover:text-cyan-300"
            >
              Sign In / Create Account
            </Link>
            <span className="inline-flex w-fit items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              Strict Brand: VoltPath
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
