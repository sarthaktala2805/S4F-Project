"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  BrainCircuit,
  CarFront,
  CheckCircle2,
  Database,
  ExternalLink,
  Flag,
  Globe2,
  LogIn,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  adminCreateStation,
  adminCreateVehicle,
  adminDeleteSdgCollaboration,
  adminDeleteStation,
  adminDeleteVehicle,
  adminEvaluateMlModel,
  adminFetchMlModels,
  adminFetchReports,
  adminFetchSdgCollaborations,
  adminFetchSdgPartners,
  adminFetchUsers,
  adminReviewReport,
  adminSetMlModelActive,
  adminUpdateSdgCollaborationStatus,
  adminUpdateUser,
  adminVerifySdgPartner,
  fetchAdminOverview,
} from "@/lib/adminApi";
import { fetchChargingStations } from "@/lib/navigationApi";
import { ApiError, fetchVehicles } from "@/lib/vehiclesApi";
import {
  ALL_REPORT_STATUSES,
  ALL_REPORT_TARGET_TYPES,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_TYPE_LABELS,
  type AdminConsoleTab,
  type AdminMLModelListResponse,
  type AdminOverviewResponse,
  type AdminVehicleCreatePayload,
  type ReportResponse,
  type ReportStatus,
  type ReportTargetType,
} from "@/types/admin";
import type { UserProfile, UserRole } from "@/types/auth";
import type {
  ChargingStation,
  StationAvailabilityStatus,
  StationProvenanceStatus,
} from "@/types/navigation";
import {
  SDG_FOCUS_AREA_LABELS,
  SDG_SECTOR_LABELS,
  SDG_VERIFICATION_STATUS_LABELS,
  type SDGCollaborationItem,
  type SDGCollaborationStatus,
  type SDGPartnerItem,
  type SDGVerificationStatus,
} from "@/types/sdg";
import {
  ALL_VEHICLE_CATEGORIES,
  VEHICLE_CATEGORY_LABELS,
  type VehicleCategory,
  type VehicleSummary,
} from "@/types/vehicle";

interface TabDef {
  id: AdminConsoleTab;
  label: string;
}

const ADMIN_CONSOLE_TABS: ReadonlyArray<TabDef> = [
  { id: "overview", label: "Overview" },
  { id: "vehicles", label: "EV Catalog" },
  { id: "stations", label: "Charging Stations" },
  { id: "users", label: "Users & Roles" },
  { id: "sdg", label: "SDG 17 Partners" },
  { id: "reports", label: "Reports" },
  { id: "ml", label: "ML Models" },
];

const USER_ROLE_OPTIONS: ReadonlyArray<{ value: UserRole; label: string }> = [
  { value: "user", label: "User" },
  { value: "partner", label: "Partner" },
  { value: "admin", label: "Admin" },
];

const PROVENANCE_DISPLAY_ORDER = [
  "verified",
  "estimated",
  "unknown",
  "unavailable",
] as const;

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url || !url.trim()) {
    return false;
  }
  const lower = url.trim().toLowerCase();
  return lower.startsWith("https://") || lower.startsWith("http://");
}

function formatDateLabel(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toISOString().slice(0, 10);
}

/**
 * Parse an optional positive number input without EVER coercing blank strings to 0.
 */
function parseOptionalPositiveNumber(
  raw: string,
  fieldLabel: string,
  options: { integer?: boolean; min?: number; max?: number } = {}
): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { value: null, error: `${fieldLabel} must be a valid number.` };
  }
  if (options.integer && !Number.isInteger(num)) {
    return { value: null, error: `${fieldLabel} must be a whole integer.` };
  }
  const minVal = options.min ?? 0;
  if (minVal === 0 && num <= 0) {
    return {
      value: null,
      error: `${fieldLabel} must be greater than 0 (leave blank if unknown).`,
    };
  }
  if (minVal > 0 && num < minVal) {
    return { value: null, error: `${fieldLabel} must be at least ${minVal}.` };
  }
  if (typeof options.max === "number" && num > options.max) {
    return { value: null, error: `${fieldLabel} must be at most ${options.max}.` };
  }
  return { value: num, error: null };
}

function formatMetricNumber(
  value: unknown,
  decimals = 3,
  suffix = ""
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "Unavailable";
  }
  return `${value.toFixed(decimals)}${suffix}`;
}

function getReportBadgeStyle(status: ReportStatus): string {
  switch (status) {
    case "open":
      return "border-amber-500/40 bg-amber-500/15 text-amber-200";
    case "under_review":
      return "border-cyan-500/40 bg-cyan-500/15 text-cyan-200";
    case "resolved":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-200";
    case "rejected":
      return "border-rose-500/40 bg-rose-500/15 text-rose-200";
  }
}

export default function AdminConsoleView() {
  const { user, token, isLoading: authLoading, isAuthenticated } = useAuth();
  const isAdmin =
    !authLoading &&
    isAuthenticated &&
    Boolean(token) &&
    user?.role === "admin";

  const [activeTab, setActiveTab] = useState<AdminConsoleTab>("overview");
  const [actionBanner, setActionBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // EV Catalog state
  const [vehicles, setVehicles] = useState<VehicleSummary[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);
  const [vehiclesLoaded, setVehiclesLoaded] = useState(false);
  const [evFormError, setEvFormError] = useState<string | null>(null);
  const [evSubmitting, setEvSubmitting] = useState(false);
  const [busyVehicleId, setBusyVehicleId] = useState<number | null>(null);

  const [evMake, setEvMake] = useState("");
  const [evModel, setEvModel] = useState("");
  const [evVariant, setEvVariant] = useState("");
  const [evModelYear, setEvModelYear] = useState("");
  const [evMarketCountry, setEvMarketCountry] = useState("India");
  const [evCategory, setEvCategory] = useState<VehicleCategory>("car");
  const [evBatteryKwh, setEvBatteryKwh] = useState("");
  const [evUsableKwh, setEvUsableKwh] = useState("");
  const [evRangeKm, setEvRangeKm] = useState("");
  const [evTestCycle, setEvTestCycle] = useState("");
  const [evMotorKw, setEvMotorKw] = useState("");
  const [evWeightKg, setEvWeightKg] = useState("");
  const [evDragCd, setEvDragCd] = useState("");
  const [evFrontalArea, setEvFrontalArea] = useState("");
  const [evMaxAcKw, setEvMaxAcKw] = useState("");
  const [evMaxDcKw, setEvMaxDcKw] = useState("");
  const [evConnectors, setEvConnectors] = useState("");
  const [evGeneric3d, setEvGeneric3d] = useState(true);

  // Charging Stations state
  const [stations, setStations] = useState<ChargingStation[]>([]);
  const [stationsLoading, setStationsLoading] = useState(false);
  const [stationsError, setStationsError] = useState<string | null>(null);
  const [stationsLoaded, setStationsLoaded] = useState(false);
  const [stationFormError, setStationFormError] = useState<string | null>(null);
  const [stationSubmitting, setStationSubmitting] = useState(false);
  const [busyStationId, setBusyStationId] = useState<number | null>(null);

  const [stName, setStName] = useState("");
  const [stOperator, setStOperator] = useState("");
  const [stCity, setStCity] = useState("");
  const [stState, setStState] = useState("");
  const [stCountry, setStCountry] = useState("India");
  const [stLat, setStLat] = useState("");
  const [stLon, setStLon] = useState("");
  const [stAddress, setStAddress] = useState("");
  const [stAccessType, setStAccessType] = useState("Public");
  const [stStaticStatus, setStStaticStatus] =
    useState<StationProvenanceStatus>("unknown");
  const [stSourceUrl, setStSourceUrl] = useState("");
  const [stConnectorType, setStConnectorType] = useState("");
  const [stConnectorKw, setStConnectorKw] = useState("");
  const [stConnectorCount, setStConnectorCount] = useState("");
  const [stIsLiveVerified, setStIsLiveVerified] = useState(false);
  const [stAvailStatus, setStAvailStatus] =
    useState<StationAvailabilityStatus>("unknown");
  const [stLiveCheckAt, setStLiveCheckAt] = useState("");

  // Users state
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<UserRole | "">("");
  const [busyUserId, setBusyUserId] = useState<number | null>(null);

  // SDG 17 Partners state
  const [sdgPartners, setSdgPartners] = useState<SDGPartnerItem[]>([]);
  const [sdgLoading, setSdgLoading] = useState(false);
  const [sdgError, setSdgError] = useState<string | null>(null);
  const [sdgLoaded, setSdgLoaded] = useState(false);
  const [sdgStatusFilter, setSdgStatusFilter] = useState<
    SDGVerificationStatus | ""
  >("");
  const [busyPartnerId, setBusyPartnerId] = useState<number | null>(null);
  const [sdgCollaborations, setSdgCollaborations] = useState<
    SDGCollaborationItem[]
  >([]);
  const [busyCollabId, setBusyCollabId] = useState<number | null>(null);

  // Reports state
  const [reports, setReports] = useState<ReportResponse[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const [reportStatusFilter, setReportStatusFilter] = useState<
    ReportStatus | ""
  >("");
  const [reportTargetFilter, setReportTargetFilter] = useState<
    ReportTargetType | ""
  >("");
  const [reportStatusDrafts, setReportStatusDrafts] = useState<
    Record<number, ReportStatus>
  >({});
  const [reportNotesDrafts, setReportNotesDrafts] = useState<
    Record<number, string>
  >({});
  const [busyReportId, setBusyReportId] = useState<number | null>(null);

  // ML Models state
  const [mlResponse, setMlResponse] = useState<AdminMLModelListResponse | null>(
    null
  );
  const [mlLoading, setMlLoading] = useState(false);
  const [mlError, setMlError] = useState<string | null>(null);
  const [mlLoaded, setMlLoaded] = useState(false);
  const [busyMlId, setBusyMlId] = useState<number | null>(null);

  const [evalVersion, setEvalVersion] = useState("ved-ev-v2");
  const [evalStaticPath, setEvalStaticPath] = useState(
    "data/ved/VED_Static_Data_ICE&HEV.xlsx"
  );
  const [evalDynamicPaths, setEvalDynamicPaths] = useState(
    "data/ved/VED_171101_week.csv"
  );
  const [evalIncludePhev, setEvalIncludePhev] = useState(false);
  const [evalActivate, setEvalActivate] = useState(false);
  const [evalSubmitting, setEvalSubmitting] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!isAdmin || !token) {
      return;
    }
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await fetchAdminOverview(token);
      setOverview(data);
    } catch (err) {
      setOverviewError(
        extractErrorMessage(err, "Unable to load admin overview counts.")
      );
    } finally {
      setOverviewLoading(false);
    }
  }, [isAdmin, token]);

  const loadVehicles = useCallback(async () => {
    if (!isAdmin) {
      return;
    }
    setVehiclesLoading(true);
    setVehiclesError(null);
    try {
      const data = await fetchVehicles({ limit: 100 });
      setVehicles(data.items);
      setVehiclesLoaded(true);
    } catch (err) {
      setVehiclesError(
        extractErrorMessage(err, "Unable to load EV catalog records.")
      );
    } finally {
      setVehiclesLoading(false);
    }
  }, [isAdmin]);

  const loadStations = useCallback(async () => {
    if (!isAdmin) {
      return;
    }
    setStationsLoading(true);
    setStationsError(null);
    try {
      const data = await fetchChargingStations({ limit: 100 });
      setStations(data.items);
      setStationsLoaded(true);
    } catch (err) {
      setStationsError(
        extractErrorMessage(err, "Unable to load India charging stations.")
      );
    } finally {
      setStationsLoading(false);
    }
  }, [isAdmin]);

  const loadUsers = useCallback(
    async (query = userSearchQuery, role = userRoleFilter) => {
      if (!isAdmin || !token) {
        return;
      }
      setUsersLoading(true);
      setUsersError(null);
      try {
        const data = await adminFetchUsers(token, {
          q: query || undefined,
          role: role || null,
          limit: 100,
        });
        setUsersList(data.items);
        setUsersTotal(data.total);
        setUsersLoaded(true);
      } catch (err) {
        setUsersError(
          extractErrorMessage(err, "Unable to load VoltPath user accounts.")
        );
      } finally {
        setUsersLoading(false);
      }
    },
    [isAdmin, token, userSearchQuery, userRoleFilter]
  );

  const loadSdgPartners = useCallback(
    async (statusFilter = sdgStatusFilter) => {
      if (!isAdmin || !token) {
        return;
      }
      setSdgLoading(true);
      setSdgError(null);
      try {
        const data = await adminFetchSdgPartners(token, {
          verification_status: statusFilter || null,
        });
        setSdgPartners(data);
        try {
          const collabs = await adminFetchSdgCollaborations(token);
          if (Array.isArray(collabs)) {
            setSdgCollaborations(collabs);
          }
        } catch {
          // Non-fatal if collaboration list is empty or unavailable
        }
        setSdgLoaded(true);
      } catch (err) {
        setSdgError(
          extractErrorMessage(err, "Unable to load SDG 17 partner profiles.")
        );
      } finally {
        setSdgLoading(false);
      }
    },
    [isAdmin, token, sdgStatusFilter]
  );

  const loadReports = useCallback(
    async (
      statusFilter = reportStatusFilter,
      targetFilter = reportTargetFilter
    ) => {
      if (!isAdmin || !token) {
        return;
      }
      setReportsLoading(true);
      setReportsError(null);
      try {
        const data = await adminFetchReports(token, {
          status: statusFilter || null,
          target_type: targetFilter || null,
        });
        setReports(data);
        setReportStatusDrafts((prev) => {
          const next = { ...prev };
          for (const rep of data) {
            next[rep.id] = rep.status;
          }
          return next;
        });
        setReportNotesDrafts((prev) => {
          const next = { ...prev };
          for (const rep of data) {
            next[rep.id] = rep.admin_notes ?? "";
          }
          return next;
        });
        setReportsLoaded(true);
      } catch (err) {
        setReportsError(
          extractErrorMessage(err, "Unable to load correction reports.")
        );
      } finally {
        setReportsLoading(false);
      }
    },
    [isAdmin, token, reportStatusFilter, reportTargetFilter]
  );

  const loadMlModels = useCallback(async () => {
    if (!isAdmin || !token) {
      return;
    }
    setMlLoading(true);
    setMlError(null);
    try {
      const data = await adminFetchMlModels(token);
      setMlResponse(data);
      setMlLoaded(true);
    } catch (err) {
      setMlError(
        extractErrorMessage(err, "Unable to load registered ML models.")
      );
    } finally {
      setMlLoading(false);
    }
  }, [isAdmin, token]);

  // Strict admin-only initial overview load
  useEffect(() => {
    if (!isAdmin || !token) {
      return;
    }
    void loadOverview();
  }, [isAdmin, token, loadOverview]);

  // Lazy-load tab datasets strictly after confirming admin role
  useEffect(() => {
    if (!isAdmin || !token) {
      return;
    }
    if (activeTab === "vehicles" && !vehiclesLoaded && !vehiclesLoading) {
      void loadVehicles();
    } else if (activeTab === "stations" && !stationsLoaded && !stationsLoading) {
      void loadStations();
    } else if (activeTab === "users" && !usersLoaded && !usersLoading) {
      void loadUsers();
    } else if (activeTab === "sdg" && !sdgLoaded && !sdgLoading) {
      void loadSdgPartners();
    } else if (activeTab === "reports" && !reportsLoaded && !reportsLoading) {
      void loadReports();
    } else if (activeTab === "ml" && !mlLoaded && !mlLoading) {
      void loadMlModels();
    }
  }, [
    activeTab,
    isAdmin,
    token,
    vehiclesLoaded,
    vehiclesLoading,
    stationsLoaded,
    stationsLoading,
    usersLoaded,
    usersLoading,
    sdgLoaded,
    sdgLoading,
    reportsLoaded,
    reportsLoading,
    mlLoaded,
    mlLoading,
    loadVehicles,
    loadStations,
    loadUsers,
    loadSdgPartners,
    loadReports,
    loadMlModels,
  ]);

  const provenanceTotal = useMemo(() => {
    if (!overview) {
      return 0;
    }
    return Object.values(overview.provenance_status_counts).reduce(
      (sum, count) => sum + count,
      0
    );
  }, [overview]);

  const handleCreateVehicle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin || !token) {
      return;
    }
    setEvFormError(null);
    setActionBanner(null);

    if (!evMake.trim() || !evModel.trim()) {
      setEvFormError("Make and Model are required.");
      return;
    }

    const parsedYear = parseOptionalPositiveNumber(evModelYear, "Model Year", {
      integer: true,
      min: 1990,
      max: 2100,
    });
    const parsedBattery = parseOptionalPositiveNumber(
      evBatteryKwh,
      "Battery Capacity (kWh)"
    );
    const parsedUsable = parseOptionalPositiveNumber(
      evUsableKwh,
      "Usable Battery (kWh)"
    );
    const parsedRange = parseOptionalPositiveNumber(
      evRangeKm,
      "Claimed Range (km)"
    );
    const parsedMotor = parseOptionalPositiveNumber(
      evMotorKw,
      "Motor Power (kW)"
    );
    const parsedWeight = parseOptionalPositiveNumber(
      evWeightKg,
      "Curb Weight (kg)"
    );
    const parsedCd = parseOptionalPositiveNumber(
      evDragCd,
      "Drag Coefficient (Cd)"
    );
    const parsedFrontal = parseOptionalPositiveNumber(
      evFrontalArea,
      "Frontal Area (m²)"
    );
    const parsedMaxAc = parseOptionalPositiveNumber(evMaxAcKw, "Max AC (kW)");
    const parsedMaxDc = parseOptionalPositiveNumber(evMaxDcKw, "Max DC (kW)");

    const firstValidationError = [
      parsedYear,
      parsedBattery,
      parsedUsable,
      parsedRange,
      parsedMotor,
      parsedWeight,
      parsedCd,
      parsedFrontal,
      parsedMaxAc,
      parsedMaxDc,
    ].find((item) => item.error !== null)?.error;

    if (firstValidationError) {
      setEvFormError(firstValidationError);
      return;
    }

    if (
      parsedBattery.value !== null &&
      parsedUsable.value !== null &&
      parsedUsable.value > parsedBattery.value
    ) {
      setEvFormError(
        "Usable Battery (kWh) cannot exceed Battery Capacity (kWh)."
      );
      return;
    }

    const connectorsList = evConnectors
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const payload: AdminVehicleCreatePayload = {
      make: evMake.trim(),
      model: evModel.trim(),
      variant: evVariant.trim() || null,
      model_year: parsedYear.value,
      market_country: evMarketCountry.trim() || null,
      category: evCategory,
      battery_capacity_kwh: parsedBattery.value,
      usable_battery_kwh: parsedUsable.value,
      claimed_range_km: parsedRange.value,
      range_test_cycle: evTestCycle.trim() || null,
      motor_power_kw: parsedMotor.value,
      curb_weight_kg: parsedWeight.value,
      drag_coefficient: parsedCd.value,
      frontal_area_m2: parsedFrontal.value,
      max_ac_kw: parsedMaxAc.value,
      max_dc_kw: parsedMaxDc.value,
      supported_connectors: connectorsList.length > 0 ? connectorsList : null,
      model_3d_category: evCategory,
      is_generic_3d_fallback: evGeneric3d,
    };

    setEvSubmitting(true);
    try {
      const created = await adminCreateVehicle(token, payload);
      setActionBanner({
        type: "success",
        text: `Added ${created.make} ${created.model} to the VoltPath EV catalog (missing specs preserved as null).`,
      });
      setEvMake("");
      setEvModel("");
      setEvVariant("");
      setEvModelYear("");
      setEvBatteryKwh("");
      setEvUsableKwh("");
      setEvRangeKm("");
      setEvTestCycle("");
      setEvMotorKw("");
      setEvWeightKg("");
      setEvDragCd("");
      setEvFrontalArea("");
      setEvMaxAcKw("");
      setEvMaxDcKw("");
      setEvConnectors("");
      await Promise.all([loadVehicles(), loadOverview()]);
    } catch (err) {
      setEvFormError(
        extractErrorMessage(err, "Unable to create EV catalog record.")
      );
    } finally {
      setEvSubmitting(false);
    }
  };

  const handleDeleteVehicle = async (ev: VehicleSummary) => {
    if (!isAdmin || !token) {
      return;
    }
    setBusyVehicleId(ev.id);
    setActionBanner(null);
    try {
      await adminDeleteVehicle(token, ev.id);
      setVehicles((prev) => prev.filter((item) => item.id !== ev.id));
      setActionBanner({
        type: "success",
        text: `Deleted EV "${ev.make} ${ev.model}" (#${ev.id}).`,
      });
      void loadOverview();
    } catch (err) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to delete EV record."),
      });
    } finally {
      setBusyVehicleId(null);
    }
  };

  const handleCreateStation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin || !token) {
      return;
    }
    setStationFormError(null);
    setActionBanner(null);

    if (!stName.trim() || !stCountry.trim()) {
      setStationFormError("Station Name and Country are required.");
      return;
    }

    const latNum = Number(stLat.trim());
    const lonNum = Number(stLon.trim());
    if (!stLat.trim() || !Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      setStationFormError("Latitude must be a valid coordinate between -90 and 90.");
      return;
    }
    if (!stLon.trim() || !Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180) {
      setStationFormError("Longitude must be a valid coordinate between -180 and 180.");
      return;
    }

    if (
      !stIsLiveVerified &&
      stAvailStatus !== "unknown" &&
      stAvailStatus !== "unavailable"
    ) {
      setStationFormError(
        "Static-vs-Live Honesty: availability_status must be 'unknown' or 'unavailable' when is_live_verified is false."
      );
      return;
    }

    if (stIsLiveVerified && !stLiveCheckAt.trim()) {
      setStationFormError(
        "A live check timestamp (ISO-8601) is required when marking a station as live-verified."
      );
      return;
    }

    const parsedConnPower = parseOptionalPositiveNumber(
      stConnectorKw,
      "Connector Power (kW)"
    );
    const parsedConnCount = parseOptionalPositiveNumber(
      stConnectorCount,
      "Connector Count",
      { integer: true, min: 1 }
    );
    if (parsedConnPower.error) {
      setStationFormError(parsedConnPower.error);
      return;
    }
    if (parsedConnCount.error) {
      setStationFormError(parsedConnCount.error);
      return;
    }

    const connectors = stConnectorType.trim()
      ? [
          {
            connector_type: stConnectorType.trim(),
            power_kw: parsedConnPower.value,
            count: parsedConnCount.value,
            provenance_status: stStaticStatus,
          },
        ]
      : [];

    setStationSubmitting(true);
    try {
      const created = await adminCreateStation(token, {
        name: stName.trim(),
        operator: stOperator.trim() || null,
        city: stCity.trim() || null,
        state: stState.trim() || null,
        country: stCountry.trim(),
        latitude: latNum,
        longitude: lonNum,
        address: stAddress.trim() || null,
        access_type: stAccessType.trim() || null,
        static_provenance_status: stStaticStatus,
        source_url: stSourceUrl.trim() || null,
        availability_status: stAvailStatus,
        is_live_verified: stIsLiveVerified,
        last_live_check_at: stIsLiveVerified ? stLiveCheckAt.trim() : null,
        connectors,
      });

      setActionBanner({
        type: "success",
        text: `Added charging station "${created.name}" (${created.is_live_verified ? "Live Verified" : "Static Only / Unverified Live Status"}).`,
      });
      setStName("");
      setStOperator("");
      setStCity("");
      setStState("");
      setStLat("");
      setStLon("");
      setStAddress("");
      setStSourceUrl("");
      setStConnectorType("");
      setStConnectorKw("");
      setStConnectorCount("");
      setStIsLiveVerified(false);
      setStAvailStatus("unknown");
      setStLiveCheckAt("");
      await Promise.all([loadStations(), loadOverview()]);
    } catch (err) {
      setStationFormError(
        extractErrorMessage(err, "Unable to create charging station.")
      );
    } finally {
      setStationSubmitting(false);
    }
  };

  const handleDeleteStation = async (station: ChargingStation) => {
    if (!isAdmin || !token) {
      return;
    }
    setBusyStationId(station.id);
    setActionBanner(null);
    try {
      await adminDeleteStation(token, station.id);
      setStations((prev) => prev.filter((item) => item.id !== station.id));
      setActionBanner({
        type: "success",
        text: `Deleted station "${station.name}" (#${station.id}).`,
      });
      void loadOverview();
    } catch (err) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to delete charging station."),
      });
    } finally {
      setBusyStationId(null);
    }
  };

  const handleUserRoleChange = async (
    targetUser: UserProfile,
    nextRole: UserRole
  ) => {
    if (!isAdmin || !token || targetUser.id === user?.id) {
      return;
    }
    setBusyUserId(targetUser.id);
    setActionBanner(null);
    try {
      const updated = await adminUpdateUser(token, targetUser.id, {
        role: nextRole,
      });
      setUsersList((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setActionBanner({
        type: "success",
        text: `Updated ${updated.email} role to "${updated.role}".`,
      });
    } catch (err) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to update user role."),
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleUserActive = async (targetUser: UserProfile) => {
    if (!isAdmin || !token || targetUser.id === user?.id) {
      return;
    }
    setBusyUserId(targetUser.id);
    setActionBanner(null);
    try {
      const updated = await adminUpdateUser(token, targetUser.id, {
        is_active: !targetUser.is_active,
      });
      setUsersList((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setActionBanner({
        type: "success",
        text: `${updated.email} is now ${updated.is_active ? "active" : "deactivated"}.`,
      });
      void loadOverview();
    } catch (err) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to update user status."),
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleVerifySdgPartner = async (
    partner: SDGPartnerItem,
    nextStatus: SDGVerificationStatus
  ) => {
    if (!isAdmin || !token) {
      return;
    }
    setBusyPartnerId(partner.id);
    setActionBanner(null);
    try {
      const updated = await adminVerifySdgPartner(token, partner.id, {
        verification_status: nextStatus,
      });
      setSdgPartners((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setActionBanner({
        type: "success",
        text: `Set "${updated.organization_name}" verification status to ${SDG_VERIFICATION_STATUS_LABELS[updated.verification_status]}.`,
      });
      void loadOverview();
    } catch (err) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(
          err,
          "Unable to update SDG partner verification status."
        ),
      });
    } finally {
      setBusyPartnerId(null);
    }
  };

  const handleReviewReport = async (report: ReportResponse) => {
    if (!isAdmin || !token) {
      return;
    }
    const nextStatus = reportStatusDrafts[report.id] ?? report.status;
    const nextNotes = (reportNotesDrafts[report.id] ?? "").trim() || null;

    setBusyReportId(report.id);
    setActionBanner(null);
    try {
      const updated = await adminReviewReport(token, report.id, {
        status: nextStatus,
        admin_notes: nextNotes,
      });
      setReports((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setReportStatusDrafts((prev) => ({
        ...prev,
        [updated.id]: updated.status,
      }));
      setReportNotesDrafts((prev) => ({
        ...prev,
        [updated.id]: updated.admin_notes ?? "",
      }));
      setActionBanner({
        type: "success",
        text: `Report #${updated.id} updated to "${REPORT_STATUS_LABELS[updated.status]}".`,
      });
      void loadOverview();
    } catch (err) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to update correction report."),
      });
    } finally {
      setBusyReportId(null);
    }
  };

  const handleToggleMlActive = async (
    modelId: number,
    nextActive: boolean,
    version: string
  ) => {
    if (!isAdmin || !token) {
      return;
    }
    setBusyMlId(modelId);
    setActionBanner(null);
    setMlError(null);
    try {
      await adminSetMlModelActive(token, modelId, { is_active: nextActive });
      await Promise.all([loadMlModels(), loadOverview()]);
      setActionBanner({
        type: "success",
        text: `ML model "${version}" is now ${nextActive ? "active" : "inactive"}.`,
      });
    } catch (err) {
      const msg = extractErrorMessage(
        err,
        "Unable to change ML model active status."
      );
      setMlError(msg);
      setActionBanner({ type: "error", text: msg });
    } finally {
      setBusyMlId(null);
    }
  };

  const handleEvaluateMlModel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin || !token) {
      return;
    }
    setEvalError(null);
    setActionBanner(null);

    const dynamicList = evalDynamicPaths
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    if (!evalVersion.trim() || !evalStaticPath.trim() || dynamicList.length === 0) {
      setEvalError(
        "Model version, static VED file path, and at least one dynamic CSV path are required."
      );
      return;
    }

    setEvalSubmitting(true);
    try {
      const created = await adminEvaluateMlModel(token, {
        version: evalVersion.trim(),
        static_path: evalStaticPath.trim(),
        dynamic_paths: dynamicList,
        include_phev: evalIncludePhev,
        activate: evalActivate,
      });
      setActionBanner({
        type: "success",
        text: `Trained & evaluated authentic VED model "${created.version}".`,
      });
      await Promise.all([loadMlModels(), loadOverview()]);
    } catch (err) {
      setEvalError(
        extractErrorMessage(
          err,
          "Real VED evaluation failed. Ensure authentic local VED files exist."
        )
      );
    } finally {
      setEvalSubmitting(false);
    }
  };

  // Gate 1: Loading auth session
  if (authLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div
          role="status"
          aria-busy="true"
          className="space-y-6 rounded-3xl border border-slate-800 bg-slate-900/50 p-8"
        >
          <div className="h-6 w-52 animate-pulse rounded bg-slate-800" />
          <div className="h-10 w-80 animate-pulse rounded bg-slate-800" />
          <div className="grid gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-28 animate-pulse rounded-2xl bg-slate-800/70"
              />
            ))}
          </div>
          <span className="sr-only">Loading VoltPath Admin Console...</span>
        </div>
      </div>
    );
  }

  // Gate 2: Guest / Unauthenticated
  if (!isAuthenticated || !user || !token) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <section
          data-testid="admin-guest-gate"
          className="rounded-3xl border border-cyan-500/30 bg-gradient-to-br from-slate-900/90 via-[#081028] to-[#050816] p-8 text-center shadow-xl"
        >
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
            VoltPath Admin Console
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-slate-300">
            Sign in with an administrator VoltPath account to manage EV catalog
            provenance, India charging stations, SDG 17 partner verifications,
            community correction reports, and authentic ML model evaluations.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/auth?next=/admin"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign In to VoltPath Admin</span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
            >
              <span>Return Home</span>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // Gate 3: Authenticated non-admin (`user` or `partner`)
  if (user.role !== "admin") {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <div
          role="alert"
          data-testid="admin-forbidden-gate"
          className="rounded-3xl border border-rose-500/40 bg-rose-950/20 p-8 text-center shadow-xl"
        >
          <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/15 text-rose-300">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-extrabold text-rose-100">
            403 Admin Access Required
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-rose-200/90">
            Signed in as <span className="font-semibold">{user.email}</span>{" "}
            with role <span className="font-semibold">{user.role}</span>.
            Standard <span className="font-semibold">user</span> and{" "}
            <span className="font-semibold">partner</span> accounts cannot access
            VoltPath administrative controls.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300"
            >
              <span>Go to User Dashboard</span>
            </Link>
            <Link
              href="/sdg-hub"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
            >
              <span>Visit SDG 17 Hub</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated Administrator Console
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="rounded-3xl border border-cyan-500/25 bg-gradient-to-br from-slate-900/95 via-[#081028] to-[#050816] p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>VoltPath Admin Governance</span>
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-0.5 text-xs text-slate-300">
                {user.email}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              VoltPath Admin Console
            </h1>
            <p className="max-w-3xl text-sm text-slate-300">
              Govern EV catalog provenance, India static-vs-live charging
              stations, user roles, SDG 17 partner verifications, community
              correction reports, and real-data ML models.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              void loadOverview();
              if (activeTab === "vehicles") void loadVehicles();
              if (activeTab === "stations") void loadStations();
              if (activeTab === "users") void loadUsers();
              if (activeTab === "sdg") void loadSdgPartners();
              if (activeTab === "reports") void loadReports();
              if (activeTab === "ml") void loadMlModels();
            }}
            className="inline-flex items-center gap-2 self-start rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/20"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh Active View</span>
          </button>
        </div>

        {/* Tab Bar */}
        <div
          role="tablist"
          aria-label="VoltPath Admin Console Sections"
          className="mt-6 flex flex-wrap gap-2 border-t border-slate-800/80 pt-5"
        >
          {ADMIN_CONSOLE_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                  selected
                    ? "bg-cyan-400 text-slate-950 shadow-sm"
                    : "border border-slate-700 bg-slate-950/70 text-slate-300 hover:border-cyan-400/50 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {actionBanner && (
        <div
          role={actionBanner.type === "error" ? "alert" : "status"}
          className={`flex items-start gap-2.5 rounded-2xl border p-4 text-sm ${
            actionBanner.type === "error"
              ? "border-rose-500/40 bg-rose-950/30 text-rose-100"
              : "border-emerald-500/40 bg-emerald-950/25 text-emerald-100"
          }`}
        >
          {actionBanner.type === "error" ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          )}
          <span>{actionBanner.text}</span>
        </div>
      )}

      {/* Tab 1: Overview */}
      {activeTab === "overview" && (
        <section
          role="tabpanel"
          aria-label="Overview"
          className="space-y-6"
        >
          {overviewError && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-950/20 p-4 text-sm text-rose-200"
            >
              {overviewError}
            </div>
          )}

          {overviewLoading && !overview ? (
            <div
              role="status"
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-28 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50"
                />
              ))}
              <span className="sr-only">Loading overview metrics...</span>
            </div>
          ) : overview ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div
                  data-testid="overview-card-users"
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Platform Users</span>
                    <Users className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-white">
                    {overview.users_count}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {overview.active_users_count} active accounts
                  </p>
                </div>

                <div
                  data-testid="overview-card-vehicles"
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Global EV Catalog</span>
                    <CarFront
                      className="h-4 w-4 text-cyan-300"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-white">
                    {overview.vehicles_count}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    All 8 EV categories tracked
                  </p>
                </div>

                <div
                  data-testid="overview-card-stations"
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>India Charging Stations</span>
                    <BatteryCharging
                      className="h-4 w-4 text-cyan-300"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-white">
                    {overview.stations_count}
                  </p>
                  <p className="mt-1 text-xs text-amber-200">
                    Live-verified feed:{" "}
                    <span className="font-semibold">
                      {overview.live_verified_stations_count}
                    </span>{" "}
                    / {overview.stations_count} (static occupancy never faked)
                  </p>
                </div>

                <div
                  data-testid="overview-card-reports"
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Correction Reports</span>
                    <Flag className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-white">
                    {overview.open_reports_count} open
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {overview.total_reports_count} total reports submitted
                  </p>
                </div>

                <div
                  data-testid="overview-card-sdg"
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:col-span-2"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>SDG 17 Collaboration Hub</span>
                    <Globe2
                      className="h-4 w-4 text-emerald-300"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-white">
                    {overview.sdg_partners_count} partners
                  </p>
                  <p className="mt-1 text-xs text-slate-300">
                    {overview.pending_sdg_partners_count} pending verification •{" "}
                    {overview.sdg_collaborations_count} open/active
                    collaborations
                  </p>
                </div>

                <div
                  data-testid="overview-card-ml"
                  className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:col-span-2"
                >
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Empirical ML Model Registry</span>
                    <BrainCircuit
                      className="h-4 w-4 text-cyan-300"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-white">
                    {overview.ml_models_count} registered
                  </p>
                  <p className="mt-1 text-xs text-slate-300">
                    Active Version:{" "}
                    <span className="font-semibold text-cyan-200">
                      {overview.active_ml_model_version ?? "None active"}
                    </span>
                  </p>
                </div>
              </div>

              {/* Spec Provenance Distribution */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database
                      className="h-4 w-4 text-cyan-300"
                      aria-hidden="true"
                    />
                    <h2 className="text-base font-bold text-white">
                      EV Specification Provenance Status Breakdown
                    </h2>
                  </div>
                  <span className="text-xs text-slate-400">
                    {provenanceTotal} total tracked field records
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Every EV attribute in VoltPath tracks its provenance status.
                  Unpublished specifications remain explicitly null and marked{" "}
                  <span className="text-slate-200">unknown</span> or{" "}
                  <span className="text-slate-200">unavailable</span>.
                </p>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {PROVENANCE_DISPLAY_ORDER.map((statusName) => {
                    const count =
                      overview.provenance_status_counts[statusName] ?? 0;
                    const pct =
                      provenanceTotal > 0
                        ? Math.round((count / provenanceTotal) * 100)
                        : 0;
                    return (
                      <div
                        key={statusName}
                        className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold capitalize text-slate-200">
                            {statusName}
                          </span>
                          <span className="font-mono text-slate-400">
                            {pct}%
                          </span>
                        </div>
                        <p className="mt-1 text-xl font-bold text-white">
                          {count}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : null}
        </section>
      )}

      {/* Tab 2: EV Catalog */}
      {activeTab === "vehicles" && (
        <section
          role="tabpanel"
          aria-label="EV Catalog"
          className="grid gap-6 lg:grid-cols-[1fr_1.3fr]"
        >
          <form
            onSubmit={handleCreateVehicle}
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
          >
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Plus className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>Add EV to Global Catalog</span>
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Leave unknown technical specifications blank — VoltPath submits{" "}
                <code className="text-cyan-300">null</code> and never coerces
                empty fields to <code className="text-cyan-300">0</code>.
              </p>
            </div>

            {evFormError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
              >
                {evFormError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Make *</span>
                <input
                  type="text"
                  required
                  value={evMake}
                  onChange={(e) => setEvMake(e.target.value)}
                  placeholder="e.g., Tata"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Model *</span>
                <input
                  type="text"
                  required
                  value={evModel}
                  onChange={(e) => setEvModel(e.target.value)}
                  placeholder="e.g., Curvv.ev"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Variant</span>
                <input
                  type="text"
                  value={evVariant}
                  onChange={(e) => setEvVariant(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Category *</span>
                <select
                  value={evCategory}
                  onChange={(e) =>
                    setEvCategory(e.target.value as VehicleCategory)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  {ALL_VEHICLE_CATEGORIES.map((cat) => (
                    <option key={cat.slug} value={cat.slug}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Model Year</span>
                <input
                  type="number"
                  value={evModelYear}
                  onChange={(e) => setEvModelYear(e.target.value)}
                  placeholder="Leave blank if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Market Country
                </span>
                <input
                  type="text"
                  value={evMarketCountry}
                  onChange={(e) => setEvMarketCountry(e.target.value)}
                  placeholder="e.g., India"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Battery Capacity (kWh)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evBatteryKwh}
                  onChange={(e) => setEvBatteryKwh(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Usable Battery (kWh)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evUsableKwh}
                  onChange={(e) => setEvUsableKwh(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Claimed Range (km)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evRangeKm}
                  onChange={(e) => setEvRangeKm(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Test Cycle</span>
                <input
                  type="text"
                  value={evTestCycle}
                  onChange={(e) => setEvTestCycle(e.target.value)}
                  placeholder="e.g., ARAI / WLTP"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Motor Power (kW)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evMotorKw}
                  onChange={(e) => setEvMotorKw(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Curb Weight (kg)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evWeightKg}
                  onChange={(e) => setEvWeightKg(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Drag Coefficient (Cd)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evDragCd}
                  onChange={(e) => setEvDragCd(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Frontal Area (m²)
                </span>
                <input
                  type="number"
                  step="any"
                  value={evFrontalArea}
                  onChange={(e) => setEvFrontalArea(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Max AC (kW)</span>
                <input
                  type="number"
                  step="any"
                  value={evMaxAcKw}
                  onChange={(e) => setEvMaxAcKw(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Max DC (kW)</span>
                <input
                  type="number"
                  step="any"
                  value={evMaxDcKw}
                  onChange={(e) => setEvMaxDcKw(e.target.value)}
                  placeholder="null if unknown"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-300">
                Supported Connectors (comma-separated, optional)
              </span>
              <input
                type="text"
                value={evConnectors}
                onChange={(e) => setEvConnectors(e.target.value)}
                placeholder="e.g., CCS2, Type 2"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={evGeneric3d}
                onChange={(e) => setEvGeneric3d(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-cyan-400"
              />
              <span>Use generic category 3D fallback model</span>
            </label>

            <button
              type="submit"
              disabled={evSubmitting}
              className="w-full rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50"
            >
              {evSubmitting ? "Creating EV..." : "Create Catalog EV"}
            </button>
          </form>

          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Catalog Vehicles ({vehicles.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadVehicles()}
                className="text-xs font-semibold text-cyan-300 hover:text-cyan-200"
              >
                Reload
              </button>
            </div>

            {vehiclesError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
              >
                {vehiclesError}
              </div>
            )}

            {vehiclesLoading ? (
              <p className="text-xs text-slate-400">Loading EV catalog...</p>
            ) : vehicles.length === 0 ? (
              <p className="text-xs text-slate-400">
                No vehicles found in catalog.
              </p>
            ) : (
              <div className="max-h-[600px] space-y-2.5 overflow-y-auto pr-1">
                {vehicles.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white">
                          {ev.make} {ev.model}
                          {ev.variant ? ` ${ev.variant}` : ""}
                        </span>
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                          {VEHICLE_CATEGORY_LABELS[ev.category] ?? ev.category}
                        </span>
                      </div>
                      <p className="text-slate-400">
                        {ev.market_country ?? "Market Unknown"} •{" "}
                        {ev.model_year ?? "Year Unknown"} • Battery:{" "}
                        {ev.battery_capacity_kwh !== null
                          ? `${ev.battery_capacity_kwh} kWh`
                          : "Unknown"}{" "}
                        • Range:{" "}
                        {ev.claimed_range_km !== null
                          ? `${ev.claimed_range_km} km`
                          : "Unknown"}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/vehicles/${ev.id}`}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-semibold text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200"
                      >
                        Inspect
                      </Link>
                      <button
                        type="button"
                        disabled={busyVehicleId === ev.id}
                        onClick={() => void handleDeleteVehicle(ev)}
                        aria-label={`Delete ${ev.make} ${ev.model}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tab 3: Charging Stations */}
      {activeTab === "stations" && (
        <section
          role="tabpanel"
          aria-label="Charging Stations"
          className="grid gap-6 lg:grid-cols-[1fr_1.3fr]"
        >
          <form
            onSubmit={handleCreateStation}
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
          >
            <div className="space-y-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Plus className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>Add India Charging Station</span>
              </h2>
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-100">
                <span className="font-bold">Static-vs-Live Honesty:</span> New
                stations default to{" "}
                <code className="text-amber-200">is_live_verified = false</code>{" "}
                and{" "}
                <code className="text-amber-200">
                  availability_status = &quot;unknown&quot;
                </code>
                . Simulated live availability is prohibited.
              </div>
            </div>

            {stationFormError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
              >
                {stationFormError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 space-y-1">
                <span className="font-medium text-slate-300">
                  Station Name *
                </span>
                <input
                  type="text"
                  required
                  value={stName}
                  onChange={(e) => setStName(e.target.value)}
                  placeholder="e.g., Tata Power EZ Charge — Hubballi"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Operator</span>
                <input
                  type="text"
                  value={stOperator}
                  onChange={(e) => setStOperator(e.target.value)}
                  placeholder="e.g., Tata Power EZ Charge"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Access Type</span>
                <input
                  type="text"
                  value={stAccessType}
                  onChange={(e) => setStAccessType(e.target.value)}
                  placeholder="Public"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">City</span>
                <input
                  type="text"
                  value={stCity}
                  onChange={(e) => setStCity(e.target.value)}
                  placeholder="e.g., Bengaluru"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">State</span>
                <input
                  type="text"
                  value={stState}
                  onChange={(e) => setStState(e.target.value)}
                  placeholder="e.g., Karnataka"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Latitude *</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={stLat}
                  onChange={(e) => setStLat(e.target.value)}
                  placeholder="12.9716"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Longitude *</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={stLon}
                  onChange={(e) => setStLon(e.target.value)}
                  placeholder="77.5946"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Country *</span>
                <input
                  type="text"
                  required
                  value={stCountry}
                  onChange={(e) => setStCountry(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Static Provenance
                </span>
                <select
                  value={stStaticStatus}
                  onChange={(e) =>
                    setStStaticStatus(e.target.value as StationProvenanceStatus)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                >
                  <option value="unknown">Unknown</option>
                  <option value="verified">Verified</option>
                  <option value="estimated">Estimated</option>
                  <option value="unavailable">Unavailable</option>
                </select>
              </label>
              <label className="col-span-2 space-y-1">
                <span className="font-medium text-slate-300">Address</span>
                <input
                  type="text"
                  value={stAddress}
                  onChange={(e) => setStAddress(e.target.value)}
                  placeholder="Highway / street address"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
              <label className="col-span-2 space-y-1">
                <span className="font-medium text-slate-300">
                  Static Source URL
                </span>
                <input
                  type="url"
                  value={stSourceUrl}
                  onChange={(e) => setStSourceUrl(e.target.value)}
                  placeholder="https://openchargemap.org/..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Connector</span>
                <input
                  type="text"
                  value={stConnectorType}
                  onChange={(e) => setStConnectorType(e.target.value)}
                  placeholder="CCS2"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Power (kW)</span>
                <input
                  type="number"
                  step="any"
                  value={stConnectorKw}
                  onChange={(e) => setStConnectorKw(e.target.value)}
                  placeholder="60"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-300">Bays</span>
                <input
                  type="number"
                  value={stConnectorCount}
                  onChange={(e) => setStConnectorCount(e.target.value)}
                  placeholder="2"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                />
              </label>
            </div>

            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/75 p-3 text-xs">
              <label className="flex items-center gap-2 font-medium text-slate-200">
                <input
                  type="checkbox"
                  checked={stIsLiveVerified}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setStIsLiveVerified(checked);
                    if (!checked && stAvailStatus !== "unavailable") {
                      setStAvailStatus("unknown");
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-400"
                />
                <span>Verified Live Telemetry Feed Connected (is_live_verified)</span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-300">
                    Availability Status
                  </span>
                  <select
                    aria-label="Station Availability Status"
                    value={stAvailStatus}
                    onChange={(e) =>
                      setStAvailStatus(
                        e.target.value as StationAvailabilityStatus
                      )
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="unknown">unknown</option>
                    <option value="unavailable">unavailable</option>
                    {stIsLiveVerified && (
                      <>
                        <option value="available">available</option>
                        <option value="occupied">occupied</option>
                        <option value="offline">offline</option>
                      </>
                    )}
                  </select>
                </label>

                {stIsLiveVerified && (
                  <label className="space-y-1">
                    <span className="font-medium text-slate-300">
                      Last Live Check (ISO)
                    </span>
                    <input
                      type="text"
                      value={stLiveCheckAt}
                      onChange={(e) => setStLiveCheckAt(e.target.value)}
                      placeholder="2026-12-04T00:00:00Z"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                    />
                  </label>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={stationSubmitting}
              className="w-full rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50"
            >
              {stationSubmitting
                ? "Creating Station..."
                : "Create Charging Station"}
            </button>
          </form>

          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Charging Stations ({stations.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadStations()}
                className="text-xs font-semibold text-cyan-300 hover:text-cyan-200"
              >
                Reload
              </button>
            </div>

            {stationsError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
              >
                {stationsError}
              </div>
            )}

            {stationsLoading ? (
              <p className="text-xs text-slate-400">
                Loading India charging stations...
              </p>
            ) : stations.length === 0 ? (
              <p className="text-xs text-slate-400">
                No charging stations found.
              </p>
            ) : (
              <div className="max-h-[600px] space-y-2.5 overflow-y-auto pr-1">
                {stations.map((station) => (
                  <div
                    key={station.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white">
                          {station.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            station.is_live_verified
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/15 text-amber-200"
                          }`}
                        >
                          {station.is_live_verified
                            ? `Live Verified: ${station.availability_status}`
                            : `Static Only • Live ${station.availability_status}`}
                        </span>
                      </div>
                      <p className="text-slate-400">
                        {station.operator ?? "Operator Unknown"} •{" "}
                        {[station.city, station.state, station.country]
                          .filter(Boolean)
                          .join(", ")}{" "}
                        • Static Provenance: {station.static_provenance_status}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busyStationId === station.id}
                      onClick={() => void handleDeleteStation(station)}
                      aria-label={`Delete ${station.name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tab 4: Users & Roles */}
      {activeTab === "users" && (
        <section
          role="tabpanel"
          aria-label="Users & Roles"
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">
                Users &amp; Role Governance ({usersTotal})
              </h2>
              <p className="text-xs text-slate-400">
                Manage <code className="text-cyan-300">user</code>,{" "}
                <code className="text-cyan-300">partner</code>, and{" "}
                <code className="text-cyan-300">admin</code> roles. Your own
                active admin session is protected against self-lockout.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadUsers();
              }}
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <input
                type="search"
                aria-label="Search users by email or name"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                placeholder="Search email or name..."
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
              <select
                aria-label="Filter users by role"
                value={userRoleFilter}
                onChange={(e) => {
                  const next = e.target.value as UserRole | "";
                  setUserRoleFilter(next);
                  void loadUsers(userSearchQuery, next);
                }}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="">All Roles</option>
                {USER_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 font-semibold text-cyan-200 hover:bg-cyan-500/20"
              >
                Search
              </button>
            </form>
          </div>

          {usersError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
            >
              {usersError}
            </div>
          )}

          {usersLoading ? (
            <p className="text-xs text-slate-400">Loading user accounts...</p>
          ) : usersList.length === 0 ? (
            <p className="text-xs text-slate-400">No matching users found.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-slate-950/80 uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-slate-950/40">
                  {usersList.map((row) => {
                    const isSelf = row.id === user.id;
                    return (
                      <tr key={row.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">
                            {row.full_name}
                          </div>
                          <div className="text-slate-400">{row.email}</div>
                          {isSelf && (
                            <span className="mt-1 inline-block rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                              Current Admin (Self-lockout protected)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Role for ${row.email}`}
                            disabled={isSelf || busyUserId === row.id}
                            value={row.role}
                            onChange={(e) =>
                              void handleUserRoleChange(
                                row,
                                e.target.value as UserRole
                              )
                            }
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {USER_ROLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              row.is_active
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/15 text-rose-200"
                            }`}
                          >
                            {row.is_active ? "Active" : "Deactivated"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-400">
                          {formatDateLabel(row.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            disabled={isSelf || busyUserId === row.id}
                            onClick={() => void handleToggleUserActive(row)}
                            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-semibold text-slate-200 hover:border-cyan-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {row.is_active ? "Deactivate" : "Reactivate"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 5: SDG 17 Partners */}
      {activeTab === "sdg" && (
        <section
          role="tabpanel"
          aria-label="SDG 17 Partners"
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">
                SDG 17 Partner Verification Queue ({sdgPartners.length})
              </h2>
              <p className="text-xs text-slate-400">
                Approve (<code className="text-emerald-300">verified</code>) or
                reject (<code className="text-rose-300">rejected</code>)
                submitted partner organizations.
              </p>
            </div>

            <select
              aria-label="Filter SDG partners by verification status"
              value={sdgStatusFilter}
              onChange={(e) => {
                const next = e.target.value as SDGVerificationStatus | "";
                setSdgStatusFilter(next);
                void loadSdgPartners(next);
              }}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
            >
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {sdgError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
            >
              {sdgError}
            </div>
          )}

          {sdgLoading ? (
            <p className="text-xs text-slate-400">
              Loading SDG 17 partners...
            </p>
          ) : sdgPartners.length === 0 ? (
            <p className="text-xs text-slate-400">
              No SDG 17 partners match the selected filter.
            </p>
          ) : (
            <div className="space-y-3">
              {sdgPartners.map((partner) => (
                <div
                  key={partner.id}
                  data-testid={`admin-sdg-partner-${partner.id}`}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/75 p-4 text-xs sm:flex-row sm:items-start"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {partner.organization_name}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          partner.verification_status === "verified"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : partner.verification_status === "rejected"
                              ? "bg-rose-500/15 text-rose-200"
                              : "bg-amber-500/15 text-amber-200"
                        }`}
                      >
                        {
                          SDG_VERIFICATION_STATUS_LABELS[
                            partner.verification_status
                          ]
                        }
                      </span>
                      {partner.is_seed_sample && (
                        <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
                          Sample Directory Entry
                        </span>
                      )}
                    </div>
                    <p className="text-slate-400">
                      {SDG_SECTOR_LABELS[partner.sector] ?? partner.sector} •{" "}
                      {SDG_FOCUS_AREA_LABELS[partner.sdg_focus_area] ??
                        partner.sdg_focus_area}{" "}
                      • {[partner.city, partner.country].filter(Boolean).join(", ")}
                    </p>
                    <p className="max-w-3xl text-slate-300">
                      {partner.description}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        busyPartnerId === partner.id ||
                        partner.verification_status === "verified"
                      }
                      onClick={() =>
                        void handleVerifySdgPartner(partner, "verified")
                      }
                      className="rounded-lg bg-emerald-500/20 px-3 py-1.5 font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-40"
                    >
                      Approve (Verify)
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyPartnerId === partner.id ||
                        partner.verification_status === "rejected"
                      }
                      onClick={() =>
                        void handleVerifySdgPartner(partner, "rejected")
                      }
                      className="rounded-lg bg-rose-500/15 px-3 py-1.5 font-semibold text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/25 disabled:opacity-40"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-8 border-t border-slate-800 pt-6">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">
              SDG 17 Collaboration Initiatives ({sdgCollaborations.length})
            </h3>
            {sdgCollaborations.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                No SDG 17 collaboration initiatives loaded.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {sdgCollaborations.map((collab) => (
                  <div
                    key={collab.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs lg:flex-row lg:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">
                          {collab.title}
                        </span>
                        <span className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-200">
                          {collab.status}
                        </span>
                        {collab.is_seed_sample && (
                          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-200">
                            Curated Sample
                          </span>
                        )}
                      </div>
                      <p className="text-slate-400">
                        {SDG_SECTOR_LABELS[collab.sector] ?? collab.sector} •{" "}
                        {SDG_FOCUS_AREA_LABELS[collab.sdg_focus_area] ??
                          collab.sdg_focus_area}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {(["open", "in_progress", "closed"] as SDGCollaborationStatus[]).map(
                        (nextStatus) => (
                          <button
                            key={nextStatus}
                            type="button"
                            disabled={
                              busyCollabId === collab.id ||
                              collab.status === nextStatus
                            }
                            onClick={() => {
                              if (!token) return;
                              setBusyCollabId(collab.id);
                              void adminUpdateSdgCollaborationStatus(
                                token,
                                collab.id,
                                nextStatus
                              )
                                .then((updated) => {
                                  setSdgCollaborations((prev) =>
                                    prev.map((c) =>
                                      c.id === updated.id ? updated : c
                                    )
                                  );
                                })
                                .finally(() => setBusyCollabId(null));
                            }}
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-medium capitalize text-slate-200 hover:border-cyan-400 disabled:opacity-40"
                          >
                            {nextStatus.replace("_", " ")}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        disabled={busyCollabId === collab.id}
                        onClick={() => {
                          if (!token) return;
                          setBusyCollabId(collab.id);
                          void adminDeleteSdgCollaboration(token, collab.id)
                            .then(() => {
                              setSdgCollaborations((prev) =>
                                prev.filter((c) => c.id !== collab.id)
                              );
                            })
                            .finally(() => setBusyCollabId(null));
                        }}
                        className="rounded-lg bg-rose-500/15 px-2.5 py-1 font-medium text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/25 disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tab 6: Reports */}
      {activeTab === "reports" && (
        <section
          role="tabpanel"
          aria-label="Reports"
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">
                Community Correction Reports ({reports.length})
              </h2>
              <p className="text-xs text-slate-400">
                Review EV specification, charging station, and route data
                corrections submitted by VoltPath users.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter reports by status"
                value={reportStatusFilter}
                onChange={(e) => {
                  const next = e.target.value as ReportStatus | "";
                  setReportStatusFilter(next);
                  void loadReports(next, reportTargetFilter);
                }}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="">All Statuses</option>
                {ALL_REPORT_STATUSES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter reports by target type"
                value={reportTargetFilter}
                onChange={(e) => {
                  const next = e.target.value as ReportTargetType | "";
                  setReportTargetFilter(next);
                  void loadReports(reportStatusFilter, next);
                }}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              >
                <option value="">All Targets</option>
                {ALL_REPORT_TARGET_TYPES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {reportsError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
            >
              {reportsError}
            </div>
          )}

          {reportsLoading ? (
            <p className="text-xs text-slate-400">
              Loading correction reports...
            </p>
          ) : reports.length === 0 ? (
            <p className="text-xs text-slate-400">
              No correction reports match the active filters.
            </p>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const draftStatus =
                  reportStatusDrafts[report.id] ?? report.status;
                const draftNotes =
                  reportNotesDrafts[report.id] ?? report.admin_notes ?? "";

                return (
                  <div
                    key={report.id}
                    data-testid={`admin-report-card-${report.id}`}
                    className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">
                            Report #{report.id} •{" "}
                            {REPORT_TARGET_TYPE_LABELS[report.target_type]}
                            {report.target_id !== null
                              ? ` #${report.target_id}`
                              : ""}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${getReportBadgeStyle(report.status)}`}
                          >
                            {REPORT_STATUS_LABELS[report.status]}
                          </span>
                        </div>
                        <p className="text-slate-400">
                          Reporter:{" "}
                          {report.reporter_email ?? "Unknown user"} • Submitted{" "}
                          {formatDateLabel(report.created_at)}
                          {report.field_name
                            ? ` • Field: ${report.field_name}`
                            : ""}
                          {report.suggested_value
                            ? ` • Suggested: ${report.suggested_value}`
                            : ""}
                        </p>
                      </div>

                      {isSafeHttpUrl(report.source_url) && (
                        <a
                          href={report.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"
                        >
                          <span>Reference Source</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    <p className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-slate-200">
                      {report.description}
                    </p>

                    <div className="grid gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
                      <label className="space-y-1">
                        <span className="font-medium text-slate-300">
                          Moderation Status
                        </span>
                        <select
                          aria-label={`Status for report ${report.id}`}
                          value={draftStatus}
                          onChange={(e) =>
                            setReportStatusDrafts((prev) => ({
                              ...prev,
                              [report.id]: e.target.value as ReportStatus,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-slate-100"
                        >
                          {ALL_REPORT_STATUSES.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="font-medium text-slate-300">
                          Admin Notes
                        </span>
                        <input
                          type="text"
                          aria-label={`Admin notes for report ${report.id}`}
                          value={draftNotes}
                          onChange={(e) =>
                            setReportNotesDrafts((prev) => ({
                              ...prev,
                              [report.id]: e.target.value,
                            }))
                          }
                          placeholder="Verification note or rejection rationale..."
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
                        />
                      </label>

                      <button
                        type="button"
                        disabled={busyReportId === report.id}
                        onClick={() => void handleReviewReport(report)}
                        className="rounded-lg bg-cyan-400 px-4 py-2 font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                      >
                        {busyReportId === report.id
                          ? "Saving..."
                          : "Save Review"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 7: ML Models */}
      {activeTab === "ml" && (
        <section
          role="tabpanel"
          aria-label="ML Models"
          className="space-y-6"
        >
          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-5 text-xs text-cyan-100">
            <div className="flex items-start gap-2.5">
              <Activity
                className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-bold text-white">
                  Real-World ML Integrity &amp; Non-Fabrication Policy
                </p>
                <p>
                  {mlResponse?.policy_notice ??
                    "Validation metrics come strictly from authentic local gsoh/VED datasets and are never fabricated. Unsupported vehicle categories route through the Physics-Based Energy Calculator."}
                </p>
              </div>
            </div>
          </div>

          {mlError && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200"
            >
              {mlError}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
            {/* Registered ML Models */}
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white">
                  Registered ML Models ({mlResponse?.total ?? 0})
                </h2>
                <button
                  type="button"
                  onClick={() => void loadMlModels()}
                  className="text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                >
                  Reload
                </button>
              </div>

              {mlLoading ? (
                <p className="text-xs text-slate-400">
                  Loading empirical ML registry...
                </p>
              ) : !mlResponse || mlResponse.models.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No ML models are registered yet. Run an authentic local VED
                  evaluation to register a model.
                </p>
              ) : (
                <div className="space-y-4">
                  {mlResponse.models.map((model) => {
                    const metrics = model.real_validation_metrics ?? {};
                    const isSyntheticFixture =
                      String(metrics.dataset_origin ?? "")
                        .toLowerCase()
                        .includes("synthetic") ||
                      String(metrics.dataset_origin ?? "")
                        .toLowerCase()
                        .includes("fixture");

                    return (
                      <article
                        key={model.id}
                        data-testid={`admin-ml-card-${model.id}`}
                        className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-white">
                                {model.version}
                              </span>
                              <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] font-medium text-slate-200">
                                {model.algorithm}
                              </span>
                              {model.is_active && (
                                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                                  Active Production Model
                                </span>
                              )}
                              {isSyntheticFixture && (
                                <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[10px] font-bold text-rose-200">
                                  synthetic_test_fixture (Blocked)
                                </span>
                              )}
                            </div>
                            <p className="text-slate-400">
                              Dataset: {model.training_dataset_name} • License:{" "}
                              {model.training_dataset_license} • Trained:{" "}
                              {formatDateLabel(model.trained_at)}
                            </p>
                            <p className="text-slate-400">
                              Covered Categories:{" "}
                              {model.covered_categories.join(", ") || "None"}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={busyMlId === model.id}
                            onClick={() =>
                              void handleToggleMlActive(
                                model.id,
                                !model.is_active,
                                model.version
                              )
                            }
                            className={`rounded-lg px-3 py-1.5 font-semibold transition-colors disabled:opacity-50 ${
                              model.is_active
                                ? "border border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400/50"
                                : "border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                            }`}
                          >
                            {model.is_active ? "Deactivate" : "Activate"}
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 sm:grid-cols-4">
                          <div>
                            <p className="text-[10px] text-slate-400">
                              MAE (kWh)
                            </p>
                            <p className="font-bold text-cyan-200">
                              {formatMetricNumber(metrics.mae_kwh, 3, " kWh")}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">
                              RMSE (kWh)
                            </p>
                            <p className="font-bold text-cyan-200">
                              {formatMetricNumber(metrics.rmse_kwh, 3, " kWh")}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">
                              R² (kWh)
                            </p>
                            <p className="font-bold text-emerald-200">
                              {formatMetricNumber(metrics.r2_kwh, 3)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">
                              Held-Out Samples
                            </p>
                            <p className="font-bold text-white">
                              {typeof metrics.test_sample_count === "number"
                                ? `${metrics.test_sample_count} test / ${metrics.sample_count ?? "?"} total`
                                : typeof metrics.sample_count === "number"
                                  ? String(metrics.sample_count)
                                  : "Unavailable"}
                            </p>
                          </div>
                        </div>

                        <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5 text-[11px] leading-relaxed text-amber-100">
                          <span className="font-semibold">
                            Limitations Disclosure:{" "}
                          </span>
                          {model.limitations_disclosure}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Real-Data VED Evaluation Trigger */}
            <form
              onSubmit={handleEvaluateMlModel}
              className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div>
                <h2 className="text-base font-bold text-white">
                  Evaluate Authentic Local VED Model
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Metrics are calculated strictly from authentic local{" "}
                  <code className="text-cyan-300">gsoh/VED</code> datasets and
                  are never fabricated when files are absent.
                </p>
              </div>

              {evalError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
                >
                  {evalError}
                </div>
              )}

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-300">
                  Model Version *
                </span>
                <input
                  type="text"
                  required
                  value={evalVersion}
                  onChange={(e) => setEvalVersion(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-300">
                  Static VED File Path *
                </span>
                <input
                  type="text"
                  required
                  value={evalStaticPath}
                  onChange={(e) => setEvalStaticPath(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-300">
                  Dynamic Weekly CSV Paths (comma or newline separated) *
                </span>
                <textarea
                  rows={3}
                  required
                  value={evalDynamicPaths}
                  onChange={(e) => setEvalDynamicPaths(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                />
              </label>

              <div className="space-y-2 text-xs text-slate-300">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={evalIncludePhev}
                    onChange={(e) => setEvalIncludePhev(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-cyan-400"
                  />
                  <span>Include PHEV rows alongside BEVs</span>
                </label>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={evalActivate}
                    onChange={(e) => setEvalActivate(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-cyan-400"
                  />
                  <span>Activate model upon passing real evaluation</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={evalSubmitting}
                className="w-full rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50"
              >
                {evalSubmitting
                  ? "Evaluating Authentic VED Data..."
                  : "Run Real VED Evaluation"}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}
