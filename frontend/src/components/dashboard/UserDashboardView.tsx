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
import {
  AlertCircle,
  BatteryCharging,
  Calculator,
  CarFront,
  CheckCircle2,
  Compass,
  LogIn,
  Navigation,
  Plus,
  Route as RouteIcon,
  Star,
  Trash2,
  UserPlus,
} from "lucide-react";
import EnergyAnalyticsPanel from "@/components/dashboard/EnergyAnalyticsPanel";
import VehiclePhoto from "@/components/vehicles/VehiclePhoto";
import { useAuth } from "@/context/AuthContext";
import {
  addGarageVehicle,
  createJourney,
  deleteGarageVehicle,
  deleteJourney,
  deleteSavedRoute,
  fetchDashboardSummary,
  fetchGarageVehicles,
  fetchJourneys,
  fetchSavedRoutes,
  updateGarageVehicle,
  updateJourney,
} from "@/lib/dashboardApi";
import { predictMlEnergy, predictPhysicsEnergy } from "@/lib/predictApi";
import { ApiError, fetchVehicles } from "@/lib/vehiclesApi";
import type {
  DashboardSummaryResponse,
  EnergyAnalyticsSummary,
  JourneyItem,
  SavedRouteItem,
  UserVehicleItem,
} from "@/types/dashboard";
import type { GeoJsonLineString, RouteStrategy } from "@/types/navigation";
import type { CalculationMethod } from "@/types/predict";
import { VEHICLE_CATEGORY_LABELS, type VehicleSummary } from "@/types/vehicle";

const EMPTY_ANALYTICS: EnergyAnalyticsSummary = {
  journey_count: 0,
  logged_actual_count: 0,
  total_distance_km: 0,
  total_predicted_kwh: 0,
  total_actual_kwh: null,
  average_predicted_wh_per_km: null,
  average_actual_wh_per_km: null,
  prediction_vs_actual_delta_percent: null,
  method_breakdown: [],
  category_breakdown: [],
  recent_journeys_series: [],
};

const STRATEGY_LABELS: Record<RouteStrategy, string> = {
  shortest: "Shortest",
  fastest: "Fastest",
  energy_efficient: "Energy-Efficient",
  balanced: "Balanced",
};

function formatCatalogVehicleLabel(v: {
  make: string;
  model: string;
  variant: string | null;
  model_year: number | null;
}): string {
  const parts = [v.make, v.model];
  if (v.variant) {
    parts.push(v.variant);
  }
  const yearSuffix = v.model_year ? ` (${v.model_year})` : "";
  return `${parts.join(" ")}${yearSuffix}`;
}

function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

function parseOptionalNonNegativeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return Number.NaN;
  }
  return parsed;
}

function parseOptionalBoundedSoc(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return Number.NaN;
  }
  return parsed;
}

function formatShortDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function UserDashboardView() {
  const { user, token, isLoading: authLoading, isAuthenticated } = useAuth();

  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [garageVehicles, setGarageVehicles] = useState<UserVehicleItem[]>([]);
  const [savedRoutes, setSavedRoutes] = useState<SavedRouteItem[]>([]);
  const [journeys, setJourneys] = useState<JourneyItem[]>([]);
  const [catalogVehicles, setCatalogVehicles] = useState<VehicleSummary[]>([]);

  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Section 1: Add Garage EV state
  const [garageVehicleId, setGarageVehicleId] = useState<string>("");
  const [garageNickname, setGarageNickname] = useState<string>("");
  const [garageSoc, setGarageSoc] = useState<string>("80");
  const [garageIsPrimary, setGarageIsPrimary] = useState<boolean>(false);
  const [garageSubmitting, setGarageSubmitting] = useState<boolean>(false);
  const [socDrafts, setSocDrafts] = useState<Record<number, string>>({});
  const [busyGarageId, setBusyGarageId] = useState<number | null>(null);

  // Section 2: Saved Routes busy state
  const [busyRouteId, setBusyRouteId] = useState<number | null>(null);

  // Section 3: Journey Logger state
  const journeyFormRef = useRef<HTMLFormElement | null>(null);
  const [journeyTitle, setJourneyTitle] = useState<string>("");
  const [journeyOrigin, setJourneyOrigin] = useState<string>("");
  const [journeyDestination, setJourneyDestination] = useState<string>("");
  const [journeyVehicleId, setJourneyVehicleId] = useState<string>("");
  const [journeySavedRouteId, setJourneySavedRouteId] = useState<string>("");
  const [journeyStrategy, setJourneyStrategy] = useState<RouteStrategy | null>(null);
  const [journeyGeojson, setJourneyGeojson] = useState<GeoJsonLineString | null>(null);
  const [journeyDistance, setJourneyDistance] = useState<string>("");
  const [journeyDuration, setJourneyDuration] = useState<string>("");
  const [journeyPredictedKwh, setJourneyPredictedKwh] = useState<string>("");
  const [journeyActualKwh, setJourneyActualKwh] = useState<string>("");
  const [journeyMethod, setJourneyMethod] = useState<CalculationMethod>("physics");
  const [journeyStartSoc, setJourneyStartSoc] = useState<string>("");
  const [journeyEndSoc, setJourneyEndSoc] = useState<string>("");
  const [journeyNotes, setJourneyNotes] = useState<string>("");
  const [estimatingKwh, setEstimatingKwh] = useState<boolean>(false);
  const [estimateNotice, setEstimateNotice] = useState<string | null>(null);
  const [journeySubmitting, setJourneySubmitting] = useState<boolean>(false);

  // Section 3: Inline actual kWh editing on Journey History
  const [editingJourneyId, setEditingJourneyId] = useState<number | null>(null);
  const [editingActualDraft, setEditingActualDraft] = useState<string>("");
  const [busyJourneyId, setBusyJourneyId] = useState<number | null>(null);

  const syncSocDrafts = useCallback((items: UserVehicleItem[]) => {
    const next: Record<number, string> = {};
    for (const item of items) {
      next[item.id] =
        item.current_soc_percent !== null && item.current_soc_percent !== undefined
          ? String(item.current_soc_percent)
          : "";
    }
    setSocDrafts(next);
  }, []);

  const loadAllDashboardData = useCallback(
    async (activeToken: string, signal?: AbortSignal) => {
      setDataLoading(true);
      setLoadError(null);

      try {
        const [
          summaryData,
          garageData,
          routesData,
          journeysData,
          vehiclesData,
        ] = await Promise.all([
          fetchDashboardSummary(activeToken, signal),
          fetchGarageVehicles(activeToken, signal),
          fetchSavedRoutes(activeToken, signal),
          fetchJourneys(activeToken, signal),
          fetchVehicles({ limit: 100 }, signal),
        ]);

        if (signal?.aborted) {
          return;
        }

        setSummary(summaryData);
        setGarageVehicles(garageData);
        syncSocDrafts(garageData);
        setSavedRoutes(routesData);
        setJourneys(journeysData);
        setCatalogVehicles(vehiclesData.items);

        if (vehiclesData.items.length > 0) {
          setGarageVehicleId((prev) =>
            prev ? prev : String(vehiclesData.items[0].id)
          );
          setJourneyVehicleId((prev) => {
            if (prev) return prev;
            if (summaryData.primary_vehicle) {
              return String(summaryData.primary_vehicle.vehicle_id);
            }
            return String(vehiclesData.items[0].id);
          });
        }
      } catch (err: unknown) {
        if (
          signal?.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        setLoadError(
          extractApiErrorMessage(err, "Failed to load VoltPath User Dashboard.")
        );
      } finally {
        if (!signal?.aborted) {
          setDataLoading(false);
        }
      }
    },
    [syncSocDrafts]
  );

  const refreshDashboardMutations = useCallback(
    async (activeToken: string) => {
      const [summaryData, garageData, routesData, journeysData] =
        await Promise.all([
          fetchDashboardSummary(activeToken),
          fetchGarageVehicles(activeToken),
          fetchSavedRoutes(activeToken),
          fetchJourneys(activeToken),
        ]);
      setSummary(summaryData);
      setGarageVehicles(garageData);
      syncSocDrafts(garageData);
      setSavedRoutes(routesData);
      setJourneys(journeysData);
    },
    [syncSocDrafts]
  );

  useEffect(() => {
    if (authLoading || !isAuthenticated || !token) {
      return;
    }

    const controller = new AbortController();
    void loadAllDashboardData(token, controller.signal);

    return () => {
      controller.abort();
    };
  }, [authLoading, isAuthenticated, token, loadAllDashboardData]);

  const selectableVehicles = useMemo(() => {
    if (catalogVehicles.length > 0) {
      return catalogVehicles.map((v) => ({
        id: v.id,
        label: formatCatalogVehicleLabel(v),
      }));
    }
    const map = new Map<number, string>();
    for (const uv of garageVehicles) {
      if (!map.has(uv.vehicle_id)) {
        map.set(uv.vehicle_id, formatCatalogVehicleLabel(uv.vehicle));
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [catalogVehicles, garageVehicles]);

  const handleAddGarageVehicle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    setActionBanner(null);

    const parsedVehicleId = Number(garageVehicleId);
    if (!Number.isInteger(parsedVehicleId) || parsedVehicleId <= 0) {
      setActionBanner({
        type: "error",
        text: "Please select an electric vehicle from the catalog.",
      });
      return;
    }

    const parsedSoc = parseOptionalBoundedSoc(garageSoc);
    if (parsedSoc !== null && Number.isNaN(parsedSoc)) {
      setActionBanner({
        type: "error",
        text: "Current SoC must be between 0% and 100%.",
      });
      return;
    }

    setGarageSubmitting(true);
    try {
      await addGarageVehicle(token, {
        vehicle_id: parsedVehicleId,
        nickname: garageNickname.trim() || null,
        current_soc_percent: parsedSoc,
        is_primary: garageIsPrimary,
      });
      await refreshDashboardMutations(token);
      setGarageNickname("");
      setGarageIsPrimary(false);
      setActionBanner({
        type: "success",
        text: "Added EV to your VoltPath garage.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not add vehicle to garage."),
      });
    } finally {
      setGarageSubmitting(false);
    }
  };

  const handleSetPrimaryGarage = async (userVehicleId: number) => {
    if (!token) return;
    setActionBanner(null);
    setBusyGarageId(userVehicleId);
    try {
      await updateGarageVehicle(token, userVehicleId, { is_primary: true });
      await refreshDashboardMutations(token);
      setActionBanner({
        type: "success",
        text: "Updated primary garage EV.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not set primary vehicle."),
      });
    } finally {
      setBusyGarageId(null);
    }
  };

  const handleUpdateGarageSoc = async (userVehicleId: number) => {
    if (!token) return;
    setActionBanner(null);

    const parsedSoc = parseOptionalBoundedSoc(socDrafts[userVehicleId] ?? "");
    if (parsedSoc !== null && Number.isNaN(parsedSoc)) {
      setActionBanner({
        type: "error",
        text: "Battery SoC must be between 0% and 100%.",
      });
      return;
    }

    setBusyGarageId(userVehicleId);
    try {
      await updateGarageVehicle(token, userVehicleId, {
        current_soc_percent: parsedSoc,
      });
      await refreshDashboardMutations(token);
      setActionBanner({
        type: "success",
        text: "Saved battery SoC update.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not update battery SoC."),
      });
    } finally {
      setBusyGarageId(null);
    }
  };

  const handleDeleteGarageVehicle = async (userVehicleId: number) => {
    if (!token) return;
    setActionBanner(null);
    setBusyGarageId(userVehicleId);
    try {
      await deleteGarageVehicle(token, userVehicleId);
      await refreshDashboardMutations(token);
      setActionBanner({
        type: "success",
        text: "Removed vehicle from your garage.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not remove vehicle."),
      });
    } finally {
      setBusyGarageId(null);
    }
  };

  const handleDeleteSavedRoute = async (routeId: number) => {
    if (!token) return;
    setActionBanner(null);
    setBusyRouteId(routeId);
    try {
      await deleteSavedRoute(token, routeId);
      await refreshDashboardMutations(token);
      setActionBanner({
        type: "success",
        text: "Deleted saved route.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not delete saved route."),
      });
    } finally {
      setBusyRouteId(null);
    }
  };

  const handlePrefillJourneyFromRoute = (route: SavedRouteItem) => {
    setJourneyTitle(route.name);
    setJourneyOrigin(route.origin_label);
    setJourneyDestination(route.destination_label);
    setJourneyVehicleId(route.vehicle_id ? String(route.vehicle_id) : "");
    setJourneySavedRouteId(String(route.id));
    setJourneyStrategy(route.strategy);
    setJourneyGeojson(route.route_geojson);
    setJourneyDistance(String(route.distance_km));
    setJourneyDuration(String(route.duration_min));
    setJourneyPredictedKwh(String(route.predicted_kwh));
    setJourneyMethod(route.calculation_method);
    setJourneyStartSoc(
      route.starting_soc_percent !== null
        ? String(route.starting_soc_percent)
        : ""
    );
    setJourneyEndSoc(
      route.estimated_end_soc_percent !== null
        ? String(route.estimated_end_soc_percent)
        : ""
    );
    setJourneyActualKwh("");
    setJourneyNotes(route.notes ?? "");
    setEstimateNotice(
      `Prefilled from saved route "${route.name}". Add actual kWh if measured.`
    );
    if (typeof journeyFormRef.current?.scrollIntoView === "function") {
      journeyFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const handleAutoEstimateKwh = async () => {
    setActionBanner(null);
    setEstimateNotice(null);

    const parsedVehicleId = Number(journeyVehicleId);
    const parsedDistance = Number(journeyDistance);

    if (!Number.isInteger(parsedVehicleId) || parsedVehicleId <= 0) {
      setActionBanner({
        type: "error",
        text: "Select an EV before running Auto-Estimate kWh.",
      });
      return;
    }

    if (!Number.isFinite(parsedDistance) || parsedDistance <= 0) {
      setActionBanner({
        type: "error",
        text: "Enter a positive trip distance (km) before running Auto-Estimate kWh.",
      });
      return;
    }

    const parsedDuration = Number(journeyDuration);
    const derivedSpeed =
      Number.isFinite(parsedDuration) && parsedDuration > 0
        ? Math.min(180, Math.max(5, parsedDistance / (parsedDuration / 60)))
        : 50;

    setEstimatingKwh(true);
    try {
      if (journeyMethod === "ml_empirical") {
        const mlResp = await predictMlEnergy({
          vehicle_id: parsedVehicleId,
          distance_km: parsedDistance,
          speed_kmh: derivedSpeed,
        });
        setJourneyPredictedKwh(mlResp.predicted_kwh.toFixed(2));
        setJourneyMethod(mlResp.calculation_method);
        if (!journeyDuration.trim() && mlResp.trip_duration_hours > 0) {
          setJourneyDuration(String(Math.round(mlResp.trip_duration_hours * 60)));
        }
        setEstimateNotice(
          mlResp.fallback_triggered
            ? `ML telemetry unavailable for this EV — used physics fallback (${mlResp.predicted_kwh.toFixed(2)} kWh). ${mlResp.fallback_reason ?? mlResp.coverage_disclosure}`
            : `Estimated ${mlResp.predicted_kwh.toFixed(2)} kWh via ${mlResp.provenance_label}.`
        );
      } else {
        const physResp = await predictPhysicsEnergy({
          vehicle_id: parsedVehicleId,
          distance_km: parsedDistance,
          speed_kmh: derivedSpeed,
        });
        setJourneyPredictedKwh(physResp.predicted_kwh.toFixed(2));
        if (!journeyDuration.trim() && physResp.trip_duration_hours > 0) {
          setJourneyDuration(
            String(Math.round(physResp.trip_duration_hours * 60))
          );
        }
        setEstimateNotice(
          `Estimated ${physResp.predicted_kwh.toFixed(2)} kWh via ${physResp.provenance_label} (${physResp.wh_per_km.toFixed(1)} Wh/km at ${derivedSpeed.toFixed(0)} km/h).`
        );
      }
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Auto-estimate energy request failed."),
      });
    } finally {
      setEstimatingKwh(false);
    }
  };

  const handleCreateJourney = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) return;
    setActionBanner(null);

    const title = journeyTitle.trim();
    const origin = journeyOrigin.trim();
    const destination = journeyDestination.trim();
    const distance = Number(journeyDistance);
    const predicted = Number(journeyPredictedKwh);

    if (!title || !origin || !destination) {
      setActionBanner({
        type: "error",
        text: "Trip title, origin, and destination are required.",
      });
      return;
    }

    if (!Number.isFinite(distance) || distance <= 0) {
      setActionBanner({
        type: "error",
        text: "Distance (km) must be greater than 0.",
      });
      return;
    }

    if (!Number.isFinite(predicted) || predicted < 0) {
      setActionBanner({
        type: "error",
        text: "Predicted energy (kWh) must be 0 or greater.",
      });
      return;
    }

    const parsedDuration = journeyDuration.trim()
      ? Number(journeyDuration)
      : null;
    if (
      parsedDuration !== null &&
      (!Number.isFinite(parsedDuration) || parsedDuration <= 0)
    ) {
      setActionBanner({
        type: "error",
        text: "Duration (min) must be greater than 0 when provided.",
      });
      return;
    }

    const parsedActual = parseOptionalNonNegativeNumber(journeyActualKwh);
    if (parsedActual !== null && Number.isNaN(parsedActual)) {
      setActionBanner({
        type: "error",
        text: "Actual energy (kWh) must be 0 or greater when provided.",
      });
      return;
    }

    const parsedStartSoc = parseOptionalBoundedSoc(journeyStartSoc);
    const parsedEndSoc = parseOptionalBoundedSoc(journeyEndSoc);
    if (
      (parsedStartSoc !== null && Number.isNaN(parsedStartSoc)) ||
      (parsedEndSoc !== null && Number.isNaN(parsedEndSoc))
    ) {
      setActionBanner({
        type: "error",
        text: "Start and end SoC values must be between 0% and 100%.",
      });
      return;
    }

    const parsedVehicleId = journeyVehicleId ? Number(journeyVehicleId) : null;
    const parsedSavedRouteId = journeySavedRouteId
      ? Number(journeySavedRouteId)
      : null;

    setJourneySubmitting(true);
    try {
      await createJourney(token, {
        vehicle_id:
          parsedVehicleId && Number.isInteger(parsedVehicleId)
            ? parsedVehicleId
            : null,
        saved_route_id:
          parsedSavedRouteId && Number.isInteger(parsedSavedRouteId)
            ? parsedSavedRouteId
            : null,
        title,
        origin_label: origin,
        destination_label: destination,
        route_geojson: journeyGeojson,
        strategy: journeyStrategy,
        distance_km: distance,
        duration_min: parsedDuration,
        predicted_kwh: predicted,
        actual_kwh: parsedActual,
        calculation_method: journeyMethod,
        start_soc_percent: parsedStartSoc,
        end_soc_percent: parsedEndSoc,
        notes: journeyNotes.trim() || null,
      });

      await refreshDashboardMutations(token);

      setJourneyTitle("");
      setJourneyOrigin("");
      setJourneyDestination("");
      setJourneySavedRouteId("");
      setJourneyStrategy(null);
      setJourneyGeojson(null);
      setJourneyDistance("");
      setJourneyDuration("");
      setJourneyPredictedKwh("");
      setJourneyActualKwh("");
      setJourneyStartSoc("");
      setJourneyEndSoc("");
      setJourneyNotes("");
      setEstimateNotice(null);
      setActionBanner({
        type: "success",
        text: "Journey logged and personal energy analytics updated.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not log journey."),
      });
    } finally {
      setJourneySubmitting(false);
    }
  };

  const handleSaveJourneyActual = async (journeyId: number) => {
    if (!token) return;
    setActionBanner(null);

    const parsedActual = parseOptionalNonNegativeNumber(editingActualDraft);
    if (parsedActual !== null && Number.isNaN(parsedActual)) {
      setActionBanner({
        type: "error",
        text: "Actual kWh must be 0 or greater.",
      });
      return;
    }

    setBusyJourneyId(journeyId);
    try {
      await updateJourney(token, journeyId, { actual_kwh: parsedActual });
      await refreshDashboardMutations(token);
      setEditingJourneyId(null);
      setEditingActualDraft("");
      setActionBanner({
        type: "success",
        text: "Updated journey actual energy reading.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not update journey actual kWh."),
      });
    } finally {
      setBusyJourneyId(null);
    }
  };

  const handleDeleteJourney = async (journeyId: number) => {
    if (!token) return;
    setActionBanner(null);
    setBusyJourneyId(journeyId);
    try {
      await deleteJourney(token, journeyId);
      await refreshDashboardMutations(token);
      setActionBanner({
        type: "success",
        text: "Deleted logged journey.",
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractApiErrorMessage(err, "Could not delete logged journey."),
      });
    } finally {
      setBusyJourneyId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-busy="true"
          className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/50 p-8"
        >
          <div className="h-7 w-64 animate-pulse rounded bg-slate-800" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="h-28 animate-pulse rounded-2xl bg-slate-800/60" />
            <div className="h-28 animate-pulse rounded-2xl bg-slate-800/60" />
            <div className="h-28 animate-pulse rounded-2xl bg-slate-800/60" />
          </div>
          <span className="sr-only">Loading VoltPath User Dashboard...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !token) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <section
          data-testid="dashboard-guest-gate"
          className="rounded-3xl border border-slate-800/80 bg-slate-900/60 p-8 text-center shadow-xl"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10">
            <img
              src="/VoltPath_Neon_Emblem.png"
              alt="VoltPath emblem"
              width={40}
              height={40}
              className="h-9 w-9 object-contain"
            />
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-cyan-300">
            VoltPath Driver &amp; Fleet Workspace
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-50">
            Sign in to access your VoltPath Dashboard
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-slate-300">
            Manage your personal EV garage, reopen saved India navigation routes,
            log real-world journeys, and inspect transparent predicted vs. actual
            energy analytics.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/auth?next=/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign In to VoltPath</span>
            </Link>
            <Link
              href="/register?next=/dashboard"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:border-cyan-400/60 hover:text-cyan-200"
            >
              <UserPlus className="h-4 w-4" />
              <span>Create Account</span>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header & Summary Strip */}
      <header className="flex flex-col gap-5 rounded-3xl border border-slate-800/80 bg-gradient-to-br from-slate-900/90 via-[#080f29]/90 to-slate-950 p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src="/VoltPath_Neon_Emblem.png"
              alt="VoltPath emblem"
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 object-contain"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  VoltPath User Dashboard
                </span>
                {user && (
                  <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium uppercase text-cyan-200">
                    {user.role}
                  </span>
                )}
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
                Welcome back, {user?.full_name ?? "EV Driver"}
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Manage your EV garage, saved corridors, logged journeys, and
                transparent energy analytics.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/vehicles"
              className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200"
            >
              Browse EV Catalog
            </Link>
            <Link
              href="/estimate"
              className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200"
            >
              Energy Estimator
            </Link>
            <Link
              href="/navigate"
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-300"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>Open 2D/3D Navigate</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
            <span className="text-xs text-slate-400">Garage EVs</span>
            <p className="mt-1 text-2xl font-bold text-slate-50">
              {summary?.garage_vehicle_count ?? garageVehicles.length}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              {summary?.primary_vehicle
                ? `Primary: ${formatCatalogVehicleLabel(summary.primary_vehicle.vehicle)}`
                : "No primary EV selected"}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
            <span className="text-xs text-slate-400">Saved Routes</span>
            <p className="mt-1 text-2xl font-bold text-slate-50">
              {summary?.saved_route_count ?? savedRoutes.length}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Ready to launch in /navigate
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
            <span className="text-xs text-slate-400">Logged Journeys</span>
            <p className="mt-1 text-2xl font-bold text-slate-50">
              {summary?.journey_count ?? journeys.length}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Predicted &amp; actual trip history
            </p>
          </div>
        </div>
      </header>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadAllDashboardData(token)}
            className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
          >
            Retry
          </button>
        </div>
      )}

      {actionBanner && (
        <div
          role={actionBanner.type === "error" ? "alert" : "status"}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm ${
            actionBanner.type === "error"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {actionBanner.type === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{actionBanner.text}</span>
        </div>
      )}

      {dataLoading && !summary && (
        <div
          role="status"
          aria-busy="true"
          className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 text-sm text-slate-300"
        >
          Syncing your VoltPath garage, saved routes, and energy telemetry...
        </div>
      )}

      {/* Section 1: My EV Garage */}
      <section
        aria-labelledby="my-ev-garage-heading"
        className="space-y-6 rounded-3xl border border-slate-800/80 bg-slate-900/50 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Section 1 · Garage
            </p>
            <h2
              id="my-ev-garage-heading"
              className="mt-1 flex items-center gap-2 text-xl font-bold text-slate-50"
            >
              <CarFront className="h-5 w-5 text-cyan-300" />
              <span>My EV Garage</span>
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            {garageVehicles.length} saved vehicle(s)
          </span>
        </div>

        <form
          onSubmit={handleAddGarageVehicle}
          aria-label="Add EV to garage"
          className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4 md:grid-cols-12"
        >
          <div className="md:col-span-5">
            <label
              htmlFor="garage-vehicle-select"
              className="block text-xs font-medium text-slate-300"
            >
              Catalog EV
            </label>
            <select
              id="garage-vehicle-select"
              value={garageVehicleId}
              onChange={(e) => setGarageVehicleId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">Select an EV...</option>
              {selectableVehicles.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="garage-nickname-input"
              className="block text-xs font-medium text-slate-300"
            >
              Nickname (optional)
            </label>
            <input
              id="garage-nickname-input"
              type="text"
              value={garageNickname}
              onChange={(e) => setGarageNickname(e.target.value)}
              placeholder="e.g., Daily Commuter"
              maxLength={120}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="garage-soc-input"
              className="block text-xs font-medium text-slate-300"
            >
              Current SoC (%)
            </label>
            <input
              id="garage-soc-input"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={garageSoc}
              onChange={(e) => setGarageSoc(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-col justify-between gap-2 md:col-span-2">
            <label className="inline-flex items-center gap-2 pt-1 text-xs font-medium text-slate-300">
              <input
                type="checkbox"
                checked={garageIsPrimary}
                onChange={(e) => setGarageIsPrimary(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-400"
              />
              <span>Primary EV</span>
            </label>

            <button
              type="submit"
              disabled={garageSubmitting}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{garageSubmitting ? "Adding..." : "Add EV"}</span>
            </button>
          </div>
        </form>

        {garageVehicles.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700/80 bg-slate-950/40 p-6 text-center text-sm text-slate-400">
            Your garage is empty. Add any EV from the VoltPath catalog above to
            track SoC and jump directly into Energy Estimator or 2D/3D Navigate.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {garageVehicles.map((item) => {
              const isBusy = busyGarageId === item.id;
              const batteryKwh =
                item.vehicle.usable_battery_kwh ??
                item.vehicle.battery_capacity_kwh;

              return (
                <article
                  key={item.id}
                  data-testid={`garage-card-${item.id}`}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-950/70 p-4"
                >
                  <div>
                    <div className="mb-3">
                      <VehiclePhoto
                        make={item.vehicle.make}
                        model={item.vehicle.model}
                        imageUrl={item.vehicle.image_url}
                        imageSourceUrl={item.vehicle.image_source_url}
                        imageAttribution={item.vehicle.image_attribution}
                        imageLicense={item.vehicle.image_license}
                        compact
                      />
                    </div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-50">
                            {formatCatalogVehicleLabel(item.vehicle)}
                          </h3>
                          {item.is_primary && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                              <Star className="h-3 w-3" />
                              Primary EV
                            </span>
                          )}
                        </div>
                        {item.nickname && (
                          <p className="mt-0.5 text-xs font-medium text-cyan-300">
                            “{item.nickname}”
                          </p>
                        )}
                      </div>

                      <span className="rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300">
                        {VEHICLE_CATEGORY_LABELS[item.vehicle.category] ??
                          item.vehicle.category}
                      </span>
                    </div>

                    <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-slate-800/80 bg-slate-900/50 p-2.5 text-xs">
                      <div>
                        <dt className="text-slate-400">Battery</dt>
                        <dd className="font-semibold text-slate-100">
                          {batteryKwh !== null ? `${batteryKwh} kWh` : "Unknown"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Claimed Range</dt>
                        <dd className="font-semibold text-slate-100">
                          {item.vehicle.claimed_range_km !== null
                            ? `${item.vehicle.claimed_range_km} km`
                            : "Unknown"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Connectors</dt>
                        <dd className="truncate font-semibold text-slate-100">
                          {item.vehicle.supported_connectors?.length
                            ? item.vehicle.supported_connectors.join(", ")
                            : "Unknown"}
                        </dd>
                      </div>
                    </dl>

                    {/* SoC Indicator & Inline Updater */}
                    <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-900/40 p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <BatteryCharging className="h-3.5 w-3.5 text-emerald-300" />
                          Current Battery SoC
                        </span>
                        <span className="font-semibold text-emerald-300">
                          {item.current_soc_percent !== null
                            ? `${item.current_soc_percent}%`
                            : "Not set"}
                        </span>
                      </div>

                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-emerald-400 transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(0, item.current_soc_percent ?? 0)
                            )}%`,
                          }}
                        />
                      </div>

                      <div className="mt-2.5 flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          aria-label={`Battery SoC percent for ${formatCatalogVehicleLabel(item.vehicle)}`}
                          value={socDrafts[item.id] ?? ""}
                          onChange={(e) =>
                            setSocDrafts((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateGarageSoc(item.id)}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:opacity-50"
                        >
                          Update SoC
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/estimate?vehicleId=${item.vehicle_id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200"
                      >
                        <Calculator className="h-3.5 w-3.5" />
                        <span>Estimate Energy</span>
                      </Link>
                      <Link
                        href={`/navigate?vehicleId=${item.vehicle_id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200"
                      >
                        <Compass className="h-3.5 w-3.5" />
                        <span>Navigate</span>
                      </Link>
                    </div>

                    <div className="flex items-center gap-2">
                      {!item.is_primary && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetPrimaryGarage(item.id)}
                          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          Set Primary
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteGarageVehicle(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Saved Routes */}
      <section
        aria-labelledby="saved-routes-heading"
        className="space-y-6 rounded-3xl border border-slate-800/80 bg-slate-900/50 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Section 2 · Saved Corridors
            </p>
            <h2
              id="saved-routes-heading"
              className="mt-1 flex items-center gap-2 text-xl font-bold text-slate-50"
            >
              <RouteIcon className="h-5 w-5 text-cyan-300" />
              <span>Saved Routes</span>
            </h2>
          </div>
          <Link
            href="/navigate"
            className="text-xs font-semibold text-cyan-300 hover:text-cyan-200"
          >
            Plan new route in /navigate →
          </Link>
        </div>

        {savedRoutes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700/80 bg-slate-950/40 p-6 text-center text-sm text-slate-400">
            No saved routes yet. Plan a corridor in{" "}
            <Link href="/navigate" className="text-cyan-300 underline">
              2D/3D Navigate
            </Link>{" "}
            to bookmark it here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {savedRoutes.map((route) => {
              const isBusy = busyRouteId === route.id;
              const navigateHref = route.vehicle_id
                ? `/navigate?vehicleId=${route.vehicle_id}`
                : "/navigate";

              return (
                <article
                  key={route.id}
                  data-testid={`saved-route-card-${route.id}`}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-950/70 p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-semibold text-slate-50">
                          {route.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-300">
                          {route.origin_label} → {route.destination_label}
                        </p>
                      </div>
                      <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200">
                        {STRATEGY_LABELS[route.strategy] ?? route.strategy}
                      </span>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-xs sm:grid-cols-4">
                      <div>
                        <dt className="text-slate-400">Distance</dt>
                        <dd className="font-semibold text-slate-100">
                          {route.distance_km.toFixed(1)} km
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Duration</dt>
                        <dd className="font-semibold text-slate-100">
                          {route.duration_min.toFixed(0)} min
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Predicted</dt>
                        <dd className="font-semibold text-cyan-300">
                          {route.predicted_kwh.toFixed(2)} kWh
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Method</dt>
                        <dd className="font-semibold text-slate-100">
                          {route.calculation_method}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      {route.vehicle_label && (
                        <span>EV: {route.vehicle_label}</span>
                      )}
                      {route.starting_soc_percent !== null &&
                        route.estimated_end_soc_percent !== null && (
                          <span>
                            SoC: {route.starting_soc_percent.toFixed(0)}% →{" "}
                            {route.estimated_end_soc_percent.toFixed(0)}%
                          </span>
                        )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePrefillJourneyFromRoute(route)}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                      >
                        Log as Journey
                      </button>
                      <Link
                        href={navigateHref}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200"
                      >
                        <Compass className="h-3.5 w-3.5" />
                        <span>Open in Navigate</span>
                      </Link>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDeleteSavedRoute(route.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Journey Logger & History */}
      <section
        aria-labelledby="journey-logger-heading"
        className="space-y-6 rounded-3xl border border-slate-800/80 bg-slate-900/50 p-6"
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Section 3 · Trip Logging
          </p>
          <h2
            id="journey-logger-heading"
            className="mt-1 text-xl font-bold text-slate-50"
          >
            Journey Logger &amp; History
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Record trips with model-predicted kWh (or auto-estimate via Phase 3
            Physics/ML predictors) and optional real-world actual kWh.
          </p>
        </div>

        <form
          ref={journeyFormRef}
          onSubmit={handleCreateJourney}
          aria-label="Log an EV journey"
          className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4 sm:p-5"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="journey-title-input"
                className="block text-xs font-medium text-slate-300"
              >
                Trip Title
              </label>
              <input
                id="journey-title-input"
                type="text"
                required
                value={journeyTitle}
                onChange={(e) => setJourneyTitle(e.target.value)}
                placeholder="e.g., Bengaluru to Mysuru Express"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="journey-origin-input"
                className="block text-xs font-medium text-slate-300"
              >
                Origin
              </label>
              <input
                id="journey-origin-input"
                type="text"
                required
                value={journeyOrigin}
                onChange={(e) => setJourneyOrigin(e.target.value)}
                placeholder="e.g., Bengaluru"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="journey-destination-input"
                className="block text-xs font-medium text-slate-300"
              >
                Destination
              </label>
              <input
                id="journey-destination-input"
                type="text"
                required
                value={journeyDestination}
                onChange={(e) => setJourneyDestination(e.target.value)}
                placeholder="e.g., Mysuru"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="journey-vehicle-select"
                className="block text-xs font-medium text-slate-300"
              >
                EV Used (optional)
              </label>
              <select
                id="journey-vehicle-select"
                value={journeyVehicleId}
                onChange={(e) => setJourneyVehicleId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">Unspecified EV</option>
                {selectableVehicles.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="journey-route-select"
                className="block text-xs font-medium text-slate-300"
              >
                Saved Route (optional)
              </label>
              <select
                id="journey-route-select"
                value={journeySavedRouteId}
                onChange={(e) => setJourneySavedRouteId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">None</option>
                {savedRoutes.map((route) => (
                  <option key={route.id} value={String(route.id)}>
                    {route.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="journey-distance-input"
                className="block text-xs font-medium text-slate-300"
              >
                Distance (km)
              </label>
              <input
                id="journey-distance-input"
                type="number"
                required
                min={0.1}
                step="0.1"
                value={journeyDistance}
                onChange={(e) => setJourneyDistance(e.target.value)}
                placeholder="145"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="journey-duration-input"
                className="block text-xs font-medium text-slate-300"
              >
                Duration (min, optional)
              </label>
              <input
                id="journey-duration-input"
                type="number"
                min={1}
                step="1"
                value={journeyDuration}
                onChange={(e) => setJourneyDuration(e.target.value)}
                placeholder="160"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="journey-method-select"
                className="block text-xs font-medium text-slate-300"
              >
                Calculation Method
              </label>
              <select
                id="journey-method-select"
                value={journeyMethod}
                onChange={(e) =>
                  setJourneyMethod(e.target.value as CalculationMethod)
                }
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="physics">Physics Model (physics)</option>
                <option value="ml_empirical">
                  Empirical ML (ml_empirical)
                </option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="journey-predicted-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  Predicted Energy (kWh)
                </label>
                <button
                  type="button"
                  disabled={estimatingKwh}
                  onClick={() => void handleAutoEstimateKwh()}
                  className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 disabled:opacity-50"
                >
                  {estimatingKwh ? "Estimating..." : "Auto-Estimate kWh"}
                </button>
              </div>
              <input
                id="journey-predicted-input"
                type="number"
                required
                min={0}
                step="0.01"
                value={journeyPredictedKwh}
                onChange={(e) => setJourneyPredictedKwh(e.target.value)}
                placeholder="21.40"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="journey-actual-input"
                className="block text-xs font-medium text-slate-300"
              >
                Actual Energy (kWh, optional)
              </label>
              <input
                id="journey-actual-input"
                type="number"
                min={0}
                step="0.01"
                value={journeyActualKwh}
                onChange={(e) => setJourneyActualKwh(e.target.value)}
                placeholder="Leave blank if unlogged"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="journey-start-soc-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  Start SoC %
                </label>
                <input
                  id="journey-start-soc-input"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={journeyStartSoc}
                  onChange={(e) => setJourneyStartSoc(e.target.value)}
                  placeholder="90"
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="journey-end-soc-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  End SoC %
                </label>
                <input
                  id="journey-end-soc-input"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={journeyEndSoc}
                  onChange={(e) => setJourneyEndSoc(e.target.value)}
                  placeholder="32"
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {estimateNotice && (
            <p className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
              {estimateNotice}
            </p>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1">
              <label
                htmlFor="journey-notes-input"
                className="block text-xs font-medium text-slate-300"
              >
                Notes (optional)
              </label>
              <input
                id="journey-notes-input"
                type="text"
                value={journeyNotes}
                onChange={(e) => setJourneyNotes(e.target.value)}
                placeholder="Traffic, AC usage, regen conditions..."
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={journeySubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{journeySubmitting ? "Logging..." : "Log Journey"}</span>
            </button>
          </div>
        </form>

        {journeys.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700/80 bg-slate-950/40 p-6 text-center text-sm text-slate-400">
            No journeys logged yet. Record a completed trip above to track predicted
            vs. actual efficiency.
          </div>
        ) : (
          <div className="space-y-3">
            {journeys.map((journey) => {
              const isBusy = busyJourneyId === journey.id;
              const isEditing = editingJourneyId === journey.id;

              return (
                <article
                  key={journey.id}
                  data-testid={`journey-card-${journey.id}`}
                  className="rounded-2xl border border-slate-800/80 bg-slate-950/70 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-50">
                          {journey.title}
                        </h3>
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200">
                          {journey.calculation_method}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-300">
                        {journey.origin_label} → {journey.destination_label} ·{" "}
                        {formatShortDate(journey.traveled_at)}
                        {journey.vehicle_label
                          ? ` · ${journey.vehicle_label}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isEditing && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingJourneyId(journey.id);
                            setEditingActualDraft(
                              journey.actual_kwh !== null
                                ? String(journey.actual_kwh)
                                : ""
                            );
                          }}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-400/60 hover:text-emerald-200 disabled:opacity-50"
                        >
                          Update Actual kWh
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteJourney(journey.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-slate-400">Distance</dt>
                      <dd className="font-semibold text-slate-100">
                        {journey.distance_km.toFixed(1)} km
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Predicted</dt>
                      <dd className="font-semibold text-cyan-300">
                        {journey.predicted_kwh.toFixed(2)} kWh (
                        {journey.wh_per_km_predicted.toFixed(1)} Wh/km)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Actual</dt>
                      <dd
                        className={`font-semibold ${
                          journey.actual_kwh !== null
                            ? "text-emerald-300"
                            : "text-slate-400"
                        }`}
                      >
                        {journey.actual_kwh !== null
                          ? `${journey.actual_kwh.toFixed(2)} kWh (${(
                              journey.wh_per_km_actual ?? 0
                            ).toFixed(1)} Wh/km)`
                          : "Not logged yet"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Battery SoC</dt>
                      <dd className="font-semibold text-slate-100">
                        {journey.start_soc_percent !== null ||
                        journey.end_soc_percent !== null
                          ? `${
                              journey.start_soc_percent !== null
                                ? `${journey.start_soc_percent}%`
                                : "—"
                            } → ${
                              journey.end_soc_percent !== null
                                ? `${journey.end_soc_percent}%`
                                : "—"
                            }`
                          : "Not recorded"}
                      </dd>
                    </div>
                  </dl>

                  {isEditing && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <label
                        htmlFor={`actual-kwh-edit-${journey.id}`}
                        className="text-xs font-medium text-emerald-200"
                      >
                        Actual kWh:
                      </label>
                      <input
                        id={`actual-kwh-edit-${journey.id}`}
                        type="number"
                        min={0}
                        step="0.01"
                        value={editingActualDraft}
                        onChange={(e) => setEditingActualDraft(e.target.value)}
                        placeholder="e.g., 20.8"
                        className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 focus:border-emerald-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveJourneyActual(journey.id)}
                        className="rounded-lg bg-emerald-400 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingJourneyId(null);
                          setEditingActualDraft("");
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300 hover:text-slate-100"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {journey.notes && (
                    <p className="mt-2 text-xs text-slate-400">
                      Notes: {journey.notes}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 4: Personal Energy Analytics */}
      <EnergyAnalyticsPanel analytics={summary?.analytics ?? EMPTY_ANALYTICS} />
    </div>
  );
}
