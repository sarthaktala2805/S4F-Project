import type { Metadata } from "next";
import { Suspense } from "react";
import { EnergyEstimatorRouteClient } from "@/components/predict/EnergyEstimatorView";

export const metadata: Metadata = {
  title: "Energy & Range Estimator — VoltPath",
  description:
    "Calculate EV trip energy consumption, battery SoC impact, and remaining driving range using VoltPath's deterministic physics calculator or verified real-data ML predictor.",
};

function EstimatorPageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div
        role="status"
        aria-busy="true"
        className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
      >
        <div className="h-6 w-64 animate-pulse rounded bg-slate-800" />
        <div className="h-72 w-full animate-pulse rounded-2xl bg-slate-800/60" />
        <span className="sr-only">Loading VoltPath Energy &amp; Range Estimator...</span>
      </div>
    </div>
  );
}

export default function EstimatePage() {
  return (
    <Suspense fallback={<EstimatorPageFallback />}>
      <EnergyEstimatorRouteClient />
    </Suspense>
  );
}
