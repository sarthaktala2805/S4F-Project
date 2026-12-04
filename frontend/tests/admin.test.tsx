import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminConsoleView from "@/components/admin/AdminConsoleView";
import ReportIssueModal from "@/components/common/ReportIssueModal";
import NavigateView from "@/components/navigate/NavigateView";
import VehicleDetailView from "@/components/vehicles/VehicleDetailView";
import { AUTH_TOKEN_STORAGE_KEY, AuthProvider } from "@/context/AuthContext";
import * as adminApi from "@/lib/adminApi";
import * as authApi from "@/lib/authApi";
import * as dashboardApi from "@/lib/dashboardApi";
import * as navigationApi from "@/lib/navigationApi";
import { ApiError } from "@/lib/vehiclesApi";
import * as vehiclesApi from "@/lib/vehiclesApi";
import type {
  AdminMLModelListResponse,
  AdminOverviewResponse,
  ReportResponse,
} from "@/types/admin";
import type { UserProfile } from "@/types/auth";
import type { SavedRouteItem } from "@/types/dashboard";
import type {
  ChargingStation,
  RoutePlanResponse,
  StationListResponse,
} from "@/types/navigation";
import type {
  VehicleDetail,
  VehicleListResponse,
  VehicleSummary,
} from "@/types/vehicle";

vi.mock("@/components/navigate/IndiaMapCanvas", () => ({
  default: () => <div data-testid="mock-india-map-canvas" />,
}));

vi.mock("@/lib/authApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authApi")>(
    "@/lib/authApi"
  );
  return {
    ...actual,
    fetchCurrentUser: vi.fn(),
  };
});

vi.mock("@/lib/adminApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/adminApi")>(
    "@/lib/adminApi"
  );
  return {
    ...actual,
    submitCorrectionReport: vi.fn(),
    fetchMyReports: vi.fn(),
    fetchAdminOverview: vi.fn(),
    adminCreateVehicle: vi.fn(),
    adminUpdateVehicle: vi.fn(),
    adminDeleteVehicle: vi.fn(),
    adminCreateStation: vi.fn(),
    adminUpdateStation: vi.fn(),
    adminDeleteStation: vi.fn(),
    adminFetchUsers: vi.fn(),
    adminUpdateUser: vi.fn(),
    adminFetchSdgPartners: vi.fn(),
    adminVerifySdgPartner: vi.fn(),
    adminFetchReports: vi.fn(),
    adminReviewReport: vi.fn(),
    adminFetchMlModels: vi.fn(),
    adminSetMlModelActive: vi.fn(),
    adminEvaluateMlModel: vi.fn(),
  };
});

vi.mock("@/lib/vehiclesApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/vehiclesApi")>(
    "@/lib/vehiclesApi"
  );
  return {
    ...actual,
    fetchVehicles: vi.fn(),
    fetchVehicleDetail: vi.fn(),
  };
});

vi.mock("@/lib/navigationApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/navigationApi")>(
    "@/lib/navigationApi"
  );
  return {
    ...actual,
    fetchChargingStations: vi.fn(),
    planEvRoutes: vi.fn(),
  };
});

vi.mock("@/lib/dashboardApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/dashboardApi")>(
    "@/lib/dashboardApi"
  );
  return {
    ...actual,
    createSavedRoute: vi.fn(),
  };
});

const USER_ACCOUNT: UserProfile = {
  id: 11,
  email: "driver@voltpath.org",
  full_name: "Meera Driver",
  role: "user",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

const PARTNER_ACCOUNT: UserProfile = {
  id: 12,
  email: "partner@voltpath.org",
  full_name: "CleanGrid Partner",
  role: "partner",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

const ADMIN_ACCOUNT: UserProfile = {
  id: 1,
  email: "admin@voltpath.org",
  full_name: "VoltPath Admin",
  role: "admin",
  is_active: true,
  created_at: "2026-12-01T00:00:00Z",
};

const SAMPLE_OVERVIEW: AdminOverviewResponse = {
  users_count: 14,
  active_users_count: 13,
  vehicles_count: 25,
  stations_count: 28,
  live_verified_stations_count: 0,
  sdg_partners_count: 6,
  pending_sdg_partners_count: 2,
  sdg_collaborations_count: 9,
  total_reports_count: 4,
  open_reports_count: 2,
  ml_models_count: 2,
  active_ml_model_version: "ved-ev-v1",
  provenance_status_counts: {
    verified: 160,
    estimated: 35,
    unknown: 48,
    unavailable: 12,
  },
};

const SAMPLE_VEHICLE_SUMMARY: VehicleSummary = {
  id: 1,
  make: "Tata",
  model: "Nexon.ev",
  variant: "Empowered+ LR",
  model_year: 2024,
  market_country: "India",
  category: "car",
  battery_capacity_kwh: 40.5,
  usable_battery_kwh: 38.2,
  claimed_range_km: 465,
  range_test_cycle: "ARAI",
  motor_power_kw: 106.4,
  curb_weight_kg: 1400,
  drag_coefficient: 0.31,
  frontal_area_m2: 2.38,
  max_ac_kw: 7.2,
  max_dc_kw: 50,
  supported_connectors: ["CCS2", "Type 2"],
  model_3d_category: "car",
  model_3d_asset_url: null,
  is_generic_3d_fallback: true,
  provenance_summary: {
    verified_count: 8,
    estimated_count: 2,
    unknown_count: 1,
    unavailable_count: 0,
    total_fields: 11,
  },
};

const SAMPLE_VEHICLES_RESPONSE: VehicleListResponse = {
  items: [SAMPLE_VEHICLE_SUMMARY],
  total: 1,
  limit: 100,
  offset: 0,
  available_facets: {
    categories: ["car"],
    market_countries: ["India"],
    connectors: ["CCS2", "Type 2"],
  },
};

const SAMPLE_STATION: ChargingStation = {
  id: 101,
  name: "Tata Power EZ Charge — Ramanagara NH275",
  operator: "Tata Power EZ Charge",
  city: "Ramanagara",
  state: "Karnataka",
  country: "India",
  latitude: 12.715,
  longitude: 77.281,
  address: "NH 275 Mysore Road",
  access_type: "Public",
  static_provenance_status: "verified",
  source_url: "https://openchargemap.org/site/poi/101",
  source_type: "open_dataset",
  last_verified_at: "2026-12-01T00:00:00Z",
  connectors: [
    {
      id: 1001,
      connector_type: "CCS2",
      power_kw: 60,
      count: 2,
      provenance_status: "verified",
    },
  ],
  availability_status: "unknown",
  is_live_verified: false,
  last_live_check_at: null,
  live_status_disclosure:
    "Unverified / Unknown (Static data only — real-time occupancy is never fabricated).",
  compatible_connectors: ["CCS2"],
};

const SAMPLE_STATIONS_RESPONSE: StationListResponse = {
  items: [SAMPLE_STATION],
  total: 1,
  limit: 100,
  offset: 0,
  live_data_policy_notice:
    "Static station records are strictly separated from live availability.",
  attributions: ["Open Charge Map (CC BY 4.0)"],
};

const SAMPLE_OPEN_REPORT: ReportResponse = {
  id: 10,
  reporter_user_id: 11,
  reporter_email: "driver@voltpath.org",
  target_type: "vehicle",
  target_id: 1,
  field_name: "claimed_range_km",
  suggested_value: "465",
  description: "Official ARAI brochure lists 465 km for Empowered+ LR.",
  source_url: "https://ev.tatamotors.com/nexon-ev",
  status: "open",
  admin_notes: null,
  reviewed_by_user_id: null,
  reviewed_at: null,
  created_at: "2026-12-03T10:00:00Z",
};

const SAMPLE_ML_RESPONSE: AdminMLModelListResponse = {
  models: [
    {
      id: 1,
      version: "ved-ev-v1",
      algorithm: "HistGradientBoostingRegressor",
      training_dataset_name: "Vehicle Energy Dataset (gsoh/VED)",
      training_dataset_license: "Apache-2.0 (code + gsoh/VED data repo)",
      covered_categories: ["car"],
      real_validation_metrics: {
        mae_kwh: 0.421,
        rmse_kwh: 0.618,
        r2_kwh: 0.874,
        sample_count: 1420,
        test_sample_count: 355,
        dataset_origin: "authentic_ved",
      },
      limitations_disclosure:
        "Trained only on US passenger EV/PHEV telemetry (Ann Arbor, MI); Indian 2W/3W/buses/trucks fall back to Physics.",
      is_active: true,
      trained_at: "2026-12-02T00:00:00Z",
    },
    {
      id: 2,
      version: "fixture-v0",
      algorithm: "LinearRegression",
      training_dataset_name: "Synthetic Smoke Fixture",
      training_dataset_license: "Test Only",
      covered_categories: ["car"],
      real_validation_metrics: {
        dataset_origin: "synthetic_test_fixture",
      },
      limitations_disclosure:
        "Synthetic fixture must never be activated for production predictions.",
      is_active: false,
      trained_at: "2026-12-01T00:00:00Z",
    },
  ],
  active_model: null,
  total: 2,
  policy_notice:
    "Metrics come strictly from authentic local gsoh/VED datasets and are never fabricated.",
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("VoltPath Admin Console, Role Guard & ReportIssueModal", () => {
  it("strictly gates /admin for guest, user, and partner roles without calling admin APIs", async () => {
    // 1. Guest view
    render(<AdminConsoleView />);
    expect(screen.getByTestId("admin-guest-gate")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /sign in to voltpath admin/i })
    ).toHaveAttribute("href", "/auth?next=/admin");
    expect(adminApi.fetchAdminOverview).not.toHaveBeenCalled();
    expect(adminApi.adminFetchReports).not.toHaveBeenCalled();
    expect(adminApi.adminFetchMlModels).not.toHaveBeenCalled();
    cleanup();

    // 2. Standard user role -> 403 alert with zero admin API calls
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "user-jwt");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(USER_ACCOUNT);

    render(
      <AuthProvider>
        <AdminConsoleView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-forbidden-gate")).toBeInTheDocument();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      /403 Admin Access Required/i
    );
    expect(adminApi.fetchAdminOverview).not.toHaveBeenCalled();
    expect(adminApi.adminFetchUsers).not.toHaveBeenCalled();
    expect(adminApi.adminFetchReports).not.toHaveBeenCalled();
    expect(adminApi.adminFetchMlModels).not.toHaveBeenCalled();
    cleanup();

    // 3. Partner role -> 403 alert with zero admin API calls
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "partner-jwt");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(PARTNER_ACCOUNT);

    render(
      <AuthProvider>
        <AdminConsoleView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("admin-forbidden-gate")).toBeInTheDocument();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      /403 Admin Access Required/i
    );
    expect(adminApi.fetchAdminOverview).not.toHaveBeenCalled();
    expect(adminApi.adminFetchSdgPartners).not.toHaveBeenCalled();
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("loads admin Overview, preserves nulls/static-vs-live honesty, moderates Reports, and displays authentic ML metrics", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "admin-jwt-token");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(ADMIN_ACCOUNT);
    vi.mocked(adminApi.fetchAdminOverview).mockResolvedValue(SAMPLE_OVERVIEW);
    vi.mocked(vehiclesApi.fetchVehicles).mockResolvedValue(
      SAMPLE_VEHICLES_RESPONSE
    );
    vi.mocked(navigationApi.fetchChargingStations).mockResolvedValue(
      SAMPLE_STATIONS_RESPONSE
    );
    vi.mocked(adminApi.adminCreateVehicle).mockResolvedValue({
      ...SAMPLE_VEHICLE_SUMMARY,
      id: 99,
      make: "BYD",
      model: "Atto 3",
      battery_capacity_kwh: null,
      usable_battery_kwh: null,
      claimed_range_km: null,
      drag_coefficient: null,
      frontal_area_m2: null,
      created_at: "2026-12-04T00:00:00Z",
      provenance_records: [],
    });
    vi.mocked(adminApi.adminCreateStation).mockResolvedValue({
      ...SAMPLE_STATION,
      id: 202,
      name: "Zeon Hub — Hubballi",
      is_live_verified: false,
      availability_status: "unknown",
    });
    vi.mocked(adminApi.adminFetchReports).mockResolvedValue([
      SAMPLE_OPEN_REPORT,
    ]);
    vi.mocked(adminApi.adminReviewReport).mockResolvedValue({
      ...SAMPLE_OPEN_REPORT,
      status: "resolved",
      admin_notes: "Verified against Tata.ev official spec sheet",
      reviewed_by_user_id: 1,
      reviewed_at: "2026-12-04T03:00:00Z",
    });
    vi.mocked(adminApi.adminFetchMlModels).mockResolvedValue(SAMPLE_ML_RESPONSE);
    vi.mocked(adminApi.adminSetMlModelActive).mockRejectedValue(
      new ApiError(
        422,
        "Refusing to activate synthetic_test_fixture ML model in production registry."
      )
    );

    render(
      <AuthProvider>
        <AdminConsoleView />
      </AuthProvider>
    );

    // Overview tab counts & static-vs-live honesty
    await waitFor(() => {
      expect(screen.getByTestId("overview-card-users")).toHaveTextContent("14");
    });
    expect(screen.getByTestId("overview-card-vehicles")).toHaveTextContent("25");
    expect(screen.getByTestId("overview-card-stations")).toHaveTextContent(
      /Live-verified feed:\s*0\s*\/\s*28/i
    );
    expect(screen.getByTestId("overview-card-reports")).toHaveTextContent(
      /2 open/i
    );
    expect(screen.getByTestId("overview-card-ml")).toHaveTextContent(
      /ved-ev-v1/i
    );

    // EV Catalog tab: blank optional specs remain null (never coerced to 0)
    fireEvent.click(screen.getByRole("tab", { name: "EV Catalog" }));
    await waitFor(() => {
      expect(vehiclesApi.fetchVehicles).toHaveBeenCalledTimes(1);
    });
    fireEvent.change(screen.getByLabelText(/Make \*/i), {
      target: { value: "BYD" },
    });
    fireEvent.change(screen.getByLabelText(/Model \*/i), {
      target: { value: "Atto 3" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Catalog EV/i }));

    await waitFor(() => {
      expect(adminApi.adminCreateVehicle).toHaveBeenCalledWith(
        "admin-jwt-token",
        expect.objectContaining({
          make: "BYD",
          model: "Atto 3",
          battery_capacity_kwh: null,
          usable_battery_kwh: null,
          claimed_range_km: null,
          drag_coefficient: null,
          frontal_area_m2: null,
          max_ac_kw: null,
          max_dc_kw: null,
        })
      );
    });

    // Charging Stations tab: defaults to is_live_verified=false and availability_status="unknown"
    fireEvent.click(screen.getByRole("tab", { name: "Charging Stations" }));
    await waitFor(() => {
      expect(navigationApi.fetchChargingStations).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/Static Only • Live unknown/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Station Name \*/i), {
      target: { value: "Zeon Hub — Hubballi" },
    });
    fireEvent.change(screen.getByLabelText(/Latitude \*/i), {
      target: { value: "15.3647" },
    });
    fireEvent.change(screen.getByLabelText(/Longitude \*/i), {
      target: { value: "75.1240" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Create Charging Station/i })
    );

    await waitFor(() => {
      expect(adminApi.adminCreateStation).toHaveBeenCalledWith(
        "admin-jwt-token",
        expect.objectContaining({
          name: "Zeon Hub — Hubballi",
          is_live_verified: false,
          availability_status: "unknown",
        })
      );
    });

    // Reports tab: moderate & resolve open report
    fireEvent.click(screen.getByRole("tab", { name: "Reports" }));
    await waitFor(() => {
      expect(screen.getByTestId("admin-report-card-10")).toBeInTheDocument();
    });

    const reportCard = screen.getByTestId("admin-report-card-10");
    fireEvent.change(
      within(reportCard).getByLabelText("Status for report 10"),
      {
        target: { value: "resolved" },
      }
    );
    fireEvent.change(
      within(reportCard).getByLabelText("Admin notes for report 10"),
      {
        target: { value: "Verified against Tata.ev official spec sheet" },
      }
    );
    fireEvent.click(
      within(reportCard).getByRole("button", { name: /Save Review/i })
    );

    await waitFor(() => {
      expect(adminApi.adminReviewReport).toHaveBeenCalledWith(
        "admin-jwt-token",
        10,
        {
          status: "resolved",
          admin_notes: "Verified against Tata.ev official spec sheet",
        }
      );
    });
    expect(
      within(reportCard).getByText("Resolved", { selector: "span" })
    ).toBeInTheDocument();

    // ML Models tab: inspect real metrics & synthetic fixture 422 protection
    fireEvent.click(screen.getByRole("tab", { name: "ML Models" }));
    await waitFor(() => {
      expect(screen.getByTestId("admin-ml-card-1")).toBeInTheDocument();
    });

    const authenticCard = screen.getByTestId("admin-ml-card-1");
    expect(within(authenticCard).getByText("0.421 kWh")).toBeInTheDocument();
    expect(within(authenticCard).getByText("0.618 kWh")).toBeInTheDocument();
    expect(within(authenticCard).getByText("0.874")).toBeInTheDocument();
    expect(
      within(authenticCard).getByText(
        /Indian 2W\/3W\/buses\/trucks fall back to Physics/i
      )
    ).toBeInTheDocument();

    const syntheticCard = screen.getByTestId("admin-ml-card-2");
    expect(
      within(syntheticCard).getAllByText("Unavailable").length
    ).toBeGreaterThanOrEqual(3);
    fireEvent.click(
      within(syntheticCard).getByRole("button", { name: /^Activate$/i })
    );

    await waitFor(() => {
      expect(adminApi.adminSetMlModelActive).toHaveBeenCalledWith(
        "admin-jwt-token",
        2,
        { is_active: true }
      );
      expect(
        screen.getAllByText(
          /Refusing to activate synthetic_test_fixture ML model/i
        ).length
      ).toBeGreaterThanOrEqual(1);
    });

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("submits authenticated correction report via ReportIssueModal and keeps VoltPath branding", async () => {
    const onClose = vi.fn();
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "driver-jwt");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(USER_ACCOUNT);
    vi.mocked(adminApi.submitCorrectionReport).mockResolvedValue({
      ...SAMPLE_OPEN_REPORT,
      id: 42,
      source_url: "https://ev.tatamotors.com/nexon-ev",
    });

    render(
      <AuthProvider>
        <ReportIssueModal
          isOpen
          onClose={onClose}
          targetType="vehicle"
          targetId={1}
          targetLabel="Tata Nexon.ev"
          suggestedFieldNames={["claimed_range_km", "usable_battery_kwh"]}
        />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(
        screen.getByLabelText(/Field \/ Attribute/i)
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Field \/ Attribute/i), {
      target: { value: "claimed_range_km" },
    });
    fireEvent.change(screen.getByLabelText(/Suggested Value/i), {
      target: { value: "465 km" },
    });
    fireEvent.change(screen.getByLabelText(/Issue Description \*/i), {
      target: { value: "Official ARAI brochure confirms 465 km range." },
    });
    fireEvent.change(screen.getByLabelText(/Reference \/ Source URL/i), {
      target: { value: "https://ev.tatamotors.com/nexon-ev" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Submit Correction Report/i })
    );

    await waitFor(() => {
      expect(adminApi.submitCorrectionReport).toHaveBeenCalledWith(
        "driver-jwt",
        {
          target_type: "vehicle",
          target_id: 1,
          field_name: "claimed_range_km",
          suggested_value: "465 km",
          description: "Official ARAI brochure confirms 465 km range.",
          source_url: "https://ev.tatamotors.com/nexon-ev",
        }
      );
      expect(
        screen.getByText(/Correction Report #42 Submitted/i)
      ).toBeInTheDocument();
    });

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("opens ReportIssueModal from VehicleDetailView and saves planned routes to /dashboard in NavigateView", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "driver-jwt");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(USER_ACCOUNT);

    const vehicleDetail: VehicleDetail = {
      ...SAMPLE_VEHICLE_SUMMARY,
      created_at: "2026-12-01T00:00:00Z",
      provenance_records: [],
    };
    vi.mocked(vehiclesApi.fetchVehicleDetail).mockResolvedValue(vehicleDetail);

    render(
      <AuthProvider>
        <VehicleDetailView vehicleId="1" />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Report Spec Correction/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Report Spec Correction/i })
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /Report Data Issue — Tata Nexon\.ev Empowered\+ LR/i
    );
    cleanup();

    // NavigateView authenticated Save Route to Dashboard + Station Report trigger
    vi.mocked(vehiclesApi.fetchVehicles).mockResolvedValue(
      SAMPLE_VEHICLES_RESPONSE
    );
    vi.mocked(navigationApi.fetchChargingStations).mockResolvedValue(
      SAMPLE_STATIONS_RESPONSE
    );
    const routePlanResponse: RoutePlanResponse = {
      vehicle_id: 1,
      vehicle_label: "Tata Nexon.ev",
      vehicle_category: "car",
      provider: "osrm",
      cached: false,
      recommended_strategy: "energy_efficient",
      attribution: "© OpenStreetMap contributors / OSRM",
      api_policy_notice: "OSRM demo router cached in backend.",
      routes: [
        {
          strategy: "energy_efficient",
          is_recommended: true,
          shares_geometry_with: null,
          strategy_note: null,
          provider: "osrm",
          geometry: {
            type: "LineString",
            coordinates: [
              [77.5946, 12.9716],
              [76.6394, 12.2958],
            ],
          },
          distance_km: 145.2,
          duration_min: 154,
          average_speed_kmh: 56.5,
          elevation_available: false,
          elevation_gain_m: null,
          elevation_loss_m: null,
          elevation_profile: null,
          elevation_disclosure: "Elevation unavailable from OSRM.",
          predicted_kwh: 23.4,
          wh_per_km: 161.1,
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          factor_breakdown: {
            aero_drag_kwh: 8.4,
            rolling_resistance_kwh: 6.2,
            grade_climb_kwh: 0,
            regen_recovery_kwh: 0,
            drivetrain_loss_kwh: 2.1,
            hvac_aux_kwh: 1.8,
            ambient_temp_adjustment_kwh: 0.4,
          },
          starting_soc_percent: 80,
          usable_battery_kwh_used: 38.2,
          battery_capacity_source: "verified_usable_kwh",
          battery_consumed_percent: 61.3,
          remaining_soc_percent: 18.7,
          remaining_range_km: 42,
          low_battery_warning: true,
          insufficient_battery: false,
          charging_stop_needed: false,
          charging_stops: [],
          corridor_station_count: 1,
          charging_warnings: [],
          warnings: [],
          assumptions_used: [],
          limitations_notice: "Deterministic physics estimate.",
          attribution: "© OpenStreetMap contributors / OSRM",
        },
      ],
    };
    vi.mocked(navigationApi.planEvRoutes).mockResolvedValue(routePlanResponse);

    const savedRouteMock: SavedRouteItem = {
      id: 77,
      user_id: 11,
      vehicle_id: 1,
      vehicle_label: "Tata Nexon.ev",
      name: "Bengaluru → Mysuru (Energy-Efficient)",
      origin_label: "Bengaluru, Karnataka",
      destination_label: "Mysuru, Karnataka",
      origin_lat: 12.9716,
      origin_lon: 77.5946,
      destination_lat: 12.2958,
      destination_lon: 76.6394,
      route_geojson: routePlanResponse.routes[0].geometry,
      strategy: "energy_efficient",
      provider: "osrm",
      distance_km: 145.2,
      duration_min: 154,
      predicted_kwh: 23.4,
      calculation_method: "physics",
      starting_soc_percent: 80,
      estimated_end_soc_percent: 18.7,
      notes: null,
      created_at: "2026-12-04T04:00:00Z",
    };
    vi.mocked(dashboardApi.createSavedRoute).mockResolvedValue(savedRouteMock);

    render(
      <AuthProvider>
        <NavigateView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByLabelText("Select Electric Vehicle")
      ).not.toBeDisabled();
      expect(
        screen.getByRole("button", { name: /Report Station Issue/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Plan EV Routes/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Save Route to Dashboard/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Save Route to Dashboard/i })
    );

    await waitFor(() => {
      expect(dashboardApi.createSavedRoute).toHaveBeenCalledWith(
        "driver-jwt",
        expect.objectContaining({
          vehicle_id: 1,
          strategy: "energy_efficient",
          distance_km: 145.2,
          duration_min: 154,
          predicted_kwh: 23.4,
          starting_soc_percent: 80,
          estimated_end_soc_percent: 18.7,
          route_geojson: routePlanResponse.routes[0].geometry,
        })
      );
      expect(
        screen.getByRole("link", { name: /View in Dashboard/i })
      ).toHaveAttribute("href", "/dashboard");
    });

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });
});
