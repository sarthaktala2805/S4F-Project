"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Battery,
  BatteryWarning,
  Calculator,
  CheckCircle2,
  Cpu,
  Gauge,
  Info,
  Layers,
  RotateCcw,
  Route,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";
import {
  fetchMlModels,
  predictBatteryAndRange,
  predictMlEnergy,
} from "@/lib/predictApi";
import { ApiError, fetchVehicles } from "@/lib/vehiclesApi";
import {
  ROAD_CONDITION_OPTIONS,
  type BatteryCapacitySource,
  type CalculationMethod,
  type EnergyFactorBreakdown,
  type MLCoveredProfiles,
  type MLModelInfo,
  type MLModelListResponse,
  type MLPredictRequest,
  type MLPredictResponse,
  type RangePredictRequest,
  type RangePredictResponse,
  type RoadCondition,
} from "@/types/predict";
import { VEHICLE_CATEGORY_LABELS, type VehicleSummary } from "@/types/vehicle";

export interface EnergyEstimatorViewProps {
  initialVehicleId?: number | null;
}

interface FactorRowConfig {
  key: keyof EnergyFactorBreakdown;
  label: string;
  description: string;
  barClass: string;
  valueClass: string;
}

const FACTOR_ROWS: ReadonlyArray<FactorRowConfig> = [
  {
    key: "aero_drag_kwh",
    label: "Aero Drag",
    description: "Aerodynamic resistance (½ρCdAv²)",
    barClass: "bg-cyan-400",
    valueClass: "text-cyan-200",
  },
  {
    key: "rolling_resistance_kwh",
    label: "Rolling Resistance",
    description: "Tire-road rolling friction adjusted for surface",
    barClass: "bg-sky-400",
    valueClass: "text-sky-200",
  },
  {
    key: "grade_climb_kwh",
    label: "Grade Climb",
    description: "Potential energy gain from elevation climb",
    barClass: "bg-indigo-400",
    valueClass: "text-indigo-200",
  },
  {
    key: "regen_recovery_kwh",
    label: "Regen Recovery",
    description: "Energy recovered on descent (negative net consumption)",
    barClass: "bg-emerald-400",
    valueClass: "text-emerald-300",
  },
  {
    key: "drivetrain_loss_kwh",
    label: "Drivetrain Losses",
    description: "Inverter, motor, and reduction-gear losses",
    barClass: "bg-amber-400",
    valueClass: "text-amber-200",
  },
  {
    key: "hvac_aux_kwh",
    label: "HVAC / Aux",
    description: "Cabin climate control and 12V/vehicle auxiliary draw",
    barClass: "bg-violet-400",
    valueClass: "text-violet-200",
  },
  {
    key: "ambient_temp_adjustment_kwh",
    label: "Ambient Temp Adjustment",
    description: "Cold/heat battery thermal & air density penalty",
    barClass: "bg-rose-400",
    valueClass: "text-rose-200",
  },
];

const BATTERY_SOURCE_LABELS: Record<BatteryCapacitySource, string> = {
  verified_usable_kwh: "Verified Usable kWh",
  derived_from_gross_kwh: "Derived (92% of Gross kWh)",
  user_override: "User Override kWh",
  unavailable_missing_capacity: "Battery Capacity Unknown",
};

function formatVehicleTitle(vehicle: VehicleSummary): string {
  return [vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ");
}

function formatVehicleOptionLabel(vehicle: VehicleSummary): string {
  const categoryLabel =
    VEHICLE_CATEGORY_LABELS[vehicle.category] ?? vehicle.category;
  const batteryText =
    vehicle.usable_battery_kwh !== null
      ? `${vehicle.usable_battery_kwh} kWh usable`
      : vehicle.battery_capacity_kwh !== null
      ? `${vehicle.battery_capacity_kwh} kWh gross`
      : "Battery Unknown";
  const yearPrefix = vehicle.model_year ? `${vehicle.model_year} ` : "";
  return `${yearPrefix}${formatVehicleTitle(vehicle)} (${categoryLabel} • ${batteryText})`;
}

function formatCoveredProfileLabels(coveredProfiles?: MLCoveredProfiles): string[] {
  const entries = coveredProfiles?.allowed_makes_models;
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  return entries
    .map((entry) => {
      const make = String(entry.make ?? "").trim();
      const model = String(entry.model ?? "").trim();
      const base = [make, model].filter(Boolean).join(" ");
      if (!base) {
        return "";
      }
      if (
        Array.isArray(entry.model_year_range) &&
        entry.model_year_range.length === 2
      ) {
        const y0 = Number(entry.model_year_range[0]);
        const y1 = Number(entry.model_year_range[1]);
        if (Number.isFinite(y0) && Number.isFinite(y1)) {
          return y0 === y1 ? `${y0} ${base}` : `${base} (${y0}–${y1})`;
        }
      }
      if (Array.isArray(entry.model_years) && entry.model_years.length > 0) {
        return `${base} (${entry.model_years.join(", ")})`;
      }
      return base;
    })
    .filter(Boolean);
}

function getDatasetOriginMeta(origin: unknown): {
  label: string;
  rawCode: string;
  badgeClasses: string;
  isSyntheticFixture: boolean;
} {
  const normalized = typeof origin === "string" ? origin.trim() : "";
  if (normalized === "authentic_ved") {
    return {
      label: "Authentic VED",
      rawCode: "authentic_ved",
      badgeClasses: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
      isSyntheticFixture: false,
    };
  }
  if (normalized === "synthetic_test_fixture") {
    return {
      label: "Synthetic Test Fixture",
      rawCode: "synthetic_test_fixture",
      badgeClasses: "border-amber-500/40 bg-amber-500/15 text-amber-200",
      isSyntheticFixture: true,
    };
  }
  return {
    label: normalized ? normalized : "Unknown Origin",
    rawCode: normalized || "unknown",
    badgeClasses: "border-slate-600/60 bg-slate-800/80 text-slate-300",
    isSyntheticFixture: false,
  };
}

function formatMetricNumber(
  value: unknown,
  decimals: number,
  suffix = ""
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "N/A";
  }
  return `${value.toFixed(decimals)}${suffix}`;
}

export default function EnergyEstimatorView({
  initialVehicleId = null,
}: EnergyEstimatorViewProps) {
  const [vehicles, setVehicles] = useState<VehicleSummary[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [mlModelsResponse, setMlModelsResponse] =
    useState<MLModelListResponse | null>(null);
  const [mlRegistryError, setMlRegistryError] = useState<string | null>(null);
  const [catalogReloadNonce, setCatalogReloadNonce] = useState(0);

  const [predictionMode, setPredictionMode] =
    useState<CalculationMethod>("physics");
  const [roundTrip, setRoundTrip] = useState(false);

  const [distanceKm, setDistanceKm] = useState("50");
  const [speedKmh, setSpeedKmh] = useState("60");
  const [ambientTempC, setAmbientTempC] = useState("25");
  const [roadCondition, setRoadCondition] = useState<RoadCondition>("dry");
  const [elevationGainM, setElevationGainM] = useState("0");
  const [elevationLossM, setElevationLossM] = useState("0");
  const [payloadKg, setPayloadKg] = useState("0");
  const [acHvacEnabled, setAcHvacEnabled] = useState(true);
  const [startingSocPercent, setStartingSocPercent] = useState("80");
  const [lowBatteryBufferPercent, setLowBatteryBufferPercent] = useState("20");
  const [usableBatteryOverrideInput, setUsableBatteryOverrideInput] =
    useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [rangeResult, setRangeResult] = useState<RangePredictResponse | null>(
    null
  );
  const [mlResult, setMlResult] = useState<MLPredictResponse | null>(null);

  const activeSubmitIdRef = useRef(0);
  const submitAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setCatalogLoading(true);
    setCatalogError(null);
    setMlRegistryError(null);

    Promise.allSettled([
      fetchVehicles({ limit: 100 }, controller.signal),
      fetchMlModels(controller.signal),
    ]).then(([vehiclesOutcome, modelsOutcome]) => {
      if (controller.signal.aborted) {
        return;
      }

      if (vehiclesOutcome.status === "fulfilled") {
        const items = vehiclesOutcome.value.items;
        setVehicles(items);
        setSelectedVehicleId((current) => {
          if (
            current !== null &&
            items.some((item) => item.id === current)
          ) {
            return current;
          }
          if (
            initialVehicleId !== null &&
            items.some((item) => item.id === initialVehicleId)
          ) {
            return initialVehicleId;
          }
          return items[0]?.id ?? null;
        });
      } else {
        const reason = vehiclesOutcome.reason;
        if (reason instanceof Error && reason.name === "AbortError") {
          return;
        }
        const message =
          reason instanceof ApiError
            ? reason.detail
            : reason instanceof Error
            ? reason.message
            : "Failed to load EV catalog.";
        setCatalogError(message);
      }

      if (modelsOutcome.status === "fulfilled") {
        setMlModelsResponse(modelsOutcome.value);
      } else {
        const reason = modelsOutcome.reason;
        if (!(reason instanceof Error && reason.name === "AbortError")) {
          const message =
            reason instanceof ApiError
              ? reason.detail
              : reason instanceof Error
              ? reason.message
              : "Failed to inspect ML model registry.";
          setMlRegistryError(message);
        }
      }

      setCatalogLoading(false);
    });

    return () => {
      controller.abort();
    };
  }, [catalogReloadNonce, initialVehicleId]);

  useEffect(() => {
    return () => {
      submitAbortRef.current?.abort();
    };
  }, []);

  const selectedVehicle = useMemo(
    () => vehicles.find((item) => item.id === selectedVehicleId) ?? null,
    [vehicles, selectedVehicleId]
  );

  const selectedVehicleMissingCapacity =
    selectedVehicle !== null &&
    selectedVehicle.usable_battery_kwh === null &&
    selectedVehicle.battery_capacity_kwh === null;

  const activeModel: MLModelInfo | null =
    mlResult?.model_info ?? mlModelsResponse?.active_model ?? null;

  const maxAbsFactorKwh = useMemo(() => {
    if (!rangeResult?.factor_breakdown) {
      return 1;
    }
    const magnitudes = FACTOR_ROWS.map((row) =>
      Math.abs(rangeResult.factor_breakdown?.[row.key] ?? 0)
    );
    return Math.max(0.01, ...magnitudes);
  }, [rangeResult]);

  const runPrediction = useCallback(async () => {
    if (selectedVehicleId === null) {
      setSubmitError("Select an electric vehicle before running estimation.");
      return;
    }

    const parsedDistance = Number(distanceKm);
    const parsedSpeed = Number(speedKmh);
    const parsedTemp = Number(ambientTempC);
    const parsedGain = Number(elevationGainM);
    const parsedLoss = Number(elevationLossM);
    const parsedPayload = Number(payloadKg);
    const parsedStartSoc = Number(startingSocPercent);
    const parsedBuffer = Number(lowBatteryBufferPercent);
    const trimmedBatteryOverride = usableBatteryOverrideInput.trim();
    const parsedBatteryOverride =
      trimmedBatteryOverride.length > 0 ? Number(trimmedBatteryOverride) : null;

    if (!Number.isFinite(parsedDistance) || parsedDistance <= 0 || parsedDistance > 5000) {
      setSubmitError("Distance must be between 0.1 km and 5,000 km.");
      return;
    }
    if (!Number.isFinite(parsedSpeed) || parsedSpeed <= 0 || parsedSpeed > 250) {
      setSubmitError("Average speed must be between 1 km/h and 250 km/h.");
      return;
    }
    if (!Number.isFinite(parsedTemp) || parsedTemp < -40 || parsedTemp > 60) {
      setSubmitError("Ambient temperature must be between -40°C and 60°C.");
      return;
    }
    if (!Number.isFinite(parsedGain) || parsedGain < 0 || !Number.isFinite(parsedLoss) || parsedLoss < 0) {
      setSubmitError("Elevation gain and loss must be 0 m or greater.");
      return;
    }
    if (!Number.isFinite(parsedPayload) || parsedPayload < 0) {
      setSubmitError("Payload must be 0 kg or greater.");
      return;
    }
    if (!Number.isFinite(parsedStartSoc) || parsedStartSoc <= 0 || parsedStartSoc > 100) {
      setSubmitError("Starting SoC must be between 1% and 100%.");
      return;
    }
    if (!Number.isFinite(parsedBuffer) || parsedBuffer < 5 || parsedBuffer > 50) {
      setSubmitError("Low-battery warning buffer must be between 5% and 50%.");
      return;
    }
    if (
      parsedBatteryOverride !== null &&
      (!Number.isFinite(parsedBatteryOverride) ||
        parsedBatteryOverride <= 0 ||
        parsedBatteryOverride > 2000)
    ) {
      setSubmitError("Usable battery override must be between 0.1 kWh and 2,000 kWh.");
      return;
    }

    submitAbortRef.current?.abort();
    const controller = new AbortController();
    submitAbortRef.current = controller;
    const requestId = ++activeSubmitIdRef.current;

    setSubmitting(true);
    setSubmitError(null);

    const basePayload: MLPredictRequest = {
      vehicle_id: selectedVehicleId,
      distance_km: parsedDistance,
      speed_kmh: parsedSpeed,
      ambient_temp_c: parsedTemp,
      road_condition: roadCondition,
      elevation_gain_m: parsedGain,
      elevation_loss_m: parsedLoss,
      payload_kg: parsedPayload,
      ac_hvac_enabled: acHvacEnabled,
    };

    const rangePayload: RangePredictRequest = {
      ...basePayload,
      starting_soc_percent: parsedStartSoc,
      round_trip: roundTrip,
      low_battery_threshold_percent: parsedBuffer,
      usable_battery_override_kwh: parsedBatteryOverride,
      prediction_mode: predictionMode,
    };

    try {
      if (predictionMode === "ml_empirical") {
        const [nextRangeResult, nextMlResult] = await Promise.all([
          predictBatteryAndRange(rangePayload, controller.signal),
          predictMlEnergy(basePayload, controller.signal),
        ]);
        if (requestId !== activeSubmitIdRef.current) {
          return;
        }
        setRangeResult(nextRangeResult);
        setMlResult(nextMlResult);
      } else {
        const nextRangeResult = await predictBatteryAndRange(
          rangePayload,
          controller.signal
        );
        if (requestId !== activeSubmitIdRef.current) {
          return;
        }
        setRangeResult(nextRangeResult);
        setMlResult(null);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (requestId !== activeSubmitIdRef.current) {
        return;
      }
      setRangeResult(null);
      setMlResult(null);
      if (err instanceof ApiError) {
        setSubmitError(err.detail);
      } else if (err instanceof Error) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to compute energy estimation.");
      }
    } finally {
      if (requestId === activeSubmitIdRef.current) {
        setSubmitting(false);
      }
    }
  }, [
    acHvacEnabled,
    ambientTempC,
    distanceKm,
    elevationGainM,
    elevationLossM,
    lowBatteryBufferPercent,
    payloadKg,
    predictionMode,
    roadCondition,
    roundTrip,
    selectedVehicleId,
    speedKmh,
    startingSocPercent,
    usableBatteryOverrideInput,
  ]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runPrediction();
  };

  const renderMlTransparencyPanel = () => {
    if (mlRegistryError) {
      return (
        <section
          aria-label="Empirical ML Model Transparency"
          className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">ML Registry Unavailable</p>
                <p className="text-xs text-amber-200/80">{mlRegistryError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCatalogReloadNonce((prev) => prev + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        </section>
      );
    }

    if (!activeModel) {
      return (
        <section
          aria-label="Empirical ML Model Transparency"
          className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5"
        >
          <div className="flex items-start gap-3">
            <Cpu className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-100">
                  No Active Empirical ML Model Registered
                </h2>
                <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                  Physics Fallback Default
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                {mlModelsResponse?.disclosure_notice ??
                  "VoltPath trains empirical ML models strictly on real-world open telemetry and never fabricates metrics from synthetic physics data. Empirical ML requests fall back to the Physics-Based Energy Calculator."}
              </p>
            </div>
          </div>
        </section>
      );
    }

    const metrics = activeModel.real_validation_metrics ?? {};
    const originMeta = getDatasetOriginMeta(metrics.dataset_origin);
    const coveredProfiles = metrics.covered_profiles;
    const profileLabels = formatCoveredProfileLabels(coveredProfiles);
    const splitLimitations = Array.isArray(metrics.split_limitations)
      ? metrics.split_limitations.filter(
          (item): item is string => typeof item === "string" && item.trim().length > 0
        )
      : [];

    return (
      <section
        aria-label="Empirical ML Model Transparency"
        className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Cpu className="h-4 w-4 text-cyan-300" />
              <h2 className="text-sm font-bold text-slate-100">
                Active Empirical ML Model: {activeModel.version}
              </h2>
              <span
                data-testid="dataset-origin-badge"
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${originMeta.badgeClasses}`}
              >
                {originMeta.label}
              </span>
            </div>
            <p className="text-xs text-slate-400">{activeModel.algorithm}</p>
          </div>

          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200">
            Held-Out Real Split
          </span>
        </div>

        {originMeta.isSyntheticFixture && (
          <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Synthetic Test Fixture: validation metrics verify pipeline behavior only and must not be treated as real-world empirical accuracy.
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Held-Out MAE
            </p>
            <p className="mt-1 text-sm font-bold text-slate-100">
              {formatMetricNumber(metrics.mae_wh_per_km, 2, " Wh/km")}
            </p>
            <p className="text-[11px] text-slate-400">
              {formatMetricNumber(metrics.mae_kwh, 4, " kWh")}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Held-Out RMSE
            </p>
            <p className="mt-1 text-sm font-bold text-slate-100">
              {formatMetricNumber(metrics.rmse_wh_per_km, 2, " Wh/km")}
            </p>
            <p className="text-[11px] text-slate-400">
              {formatMetricNumber(metrics.rmse_kwh, 4, " kWh")}
            </p>
          </div>
          <div className="col-span-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 sm:col-span-1">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Held-Out R²
            </p>
            <p className="mt-1 text-sm font-bold text-slate-100">
              {formatMetricNumber(metrics.r2_wh_per_km ?? metrics.r2_kwh, 3)}
            </p>
            <p className="text-[11px] text-slate-400">
              kWh R²: {formatMetricNumber(metrics.r2_kwh, 3)}
            </p>
          </div>
        </div>

        <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="font-semibold text-slate-300">Dataset &amp; License</dt>
            <dd className="mt-1 text-slate-200">{activeModel.training_dataset_name}</dd>
            <dd className="mt-1 text-[11px] text-slate-400">
              {activeModel.training_dataset_license}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3">
            <dt className="font-semibold text-slate-300">Cohort &amp; Split Strategy</dt>
            <dd className="mt-1 text-slate-200">
              Vehicles:{" "}
              <span className="font-semibold">
                {typeof metrics.vehicle_count === "number"
                  ? metrics.vehicle_count
                  : "Unknown"}
              </span>{" "}
              • Samples:{" "}
              <span className="font-semibold">
                {typeof metrics.sample_count === "number"
                  ? metrics.sample_count
                  : "Unknown"}
              </span>
            </dd>
            <dd className="mt-1 text-[11px] text-slate-400">
              Split strategy:{" "}
              <code className="rounded bg-slate-900 px-1.5 py-0.5 text-cyan-200">
                {typeof metrics.split_strategy === "string"
                  ? metrics.split_strategy
                  : "unspecified"}
              </code>
            </dd>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3 sm:col-span-2">
            <dt className="font-semibold text-slate-300">
              Covered Categories &amp; Verified Vehicle Profiles
            </dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {activeModel.covered_categories.map((cat) => (
                <span
                  key={cat}
                  className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200"
                >
                  {VEHICLE_CATEGORY_LABELS[cat as keyof typeof VEHICLE_CATEGORY_LABELS] ?? cat} ({cat})
                </span>
              ))}
              {profileLabels.map((label) => (
                <span
                  key={label}
                  className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200"
                >
                  {label}
                </span>
              ))}
              {coveredProfiles?.powertrain && (
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
                  powertrain: {coveredProfiles.powertrain}
                </span>
              )}
              {coveredProfiles?.region && (
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-300">
                  region: {coveredProfiles.region}
                </span>
              )}
            </dd>
            {coveredProfiles?.source_vehicles && (
              <dd className="mt-1.5 text-[11px] text-slate-400">
                {coveredProfiles.source_vehicles}
              </dd>
            )}
          </div>
        </dl>

        <div className="mt-3 space-y-1.5 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs text-slate-300">
          <p className="font-semibold text-slate-200">Model Coverage &amp; Limitations</p>
          <p className="leading-relaxed text-slate-300">
            {activeModel.limitations_disclosure}
          </p>
          {splitLimitations.map((limitation) => (
            <p key={limitation} className="text-[11px] text-amber-200/90">
              • {limitation}
            </p>
          ))}
        </div>
      </section>
    );
  };

  const showFallbackDisclosure =
    Boolean(rangeResult?.fallback_triggered) || Boolean(mlResult?.fallback_triggered);
  const fallbackText =
    mlResult?.fallback_reason ||
    rangeResult?.fallback_reason ||
    mlResult?.coverage_disclosure ||
    "Requested vehicle or category is outside empirical ML coverage; routed to the Physics-Based Energy Calculator.";

  const totalDurationHours = useMemo(() => {
    if (!rangeResult?.legs.length) {
      return null;
    }
    return rangeResult.legs.reduce(
      (sum, leg) => sum + leg.trip_duration_hours,
      0
    );
  }, [rangeResult]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Link
            href="/vehicles"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Browse Global EV Explorer</span>
          </Link>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Energy &amp; Range Estimator
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-300">
            Strictly separates deterministic longitudinal vehicle dynamics (
            <code className="rounded bg-slate-900 px-1.5 py-0.5 text-cyan-200">
              estimated — physics_model
            </code>
            ) from empirical ML trained on real-world telemetry (
            <code className="rounded bg-slate-900 px-1.5 py-0.5 text-emerald-200">
              estimated — ml_model
            </code>
            ), with explicit category-gap fallbacks and battery capacity provenance.
          </p>
        </div>

        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-200">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Modules 2–3 • VoltPath Honest Modeling</span>
        </span>
      </div>

      {catalogLoading ? (
        <div
          role="status"
          aria-busy="true"
          className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
        >
          <div className="h-6 w-64 animate-pulse rounded bg-slate-800" />
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="h-96 animate-pulse rounded-2xl bg-slate-800/60" />
            <div className="h-96 animate-pulse rounded-2xl bg-slate-800/60" />
          </div>
          <span className="sr-only">Loading EV catalog and ML registry...</span>
        </div>
      ) : catalogError ? (
        <div
          role="alert"
          className="rounded-3xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-100"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
              <div className="space-y-1">
                <h2 className="text-base font-bold">
                  Unable to Load EV Catalog
                </h2>
                <p className="text-sm text-rose-200/90">{catalogError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCatalogReloadNonce((prev) => prev + 1)}
              className="inline-flex w-fit items-center gap-2 rounded-xl border border-rose-400/50 bg-rose-500/20 px-4 py-2 text-sm font-semibold text-rose-100 transition-colors hover:bg-rose-500/30"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Retry</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[440px_1fr] lg:items-start">
          {/* Left Column: EV Selection, Mode Toggle, Trip & Battery Form */}
          <form
            onSubmit={handleFormSubmit}
            className="space-y-6 rounded-3xl border border-slate-800/80 bg-slate-900/50 p-6"
          >
            <div className="space-y-3">
              <label
                htmlFor="estimator-vehicle-select"
                className="block text-sm font-semibold text-slate-100"
              >
                Select Electric Vehicle
              </label>
              <select
                id="estimator-vehicle-select"
                aria-label="Select Electric Vehicle"
                value={selectedVehicleId ?? ""}
                onChange={(event) => {
                  const nextId = Number(event.target.value);
                  setSelectedVehicleId(Number.isFinite(nextId) ? nextId : null);
                  setSubmitError(null);
                  setRangeResult(null);
                  setMlResult(null);
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {vehicles.length === 0 ? (
                  <option value="">No EVs available in catalog</option>
                ) : (
                  vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {formatVehicleOptionLabel(vehicle)}
                    </option>
                  ))
                )}
              </select>

              {selectedVehicle && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">
                      {formatVehicleTitle(selectedVehicle)}
                    </span>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-cyan-200">
                      {VEHICLE_CATEGORY_LABELS[selectedVehicle.category] ??
                        selectedVehicle.category}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
                    <span>
                      Usable Battery:{" "}
                      <strong className="text-slate-200">
                        {selectedVehicle.usable_battery_kwh !== null
                          ? `${selectedVehicle.usable_battery_kwh} kWh`
                          : "Unknown"}
                      </strong>
                    </span>
                    <span>
                      Gross Battery:{" "}
                      <strong className="text-slate-200">
                        {selectedVehicle.battery_capacity_kwh !== null
                          ? `${selectedVehicle.battery_capacity_kwh} kWh`
                          : "Unknown"}
                      </strong>
                    </span>
                    <span>
                      Curb Weight:{" "}
                      <strong className="text-slate-200">
                        {selectedVehicle.curb_weight_kg !== null
                          ? `${selectedVehicle.curb_weight_kg} kg`
                          : "Unknown (baseline fallback)"}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-slate-100">
                Calculation Mode
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={predictionMode === "physics"}
                  onClick={() => {
                    setPredictionMode("physics");
                    setSubmitError(null);
                    setRangeResult(null);
                    setMlResult(null);
                  }}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                    predictionMode === "physics"
                      ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <Calculator className="h-4 w-4 shrink-0" />
                  <span>Physics-Based Calculator</span>
                </button>
                <button
                  type="button"
                  aria-pressed={predictionMode === "ml_empirical"}
                  onClick={() => {
                    setPredictionMode("ml_empirical");
                    setSubmitError(null);
                    setRangeResult(null);
                    setMlResult(null);
                  }}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                    predictionMode === "ml_empirical"
                      ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-200"
                      : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <Cpu className="h-4 w-4 shrink-0" />
                  <span>Empirical ML Predictor</span>
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                {predictionMode === "physics"
                  ? "Deterministic longitudinal physics across all 8 EV categories."
                  : "Queries /api/v1/predict/ml & /range; unsupported profiles automatically disclose and fall back to Physics."}
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-semibold text-slate-100">
                Trip Structure
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={!roundTrip}
                  onClick={() => setRoundTrip(false)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    !roundTrip
                      ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  Single-Leg
                </button>
                <button
                  type="button"
                  aria-pressed={roundTrip}
                  onClick={() => setRoundTrip(true)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    roundTrip
                      ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  Round-Trip
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="estimator-distance-km"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Distance (km)
                </label>
                <input
                  id="estimator-distance-km"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="5000"
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-speed-kmh"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Average Speed (km/h)
                </label>
                <input
                  id="estimator-speed-kmh"
                  type="number"
                  step="1"
                  min="1"
                  max="250"
                  value={speedKmh}
                  onChange={(e) => setSpeedKmh(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-ambient-temp"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Ambient Temperature (°C)
                </label>
                <input
                  id="estimator-ambient-temp"
                  type="number"
                  step="1"
                  min="-40"
                  max="60"
                  value={ambientTempC}
                  onChange={(e) => setAmbientTempC(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-road-condition"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Road Condition
                </label>
                <select
                  id="estimator-road-condition"
                  value={roadCondition}
                  onChange={(e) =>
                    setRoadCondition(e.target.value as RoadCondition)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  {ROAD_CONDITION_OPTIONS.map((option) => (
                    <option key={option.slug} value={option.slug}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="estimator-elevation-gain"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Elevation Gain (m)
                </label>
                <input
                  id="estimator-elevation-gain"
                  type="number"
                  step="1"
                  min="0"
                  max="15000"
                  value={elevationGainM}
                  onChange={(e) => setElevationGainM(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-elevation-loss"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Elevation Loss (m)
                </label>
                <input
                  id="estimator-elevation-loss"
                  type="number"
                  step="1"
                  min="0"
                  max="15000"
                  value={elevationLossM}
                  onChange={(e) => setElevationLossM(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-payload-kg"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Payload (kg)
                </label>
                <input
                  id="estimator-payload-kg"
                  type="number"
                  step="1"
                  min="0"
                  max="50000"
                  value={payloadKg}
                  onChange={(e) => setPayloadKg(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-starting-soc"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Starting SoC (%)
                </label>
                <input
                  id="estimator-starting-soc"
                  type="number"
                  step="1"
                  min="1"
                  max="100"
                  value={startingSocPercent}
                  onChange={(e) => setStartingSocPercent(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-low-battery-buffer"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Low-Battery Warning Buffer (%)
                </label>
                <input
                  id="estimator-low-battery-buffer"
                  type="number"
                  step="1"
                  min="5"
                  max="50"
                  value={lowBatteryBufferPercent}
                  onChange={(e) => setLowBatteryBufferPercent(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="estimator-battery-override"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Usable Battery Override (kWh)
                </label>
                <input
                  id="estimator-battery-override"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="2000"
                  placeholder={
                    selectedVehicleMissingCapacity
                      ? "Required for SoC estimate"
                      : "Optional override"
                  }
                  value={usableBatteryOverrideInput}
                  onChange={(e) => setUsableBatteryOverrideInput(e.target.value)}
                  className={`w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none ${
                    selectedVehicleMissingCapacity
                      ? "border-amber-500/70 focus:border-amber-400"
                      : "border-slate-700 focus:border-cyan-400"
                  }`}
                />
              </div>
            </div>

            {selectedVehicleMissingCapacity && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                Selected EV has unknown usable &amp; gross battery capacity. Leaving the override blank will compute trip kWh while omitting fabricated SoC% and range.
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs font-medium text-slate-200">
              <input
                type="checkbox"
                checked={acHvacEnabled}
                onChange={(e) => setAcHvacEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-400"
              />
              <span>AC / HVAC Enabled</span>
            </label>

            <button
              type="submit"
              disabled={submitting || selectedVehicleId === null}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Zap className="h-4 w-4" />
              <span>
                {submitting
                  ? "Calculating Estimate..."
                  : "Calculate Energy & Range"}
              </span>
            </button>
          </form>

          {/* Right Column: ML Transparency Panel & Honest Prediction Results */}
          <div className="space-y-6">
            {renderMlTransparencyPanel()}

            {submitting && (
              <div
                role="status"
                aria-busy="true"
                className="rounded-3xl border border-cyan-500/30 bg-slate-900/50 p-6"
              >
                <p className="text-sm font-semibold text-cyan-200">
                  Running VoltPath{" "}
                  {predictionMode === "ml_empirical"
                    ? "empirical ML + range"
                    : "physics + range"}{" "}
                  calculation...
                </p>
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="rounded-3xl border border-rose-500/50 bg-rose-950/30 p-6 text-rose-100"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
                    <div className="space-y-1">
                      <h2 className="text-base font-bold">
                        Prediction Request Failed
                      </h2>
                      <p className="text-sm text-rose-200/90">{submitError}</p>
                      <p className="text-xs text-rose-300/80">
                        No fallback or fabricated numbers are displayed when the VoltPath backend is unavailable.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runPrediction()}
                    className="inline-flex w-fit items-center gap-2 rounded-xl border border-rose-400/50 bg-rose-500/20 px-4 py-2 text-sm font-semibold text-rose-100 transition-colors hover:bg-rose-500/30"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            )}

            {!submitting && !submitError && !rangeResult && (
              <div className="rounded-3xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center">
                <Gauge className="mx-auto h-8 w-8 text-slate-500" />
                <h2 className="mt-3 text-base font-semibold text-slate-200">
                  Ready for Energy &amp; Range Estimation
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Choose an EV, set trip parameters, and click{" "}
                  <strong className="text-slate-200">
                    Calculate Energy &amp; Range
                  </strong>
                  .
                </p>
              </div>
            )}

            {rangeResult && (
              <div className="space-y-6">
                {/* Provenance Pill & Mode Header */}
                <section className="rounded-3xl border border-slate-800/80 bg-slate-900/60 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-white">
                        {rangeResult.vehicle_label}
                      </h2>
                      <p className="text-xs text-slate-400">
                        Category:{" "}
                        {VEHICLE_CATEGORY_LABELS[rangeResult.vehicle_category] ??
                          rangeResult.vehicle_category}{" "}
                        • {rangeResult.round_trip ? "Round-Trip" : "Single-Leg"}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid="result-provenance-pill"
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                          rangeResult.calculation_method === "ml_empirical"
                            ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                            : "border-cyan-400/50 bg-cyan-500/15 text-cyan-200"
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{rangeResult.provenance_label}</span>
                      </span>

                      {rangeResult.model_version &&
                        rangeResult.calculation_method === "ml_empirical" && (
                          <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                            Model: {rangeResult.model_version}
                          </span>
                        )}
                    </div>
                  </div>

                  {/* Category / Profile Coverage Fallback Disclosure */}
                  {showFallbackDisclosure && (
                    <div
                      data-testid="ml-fallback-disclosure"
                      className="mt-4 rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm text-amber-100"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                        <div className="space-y-1">
                          <p className="font-bold text-amber-200">
                            Empirical ML Unavailable — Physics Fallback Disclosure
                          </p>
                          <p className="text-xs leading-relaxed text-amber-100/90">
                            {fallbackText}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Active Empirical ML Coverage Confirmation */}
                  {mlResult?.ml_used && !mlResult.fallback_triggered && (
                    <div
                      data-testid="ml-active-coverage-banner"
                      className="mt-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-100"
                    >
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                        <div className="space-y-1">
                          <p className="font-bold text-emerald-200">
                            Empirical ML Inference Active ({mlResult.provenance_label})
                          </p>
                          <p className="leading-relaxed text-emerald-100/90">
                            {mlResult.coverage_disclosure}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Primary Energy KPI Cards */}
                  <div className="mt-5 grid gap-4 sm:grid-cols-3">
                    <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                      <p className="text-xs font-medium text-slate-400">
                        Predicted Energy (kWh)
                      </p>
                      <p
                        data-testid="kpi-predicted-kwh"
                        className="mt-1.5 text-2xl font-extrabold text-white"
                      >
                        {rangeResult.predicted_kwh.toFixed(2)} kWh
                      </p>
                    </div>

                    <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                      <p className="text-xs font-medium text-slate-400">
                        Efficiency (Wh/km)
                      </p>
                      <p
                        data-testid="kpi-wh-per-km"
                        className="mt-1.5 text-2xl font-extrabold text-cyan-200"
                      >
                        {rangeResult.wh_per_km.toFixed(1)} Wh/km
                      </p>
                    </div>

                    <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                      <p className="text-xs font-medium text-slate-400">
                        Total Distance (km)
                      </p>
                      <p
                        data-testid="kpi-total-distance"
                        className="mt-1.5 text-2xl font-extrabold text-slate-100"
                      >
                        {rangeResult.total_distance_km.toFixed(1)} km
                      </p>
                      {totalDurationHours !== null && (
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Est. drive time: {totalDurationHours.toFixed(2)} hrs
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                {/* Battery & Range Card */}
                <section className="rounded-3xl border border-slate-800/80 bg-slate-900/60 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Battery className="h-5 w-5 text-cyan-300" />
                      <h3 className="text-base font-bold text-white">
                        Battery &amp; Range Estimate
                      </h3>
                    </div>
                    <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                      {BATTERY_SOURCE_LABELS[rangeResult.battery_capacity_source]}
                    </span>
                  </div>

                  {rangeResult.battery_capacity_source ===
                    "unavailable_missing_capacity" ||
                  rangeResult.usable_battery_kwh_used === null ? (
                    <div
                      data-testid="missing-battery-capacity-notice"
                      className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100"
                    >
                      <div className="flex items-start gap-2.5">
                        <BatteryWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                        <div className="space-y-1">
                          <p className="font-bold text-amber-200">
                            Battery Capacity Unknown
                          </p>
                          <p className="text-xs leading-relaxed text-amber-100/90">
                            Usable and gross battery capacity are unavailable for this EV, so Battery Consumed %, Remaining SoC %, and Remaining Range (km) are intentionally omitted. Enter a{" "}
                            <strong>Usable Battery Override (kWh)</strong> to calculate SoC impact.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="mt-4 grid gap-4 sm:grid-cols-3">
                        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                          <p className="text-xs text-slate-400">
                            Battery Consumed %
                          </p>
                          <p className="mt-1 text-xl font-bold text-slate-100">
                            {rangeResult.battery_consumed_percent !== null
                              ? `${rangeResult.battery_consumed_percent.toFixed(1)}%`
                              : "Unavailable"}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            From {rangeResult.usable_battery_kwh_used.toFixed(2)} kWh usable
                          </p>
                        </div>

                        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                          <p className="text-xs text-slate-400">
                            Remaining SoC %
                          </p>
                          <p
                            className={`mt-1 text-xl font-bold ${
                              rangeResult.insufficient_battery
                                ? "text-rose-300"
                                : rangeResult.low_battery_warning
                                ? "text-amber-300"
                                : "text-emerald-300"
                            }`}
                          >
                            {rangeResult.remaining_soc_percent !== null
                              ? `${rangeResult.remaining_soc_percent.toFixed(1)}%`
                              : "Unavailable"}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            Starting SoC: {rangeResult.starting_soc_percent.toFixed(0)}%
                          </p>
                        </div>

                        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                          <p className="text-xs text-slate-400">
                            Remaining Range (km)
                          </p>
                          <p className="mt-1 text-xl font-bold text-cyan-200">
                            {rangeResult.remaining_range_km !== null
                              ? `${rangeResult.remaining_range_km.toFixed(1)} km`
                              : "Unavailable"}
                          </p>
                        </div>
                      </div>

                      {(rangeResult.insufficient_battery ||
                        rangeResult.low_battery_warning) && (
                        <div
                          data-testid="low-battery-warning-banner"
                          className={`mt-4 rounded-2xl border p-4 text-xs ${
                            rangeResult.insufficient_battery
                              ? "border-rose-500/50 bg-rose-500/15 text-rose-100"
                              : "border-amber-500/50 bg-amber-500/15 text-amber-100"
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <BatteryWarning className="mt-0.5 h-4 w-4 shrink-0" />
                            <div className="space-y-1">
                              <p className="font-bold">
                                {rangeResult.insufficient_battery
                                  ? "Insufficient Battery for Trip"
                                  : "Low-Battery Warning"}
                              </p>
                              {rangeResult.warnings.map((warning) => (
                                <p key={warning} className="leading-relaxed">
                                  {warning}
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {!rangeResult.insufficient_battery &&
                    !rangeResult.low_battery_warning &&
                    rangeResult.warnings.length > 0 && (
                      <div className="mt-4 space-y-1.5 rounded-2xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
                        {rangeResult.warnings.map((warning) => (
                          <div key={warning} className="flex items-start gap-2">
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
                            <span>{warning}</span>
                          </div>
                        ))}
                      </div>
                    )}

                  {/* Round-Trip Outbound / Return Leg Breakdown */}
                  {rangeResult.round_trip && rangeResult.legs.length > 0 && (
                    <div className="mt-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                        <Route className="h-4 w-4 text-cyan-300" />
                        <span>Round-Trip Leg Breakdown</span>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {rangeResult.legs.map((leg) => (
                          <div
                            key={leg.leg_name}
                            className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold capitalize text-white">
                                {leg.leg_name} Leg
                              </span>
                              <span className="text-slate-400">
                                {leg.distance_km.toFixed(1)} km
                              </span>
                            </div>
                            <p className="mt-2 text-base font-bold text-cyan-200">
                              {leg.predicted_kwh.toFixed(2)} kWh (
                              {leg.wh_per_km.toFixed(1)} Wh/km)
                            </p>
                            <p className="mt-1 text-[11px] text-slate-400">
                              Climb {leg.elevation_gain_m} m / Descent{" "}
                              {leg.elevation_loss_m} m •{" "}
                              {leg.trip_duration_hours.toFixed(2)} hrs
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                {/* Physics Factor Breakdown */}
                <section className="rounded-3xl border border-slate-800/80 bg-slate-900/60 p-6">
                  <div className="flex items-center gap-2">
                    <Layers className="h-5 w-5 text-cyan-300" />
                    <h3 className="text-base font-bold text-white">
                      Physics Factor Breakdown
                    </h3>
                  </div>

                  {rangeResult.factor_breakdown === null ? (
                    <p
                      data-testid="factor-breakdown-not-applicable"
                      className="mt-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300"
                    >
                      Factor breakdown not applicable for empirical ML inference: the active VED model predicts total Wh/km directly from trip telemetry features rather than decomposing physical drag, rolling, grade, and HVAC terms.
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-2 pr-3 font-semibold">Factor</th>
                            <th className="py-2 px-3 font-semibold">
                              Relative Contribution
                            </th>
                            <th className="py-2 pl-3 text-right font-semibold">
                              Energy (kWh)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {FACTOR_ROWS.map((row) => {
                            const value =
                              rangeResult.factor_breakdown?.[row.key] ?? 0;
                            const widthPct = Math.min(
                              100,
                              Math.round(
                                (Math.abs(value) / maxAbsFactorKwh) * 100
                              )
                            );
                            return (
                              <tr key={row.key}>
                                <td className="py-2.5 pr-3">
                                  <div className="font-semibold text-slate-100">
                                    {row.label}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {row.description}
                                  </div>
                                </td>
                                <td className="w-1/2 py-2.5 px-3">
                                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-950">
                                    <div
                                      className={`h-full rounded-full ${row.barClass}`}
                                      style={{ width: `${widthPct}%` }}
                                    />
                                  </div>
                                </td>
                                <td
                                  className={`py-2.5 pl-3 text-right font-mono font-semibold ${row.valueClass}`}
                                >
                                  {value >= 0
                                    ? `+${value.toFixed(3)}`
                                    : value.toFixed(3)}{" "}
                                  kWh
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Assumptions & Limitations Disclosure */}
                <section className="rounded-3xl border border-slate-800/80 bg-slate-900/60 p-6">
                  <h3 className="text-base font-bold text-white">
                    Assumptions &amp; Limitations Disclosure
                  </h3>

                  <div className="mt-3 space-y-2">
                    {rangeResult.assumptions_used.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        No missing-spec engineering baseline assumptions were needed for this calculation.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {rangeResult.assumptions_used.map((assumption, idx) => (
                          <li
                            key={`${assumption.field_name}-${idx}`}
                            className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <code className="font-semibold text-cyan-200">
                                {assumption.field_name}
                              </code>
                              <span className="font-semibold text-slate-100">
                                {assumption.assumed_value}
                                {assumption.unit ? ` ${assumption.unit}` : ""}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-300">
                              {assumption.basis}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-4 space-y-2 rounded-2xl border border-slate-800 bg-slate-950/50 p-4 text-xs text-slate-300">
                    <p className="font-semibold text-slate-200">
                      Model &amp; Telemetry Limitations
                    </p>
                    <p className="leading-relaxed">
                      {rangeResult.limitations_notice}
                    </p>
                    {mlResult?.limitations_notice &&
                      mlResult.limitations_notice !==
                        rangeResult.limitations_notice && (
                        <p className="leading-relaxed text-slate-400">
                          {mlResult.limitations_notice}
                        </p>
                      )}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function EnergyEstimatorRouteClient() {
  const searchParams = useSearchParams();
  const rawVehicleId = searchParams.get("vehicleId")?.trim() ?? "";
  const parsedVehicleId =
    /^\d+$/.test(rawVehicleId) && Number(rawVehicleId) > 0
      ? Number(rawVehicleId)
      : null;

  return <EnergyEstimatorView initialVehicleId={parsedVehicleId} />;
}
