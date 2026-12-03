"use client";

import { Suspense, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import VehicleComparisonMatrix from "@/components/vehicles/VehicleComparisonMatrix";

function parseVehicleIds(rawValues: string[]): number[] {
  const parsed: number[] = [];
  const seen = new Set<number>();

  for (const rawItem of rawValues) {
    for (const rawToken of rawItem.split(",")) {
      const token = rawToken.trim();
      if (!/^\d+$/.test(token)) {
        continue;
      }
      const numericId = Number(token);
      if (Number.isSafeInteger(numericId) && numericId > 0 && !seen.has(numericId)) {
        seen.add(numericId);
        parsed.push(numericId);
      }
    }
  }

  return parsed;
}

function ComparePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const rawIds = searchParams.getAll("ids");
  const rawIdsKey = rawIds.join(",");

  const parsedIds = useMemo(
    () => parseVehicleIds(rawIdsKey ? [rawIdsKey] : []),
    [rawIdsKey]
  );

  const handleIdsChange = useCallback(
    (nextIds: number[]) => {
      const targetUrl =
        nextIds.length > 0
          ? `/vehicles/compare?ids=${nextIds.join(",")}`
          : "/vehicles/compare";
      router.replace(targetUrl, { scroll: false });
    },
    [router]
  );

  return (
    <VehicleComparisonMatrix
      vehicleIds={parsedIds}
      onIdsChange={handleIdsChange}
    />
  );
}

function CompareFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div
        role="status"
        aria-busy="true"
        className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
      >
        <div className="h-6 w-64 animate-pulse rounded bg-slate-800" />
        <div className="h-64 w-full animate-pulse rounded-2xl bg-slate-800/60" />
        <span className="sr-only">Preparing side-by-side EV comparison...</span>
      </div>
    </div>
  );
}

export default function CompareVehiclesPage() {
  return (
    <Suspense fallback={<CompareFallback />}>
      <ComparePageContent />
    </Suspense>
  );
}
