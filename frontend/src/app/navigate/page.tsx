import type { Metadata } from "next";
import { Suspense } from "react";
import { NavigateRouteClient } from "@/components/navigate/NavigateView";

export const metadata: Metadata = {
  title: "2D/3D Smart Navigation — VoltPath",
  description:
    "Plan India EV routes across 4 strategies, inspect static-vs-live India charging stations, and navigate in interactive MapLibre 2D/3D with Three.js 3D vehicles.",
};

function NavigatePageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div
        role="status"
        aria-busy="true"
        className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
      >
        <div className="h-6 w-72 animate-pulse rounded bg-slate-800" />
        <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-800/60" />
        <span className="sr-only">
          Loading VoltPath 2D/3D Smart Navigation...
        </span>
      </div>
    </div>
  );
}

export default function NavigatePage() {
  return (
    <Suspense fallback={<NavigatePageFallback />}>
      <NavigateRouteClient />
    </Suspense>
  );
}
