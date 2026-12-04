"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Box,
  CheckCircle2,
  ExternalLink,
  Flag,
  GitCompare,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import ReportIssueModal from "@/components/common/ReportIssueModal";
import { useAuth } from "@/context/AuthContext";
import { addGarageVehicle } from "@/lib/dashboardApi";
import {
  ProvenanceBadge,
  ProvenanceSummaryStrip,
  formatSpecValue,
  isSpecValueMissing,
  type SpecRawValue,
} from "@/components/vehicles/ProvenanceBadge";
import VehiclePhoto from "@/components/vehicles/VehiclePhoto";
import { ApiError, fetchVehicleDetail } from "@/lib/vehiclesApi";
import {
  SOURCE_TYPE_LABELS,
  VEHICLE_CATEGORY_LABELS,
  type ProvenanceStatus,
  type VehicleDetail,
  type VehicleSpecProvenance,
} from "@/types/vehicle";

interface TrackedSpecMeta {
  fieldName: string;
  label: string;
  unit?: string;
  group: string;
}

export const TRACKED_SPEC_METADATA: ReadonlyArray<TrackedSpecMeta> = [
  {
    fieldName: "battery_capacity_kwh",
    label: "Battery Capacity",
    unit: "kWh",
    group: "Battery",
  },
  {
    fieldName: "usable_battery_kwh",
    label: "Usable Battery Capacity",
    unit: "kWh",
    group: "Battery",
  },
  {
    fieldName: "claimed_range_km",
    label: "Claimed Range",
    unit: "km",
    group: "Range",
  },
  {
    fieldName: "range_test_cycle",
    label: "Range Test Cycle",
    group: "Range",
  },
  {
    fieldName: "motor_power_kw",
    label: "Motor Power",
    unit: "kW",
    group: "Performance",
  },
  {
    fieldName: "curb_weight_kg",
    label: "Curb Weight",
    unit: "kg",
    group: "Mass & Aero",
  },
  {
    fieldName: "drag_coefficient",
    label: "Drag Coefficient (Cd)",
    group: "Mass & Aero",
  },
  {
    fieldName: "frontal_area_m2",
    label: "Frontal Area",
    unit: "m²",
    group: "Mass & Aero",
  },
  {
    fieldName: "max_ac_kw",
    label: "Max AC Charging Power",
    unit: "kW",
    group: "Charging",
  },
  {
    fieldName: "max_dc_kw",
    label: "Max DC Fast Charging Power",
    unit: "kW",
    group: "Charging",
  },
  {
    fieldName: "supported_connectors",
    label: "Supported Connectors",
    group: "Charging",
  },
];

export const TRACKED_SPEC_FIELD_SET = new Set<string>(
  TRACKED_SPEC_METADATA.map((item) => item.fieldName)
);

export function formatVehicleTitle(
  vehicle: Pick<VehicleDetail, "make" | "model" | "variant">
): string {
  return [vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ");
}

export function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url || !url.trim()) {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function formatVerifiedDate(isoString: string | null | undefined): string {
  if (!isoString || !isoString.trim()) {
    return "Not verified";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "Not verified";
  }
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function getVehicleFieldValue(
  vehicle: VehicleDetail,
  fieldName: string
): SpecRawValue {
  switch (fieldName) {
    case "make":
      return vehicle.make;
    case "model":
      return vehicle.model;
    case "variant":
      return vehicle.variant;
    case "model_year":
      return vehicle.model_year;
    case "market_country":
      return vehicle.market_country;
    case "category":
      return VEHICLE_CATEGORY_LABELS[vehicle.category] ?? vehicle.category;
    case "battery_capacity_kwh":
      return vehicle.battery_capacity_kwh;
    case "usable_battery_kwh":
      return vehicle.usable_battery_kwh;
    case "claimed_range_km":
      return vehicle.claimed_range_km;
    case "range_test_cycle":
      return vehicle.range_test_cycle;
    case "motor_power_kw":
      return vehicle.motor_power_kw;
    case "curb_weight_kg":
      return vehicle.curb_weight_kg;
    case "drag_coefficient":
      return vehicle.drag_coefficient;
    case "frontal_area_m2":
      return vehicle.frontal_area_m2;
    case "max_ac_kw":
      return vehicle.max_ac_kw;
    case "max_dc_kw":
      return vehicle.max_dc_kw;
    case "supported_connectors":
      return vehicle.supported_connectors;
    default:
      return null;
  }
}

export function indexProvenanceByField(
  records: VehicleSpecProvenance[]
): Map<string, VehicleSpecProvenance> {
  const map = new Map<string, VehicleSpecProvenance>();
  for (const record of records) {
    if (!map.has(record.field_name)) {
      map.set(record.field_name, record);
    }
  }
  return map;
}

export interface VehicleDetailViewProps {
  vehicleId: string;
}

export default function VehicleDetailView({ vehicleId }: VehicleDetailViewProps) {
  const { isAuthenticated, token } = useAuth();
  const [vehicle, setVehicle] = useState<VehicleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [savingGarage, setSavingGarage] = useState(false);
  const [savedToGarage, setSavedToGarage] = useState(false);
  const [garageError, setGarageError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setNotFound(false);
    setErrorMessage(null);

    fetchVehicleDetail(vehicleId, controller.signal)
      .then((detail) => {
        setVehicle(detail);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setVehicle(null);
        setLoading(false);

        if (err instanceof ApiError && (err.status === 404 || err.status === 422)) {
          setNotFound(true);
          setErrorMessage(err.detail);
          return;
        }

        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : "Failed to load EV specifications.";
        setErrorMessage(message);
      });

    return () => {
      controller.abort();
    };
  }, [vehicleId, reloadNonce]);

  const provenanceByField = useMemo(
    () => (vehicle ? indexProvenanceByField(vehicle.provenance_records) : new Map<string, VehicleSpecProvenance>()),
    [vehicle]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-busy="true"
          className="space-y-6 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
        >
          <div className="h-4 w-48 animate-pulse rounded bg-slate-800" />
          <div className="h-9 w-80 animate-pulse rounded bg-slate-800" />
          <div className="h-24 w-full animate-pulse rounded-2xl bg-slate-800/80" />
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-12 w-full animate-pulse rounded-xl bg-slate-800/60"
              />
            ))}
          </div>
          <span className="sr-only">Loading vehicle specifications and citations...</span>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-8 text-center">
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-slate-50">Vehicle Not Found</h1>
          <p className="mt-2 text-sm text-slate-300">
            {errorMessage ??
              `Electric vehicle "${vehicleId}" could not be found in the VoltPath Global EV catalog.`}
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              href="/vehicles"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-400"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Global EV Explorer</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (errorMessage || !vehicle) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
        <div
          role="alert"
          className="rounded-3xl border border-rose-500/30 bg-rose-950/20 p-8 text-center"
        >
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-rose-100">
            Unable to Load EV Specifications
          </h1>
          <p className="mt-2 text-sm text-rose-200/90">
            {errorMessage ?? "An unexpected error occurred while fetching vehicle details."}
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

  const fallbackCategory = vehicle.model_3d_category || vehicle.category;
  const fallbackCategoryLabel =
    VEHICLE_CATEGORY_LABELS[fallbackCategory] ?? fallbackCategory;

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/vehicles"
          className="inline-flex items-center gap-2 text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>← Back to Global EV Explorer</span>
        </Link>
        <Link
          href="/vehicles"
          className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/20"
        >
          <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Compare with other EVs in Explorer</span>
        </Link>
      </nav>

      <section className="rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-slate-900/90 via-[#081028] to-[#050816] p-6 shadow-xl sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-300">
                {VEHICLE_CATEGORY_LABELS[vehicle.category] ?? vehicle.category}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1 text-xs font-medium text-slate-300">
                Model Year: {vehicle.model_year ?? "Unknown"}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1 text-xs font-medium text-slate-300">
                Market: {vehicle.market_country ?? "Unknown"}
              </span>
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              {formatVehicleTitle(vehicle)}
            </h1>

            <p className="max-w-3xl text-sm text-slate-300">
              Verified technical specifications and per-field provenance citations in VoltPath.
              Missing or unpublished OEM figures remain explicitly marked as{" "}
              <span className="font-semibold text-slate-100">Unknown</span> or{" "}
              <span className="font-semibold text-rose-200">Unavailable</span> — never invented.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {isAuthenticated && token ? (
                <button
                  type="button"
                  disabled={savingGarage}
                  onClick={() => {
                    if (!vehicle) return;
                    setSavingGarage(true);
                    setGarageError(null);
                    void addGarageVehicle(token, {
                      vehicle_id: vehicle.id,
                      nickname: formatVehicleTitle(vehicle),
                    })
                      .then(() => {
                        setSavedToGarage(true);
                      })
                      .catch((err: unknown) => {
                        setGarageError(
                          err instanceof ApiError
                            ? err.detail
                            : "Unable to save vehicle to garage."
                        );
                      })
                      .finally(() => setSavingGarage(false));
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  {savedToGarage ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Saved to Garage</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{savingGarage ? "Saving…" : "Save to Garage"}</span>
                    </>
                  )}
                </button>
              ) : (
                <Link
                  href={`/auth?next=${encodeURIComponent(`/vehicles/${vehicle.id}`)}`}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign in to Save to Garage</span>
                </Link>
              )}

              {savedToGarage && (
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                >
                  <span>View in Dashboard →</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
              >
                <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Report Spec Correction</span>
              </button>
            </div>
            {garageError && (
              <p role="alert" className="text-xs text-rose-300">
                {garageError}
              </p>
            )}
          </div>

          <div className="space-y-4">
            <VehiclePhoto
              make={vehicle.make}
              model={vehicle.model}
              imageUrl={vehicle.image_url}
              imageSourceUrl={vehicle.image_source_url}
              imageAttribution={vehicle.image_attribution}
              imageLicense={vehicle.image_license}
              className="sm:w-80"
            />
            <div className="rounded-2xl border border-slate-800/90 bg-slate-950/70 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Specification Provenance Summary</span>
            </div>
            <ProvenanceSummaryStrip summary={vehicle.provenance_summary} />
          </div>
          </div>
        </div>
      </section>

      <section
        aria-label="3D model mapping and fallback disclosure"
        className={`rounded-2xl border p-5 ${
          vehicle.is_generic_3d_fallback
            ? "border-amber-500/35 bg-amber-500/10"
            : "border-emerald-500/35 bg-emerald-500/10"
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                vehicle.is_generic_3d_fallback
                  ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
                  : "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
              }`}
            >
              <Box className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-100">
                3D Model Mapping &amp; Fallback Notice
              </h2>
              {vehicle.is_generic_3d_fallback ? (
                <p className="text-sm text-amber-100">
                  3D Preview Notice: Generic {fallbackCategory} 3D model fallback (exact OEM 3D
                  model unavailable)
                </p>
              ) : (
                <p className="text-sm text-emerald-100">
                  3D Preview Notice: Exact {fallbackCategory} 3D model asset mapped for navigation
                </p>
              )}
              <p className="text-xs text-slate-300">
                3D Category: <span className="font-medium text-slate-100">{fallbackCategoryLabel}</span>{" "}
                ({fallbackCategory}) • Exact 3D Asset:{" "}
                <span className="font-medium text-slate-100">
                  {vehicle.model_3d_asset_url ?? "Unavailable"}
                </span>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="spec-provenance-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="spec-provenance-heading" className="text-xl font-bold text-slate-50">
            Technical Specifications &amp; Provenance Citations
          </h2>
          <span className="text-xs text-slate-400">
            {TRACKED_SPEC_METADATA.length} tracked attributes
          </span>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-800/90 bg-slate-900/50">
          <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
            <thead className="bg-slate-950/80 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-3.5">
                  Specification
                </th>
                <th scope="col" className="px-4 py-3.5">
                  Value
                </th>
                <th scope="col" className="px-4 py-3.5">
                  Status
                </th>
                <th scope="col" className="px-4 py-3.5">
                  Source Type
                </th>
                <th scope="col" className="px-4 py-3.5">
                  Market &amp; Year
                </th>
                <th scope="col" className="px-4 py-3.5">
                  Last Verified
                </th>
                <th scope="col" className="px-4 py-3.5">
                  Citation &amp; Notes
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {TRACKED_SPEC_METADATA.map((spec) => {
                const prov = provenanceByField.get(spec.fieldName);
                const rawValue = getVehicleFieldValue(vehicle, spec.fieldName);
                const missing = isSpecValueMissing(rawValue);
                const provenanceStatus: ProvenanceStatus =
                  prov?.provenance_status ?? "unknown";
                const formattedValue = formatSpecValue(
                  rawValue,
                  spec.unit,
                  provenanceStatus
                );
                const sourceTypeLabel = prov?.source_type
                  ? SOURCE_TYPE_LABELS[prov.source_type] ?? prov.source_type
                  : "Not specified";
                const hasCitationUrl = isSafeHttpUrl(prov?.source_url);

                return (
                  <tr
                    key={spec.fieldName}
                    className="align-top transition-colors hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-4">
                      <div className="font-semibold text-slate-100">{spec.label}</div>
                      <div className="text-xs text-slate-400">{spec.group}</div>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={
                          missing
                            ? "font-medium italic text-slate-400"
                            : "font-semibold text-slate-50"
                        }
                      >
                        {formattedValue}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <ProvenanceBadge status={provenanceStatus} />
                    </td>
                    <td className="px-4 py-4 text-slate-300">{sourceTypeLabel}</td>
                    <td className="px-4 py-4 text-slate-300">
                      <div>{prov?.market_country ?? "Unknown"}</div>
                      <div className="text-xs text-slate-400">
                        {prov?.model_year != null ? String(prov.model_year) : "Unknown"}
                      </div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-slate-300">
                      {formatVerifiedDate(prov?.last_verified_at)}
                    </td>
                    <td className="px-4 py-4">
                      {hasCitationUrl ? (
                        <a
                          href={prov!.source_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium text-cyan-300 underline decoration-cyan-500/40 underline-offset-2 transition-colors hover:text-cyan-200"
                        >
                          <span>Source Citation</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-xs italic text-slate-500">
                          No source citation
                        </span>
                      )}
                      {prov?.notes ? (
                        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
                          {prov.notes}
                        </p>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ReportIssueModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        targetType="vehicle"
        targetId={vehicle.id}
        targetLabel={formatVehicleTitle(vehicle)}
        suggestedFieldNames={TRACKED_SPEC_METADATA.map((item) => item.fieldName)}
      />
    </div>
  );
}
