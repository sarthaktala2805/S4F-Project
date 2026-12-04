"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  ExternalLink,
  GitCompare,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  ProvenanceBadge,
  formatSpecValue,
  isSpecValueMissing,
} from "@/components/vehicles/ProvenanceBadge";
import VehiclePhoto from "@/components/vehicles/VehiclePhoto";
import {
  TRACKED_SPEC_FIELD_SET,
  formatVehicleTitle,
  getVehicleFieldValue,
  indexProvenanceByField,
  isSafeHttpUrl,
} from "@/components/vehicles/VehicleDetailView";
import { ApiError, compareVehicles } from "@/lib/vehiclesApi";
import {
  VEHICLE_CATEGORY_LABELS,
  type ProvenanceStatus,
  type VehicleCompareResponse,
  type VehicleSpecProvenance,
} from "@/types/vehicle";

export interface VehicleComparisonMatrixProps {
  vehicleIds: number[];
  onIdsChange?: (nextIds: number[]) => void;
}

export default function VehicleComparisonMatrix({
  vehicleIds,
  onIdsChange,
}: VehicleComparisonMatrixProps) {
  const normalizedPropIds = useMemo(
    () =>
      Array.from(
        new Set(vehicleIds.filter((id) => Number.isInteger(id) && id > 0))
      ),
    [vehicleIds]
  );
  const propIdsKey = normalizedPropIds.join(",");

  const [activeIds, setActiveIds] = useState<number[]>(normalizedPropIds);
  const [comparisonData, setComparisonData] =
    useState<VehicleCompareResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(
    normalizedPropIds.length >= 2 && normalizedPropIds.length <= 4
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setActiveIds(normalizedPropIds);
  }, [propIdsKey, normalizedPropIds]);

  const activeIdsKey = activeIds.join(",");
  const isCountValid = activeIds.length >= 2 && activeIds.length <= 4;

  useEffect(() => {
    if (!isCountValid) {
      setComparisonData(null);
      setErrorMessage(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setErrorMessage(null);

    compareVehicles(activeIds, controller.signal)
      .then((response) => {
        setComparisonData(response);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setComparisonData(null);
        setLoading(false);
        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : "Failed to load side-by-side EV comparison.";
        setErrorMessage(message);
      });

    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdsKey, isCountValid, reloadNonce]);

  const provenanceMapsByVehicle = useMemo(() => {
    const maps = new Map<number, Map<string, VehicleSpecProvenance>>();
    if (!comparisonData) {
      return maps;
    }
    for (const vehicle of comparisonData.vehicles) {
      maps.set(vehicle.id, indexProvenanceByField(vehicle.provenance_records));
    }
    return maps;
  }, [comparisonData]);

  const handleRemoveVehicle = (vehicleId: number) => {
    const nextIds = activeIds.filter((id) => id !== vehicleId);
    setActiveIds(nextIds);
    onIdsChange?.(nextIds);
  };

  if (!isCountValid) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <GitCompare className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-slate-50">
            Select 2 to 4 EVs to Compare
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            {activeIds.length < 2
              ? `Currently ${activeIds.length} electric vehicle${activeIds.length === 1 ? "" : "s"} selected. Choose at least 2 and up to 4 EVs from the Global EV Explorer to compare specifications and provenance side by side.`
              : `You selected ${activeIds.length} vehicles, but side-by-side comparison supports a maximum of 4 EVs at once.`}
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              href="/vehicles"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-400"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Select 2–4 EVs in Explorer</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-busy="true"
          className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
        >
          <div className="h-6 w-64 animate-pulse rounded bg-slate-800" />
          <div className="h-10 w-full animate-pulse rounded-xl bg-slate-800/80" />
          {Array.from({ length: 7 }).map((_, index) => (
            <div
              key={index}
              className="h-14 w-full animate-pulse rounded-xl bg-slate-800/60"
            />
          ))}
          <span className="sr-only">Loading side-by-side EV comparison...</span>
        </div>
      </div>
    );
  }

  if (errorMessage || !comparisonData) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
        <div
          role="alert"
          className="rounded-3xl border border-rose-500/30 bg-rose-950/20 p-8 text-center"
        >
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-rose-100">
            Unable to Load EV Comparison
          </h1>
          <p className="mt-2 text-sm text-rose-200/90">
            {errorMessage ?? "Could not fetch the selected vehicles for comparison."}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setReloadNonce((prev) => prev + 1)}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/20 px-4 py-2 text-sm font-semibold text-rose-100 transition-colors hover:bg-rose-500/30"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Retry</span>
            </button>
            <Link
              href="/vehicles"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Global EV Explorer</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { vehicles, comparison_fields: comparisonFields } = comparisonData;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <Link
            href="/vehicles"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Global EV Explorer</span>
          </Link>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Side-by-Side EV Comparison
          </h1>
          <p className="text-sm text-slate-300">
            Comparing {vehicles.length} electric vehicles with per-specification provenance
            status and source citations.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800/90 bg-slate-900/50 shadow-xl">
        <table className="min-w-full border-collapse divide-y divide-slate-800 text-left text-sm">
          <thead className="bg-slate-950/90">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-20 min-w-[190px] border-r border-slate-800 bg-slate-950 px-4 py-4 align-top text-xs font-semibold uppercase tracking-wider text-slate-400"
              >
                Specification
              </th>
              {vehicles.map((vehicle) => {
                const title = formatVehicleTitle(vehicle);
                const categoryLabel =
                  VEHICLE_CATEGORY_LABELS[vehicle.category] ?? vehicle.category;
                const fallbackCategory = vehicle.model_3d_category || vehicle.category;

                return (
                  <th
                    key={vehicle.id}
                    scope="col"
                    className="min-w-[230px] px-4 py-4 align-top"
                  >
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                          {categoryLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveVehicle(vehicle.id)}
                          aria-label={`Remove ${title}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>

                      <VehiclePhoto
                        make={vehicle.make}
                        model={vehicle.model}
                        imageUrl={vehicle.image_url}
                        imageSourceUrl={vehicle.image_source_url}
                        imageAttribution={vehicle.image_attribution}
                        imageLicense={vehicle.image_license}
                        compact
                      />

                      <div>
                        <div className="text-base font-bold text-slate-50">{title}</div>
                        <div className="mt-0.5 text-xs font-normal text-slate-400">
                          {vehicle.model_year ?? "Unknown"} •{" "}
                          {vehicle.market_country ?? "Unknown"}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] font-normal text-slate-400">
                        <Box className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                        <span>
                          {vehicle.is_generic_3d_fallback
                            ? `Generic ${fallbackCategory} 3D fallback`
                            : `Exact ${fallbackCategory} 3D model`}
                        </span>
                      </div>

                      <div>
                        <Link
                          href={`/vehicles/${vehicle.id}`}
                          className="inline-flex items-center text-xs font-semibold text-cyan-300 underline decoration-cyan-500/40 underline-offset-2 transition-colors hover:text-cyan-200"
                        >
                          Full Specs
                        </Link>
                      </div>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-800/80">
            {comparisonFields.map((field) => {
              const isTrackedSpec = TRACKED_SPEC_FIELD_SET.has(field.field_name);

              return (
                <tr
                  key={field.field_name}
                  className="transition-colors hover:bg-slate-800/25"
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-slate-800 bg-[#080d1f] px-4 py-3.5 align-top font-semibold text-slate-200"
                  >
                    <div>{field.label}</div>
                    <div className="text-[11px] font-normal capitalize text-slate-400">
                      {field.group}
                    </div>
                  </th>

                  {vehicles.map((vehicle) => {
                    const provMap = provenanceMapsByVehicle.get(vehicle.id);
                    const prov = provMap?.get(field.field_name);
                    const rawValue = getVehicleFieldValue(vehicle, field.field_name);
                    const missing = isSpecValueMissing(rawValue);
                    const provenanceStatus: ProvenanceStatus =
                      prov?.provenance_status ?? "unknown";
                    const formattedValue = formatSpecValue(
                      rawValue,
                      field.unit ?? undefined,
                      provenanceStatus
                    );
                    const showProvenance = isTrackedSpec || prov !== undefined;
                    const hasCitationUrl = isSafeHttpUrl(prov?.source_url);

                    return (
                      <td key={`${vehicle.id}-${field.field_name}`} className="px-4 py-3.5 align-top">
                        <div className="flex flex-col gap-1.5">
                          <span
                            className={
                              missing
                                ? "font-medium italic text-slate-400"
                                : "font-semibold text-slate-50"
                            }
                          >
                            {formattedValue}
                          </span>

                          {showProvenance ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <ProvenanceBadge status={provenanceStatus} compact />
                              {hasCitationUrl ? (
                                <a
                                  href={prov!.source_url!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-300 underline decoration-cyan-500/40 underline-offset-2 hover:text-cyan-200"
                                >
                                  <span>Source</span>
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                              ) : (
                                <span className="text-[11px] italic text-slate-500">
                                  No source
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              Catalog attribute
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
