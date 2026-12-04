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
import UserDashboardView from "@/components/dashboard/UserDashboardView";
import { AUTH_TOKEN_STORAGE_KEY, AuthProvider } from "@/context/AuthContext";
import * as authApi from "@/lib/authApi";
import * as dashboardApi from "@/lib/dashboardApi";
import * as predictApi from "@/lib/predictApi";
import * as vehiclesApi from "@/lib/vehiclesApi";
import type { UserProfile } from "@/types/auth";
import type {
  DashboardSummaryResponse,
  JourneyItem,
  SavedRouteItem,
  UserVehicleItem,
} from "@/types/dashboard";
import type { PhysicsPredictResponse } from "@/types/predict";
import type { VehicleListResponse, VehicleSummary } from "@/types/vehicle";

vi.mock("@/lib/authApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authApi")>(
    "@/lib/authApi"
  );
  return {
    ...actual,
    fetchCurrentUser: vi.fn(),
  };
});

vi.mock("@/lib/dashboardApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/dashboardApi")>(
    "@/lib/dashboardApi"
  );
  return {
    ...actual,
    fetchDashboardSummary: vi.fn(),
    fetchGarageVehicles: vi.fn(),
    addGarageVehicle: vi.fn(),
    updateGarageVehicle: vi.fn(),
    deleteGarageVehicle: vi.fn(),
    fetchSavedRoutes: vi.fn(),
    createSavedRoute: vi.fn(),
    deleteSavedRoute: vi.fn(),
    fetchJourneys: vi.fn(),
    createJourney: vi.fn(),
    updateJourney: vi.fn(),
    deleteJourney: vi.fn(),
  };
});

vi.mock("@/lib/vehiclesApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/vehiclesApi")>(
    "@/lib/vehiclesApi"
  );
  return {
    ...actual,
    fetchVehicles: vi.fn(),
  };
});

vi.mock("@/lib/predictApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/predictApi")>(
    "@/lib/predictApi"
  );
  return {
    ...actual,
    predictPhysicsEnergy: vi.fn(),
    predictMlEnergy: vi.fn(),
  };
});

const SAMPLE_USER: UserProfile = {
  id: 7,
  email: "driver@voltpath.org",
  full_name: "Asha Driver",
  role: "user",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

const CATALOG_VEHICLES: VehicleSummary[] = [
  {
    id: 1,
    make: "Tata",
    model: "Nexon EV",
    variant: "MR",
    model_year: 2024,
    market_country: "India",
    category: "car",
    battery_capacity_kwh: 30.0,
    usable_battery_kwh: 28.5,
    claimed_range_km: 325,
    range_test_cycle: "ARAI",
    motor_power_kw: 95,
    curb_weight_kg: 1380,
    drag_coefficient: 0.31,
    frontal_area_m2: 2.38,
    max_ac_kw: 7.2,
    max_dc_kw: 30,
    supported_connectors: ["CCS2", "Type 2"],
    model_3d_category: "car",
    model_3d_asset_url: null,
    is_generic_3d_fallback: true,
    provenance_summary: {
      verified_count: 8,
      estimated_count: 1,
      unknown_count: 2,
      unavailable_count: 0,
      total_fields: 11,
    },
  },
  {
    id: 2,
    make: "MG",
    model: "ZS EV",
    variant: "Exclusive",
    model_year: 2024,
    market_country: "India",
    category: "car",
    battery_capacity_kwh: 50.3,
    usable_battery_kwh: 48.0,
    claimed_range_km: 461,
    range_test_cycle: "ARAI",
    motor_power_kw: 130,
    curb_weight_kg: 1610,
    drag_coefficient: 0.29,
    frontal_area_m2: 2.42,
    max_ac_kw: 7.4,
    max_dc_kw: 50,
    supported_connectors: ["CCS2", "Type 2"],
    model_3d_category: "car",
    model_3d_asset_url: null,
    is_generic_3d_fallback: true,
    provenance_summary: {
      verified_count: 9,
      estimated_count: 0,
      unknown_count: 2,
      unavailable_count: 0,
      total_fields: 11,
    },
  },
];

const VEHICLE_LIST_RESPONSE: VehicleListResponse = {
  items: CATALOG_VEHICLES,
  total: CATALOG_VEHICLES.length,
  limit: 100,
  offset: 0,
  available_facets: {
    categories: ["car"],
    market_countries: ["India"],
    connectors: ["CCS2", "Type 2"],
  },
};

const INITIAL_GARAGE_ITEM: UserVehicleItem = {
  id: 101,
  user_id: 7,
  vehicle_id: 1,
  nickname: "City Hopper",
  current_soc_percent: 78,
  is_primary: true,
  created_at: "2026-12-04T01:00:00Z",
  vehicle: {
    id: 1,
    make: "Tata",
    model: "Nexon EV",
    variant: "MR",
    model_year: 2024,
    category: "car",
    battery_capacity_kwh: 30.0,
    usable_battery_kwh: 28.5,
    claimed_range_km: 325,
    supported_connectors: ["CCS2", "Type 2"],
    model_3d_category: "car",
  },
};

const ADDED_GARAGE_ITEM: UserVehicleItem = {
  id: 102,
  user_id: 7,
  vehicle_id: 2,
  nickname: "Highway Cruiser",
  current_soc_percent: 92,
  is_primary: false,
  created_at: "2026-12-04T02:00:00Z",
  vehicle: {
    id: 2,
    make: "MG",
    model: "ZS EV",
    variant: "Exclusive",
    model_year: 2024,
    category: "car",
    battery_capacity_kwh: 50.3,
    usable_battery_kwh: 48.0,
    claimed_range_km: 461,
    supported_connectors: ["CCS2", "Type 2"],
    model_3d_category: "car",
  },
};

const SAVED_ROUTE_FIXTURE: SavedRouteItem = {
  id: 201,
  user_id: 7,
  vehicle_id: 1,
  vehicle_label: "Tata Nexon EV MR (2024)",
  name: "Bengaluru to Mysuru Weekend Run",
  origin_label: "Bengaluru",
  destination_label: "Mysuru",
  origin_lat: 12.9716,
  origin_lon: 77.5946,
  destination_lat: 12.2958,
  destination_lon: 76.6394,
  route_geojson: {
    type: "LineString",
    coordinates: [
      [77.5946, 12.9716],
      [76.6394, 12.2958],
    ],
  },
  strategy: "energy_efficient",
  provider: "osrm",
  distance_km: 145.0,
  duration_min: 160.0,
  predicted_kwh: 21.6,
  calculation_method: "physics",
  starting_soc_percent: 95,
  estimated_end_soc_percent: 19,
  notes: "Morning expressway cruise",
  created_at: "2026-12-04T01:30:00Z",
};

const INITIAL_JOURNEY_ITEM: JourneyItem = {
  id: 301,
  user_id: 7,
  vehicle_id: 1,
  saved_route_id: null,
  vehicle_label: "Tata Nexon EV MR (2024)",
  title: "Outer Ring Road Commute",
  origin_label: "HSR Layout",
  destination_label: "Whitefield",
  route_geojson: null,
  strategy: null,
  distance_km: 24.0,
  duration_min: 48,
  predicted_kwh: 3.84,
  actual_kwh: null,
  calculation_method: "physics",
  start_soc_percent: 82,
  end_soc_percent: 69,
  ambient_temp_c: 28,
  road_condition: "urban",
  notes: null,
  traveled_at: "2026-12-03T09:00:00Z",
  created_at: "2026-12-03T10:00:00Z",
  wh_per_km_predicted: 160.0,
  wh_per_km_actual: null,
};

function buildSummary(
  garageList: UserVehicleItem[],
  routeList: SavedRouteItem[],
  journeyList: JourneyItem[]
): DashboardSummaryResponse {
  const primary = garageList.find((item) => item.is_primary) ?? null;
  const totalDist = journeyList.reduce((acc, j) => acc + j.distance_km, 0);
  const totalPred = journeyList.reduce((acc, j) => acc + j.predicted_kwh, 0);
  const actualTrips = journeyList.filter((j) => j.actual_kwh !== null);
  const totalActual =
    actualTrips.length > 0
      ? actualTrips.reduce((acc, j) => acc + (j.actual_kwh ?? 0), 0)
      : null;

  const avgPred = totalDist > 0 ? (totalPred * 1000) / totalDist : null;
  const actualDist = actualTrips.reduce((acc, j) => acc + j.distance_km, 0);
  const avgActual =
    totalActual !== null && actualDist > 0
      ? (totalActual * 1000) / actualDist
      : null;

  const paired = journeyList.filter(
    (j) => j.actual_kwh !== null && j.predicted_kwh > 0
  );
  const deltaPercent =
    paired.length > 0
      ? (() => {
          const p = paired.reduce((acc, j) => acc + j.predicted_kwh, 0);
          const a = paired.reduce((acc, j) => acc + (j.actual_kwh ?? 0), 0);
          return Number((((a - p) / p) * 100).toFixed(2));
        })()
      : null;

  return {
    user: SAMPLE_USER,
    garage_vehicle_count: garageList.length,
    saved_route_count: routeList.length,
    journey_count: journeyList.length,
    primary_vehicle: primary,
    analytics: {
      journey_count: journeyList.length,
      logged_actual_count: actualTrips.length,
      total_distance_km: Number(totalDist.toFixed(2)),
      total_predicted_kwh: Number(totalPred.toFixed(4)),
      total_actual_kwh:
        totalActual !== null ? Number(totalActual.toFixed(4)) : null,
      average_predicted_wh_per_km:
        avgPred !== null ? Number(avgPred.toFixed(2)) : null,
      average_actual_wh_per_km:
        avgActual !== null ? Number(avgActual.toFixed(2)) : null,
      prediction_vs_actual_delta_percent: deltaPercent,
      method_breakdown:
        journeyList.length > 0
          ? [
              {
                calculation_method: "physics",
                journey_count: journeyList.length,
                logged_actual_count: actualTrips.length,
                total_distance_km: Number(totalDist.toFixed(2)),
                total_predicted_kwh: Number(totalPred.toFixed(4)),
                total_actual_kwh:
                  totalActual !== null ? Number(totalActual.toFixed(4)) : null,
                average_predicted_wh_per_km:
                  avgPred !== null ? Number(avgPred.toFixed(2)) : null,
                average_actual_wh_per_km:
                  avgActual !== null ? Number(avgActual.toFixed(2)) : null,
              },
            ]
          : [],
      category_breakdown:
        journeyList.length > 0
          ? [
              {
                vehicle_category: "car",
                journey_count: journeyList.length,
                logged_actual_count: actualTrips.length,
                total_distance_km: Number(totalDist.toFixed(2)),
                total_predicted_kwh: Number(totalPred.toFixed(4)),
                total_actual_kwh:
                  totalActual !== null ? Number(totalActual.toFixed(4)) : null,
                average_predicted_wh_per_km:
                  avgPred !== null ? Number(avgPred.toFixed(2)) : null,
                average_actual_wh_per_km:
                  avgActual !== null ? Number(avgActual.toFixed(2)) : null,
              },
            ]
          : [],
      recent_journeys_series: journeyList.map((j) => ({
        journey_id: j.id,
        title: j.title,
        traveled_at: j.traveled_at,
        distance_km: j.distance_km,
        predicted_kwh: j.predicted_kwh,
        actual_kwh: j.actual_kwh,
        wh_per_km_predicted: j.wh_per_km_predicted,
        wh_per_km_actual: j.wh_per_km_actual,
        calculation_method: j.calculation_method,
        vehicle_label: j.vehicle_label,
      })),
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("VoltPath User Dashboard (/dashboard)", () => {
  it("renders guest Sign In CTA without calling protected dashboardApi endpoints", () => {
    render(<UserDashboardView />);

    expect(screen.getByTestId("dashboard-guest-gate")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /sign in to voltpath/i })
    ).toHaveAttribute("href", "/auth?next=/dashboard");
    expect(
      screen.getByRole("link", { name: /create account/i })
    ).toHaveAttribute("href", "/register?next=/dashboard");

    expect(dashboardApi.fetchDashboardSummary).not.toHaveBeenCalled();
    expect(dashboardApi.fetchGarageVehicles).not.toHaveBeenCalled();
    expect(dashboardApi.fetchSavedRoutes).not.toHaveBeenCalled();
    expect(dashboardApi.fetchJourneys).not.toHaveBeenCalled();
    expect(vehiclesApi.fetchVehicles).not.toHaveBeenCalled();

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("loads authenticated dashboard data, renders honest analytics SVG, and supports Garage CRUD", async () => {
    let garageState: UserVehicleItem[] = [{ ...INITIAL_GARAGE_ITEM }];
    const routeState: SavedRouteItem[] = [{ ...SAVED_ROUTE_FIXTURE }];
    const journeyState: JourneyItem[] = [{ ...INITIAL_JOURNEY_ITEM }];

    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "driver-jwt-token");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(SAMPLE_USER);
    vi.mocked(vehiclesApi.fetchVehicles).mockResolvedValue(
      VEHICLE_LIST_RESPONSE
    );

    vi.mocked(dashboardApi.fetchDashboardSummary).mockImplementation(async () =>
      buildSummary(garageState, routeState, journeyState)
    );
    vi.mocked(dashboardApi.fetchGarageVehicles).mockImplementation(async () => [
      ...garageState,
    ]);
    vi.mocked(dashboardApi.fetchSavedRoutes).mockImplementation(async () => [
      ...routeState,
    ]);
    vi.mocked(dashboardApi.fetchJourneys).mockImplementation(async () => [
      ...journeyState,
    ]);

    vi.mocked(dashboardApi.addGarageVehicle).mockImplementation(
      async (_token, payload) => {
        const created: UserVehicleItem = {
          ...ADDED_GARAGE_ITEM,
          vehicle_id: payload.vehicle_id,
          nickname: payload.nickname ?? null,
          current_soc_percent: payload.current_soc_percent ?? null,
          is_primary: Boolean(payload.is_primary),
        };
        garageState = [...garageState, created];
        return created;
      }
    );

    vi.mocked(dashboardApi.updateGarageVehicle).mockImplementation(
      async (_token, id, payload) => {
        garageState = garageState.map((item) => {
          if (item.id === id) {
            return {
              ...item,
              is_primary:
                payload.is_primary !== undefined
                  ? payload.is_primary
                  : item.is_primary,
              current_soc_percent:
                payload.current_soc_percent !== undefined
                  ? payload.current_soc_percent
                  : item.current_soc_percent,
            };
          }
          if (payload.is_primary) {
            return { ...item, is_primary: false };
          }
          return item;
        });
        const updated = garageState.find((item) => item.id === id);
        if (!updated) {
          throw new Error("Missing updated vehicle");
        }
        return updated;
      }
    );

    render(
      <AuthProvider>
        <UserDashboardView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/welcome back, asha driver/i)).toBeInTheDocument();
      expect(screen.getByTestId("garage-card-101")).toBeInTheDocument();
      expect(screen.getByTestId("saved-route-card-201")).toBeInTheDocument();
      expect(screen.getByTestId("journey-card-301")).toBeInTheDocument();
    });

    // Honest missing actual kWh display & SVG chart verification
    const analyticsSection = screen.getByRole("region", {
      name: /personal energy analytics/i,
    });
    expect(
      within(analyticsSection).getByTestId("kpi-actual-energy")
    ).toHaveTextContent("Not logged yet");
    const chartSvg = within(analyticsSection).getByRole("img", {
      name: /predicted vs actual trip energy chart/i,
    });
    expect(chartSvg).toBeInTheDocument();
    expect(
      within(analyticsSection).getByText(/physics model \(physics\)/i)
    ).toBeInTheDocument();

    // Add a second EV to garage
    fireEvent.change(screen.getByLabelText(/catalog ev/i), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText(/nickname \(optional\)/i), {
      target: { value: "Highway Cruiser" },
    });
    fireEvent.change(screen.getByLabelText(/current soc \(%\)/i), {
      target: { value: "92" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^add ev$/i }));

    await waitFor(() => {
      expect(dashboardApi.addGarageVehicle).toHaveBeenCalledWith(
        "driver-jwt-token",
        {
          vehicle_id: 2,
          nickname: "Highway Cruiser",
          current_soc_percent: 92,
          is_primary: false,
        }
      );
      expect(screen.getByTestId("garage-card-102")).toBeInTheDocument();
    });

    // Toggle "Set Primary" on the newly added EV
    const newCard = screen.getByTestId("garage-card-102");
    fireEvent.click(
      within(newCard).getByRole("button", { name: /set primary/i })
    );

    await waitFor(() => {
      expect(dashboardApi.updateGarageVehicle).toHaveBeenCalledWith(
        "driver-jwt-token",
        102,
        { is_primary: true }
      );
      expect(
        within(screen.getByTestId("garage-card-102")).getByText(/primary ev/i)
      ).toBeInTheDocument();
    });

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("supports Auto-Estimate kWh and logging a journey with optional actual_kwh", async () => {
    const garageState: UserVehicleItem[] = [{ ...INITIAL_GARAGE_ITEM }];
    const routeState: SavedRouteItem[] = [{ ...SAVED_ROUTE_FIXTURE }];
    let journeyState: JourneyItem[] = [{ ...INITIAL_JOURNEY_ITEM }];

    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "driver-jwt-token");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(SAMPLE_USER);
    vi.mocked(vehiclesApi.fetchVehicles).mockResolvedValue(
      VEHICLE_LIST_RESPONSE
    );

    vi.mocked(dashboardApi.fetchDashboardSummary).mockImplementation(async () =>
      buildSummary(garageState, routeState, journeyState)
    );
    vi.mocked(dashboardApi.fetchGarageVehicles).mockResolvedValue(garageState);
    vi.mocked(dashboardApi.fetchSavedRoutes).mockResolvedValue(routeState);
    vi.mocked(dashboardApi.fetchJourneys).mockImplementation(async () => [
      ...journeyState,
    ]);

    const physicsEstimate: PhysicsPredictResponse = {
      vehicle_id: 1,
      vehicle_label: "Tata Nexon EV MR (2024)",
      vehicle_category: "car",
      calculation_method: "physics",
      provenance_label: "estimated — physics_model",
      predicted_kwh: 6.45,
      wh_per_km: 169.74,
      trip_duration_hours: 1.0,
      factor_breakdown: {
        aero_drag_kwh: 1.9,
        rolling_resistance_kwh: 2.1,
        grade_climb_kwh: 0.4,
        regen_recovery_kwh: -0.2,
        drivetrain_loss_kwh: 0.85,
        hvac_aux_kwh: 0.9,
        ambient_temp_adjustment_kwh: 0.5,
      },
      assumptions_used: [],
      limitations_notice: "Deterministic longitudinal physics estimate.",
    };
    vi.mocked(predictApi.predictPhysicsEnergy).mockResolvedValue(
      physicsEstimate
    );

    vi.mocked(dashboardApi.createJourney).mockImplementation(
      async (_token, payload) => {
        const created: JourneyItem = {
          id: 302,
          user_id: 7,
          vehicle_id: payload.vehicle_id ?? null,
          saved_route_id: payload.saved_route_id ?? null,
          vehicle_label: "Tata Nexon EV MR (2024)",
          title: payload.title,
          origin_label: payload.origin_label,
          destination_label: payload.destination_label,
          route_geojson: payload.route_geojson ?? null,
          strategy: payload.strategy ?? null,
          distance_km: payload.distance_km,
          duration_min: payload.duration_min ?? null,
          predicted_kwh: payload.predicted_kwh,
          actual_kwh: payload.actual_kwh ?? null,
          calculation_method: payload.calculation_method ?? "physics",
          start_soc_percent: payload.start_soc_percent ?? null,
          end_soc_percent: payload.end_soc_percent ?? null,
          ambient_temp_c: null,
          road_condition: null,
          notes: payload.notes ?? null,
          traveled_at: "2026-12-04T06:00:00Z",
          created_at: "2026-12-04T06:30:00Z",
          wh_per_km_predicted: Number(
            ((payload.predicted_kwh * 1000) / payload.distance_km).toFixed(2)
          ),
          wh_per_km_actual:
            payload.actual_kwh !== null && payload.actual_kwh !== undefined
              ? Number(
                  ((payload.actual_kwh * 1000) / payload.distance_km).toFixed(2)
                )
              : null,
        };
        journeyState = [created, ...journeyState];
        return created;
      }
    );

    render(
      <AuthProvider>
        <UserDashboardView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByLabelText(/trip title/i)
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/trip title/i), {
      target: { value: "Airport Morning Run" },
    });
    fireEvent.change(screen.getByLabelText(/^origin$/i), {
      target: { value: "Indiranagar" },
    });
    fireEvent.change(screen.getByLabelText(/^destination$/i), {
      target: { value: "Kempegowda Airport" },
    });
    fireEvent.change(screen.getByLabelText(/distance \(km\)/i), {
      target: { value: "38" },
    });
    fireEvent.change(screen.getByLabelText(/duration \(min, optional\)/i), {
      target: { value: "60" },
    });

    // Click Auto-Estimate kWh (calls Phase 3 predictPhysicsEnergy)
    fireEvent.click(
      screen.getByRole("button", { name: /auto-estimate kwh/i })
    );

    await waitFor(() => {
      expect(predictApi.predictPhysicsEnergy).toHaveBeenCalledWith({
        vehicle_id: 1,
        distance_km: 38,
        speed_kmh: 38,
      });
      expect(
        (screen.getByLabelText(/predicted energy \(kwh\)/i) as HTMLInputElement)
          .value
      ).toBe("6.45");
    });

    fireEvent.change(screen.getByLabelText(/actual energy \(kwh, optional\)/i), {
      target: { value: "6.80" },
    });

    fireEvent.click(screen.getByRole("button", { name: /^log journey$/i }));

    await waitFor(() => {
      expect(dashboardApi.createJourney).toHaveBeenCalledWith(
        "driver-jwt-token",
        expect.objectContaining({
          title: "Airport Morning Run",
          origin_label: "Indiranagar",
          destination_label: "Kempegowda Airport",
          vehicle_id: 1,
          distance_km: 38,
          duration_min: 60,
          predicted_kwh: 6.45,
          actual_kwh: 6.8,
          calculation_method: "physics",
        })
      );
      expect(screen.getByTestId("journey-card-302")).toBeInTheDocument();
      expect(screen.getByTestId("kpi-actual-energy")).toHaveTextContent(
        "6.80 kWh"
      );
    });

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("handles 204 No Content responses in dashboardApi delete helpers cleanly", async () => {
    const realDashboardApi = await vi.importActual<
      typeof import("@/lib/dashboardApi")
    >("@/lib/dashboardApi");
    const jsonSpy = vi.fn(() => {
      throw new Error("Should not parse JSON body on 204 No Content");
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 204,
      statusText: "No Content",
      headers: new Headers(),
      json: jsonSpy,
    } as unknown as Response);

    await expect(
      realDashboardApi.deleteGarageVehicle("jwt-abc", 101)
    ).resolves.toBeUndefined();

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/dashboard/vehicles/101"),
      expect.objectContaining({
        method: "DELETE",
        headers: expect.objectContaining({
          Authorization: "Bearer jwt-abc",
        }),
      })
    );
    expect(jsonSpy).not.toHaveBeenCalled();
  });
});
