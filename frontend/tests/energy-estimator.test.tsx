import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import Navbar from "@/components/Navbar";
import EnergyEstimatorView from "@/components/predict/EnergyEstimatorView";
import type {
  MLModelInfo,
  MLModelListResponse,
  MLPredictResponse,
  RangePredictRequest,
  RangePredictResponse,
} from "@/types/predict";
import type { VehicleListResponse, VehicleSummary } from "@/types/vehicle";

const LEAF_COVERED: VehicleSummary = {
  id: 1,
  make: "Nissan",
  model: "Leaf",
  variant: "S",
  model_year: 2013,
  market_country: "USA",
  category: "car",
  battery_capacity_kwh: 24.0,
  usable_battery_kwh: 21.3,
  claimed_range_km: 121,
  range_test_cycle: "EPA",
  motor_power_kw: 80,
  curb_weight_kg: 1521,
  drag_coefficient: 0.28,
  frontal_area_m2: 2.27,
  max_ac_kw: 6.6,
  max_dc_kw: 50,
  supported_connectors: ["CHAdeMO", "Type 1"],
  model_3d_category: "car",
  model_3d_asset_url: null,
  is_generic_3d_fallback: true,
  provenance_summary: {
    verified_count: 9,
    estimated_count: 1,
    unknown_count: 1,
    unavailable_count: 0,
    total_fields: 11,
  },
};

const NEXON_NULL_AERO: VehicleSummary = {
  id: 2,
  make: "Tata",
  model: "Nexon EV",
  variant: "MR",
  model_year: 2024,
  market_country: "India",
  category: "car",
  battery_capacity_kwh: 30.0,
  usable_battery_kwh: 28.0,
  claimed_range_km: 325,
  range_test_cycle: "ARAI",
  motor_power_kw: 95,
  curb_weight_kg: 1380,
  drag_coefficient: null,
  frontal_area_m2: null,
  max_ac_kw: 7.2,
  max_dc_kw: 30,
  supported_connectors: ["CCS2", "Type 2"],
  model_3d_category: "car",
  model_3d_asset_url: null,
  is_generic_3d_fallback: true,
  provenance_summary: {
    verified_count: 6,
    estimated_count: 1,
    unknown_count: 4,
    unavailable_count: 0,
    total_fields: 11,
  },
};

const ATHER_TWO_WHEELER: VehicleSummary = {
  id: 3,
  make: "Ather",
  model: "450X",
  variant: "3.7 kWh",
  model_year: 2024,
  market_country: "India",
  category: "two_wheeler",
  battery_capacity_kwh: 3.7,
  usable_battery_kwh: null,
  claimed_range_km: 150,
  range_test_cycle: "IDC",
  motor_power_kw: 6.4,
  curb_weight_kg: 111.6,
  drag_coefficient: null,
  frontal_area_m2: null,
  max_ac_kw: 0.75,
  max_dc_kw: null,
  supported_connectors: ["Ather Grid", "16A Socket"],
  model_3d_category: "two_wheeler",
  model_3d_asset_url: null,
  is_generic_3d_fallback: true,
  provenance_summary: {
    verified_count: 5,
    estimated_count: 0,
    unknown_count: 3,
    unavailable_count: 3,
    total_fields: 11,
  },
};

const UNKNOWN_BATTERY_BUS: VehicleSummary = {
  id: 4,
  make: "BYD",
  model: "K7M",
  variant: "City Transit",
  model_year: 2023,
  market_country: "Global",
  category: "bus",
  battery_capacity_kwh: null,
  usable_battery_kwh: null,
  claimed_range_km: 240,
  range_test_cycle: "SORT",
  motor_power_kw: 180,
  curb_weight_kg: null,
  drag_coefficient: null,
  frontal_area_m2: null,
  max_ac_kw: null,
  max_dc_kw: 120,
  supported_connectors: ["CCS2"],
  model_3d_category: "bus",
  model_3d_asset_url: null,
  is_generic_3d_fallback: true,
  provenance_summary: {
    verified_count: 3,
    estimated_count: 0,
    unknown_count: 6,
    unavailable_count: 2,
    total_fields: 11,
  },
};

const VEHICLES_RESPONSE: VehicleListResponse = {
  items: [LEAF_COVERED, NEXON_NULL_AERO, ATHER_TWO_WHEELER, UNKNOWN_BATTERY_BUS],
  total: 4,
  limit: 100,
  offset: 0,
  available_facets: {
    categories: ["car", "two_wheeler", "bus"],
    market_countries: ["Global", "India", "USA"],
    connectors: ["16A Socket", "Ather Grid", "CCS2", "CHAdeMO", "Type 1", "Type 2"],
  },
};

const AUTHENTIC_VED_MODEL: MLModelInfo = {
  id: 1,
  version: "ved_ev_gbr_v1",
  algorithm: "GradientBoostingRegressor (SimpleImputer + StandardScaler Pipeline)",
  training_dataset_name:
    "Vehicle Energy Dataset (VED) — gsoh/VED Pure EV Telemetry Subset",
  training_dataset_license:
    "gsoh/VED repo & hosted CSV/XLSX data: Apache-2.0 (cite Oh et al. IEEE T-ITS 2020).",
  covered_categories: ["car"],
  real_validation_metrics: {
    mae_kwh: 0.3125,
    rmse_kwh: 0.4481,
    r2_kwh: 0.892,
    mae_wh_per_km: 19.45,
    rmse_wh_per_km: 26.8,
    r2_wh_per_km: 0.841,
    sample_count: 284,
    train_sample_count: 198,
    test_sample_count: 86,
    vehicle_count: 3,
    train_vehicle_count: 2,
    test_vehicle_count: 1,
    split_strategy: "group_shuffle_split_by_veh_id",
    split_limitations: [
      "Small vehicle cohort (3 distinct VehId values); GroupShuffleSplit tests unseen vehicles but reflects a very small fleet.",
    ],
    dataset_origin: "authentic_ved",
    covered_profiles: {
      powertrain: "pure_ev",
      allowed_makes_models: [
        { make: "Nissan", model: "Leaf", model_year_range: [2013, 2013] },
      ],
      source_vehicles:
        "3 pure EVs (all 2013 Nissan Leaf) out of 27 PHEV/EVs in gsoh/VED",
      region: "Ann Arbor, Michigan, USA",
    },
  },
  limitations_disclosure:
    "gsoh/VED contains 383 total vehicles including 27 PHEV/EVs, of which only 3 are pure EVs (all 2013 Nissan Leaf models) operating in Ann Arbor, Michigan, USA.",
  is_active: true,
  trained_at: "2026-03-01T12:00:00Z",
};

const MODELS_RESPONSE_AUTHENTIC: MLModelListResponse = {
  models: [AUTHENTIC_VED_MODEL],
  active_model: AUTHENTIC_VED_MODEL,
  total: 1,
  disclosure_notice:
    "VoltPath real-data-only ML policy: active model 'ved_ev_gbr_v1' applies strictly to covered_categories=['car'] within verified profile scope.",
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Energy & Range Estimator (/estimate) and Navigation Wiring", () => {
  it("wires Navbar Energy Estimator and Home CTA to /estimate with strict VoltPath branding", () => {
    render(<Navbar />);
    const navLinks = screen.getAllByRole("link", { name: "Energy Estimator" });
    expect(navLinks[0]).toHaveAttribute("href", "/estimate");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);

    cleanup();
    render(<HomePage />);
    const homeCta = screen.getByRole("link", {
      name: /launch energy & range estimator/i,
    });
    expect(homeCta).toHaveAttribute("href", "/estimate");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("submits Physics calculation for EV with null aero specs and discloses factor breakdown + assumptions_used", async () => {
    const capturedRangeRequests: RangePredictRequest[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/vehicles")) {
        return jsonResponse(VEHICLES_RESPONSE);
      }
      if (url.includes("/api/v1/predict/models")) {
        return jsonResponse(MODELS_RESPONSE_AUTHENTIC);
      }
      if (url.includes("/api/v1/predict/range")) {
        capturedRangeRequests.push(
          JSON.parse(String(init?.body)) as RangePredictRequest
        );
        const payload: RangePredictResponse = {
          vehicle_id: NEXON_NULL_AERO.id,
          vehicle_label: "2024 Tata Nexon EV MR",
          vehicle_category: "car",
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          round_trip: false,
          total_distance_km: 50,
          predicted_kwh: 8.64,
          wh_per_km: 172.8,
          legs: [
            {
              leg_name: "outbound",
              distance_km: 50,
              elevation_gain_m: 0,
              elevation_loss_m: 0,
              predicted_kwh: 8.64,
              wh_per_km: 172.8,
              trip_duration_hours: 0.8333,
              factor_breakdown: {
                aero_drag_kwh: 2.52,
                rolling_resistance_kwh: 2.34,
                grade_climb_kwh: 0,
                regen_recovery_kwh: 0,
                drivetrain_loss_kwh: 0.66,
                hvac_aux_kwh: 2.48,
                ambient_temp_adjustment_kwh: 0.64,
              },
            },
          ],
          factor_breakdown: {
            aero_drag_kwh: 2.52,
            rolling_resistance_kwh: 2.34,
            grade_climb_kwh: 0,
            regen_recovery_kwh: 0,
            drivetrain_loss_kwh: 0.66,
            hvac_aux_kwh: 2.48,
            ambient_temp_adjustment_kwh: 0.64,
          },
          fallback_triggered: false,
          fallback_reason: null,
          model_version: null,
          starting_soc_percent: 80,
          usable_battery_kwh_used: 28,
          battery_capacity_source: "verified_usable_kwh",
          battery_consumed_percent: 30.86,
          remaining_soc_percent: 49.14,
          remaining_range_km: 79.62,
          low_battery_warning: false,
          insufficient_battery: false,
          warnings: [],
          assumptions_used: [
            {
              field_name: "drag_coefficient",
              assumed_value: 0.28,
              unit: null,
              basis:
                "Category engineering baseline for 'car' used because drag_coefficient is unknown/null.",
            },
            {
              field_name: "frontal_area_m2",
              assumed_value: 2.35,
              unit: "m²",
              basis:
                "Category engineering baseline for 'car' used because frontal_area_m2 is unknown/null.",
            },
          ],
          limitations_notice:
            "Physics estimate uses longitudinal dynamics with category baselines for unknown vehicle specs.",
        };
        return jsonResponse(payload);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(<EnergyEstimatorView />);

    const select = await screen.findByLabelText("Select Electric Vehicle");
    fireEvent.change(select, { target: { value: String(NEXON_NULL_AERO.id) } });
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    await waitFor(() => {
      expect(screen.getByTestId("kpi-predicted-kwh")).toHaveTextContent(
        "8.64 kWh"
      );
    });

    expect(capturedRangeRequests).toHaveLength(1);
    expect(capturedRangeRequests[0].vehicle_id).toBe(NEXON_NULL_AERO.id);
    expect(capturedRangeRequests[0].prediction_mode).toBe("physics");

    expect(screen.getByTestId("result-provenance-pill")).toHaveTextContent(
      "estimated — physics_model"
    );
    expect(screen.getByTestId("kpi-wh-per-km")).toHaveTextContent("172.8 Wh/km");
    expect(screen.getByText("Aero Drag")).toBeInTheDocument();
    expect(screen.getByText("Rolling Resistance")).toBeInTheDocument();
    expect(screen.getByText("Drivetrain Losses")).toBeInTheDocument();
    expect(screen.getByText("drag_coefficient")).toBeInTheDocument();
    expect(screen.getByText("frontal_area_m2")).toBeInTheDocument();
    expect(
      screen.getByText(/Category engineering baseline for 'car' used because drag_coefficient/i)
    ).toBeInTheDocument();
  });

  it("supports Round-Trip calculation and renders Outbound/Return leg cards with Low-Battery warning", async () => {
    const capturedRangeRequests: RangePredictRequest[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/vehicles")) {
        return jsonResponse(VEHICLES_RESPONSE);
      }
      if (url.includes("/api/v1/predict/models")) {
        return jsonResponse(MODELS_RESPONSE_AUTHENTIC);
      }
      if (url.includes("/api/v1/predict/range")) {
        capturedRangeRequests.push(
          JSON.parse(String(init?.body)) as RangePredictRequest
        );
        const payload: RangePredictResponse = {
          vehicle_id: LEAF_COVERED.id,
          vehicle_label: "2013 Nissan Leaf S",
          vehicle_category: "car",
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          round_trip: true,
          total_distance_km: 100,
          predicted_kwh: 18.2,
          wh_per_km: 182.0,
          legs: [
            {
              leg_name: "outbound",
              distance_km: 50,
              elevation_gain_m: 350,
              elevation_loss_m: 100,
              predicted_kwh: 10.1,
              wh_per_km: 202.0,
              trip_duration_hours: 0.8333,
              factor_breakdown: null,
            },
            {
              leg_name: "return",
              distance_km: 50,
              elevation_gain_m: 100,
              elevation_loss_m: 350,
              predicted_kwh: 8.1,
              wh_per_km: 162.0,
              trip_duration_hours: 0.8333,
              factor_breakdown: null,
            },
          ],
          factor_breakdown: {
            aero_drag_kwh: 5.1,
            rolling_resistance_kwh: 4.8,
            grade_climb_kwh: 2.2,
            regen_recovery_kwh: -0.9,
            drivetrain_loss_kwh: 1.5,
            hvac_aux_kwh: 4.5,
            ambient_temp_adjustment_kwh: 1.0,
          },
          fallback_triggered: false,
          fallback_reason: null,
          model_version: null,
          starting_soc_percent: 95,
          usable_battery_kwh_used: 21.3,
          battery_capacity_source: "verified_usable_kwh",
          battery_consumed_percent: 85.45,
          remaining_soc_percent: 9.55,
          remaining_range_km: 11.18,
          low_battery_warning: true,
          insufficient_battery: false,
          warnings: [
            "Low battery warning: projected remaining SoC is 9.6%, at or below the 20.0% safety threshold.",
          ],
          assumptions_used: [],
          limitations_notice: "Round-trip physics calculation.",
        };
        return jsonResponse(payload);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(<EnergyEstimatorView />);

    await screen.findByLabelText("Select Electric Vehicle");
    fireEvent.click(screen.getByRole("button", { name: /^round-trip$/i }));
    fireEvent.change(screen.getByLabelText("Starting SoC (%)"), {
      target: { value: "95" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    await waitFor(() => {
      expect(screen.getByText(/outbound leg/i)).toBeInTheDocument();
    });

    expect(capturedRangeRequests[0].round_trip).toBe(true);
    expect(capturedRangeRequests[0].starting_soc_percent).toBe(95);
    expect(screen.getByText(/return leg/i)).toBeInTheDocument();
    expect(screen.getByTestId("low-battery-warning-banner")).toHaveTextContent(
      /low battery warning: projected remaining soc is 9.6%/i
    );
  });

  it("displays Battery Capacity Unknown without fabricating SoC% when usable & gross battery are null", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/vehicles")) {
        return jsonResponse(VEHICLES_RESPONSE);
      }
      if (url.includes("/api/v1/predict/models")) {
        return jsonResponse(MODELS_RESPONSE_AUTHENTIC);
      }
      if (url.includes("/api/v1/predict/range")) {
        const payload: RangePredictResponse = {
          vehicle_id: UNKNOWN_BATTERY_BUS.id,
          vehicle_label: "2023 BYD K7M City Transit",
          vehicle_category: "bus",
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          round_trip: false,
          total_distance_km: 50,
          predicted_kwh: 52.4,
          wh_per_km: 1048.0,
          legs: [
            {
              leg_name: "outbound",
              distance_km: 50,
              elevation_gain_m: 0,
              elevation_loss_m: 0,
              predicted_kwh: 52.4,
              wh_per_km: 1048.0,
              trip_duration_hours: 0.8333,
              factor_breakdown: null,
            },
          ],
          factor_breakdown: {
            aero_drag_kwh: 14.0,
            rolling_resistance_kwh: 12.0,
            grade_climb_kwh: 0,
            regen_recovery_kwh: 0,
            drivetrain_loss_kwh: 3.4,
            hvac_aux_kwh: 19.0,
            ambient_temp_adjustment_kwh: 4.0,
          },
          fallback_triggered: false,
          fallback_reason: null,
          model_version: null,
          starting_soc_percent: 80,
          usable_battery_kwh_used: null,
          battery_capacity_source: "unavailable_missing_capacity",
          battery_consumed_percent: null,
          remaining_soc_percent: null,
          remaining_range_km: null,
          low_battery_warning: false,
          insufficient_battery: false,
          warnings: [
            "Usable and gross battery capacities are both unknown/null for 2023 BYD K7M City Transit.",
          ],
          assumptions_used: [],
          limitations_notice:
            "Battery SoC and remaining range are omitted because both usable_battery_kwh and battery_capacity_kwh are unknown.",
        };
        return jsonResponse(payload);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(<EnergyEstimatorView />);

    const select = await screen.findByLabelText("Select Electric Vehicle");
    fireEvent.change(select, {
      target: { value: String(UNKNOWN_BATTERY_BUS.id) },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("missing-battery-capacity-notice")
      ).toBeInTheDocument();
    });

    expect(
      screen.getByTestId("missing-battery-capacity-notice")
    ).toHaveTextContent("Battery Capacity Unknown");
    expect(screen.queryByText("Battery Consumed %")).not.toBeInTheDocument();
    expect(screen.queryByText("Remaining SoC %")).not.toBeInTheDocument();
  });

  it("displays Authentic VED vs Synthetic Test Fixture badges, covered_profiles, real metrics, and Physics fallbacks for uncovered cars & 2-wheelers", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/vehicles")) {
        return jsonResponse(VEHICLES_RESPONSE);
      }
      if (url.includes("/api/v1/predict/models")) {
        return jsonResponse(MODELS_RESPONSE_AUTHENTIC);
      }
      if (url.includes("/api/v1/predict/range")) {
        const req = JSON.parse(String(init?.body)) as RangePredictRequest;
        if (req.vehicle_id === LEAF_COVERED.id) {
          const payload: RangePredictResponse = {
            vehicle_id: LEAF_COVERED.id,
            vehicle_label: "2013 Nissan Leaf S",
            vehicle_category: "car",
            calculation_method: "ml_empirical",
            provenance_label: "estimated — ml_model",
            round_trip: false,
            total_distance_km: 50,
            predicted_kwh: 8.2,
            wh_per_km: 164.0,
            legs: [
              {
                leg_name: "outbound",
                distance_km: 50,
                elevation_gain_m: 0,
                elevation_loss_m: 0,
                predicted_kwh: 8.2,
                wh_per_km: 164.0,
                trip_duration_hours: 0.8333,
                factor_breakdown: null,
              },
            ],
            factor_breakdown: null,
            fallback_triggered: false,
            fallback_reason: null,
            model_version: "ved_ev_gbr_v1",
            starting_soc_percent: 80,
            usable_battery_kwh_used: 21.3,
            battery_capacity_source: "verified_usable_kwh",
            battery_consumed_percent: 38.5,
            remaining_soc_percent: 41.5,
            remaining_range_km: 53.9,
            low_battery_warning: false,
            insufficient_battery: false,
            warnings: [],
            assumptions_used: [],
            limitations_notice: AUTHENTIC_VED_MODEL.limitations_disclosure,
          };
          return jsonResponse(payload);
        }

        const isTwoWheeler = req.vehicle_id === ATHER_TWO_WHEELER.id;
        const payload: RangePredictResponse = {
          vehicle_id: req.vehicle_id,
          vehicle_label: isTwoWheeler
            ? "2024 Ather 450X 3.7 kWh"
            : "2024 Tata Nexon EV MR",
          vehicle_category: isTwoWheeler ? "two_wheeler" : "car",
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          round_trip: false,
          total_distance_km: 50,
          predicted_kwh: isTwoWheeler ? 1.55 : 8.64,
          wh_per_km: isTwoWheeler ? 31.0 : 172.8,
          legs: [],
          factor_breakdown: {
            aero_drag_kwh: 0.4,
            rolling_resistance_kwh: 0.35,
            grade_climb_kwh: 0,
            regen_recovery_kwh: 0,
            drivetrain_loss_kwh: 0.2,
            hvac_aux_kwh: 0.4,
            ambient_temp_adjustment_kwh: 0.2,
          },
          fallback_triggered: true,
          fallback_reason: isTwoWheeler
            ? "Vehicle category 'two_wheeler' is outside active ML model 'ved_ev_gbr_v1' covered_categories=['car']; routed to the Physics-Based Energy Calculator."
            : "Vehicle '2024 Tata Nexon EV MR' (category 'car') is outside active ML model 'ved_ev_gbr_v1' verified empirical profile scope (2013 Nissan Leaf); routed to the Physics-Based Energy Calculator.",
          model_version: "ved_ev_gbr_v1",
          starting_soc_percent: 80,
          usable_battery_kwh_used: isTwoWheeler ? 3.404 : 28.0,
          battery_capacity_source: isTwoWheeler
            ? "derived_from_gross_kwh"
            : "verified_usable_kwh",
          battery_consumed_percent: 30.86,
          remaining_soc_percent: 49.14,
          remaining_range_km: 79.62,
          low_battery_warning: false,
          insufficient_battery: false,
          warnings: [],
          assumptions_used: [],
          limitations_notice: "Physics fallback applied.",
        };
        return jsonResponse(payload);
      }
      if (url.includes("/api/v1/predict/ml")) {
        const req = JSON.parse(String(init?.body)) as RangePredictRequest;
        if (req.vehicle_id === LEAF_COVERED.id) {
          const mlPayload: MLPredictResponse = {
            vehicle_id: LEAF_COVERED.id,
            vehicle_label: "2013 Nissan Leaf S",
            vehicle_category: "car",
            requested_mode: "ml_empirical",
            calculation_method: "ml_empirical",
            provenance_label: "estimated — ml_model",
            ml_used: true,
            fallback_triggered: false,
            fallback_reason: null,
            predicted_kwh: 8.2,
            wh_per_km: 164.0,
            trip_duration_hours: 0.8333,
            model_info: AUTHENTIC_VED_MODEL,
            coverage_disclosure:
              "Predicted using empirical ML model 'ved_ev_gbr_v1' (estimated — ml_model). Vehicle '2013 Nissan Leaf S' is within verified model scope.",
            limitations_notice: AUTHENTIC_VED_MODEL.limitations_disclosure,
            physics_factor_breakdown: null,
            assumptions_used: [],
          };
          return jsonResponse(mlPayload);
        }

        const isTwoWheeler = req.vehicle_id === ATHER_TWO_WHEELER.id;
        const mlFallback: MLPredictResponse = {
          vehicle_id: req.vehicle_id,
          vehicle_label: isTwoWheeler
            ? "2024 Ather 450X 3.7 kWh"
            : "2024 Tata Nexon EV MR",
          vehicle_category: isTwoWheeler ? "two_wheeler" : "car",
          requested_mode: "ml_empirical",
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          ml_used: false,
          fallback_triggered: true,
          fallback_reason: isTwoWheeler
            ? "Vehicle category 'two_wheeler' is outside active ML model 'ved_ev_gbr_v1' covered_categories=['car']; routed to the Physics-Based Energy Calculator."
            : "Vehicle '2024 Tata Nexon EV MR' (category 'car') is outside active ML model 'ved_ev_gbr_v1' verified empirical profile scope (2013 Nissan Leaf); routed to the Physics-Based Energy Calculator.",
          predicted_kwh: isTwoWheeler ? 1.55 : 8.64,
          wh_per_km: isTwoWheeler ? 31.0 : 172.8,
          trip_duration_hours: 0.8333,
          model_info: AUTHENTIC_VED_MODEL,
          coverage_disclosure: isTwoWheeler
            ? "Empirical ML telemetry unavailable for two_wheeler; routed to Physics."
            : "Tata Nexon EV is outside 2013 Nissan Leaf scope; routed to Physics.",
          limitations_notice: "Physics fallback applied.",
          physics_factor_breakdown: {
            aero_drag_kwh: 0.4,
            rolling_resistance_kwh: 0.35,
            grade_climb_kwh: 0,
            regen_recovery_kwh: 0,
            drivetrain_loss_kwh: 0.2,
            hvac_aux_kwh: 0.4,
            ambient_temp_adjustment_kwh: 0.2,
          },
          assumptions_used: [],
        };
        return jsonResponse(mlFallback);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(<EnergyEstimatorView />);

    // Verify ML Transparency Panel displays dataset_origin badge, covered_profiles, vehicle_count, sample_count, split_strategy, and held-out metrics
    const transparencyPanel = await screen.findByRole("region", {
      name: /empirical ml model transparency/i,
    });
    const panelScope = within(transparencyPanel);

    expect(panelScope.getByTestId("dataset-origin-badge")).toHaveTextContent(
      "Authentic VED"
    );
    expect(panelScope.getByText("19.45 Wh/km")).toBeInTheDocument();
    expect(panelScope.getByText("26.80 Wh/km")).toBeInTheDocument();
    expect(panelScope.getByText("0.841")).toBeInTheDocument();
    expect(panelScope.getByText("2013 Nissan Leaf")).toBeInTheDocument();
    expect(
      panelScope.getByText("group_shuffle_split_by_veh_id")
    ).toBeInTheDocument();
    expect(panelScope.getByText(/Vehicles:/i)).toHaveTextContent("3");
    expect(panelScope.getByText(/Samples:/i)).toHaveTextContent("284");

    // 1) Switch to Empirical ML Predictor on covered 2013 Nissan Leaf
    fireEvent.click(
      screen.getByRole("button", { name: /empirical ml predictor/i })
    );
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("ml-active-coverage-banner")
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("result-provenance-pill")).toHaveTextContent(
      "estimated — ml_model"
    );
    expect(
      screen.getByTestId("factor-breakdown-not-applicable")
    ).toBeInTheDocument();

    // 2) Uncovered 'car' profile (Tata Nexon EV) -> must show Physics fallback disclosure & estimated — physics_model
    const select = screen.getByLabelText("Select Electric Vehicle");
    fireEvent.change(select, { target: { value: String(NEXON_NULL_AERO.id) } });
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    await waitFor(() => {
      expect(screen.getByTestId("ml-fallback-disclosure")).toBeInTheDocument();
    });
    expect(screen.getByTestId("ml-fallback-disclosure")).toHaveTextContent(
      /outside active ML model 'ved_ev_gbr_v1' verified empirical profile scope/i
    );
    expect(screen.getByTestId("result-provenance-pill")).toHaveTextContent(
      "estimated — physics_model"
    );
    expect(screen.getByTestId("result-provenance-pill")).not.toHaveTextContent(
      "estimated — ml_model"
    );
    expect(
      screen.queryByTestId("ml-active-coverage-banner")
    ).not.toBeInTheDocument();

    // 3) Uncovered 'two_wheeler' category (Ather 450X) -> must show Physics fallback disclosure & estimated — physics_model
    fireEvent.change(select, {
      target: { value: String(ATHER_TWO_WHEELER.id) },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    await waitFor(() => {
      expect(screen.getByTestId("ml-fallback-disclosure")).toHaveTextContent(
        /two_wheeler.*outside active ML model/i
      );
    });
    expect(screen.getByTestId("result-provenance-pill")).toHaveTextContent(
      "estimated — physics_model"
    );
    expect(screen.getByTestId("result-provenance-pill")).not.toHaveTextContent(
      "estimated — ml_model"
    );
    expect(
      screen.queryByTestId("ml-active-coverage-banner")
    ).not.toBeInTheDocument();

    // 4) Distinct Synthetic Test Fixture origin badge check
    cleanup();
    const syntheticModel: MLModelInfo = {
      ...AUTHENTIC_VED_MODEL,
      version: "ved_fixture_test",
      real_validation_metrics: {
        ...AUTHENTIC_VED_MODEL.real_validation_metrics,
        dataset_origin: "synthetic_test_fixture",
      },
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/vehicles")) {
        return jsonResponse(VEHICLES_RESPONSE);
      }
      if (url.includes("/api/v1/predict/models")) {
        return jsonResponse({
          models: [syntheticModel],
          active_model: syntheticModel,
          total: 1,
          disclosure_notice: "Synthetic fixture active in test env.",
        } satisfies MLModelListResponse);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(<EnergyEstimatorView />);
    const badge = await screen.findByTestId("dataset-origin-badge");
    expect(badge).toHaveTextContent("Synthetic Test Fixture");
    expect(
      screen.getByText(/Synthetic Test Fixture: validation metrics verify pipeline behavior only/i)
    ).toBeInTheDocument();
  });

  it("displays actionable role=alert error with Retry and zero fake calculation numbers on HTTP 503", async () => {
    let rangeAttempt = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/vehicles")) {
        return jsonResponse(VEHICLES_RESPONSE);
      }
      if (url.includes("/api/v1/predict/models")) {
        return jsonResponse(MODELS_RESPONSE_AUTHENTIC);
      }
      if (url.includes("/api/v1/predict/range")) {
        rangeAttempt += 1;
        if (rangeAttempt === 1) {
          return jsonResponse(
            { detail: "Energy prediction service temporarily unavailable" },
            503
          );
        }
        return jsonResponse({
          vehicle_id: LEAF_COVERED.id,
          vehicle_label: "2013 Nissan Leaf S",
          vehicle_category: "car",
          calculation_method: "physics",
          provenance_label: "estimated — physics_model",
          round_trip: false,
          total_distance_km: 50,
          predicted_kwh: 8.1,
          wh_per_km: 162.0,
          legs: [
            {
              leg_name: "outbound",
              distance_km: 50,
              elevation_gain_m: 0,
              elevation_loss_m: 0,
              predicted_kwh: 8.1,
              wh_per_km: 162.0,
              trip_duration_hours: 0.8333,
              factor_breakdown: null,
            },
          ],
          factor_breakdown: {
            aero_drag_kwh: 2.3,
            rolling_resistance_kwh: 2.1,
            grade_climb_kwh: 0,
            regen_recovery_kwh: 0,
            drivetrain_loss_kwh: 0.6,
            hvac_aux_kwh: 2.4,
            ambient_temp_adjustment_kwh: 0.7,
          },
          fallback_triggered: false,
          fallback_reason: null,
          model_version: null,
          starting_soc_percent: 80,
          usable_battery_kwh_used: 21.3,
          battery_capacity_source: "verified_usable_kwh",
          battery_consumed_percent: 38.03,
          remaining_soc_percent: 41.97,
          remaining_range_km: 55.2,
          low_battery_warning: false,
          insufficient_battery: false,
          warnings: [],
          assumptions_used: [],
          limitations_notice: "Physics calculation.",
        } satisfies RangePredictResponse);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    render(<EnergyEstimatorView />);

    await screen.findByLabelText("Select Electric Vehicle");
    fireEvent.click(
      screen.getByRole("button", { name: /calculate energy & range/i })
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      /Energy prediction service temporarily unavailable/i
    );
    expect(screen.queryByTestId("kpi-predicted-kwh")).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByTestId("kpi-predicted-kwh")).toHaveTextContent(
        "8.10 kWh"
      );
    });
    expect(rangeAttempt).toBe(2);
  });
});
