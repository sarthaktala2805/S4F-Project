import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import IndiaMapCanvas from "@/components/navigate/IndiaMapCanvas";
import NavigateView from "@/components/navigate/NavigateView";
import { buildIndiaMapStyle } from "@/lib/mapStyle";
import * as navigationApi from "@/lib/navigationApi";
import * as vehiclesApi from "@/lib/vehiclesApi";
import type {
  ChargingStation,
  GeocodeResponse,
  RouteOption,
  RoutePlanResponse,
  StationListResponse,
} from "@/types/navigation";
import type { VehicleListResponse, VehicleSummary } from "@/types/vehicle";

// Shared spies for mocked MapLibre + ThreeVehicleLayer
const mapSpies = vi.hoisted(() => {
  const easeTo = vi.fn();
  const jumpTo = vi.fn();
  const fitBounds = vi.fn();
  const setLayoutProperty = vi.fn();
  const addControl = vi.fn();
  const addSource = vi.fn();
  const addLayer = vi.fn();
  const remove = vi.fn();
  const triggerRepaint = vi.fn();
  const setData = vi.fn();
  const getSource = vi.fn((_id: string) => ({ setData }));
  const getLayer = vi.fn((_id: string) => ({ id: "voltpath-3d-buildings" }));
  const getZoom = vi.fn(() => 10);
  const markerRemove = vi.fn();
  const popupRemove = vi.fn();
  const mapConstructor = vi.fn();

  const setVehiclePose = vi.fn();
  const setVehicleCategory = vi.fn();
  const setVisible = vi.fn();
  const setAnimating = vi.fn();
  const createThreeVehicleLayer = vi.fn(() => ({
    id: "voltpath-3d-vehicle",
    type: "custom" as const,
    renderingMode: "3d" as const,
    onAdd: vi.fn(),
    render: vi.fn(),
    onRemove: vi.fn(),
    setVehiclePose,
    setVehicleCategory,
    setVisible,
    setAnimating,
    getState: () => ({
      lon: 77.5946,
      lat: 12.9716,
      bearingDeg: 0,
      category: "car" as const,
      assetUrl: null,
      visible: true,
    }),
  }));

  return {
    easeTo,
    jumpTo,
    fitBounds,
    setLayoutProperty,
    addControl,
    addSource,
    addLayer,
    remove,
    triggerRepaint,
    setData,
    getSource,
    getLayer,
    getZoom,
    markerRemove,
    popupRemove,
    mapConstructor,
    setVehiclePose,
    setVehicleCategory,
    setVisible,
    setAnimating,
    createThreeVehicleLayer,
  };
});

vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

vi.mock("maplibre-gl", () => {
  class MockMap {
    private loadHandlers: Array<() => void> = [];
    constructor(options: unknown) {
      mapSpies.mapConstructor(options);
      setTimeout(() => {
        for (const cb of this.loadHandlers) {
          cb();
        }
      }, 0);
    }
    on(event: string, cb: () => void) {
      if (event === "load") {
        this.loadHandlers.push(cb);
      }
      return this;
    }
    addControl(...args: unknown[]) {
      mapSpies.addControl(...args);
      return this;
    }
    addSource(...args: unknown[]) {
      mapSpies.addSource(...args);
      return this;
    }
    addLayer(...args: unknown[]) {
      mapSpies.addLayer(...args);
      return this;
    }
    getSource(id: string) {
      return mapSpies.getSource(id);
    }
    getLayer(id: string) {
      return mapSpies.getLayer(id);
    }
    setLayoutProperty(...args: unknown[]) {
      mapSpies.setLayoutProperty(...args);
      return this;
    }
    easeTo(...args: unknown[]) {
      mapSpies.easeTo(...args);
      return this;
    }
    jumpTo(...args: unknown[]) {
      mapSpies.jumpTo(...args);
      return this;
    }
    fitBounds(...args: unknown[]) {
      mapSpies.fitBounds(...args);
      return this;
    }
    getZoom() {
      return mapSpies.getZoom();
    }
    getCanvas() {
      return document.createElement("canvas");
    }
    triggerRepaint() {
      mapSpies.triggerRepaint();
    }
    remove() {
      mapSpies.remove();
    }
  }

  class MockAttributionControl {
    constructor(public options?: unknown) {}
  }

  class MockNavigationControl {
    constructor(public options?: unknown) {}
  }

  class MockPopup {
    setDOMContent() {
      return this;
    }
    remove() {
      mapSpies.popupRemove();
    }
  }

  class MockMarker {
    setLngLat() {
      return this;
    }
    setPopup() {
      return this;
    }
    addTo() {
      return this;
    }
    remove() {
      mapSpies.markerRemove();
    }
  }

  class MockLngLatBounds {
    extend() {
      return this;
    }
  }

  return {
    Map: MockMap,
    AttributionControl: MockAttributionControl,
    NavigationControl: MockNavigationControl,
    Popup: MockPopup,
    Marker: MockMarker,
    LngLatBounds: MockLngLatBounds,
    default: {
      Map: MockMap,
      AttributionControl: MockAttributionControl,
      NavigationControl: MockNavigationControl,
      Popup: MockPopup,
      Marker: MockMarker,
      LngLatBounds: MockLngLatBounds,
    },
  };
});

vi.mock("@/lib/threeVehicleLayer", () => ({
  VOLTPATH_3D_VEHICLE_LAYER_ID: "voltpath-3d-vehicle",
  createThreeVehicleLayer: mapSpies.createThreeVehicleLayer,
}));

const MOCK_VEHICLES: VehicleSummary[] = [
  {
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
  },
  {
    id: 2,
    make: "Ather",
    model: "450X",
    variant: "3.7 kWh",
    model_year: 2024,
    market_country: "India",
    category: "two_wheeler",
    battery_capacity_kwh: 3.7,
    usable_battery_kwh: 3.4,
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
  },
  {
    id: 3,
    make: "Mahindra",
    model: "Treo Plus",
    variant: "SFT",
    model_year: 2024,
    market_country: "India",
    category: "three_wheeler",
    battery_capacity_kwh: 10.24,
    usable_battery_kwh: 9.5,
    claimed_range_km: 150,
    range_test_cycle: "ARAI",
    motor_power_kw: 8,
    curb_weight_kg: 380,
    drag_coefficient: null,
    frontal_area_m2: null,
    max_ac_kw: 1.5,
    max_dc_kw: null,
    supported_connectors: ["16A Socket"],
    model_3d_category: "three_wheeler",
    model_3d_asset_url: null,
    is_generic_3d_fallback: true,
    provenance_summary: {
      verified_count: 6,
      estimated_count: 0,
      unknown_count: 2,
      unavailable_count: 3,
      total_fields: 11,
    },
  },
];

const MOCK_VEHICLES_RESPONSE: VehicleListResponse = {
  items: MOCK_VEHICLES,
  total: MOCK_VEHICLES.length,
  limit: 100,
  offset: 0,
  available_facets: {
    categories: ["car", "two_wheeler", "three_wheeler"],
    market_countries: ["India"],
    connectors: ["CCS2", "Type 2", "Ather Grid", "16A Socket"],
  },
};

const MOCK_STATION_RAMANAGARA: ChargingStation = {
  id: 101,
  name: "Tata Power EZ Charge — Ramanagara NH275",
  operator: "Tata Power EZ Charge",
  city: "Ramanagara",
  state: "Karnataka",
  country: "India",
  latitude: 12.715,
  longitude: 77.281,
  address: "NH 275 Mysore Road, Ramanagara",
  access_type: "Public",
  static_provenance_status: "verified",
  source_url: "https://openchargemap.org/site/poi/101",
  source_type: "open_dataset",
  last_verified_at: "2026-01-15T00:00:00Z",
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
  distance_km: 48.2,
  route_progress_km: 50.1,
  compatibility_match: "exact",
  compatible_connectors: ["CCS2"],
};

const MOCK_STATION_MYSURU: ChargingStation = {
  id: 102,
  name: "Zeon Charging — Mysuru Ring Road",
  operator: "Zeon Charging",
  city: "Mysuru",
  state: "Karnataka",
  country: "India",
  latitude: 12.31,
  longitude: 76.65,
  address: "Outer Ring Road, Mysuru",
  access_type: "Public",
  static_provenance_status: "verified",
  source_url: "https://openchargemap.org/site/poi/102",
  source_type: "open_dataset",
  last_verified_at: "2026-01-10T00:00:00Z",
  connectors: [
    {
      id: 1002,
      connector_type: "Type 2",
      power_kw: 22,
      count: 1,
      provenance_status: "verified",
    },
  ],
  availability_status: "unknown",
  is_live_verified: false,
  last_live_check_at: null,
  live_status_disclosure:
    "Unverified / Unknown (Static data only — real-time occupancy is never fabricated).",
  compatible_connectors: ["Type 2"],
};

const MOCK_STATIONS_RESPONSE: StationListResponse = {
  items: [MOCK_STATION_RAMANAGARA, MOCK_STATION_MYSURU],
  total: 2,
  limit: 100,
  offset: 0,
  live_data_policy_notice:
    "Static station records are strictly separated from live availability; unverified chargers show Unknown.",
  attributions: ["Open Charge Map (CC BY 4.0)", "© OpenStreetMap contributors"],
};

const BLR_MYS_COORDS: number[][] = [
  [77.5946, 12.9716],
  [77.281, 12.715],
  [76.89, 12.52],
  [76.6394, 12.2958],
];

function makeRouteOption(
  strategy: RouteOption["strategy"],
  distance_km: number,
  duration_min: number,
  predicted_kwh: number,
  remaining_soc_percent: number,
  is_recommended = false
): RouteOption {
  return {
    strategy,
    is_recommended,
    shares_geometry_with: null,
    strategy_note: null,
    provider: "osrm",
    geometry: {
      type: "LineString",
      coordinates: BLR_MYS_COORDS,
    },
    distance_km,
    duration_min,
    average_speed_kmh: (distance_km / duration_min) * 60,
    elevation_available: false,
    elevation_gain_m: null,
    elevation_loss_m: null,
    elevation_profile: null,
    elevation_disclosure:
      "Elevation profile unavailable from OSRM public demo profile; flat baseline assumed.",
    predicted_kwh,
    wh_per_km: (predicted_kwh * 1000) / distance_km,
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
    battery_consumed_percent: 80 - remaining_soc_percent,
    remaining_soc_percent,
    remaining_range_km: 42,
    low_battery_warning: remaining_soc_percent <= 20,
    insufficient_battery: false,
    charging_stop_needed: true,
    charging_stops: [
      {
        station: MOCK_STATION_RAMANAGARA,
        route_progress_km: 50.1,
        detour_km: 0.4,
        projected_arrival_soc_percent: 58.5,
        recommended_charge_to_soc_percent: 80,
        estimated_charge_time_min: 14,
        charge_time_disclosure: null,
        recommendation_reason:
          "Projected destination SoC falls near buffer; CCS2 60 kW corridor stop available.",
      },
    ],
    corridor_station_count: 2,
    charging_warnings: ["Low battery safety buffer triggered along corridor."],
    warnings: [],
    assumptions_used: [],
    limitations_notice: "Deterministic longitudinal physics estimate.",
    attribution: "© OpenStreetMap contributors / OSRM",
  };
}

const MOCK_ROUTE_PLAN_RESPONSE: RoutePlanResponse = {
  vehicle_id: 1,
  vehicle_label: "Tata Nexon.ev",
  vehicle_category: "car",
  provider: "osrm",
  cached: true,
  recommended_strategy: "energy_efficient",
  attribution: "© OpenStreetMap contributors / OSRM",
  api_policy_notice:
    "OSRM public demo router cached in backend; deploy self-hosted OSRM for production.",
  routes: [
    makeRouteOption("shortest", 142.4, 165, 24.8, 15.1, false),
    makeRouteOption("fastest", 149.0, 142, 26.2, 11.4, false),
    makeRouteOption("energy_efficient", 145.2, 154, 23.4, 18.7, true),
    makeRouteOption("balanced", 145.8, 149, 24.1, 16.9, false),
  ],
};

const MOCK_GEOCODE_RESPONSE: GeocodeResponse = {
  query: "Mysuru",
  countrycodes: "in",
  cached: false,
  attribution: "© OpenStreetMap contributors (Nominatim)",
  results: [
    {
      place_id: "in-mys-1",
      display_name: "Mysuru, Mysuru district, Karnataka, India",
      lat: 12.2958,
      lon: 76.6394,
      location_type: "city",
      city: "Mysuru",
      state: "Karnataka",
      country: "India",
    },
  ],
};

const ORIGINAL_IS_SECURE_CONTEXT = Object.getOwnPropertyDescriptor(
  window,
  "isSecureContext"
);
const ORIGINAL_GEOLOCATION = Object.getOwnPropertyDescriptor(
  navigator,
  "geolocation"
);

function mockCanvasWebGLSupported(supported: boolean) {
  return vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(((contextId: string) => {
      if (
        supported &&
        (contextId === "webgl2" ||
          contextId === "webgl" ||
          contextId === "experimental-webgl")
      ) {
        return {} as WebGLRenderingContext;
      }
      return null;
    }) as typeof HTMLCanvasElement.prototype.getContext);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCanvasWebGLSupported(true);
  vi.spyOn(vehiclesApi, "fetchVehicles").mockResolvedValue(
    MOCK_VEHICLES_RESPONSE
  );
  vi.spyOn(navigationApi, "fetchChargingStations").mockResolvedValue(
    MOCK_STATIONS_RESPONSE
  );
  vi.spyOn(navigationApi, "geocodeIndiaLocation").mockResolvedValue(
    MOCK_GEOCODE_RESPONSE
  );
  vi.spyOn(navigationApi, "planEvRoutes").mockResolvedValue(
    MOCK_ROUTE_PLAN_RESPONSE
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (ORIGINAL_IS_SECURE_CONTEXT) {
    Object.defineProperty(window, "isSecureContext", ORIGINAL_IS_SECURE_CONTEXT);
  }
  if (ORIGINAL_GEOLOCATION) {
    Object.defineProperty(navigator, "geolocation", ORIGINAL_GEOLOCATION);
  }
});

describe("VoltPath /navigate 2D/3D India Navigation UI", () => {
  it("renders OSM attribution, VoltPath branding, and explicit generic 3D fallback labels across categories", async () => {
    const style2d = buildIndiaMapStyle("2d");
    const style3d = buildIndiaMapStyle("3d");
    expect(typeof style2d).toBe("object");
    expect(typeof style3d).toBe("object");

    render(<NavigateView />);

    await waitFor(() => {
      expect(
        screen.getByText(
          "3D Preview: Generic Car Model — exact vehicle 3D model unavailable"
        )
      ).toBeInTheDocument();
    });

    // Strict VoltPath branding + mandatory OSM attribution
    expect(screen.getByText(/VoltPath Smart EV Navigation/i)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
    expect(
      screen.getAllByText(/© OpenStreetMap contributors/i).length
    ).toBeGreaterThanOrEqual(1);

    await waitFor(() => {
      expect(mapSpies.mapConstructor).toHaveBeenCalledTimes(1);
    });

    const vehicleSelect = screen.getByLabelText("Select Electric Vehicle");

    // Switch to Two-Wheeler (Ather 450X)
    fireEvent.change(vehicleSelect, { target: { value: "2" } });
    expect(
      screen.getByText(
        "3D Preview: Generic Two-Wheeler Model — exact vehicle 3D model unavailable"
      )
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mapSpies.setVehicleCategory).toHaveBeenCalledWith(
        "two_wheeler",
        null
      );
    });

    // Switch to Three-Wheeler (Mahindra Treo Plus)
    fireEvent.change(vehicleSelect, { target: { value: "3" } });
    expect(
      screen.getByText(
        "3D Preview: Generic Three-Wheeler Model — exact vehicle 3D model unavailable"
      )
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mapSpies.setVehicleCategory).toHaveBeenCalledWith(
        "three_wheeler",
        null
      );
    });
  });

  it("supports India geocoding, 4-strategy route comparison, and strict static-vs-live charger honesty", async () => {
    render(<NavigateView />);

    await waitFor(() => {
      expect(
        screen.getByLabelText("Select Electric Vehicle")
      ).not.toBeDisabled();
    });

    const destInput = screen.getByLabelText("Destination location");
    fireEvent.change(destInput, { target: { value: "Mysuru" } });
    fireEvent.click(screen.getByRole("button", { name: "Search Destination" }));

    await waitFor(() => {
      expect(navigationApi.geocodeIndiaLocation).toHaveBeenCalledWith(
        "Mysuru",
        expect.objectContaining({ countrycodes: "in" })
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Plan EV Routes/i }));

    await waitFor(() => {
      expect(navigationApi.planEvRoutes).toHaveBeenCalledTimes(1);
    });

    const comparisonSection = screen.getByRole("region", {
      name: "Route Strategy Comparison",
    });
    expect(within(comparisonSection).getByText("Shortest")).toBeInTheDocument();
    expect(within(comparisonSection).getByText("Fastest")).toBeInTheDocument();
    expect(
      within(comparisonSection).getByText("Energy-Efficient")
    ).toBeInTheDocument();
    expect(within(comparisonSection).getByText("Balanced")).toBeInTheDocument();

    expect(
      within(comparisonSection).getAllByText("estimated — physics_model").length
    ).toBe(4);
    expect(
      within(comparisonSection).getByText(/145\.2 km/i)
    ).toBeInTheDocument();
    expect(
      within(comparisonSection).getByText(/23\.40 kWh/i)
    ).toBeInTheDocument();
    expect(within(comparisonSection).getByText(/18\.7%/i)).toBeInTheDocument();
    expect(
      within(comparisonSection).getAllByText(
        /Elevation profile unavailable from OSRM/i
      ).length
    ).toBeGreaterThanOrEqual(1);

    // Recommended stop & strict static vs live availability separation
    const recStops = screen.getByTestId("recommended-charging-stops");
    expect(
      within(recStops).getByText(/Tata Power EZ Charge — Ramanagara NH275/i)
    ).toBeInTheDocument();
    expect(within(recStops).getByText(/\+0\.4 km/i)).toBeInTheDocument();

    const inspector = screen.getByTestId("station-detail-inspector");
    const staticBlock = within(inspector).getByTestId(
      "station-static-metadata"
    );
    const liveBlock = within(inspector).getByTestId(
      "station-live-availability"
    );

    expect(
      within(staticBlock).getByText("Static Station Metadata")
    ).toBeInTheDocument();
    expect(within(staticBlock).getByText(/CCS2 • 60 kW/i)).toBeInTheDocument();

    expect(
      within(liveBlock).getByText("Verified Live Availability")
    ).toBeInTheDocument();
    expect(
      within(liveBlock).getByText("Live Status Unverified / Unknown")
    ).toBeInTheDocument();
    expect(
      within(liveBlock).getByText(
        /Unverified \/ Unknown \(Static data only — real-time occupancy is never fabricated\)/i
      )
    ).toBeInTheDocument();
  });

  it("toggles 2D/3D view mode and updates telemetry & 3D pose during Route Preview playback", async () => {
    render(<NavigateView />);

    await waitFor(() => {
      expect(
        screen.getByLabelText("Select Electric Vehicle")
      ).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: /Plan EV Routes/i }));

    await waitFor(() => {
      expect(screen.getByTestId("recommended-charging-stops")).toBeInTheDocument();
    });

    const btn2d = screen.getByRole("button", { name: "2D Map" });
    const btn3d = screen.getByRole("button", { name: "3D Map" });

    expect(btn3d).toHaveAttribute("aria-pressed", "true");
    expect(btn2d).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(btn2d);
    expect(btn2d).toHaveAttribute("aria-pressed", "true");
    expect(btn3d).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("india-map-canvas")).toHaveAttribute(
      "data-view-mode",
      "2d"
    );
    await waitFor(() => {
      expect(mapSpies.easeTo).toHaveBeenCalledWith(
        expect.objectContaining({ pitch: 0, bearing: 0 })
      );
      expect(mapSpies.setLayoutProperty).toHaveBeenCalledWith(
        "voltpath-3d-buildings",
        "visibility",
        "none"
      );
    });

    fireEvent.click(btn3d);
    expect(btn3d).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => {
      expect(mapSpies.easeTo).toHaveBeenCalledWith(
        expect.objectContaining({ pitch: 60 })
      );
      expect(mapSpies.setLayoutProperty).toHaveBeenCalledWith(
        "voltpath-3d-buildings",
        "visibility",
        "visible"
      );
    });

    // Speed multiplier & Route Preview scrubbing + play/pause
    const speed5x = screen.getByRole("button", { name: "5x" });
    fireEvent.click(speed5x);
    expect(speed5x).toHaveAttribute("aria-pressed", "true");

    const scrubber = screen.getByLabelText("Route preview progress");
    fireEvent.change(scrubber, { target: { value: "50" } });

    expect(screen.getByTestId("telemetry-distance-covered")).toHaveTextContent(
      "72.6 km"
    );
    expect(screen.getByTestId("telemetry-remaining-distance")).toHaveTextContent(
      "72.6 km"
    );
    expect(screen.getByTestId("telemetry-energy-used")).toHaveTextContent(
      "11.70 kWh"
    );
    expect(screen.getByTestId("telemetry-remaining-soc")).toHaveTextContent(
      "49.4%"
    );

    const playBtn = screen.getByRole("button", { name: /Play Preview/i });
    fireEvent.click(playBtn);
    expect(
      screen.getByRole("button", { name: /Pause Preview/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId("telemetry-speed")).not.toHaveTextContent(
      "0 km/h"
    );

    fireEvent.click(screen.getByRole("button", { name: /Pause Preview/i }));
    expect(
      screen.getByRole("button", { name: /Play Preview/i })
    ).toBeInTheDocument();

    expect(mapSpies.setVehiclePose).toHaveBeenCalled();
  });

  it("handles Live GPS watchPosition locally with zero API polling per tick and clean error fallback", async () => {
    Object.defineProperty(window, "isSecureContext", {
      value: true,
      configurable: true,
    });

    let successCb: PositionCallback | null = null;
    let errorCb: PositionErrorCallback | null = null;
    const watchPosition = vi.fn(
      (onSuccess: PositionCallback, onError?: PositionErrorCallback) => {
        successCb = onSuccess;
        errorCb = onError ?? null;
        return 42;
      }
    );
    const clearWatch = vi.fn();

    Object.defineProperty(navigator, "geolocation", {
      value: { watchPosition, clearWatch },
      configurable: true,
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { unmount } = render(<NavigateView />);

    await waitFor(() => {
      expect(
        screen.getByLabelText("Select Electric Vehicle")
      ).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole("button", { name: /Plan EV Routes/i }));

    await waitFor(() => {
      expect(navigationApi.planEvRoutes).toHaveBeenCalledTimes(1);
    });

    const planCountBeforeGps = vi.mocked(navigationApi.planEvRoutes).mock.calls
      .length;
    const geocodeCountBeforeGps = vi.mocked(navigationApi.geocodeIndiaLocation)
      .mock.calls.length;
    const fetchCountBeforeGps = fetchSpy.mock.calls.length;

    fireEvent.click(
      screen.getByRole("button", { name: /Start Live GPS Navigation/i })
    );

    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("live-gps-status-banner")).toBeInTheDocument();

    // Emit 3 sequential GPS ticks along Bengaluru -> Mysuru corridor
    const ticks = [
      { lat: 12.9716, lon: 77.5946, heading: 235, speed: 15 },
      { lat: 12.715, lon: 77.281, heading: 238, speed: 20 },
      { lat: 12.52, lon: 76.89, heading: 242, speed: 22 },
    ];

    for (const tick of ticks) {
      act(() => {
        successCb?.({
          coords: {
            latitude: tick.lat,
            longitude: tick.lon,
            accuracy: 8,
            altitude: null,
            altitudeAccuracy: null,
            heading: tick.heading,
            speed: tick.speed,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        } as GeolocationPosition);
      });
    }

    expect(
      screen.getByTestId("live-gps-status-banner")
    ).toHaveTextContent("3 updates");
    expect(screen.getByTestId("telemetry-speed")).toHaveTextContent("79 km/h");
    expect(
      Number.parseFloat(
        screen.getByTestId("telemetry-distance-covered").textContent ?? "0"
      )
    ).toBeGreaterThan(50);

    // Strictly zero routing/geocoding/fetch API calls during GPS ticks
    expect(navigationApi.planEvRoutes).toHaveBeenCalledTimes(
      planCountBeforeGps
    );
    expect(navigationApi.geocodeIndiaLocation).toHaveBeenCalledTimes(
      geocodeCountBeforeGps
    );
    expect(fetchSpy).toHaveBeenCalledTimes(fetchCountBeforeGps);

    // Trigger PERMISSION_DENIED error callback -> graceful alert + clearWatch
    act(() => {
      errorCb?.({
        code: 1,
        message: "User denied Geolocation",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError);
    });

    expect(clearWatch).toHaveBeenCalledWith(42);
    const alertBox = screen.getByTestId("gps-error-alert");
    expect(alertBox).toHaveAttribute("role", "alert");
    expect(alertBox).toHaveTextContent(/PERMISSION_DENIED/i);

    fireEvent.click(
      within(alertBox).getByRole("button", { name: /Return to Route Preview/i })
    );
    expect(screen.queryByTestId("gps-error-alert")).not.toBeInTheDocument();

    // Non-secure context blocks watchPosition cleanly
    Object.defineProperty(window, "isSecureContext", {
      value: false,
      configurable: true,
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Start Live GPS Navigation/i })
    );
    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("gps-error-alert")).toHaveTextContent(
      /secure context/i
    );

    unmount();
  });

  it("renders graceful 2D fallback panel when WebGL is unavailable in IndiaMapCanvas", () => {
    mockCanvasWebGLSupported(false);

    render(
      <IndiaMapCanvas
        viewMode="3d"
        routes={MOCK_ROUTE_PLAN_RESPONSE.routes}
        selectedStrategy="energy_efficient"
        stations={[MOCK_STATION_RAMANAGARA]}
        recommendedStops={MOCK_ROUTE_PLAN_RESPONSE.routes[2].charging_stops}
        vehiclePose={{ lon: 77.281, lat: 12.715, bearingDeg: 235 }}
        vehicleCategory="car"
        vehicleAssetUrl={null}
        followVehicle={false}
      />
    );

    const fallback = screen.getByTestId("map-webgl-fallback");
    expect(fallback).toBeInTheDocument();
    expect(fallback).toHaveTextContent(
      /WebGL 2D\/3D map rendering is unavailable/i
    );
    expect(fallback).toHaveTextContent(/145\.2 km/i);
    expect(fallback).toHaveTextContent(/Tata Power EZ Charge/i);
    expect(fallback).toHaveTextContent(/Live Unverified/i);
    expect(
      screen.getAllByText(/© OpenStreetMap contributors/i).length
    ).toBeGreaterThanOrEqual(1);
    expect(mapSpies.mapConstructor).not.toHaveBeenCalled();
  });
});
