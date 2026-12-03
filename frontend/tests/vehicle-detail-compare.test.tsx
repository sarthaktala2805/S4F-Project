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
import VehicleComparisonMatrix from "@/components/vehicles/VehicleComparisonMatrix";
import VehicleDetailView from "@/components/vehicles/VehicleDetailView";
import type {
  ComparisonFieldMeta,
  VehicleCompareResponse,
  VehicleDetail,
} from "@/types/vehicle";

const TATA_NEXON_DETAIL: VehicleDetail = {
  id: 1,
  make: "Tata",
  model: "Nexon EV",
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
  created_at: "2025-02-15T10:00:00Z",
  provenance_summary: {
    verified_count: 8,
    estimated_count: 2,
    unknown_count: 1,
    unavailable_count: 0,
    total_fields: 11,
  },
  provenance_records: [
    {
      id: 101,
      field_name: "battery_capacity_kwh",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: "Official Tata.ev Nexon.ev LR brochure.",
    },
    {
      id: 102,
      field_name: "usable_battery_kwh",
      provenance_status: "estimated",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "physics_derived",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: "Usable buffer estimated from gross pack rating.",
    },
    {
      id: 103,
      field_name: "claimed_range_km",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "gov_homologation",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 104,
      field_name: "range_test_cycle",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "gov_homologation",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 105,
      field_name: "motor_power_kw",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 106,
      field_name: "curb_weight_kg",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 107,
      field_name: "drag_coefficient",
      provenance_status: "estimated",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "open_dataset",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 108,
      field_name: "frontal_area_m2",
      provenance_status: "unknown",
      source_url: null,
      source_type: null,
      market_country: "India",
      model_year: 2024,
      last_verified_at: null,
      notes: null,
    },
    {
      id: 109,
      field_name: "max_ac_kw",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 110,
      field_name: "max_dc_kw",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
    {
      id: 111,
      field_name: "supported_connectors",
      provenance_status: "verified",
      source_url: "https://ev.tatamotors.com/nexon-ev",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-15T00:00:00Z",
      notes: null,
    },
  ],
};

const ATHER_450X_DETAIL: VehicleDetail = {
  id: 2,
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
  created_at: "2025-02-15T10:00:00Z",
  provenance_summary: {
    verified_count: 7,
    estimated_count: 0,
    unknown_count: 3,
    unavailable_count: 1,
    total_fields: 11,
  },
  provenance_records: [
    {
      id: 201,
      field_name: "battery_capacity_kwh",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: "OEM specification sheet for 3.7 kWh battery pack.",
    },
    {
      id: 202,
      field_name: "usable_battery_kwh",
      provenance_status: "unknown",
      source_url: null,
      source_type: null,
      market_country: "India",
      model_year: 2024,
      last_verified_at: null,
      notes: "OEM does not publish usable net kWh separately.",
    },
    {
      id: 203,
      field_name: "claimed_range_km",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "gov_homologation",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: null,
    },
    {
      id: 204,
      field_name: "range_test_cycle",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "gov_homologation",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: null,
    },
    {
      id: 205,
      field_name: "motor_power_kw",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: null,
    },
    {
      id: 206,
      field_name: "curb_weight_kg",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: null,
    },
    {
      id: 207,
      field_name: "drag_coefficient",
      provenance_status: "unknown",
      source_url: null,
      source_type: null,
      market_country: "India",
      model_year: 2024,
      last_verified_at: null,
      notes: "Aerodynamic Cd not disclosed by OEM.",
    },
    {
      id: 208,
      field_name: "frontal_area_m2",
      provenance_status: "unknown",
      source_url: null,
      source_type: null,
      market_country: "India",
      model_year: 2024,
      last_verified_at: null,
      notes: null,
    },
    {
      id: 209,
      field_name: "max_ac_kw",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "manufacturer_brochure",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: null,
    },
    {
      id: 210,
      field_name: "max_dc_kw",
      provenance_status: "unavailable",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: "DC fast charging hardware is not applicable on this scooter.",
    },
    {
      id: 211,
      field_name: "supported_connectors",
      provenance_status: "verified",
      source_url: "https://www.atherenergy.com/450x",
      source_type: "oem_spec",
      market_country: "India",
      model_year: 2024,
      last_verified_at: "2025-02-20T00:00:00Z",
      notes: null,
    },
  ],
};

const SAMPLE_COMPARISON_FIELDS: ComparisonFieldMeta[] = [
  { field_name: "battery_capacity_kwh", label: "Battery Capacity", unit: "kWh", group: "battery" },
  { field_name: "usable_battery_kwh", label: "Usable Battery Capacity", unit: "kWh", group: "battery" },
  { field_name: "claimed_range_km", label: "Claimed Range", unit: "km", group: "battery" },
  { field_name: "range_test_cycle", label: "Range Test Cycle", unit: null, group: "battery" },
  { field_name: "motor_power_kw", label: "Motor Power", unit: "kW", group: "performance" },
  { field_name: "curb_weight_kg", label: "Curb Weight", unit: "kg", group: "performance" },
  { field_name: "drag_coefficient", label: "Drag Coefficient (Cd)", unit: null, group: "aerodynamics" },
  { field_name: "frontal_area_m2", label: "Frontal Area", unit: "m²", group: "aerodynamics" },
  { field_name: "max_ac_kw", label: "Max AC Charging Power", unit: "kW", group: "charging" },
  { field_name: "max_dc_kw", label: "Max DC Charging Power", unit: "kW", group: "charging" },
  { field_name: "supported_connectors", label: "Supported Connectors", unit: null, group: "charging" },
];

const SAMPLE_COMPARE_RESPONSE: VehicleCompareResponse = {
  vehicles: [TATA_NEXON_DETAIL, ATHER_450X_DETAIL],
  comparison_fields: SAMPLE_COMPARISON_FIELDS,
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("VehicleDetailView, VehicleComparisonMatrix & Home CTA", () => {
  it("VehicleDetailView renders per-spec provenance badges, citation URLs, 3D fallback notice, and honest Unknown/Unavailable values", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(ATHER_450X_DETAIL));
    vi.stubGlobal("fetch", fetchMock);

    render(<VehicleDetailView vehicleId="2" />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: /Ather 450X 3\.7 kWh/i })
      ).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/api/v1/vehicles/2",
      expect.objectContaining({ method: "GET" })
    );

    // 3D fallback notice (REQ-20)
    expect(
      screen.getByText(/Generic two_wheeler 3D model fallback/i)
    ).toBeInTheDocument();

    // Verified row with clickable Source Citation
    const batteryRow = screen
      .getByText("Battery Capacity")
      .closest("tr") as HTMLTableRowElement;
    expect(batteryRow).not.toBeNull();
    expect(within(batteryRow).getByText("3.7 kWh")).toBeInTheDocument();
    expect(within(batteryRow).getByText("Verified")).toBeInTheDocument();
    expect(within(batteryRow).getByText("OEM Spec")).toBeInTheDocument();
    const citationLink = within(batteryRow).getByRole("link", {
      name: /source citation/i,
    });
    expect(citationLink).toHaveAttribute(
      "href",
      "https://www.atherenergy.com/450x"
    );

    // Null drag_coefficient renders honestly as Unknown (never 0) with Unknown badge
    const dragRow = screen
      .getByText("Drag Coefficient (Cd)")
      .closest("tr") as HTMLTableRowElement;
    expect(dragRow).not.toBeNull();
    expect(within(dragRow).getAllByText("Unknown")).toHaveLength(2);
    expect(within(dragRow).getByText("No source citation")).toBeInTheDocument();

    // Null max_dc_kw renders honestly as Unavailable with Unavailable badge
    const dcRow = screen
      .getByText("Max DC Fast Charging Power")
      .closest("tr") as HTMLTableRowElement;
    expect(dcRow).not.toBeNull();
    expect(within(dcRow).getAllByText("Unavailable")).toHaveLength(2);

    // Navigation back to /vehicles
    const explorerLinks = screen.getAllByRole("link", {
      name: /global ev explorer|compare with other evs in explorer/i,
    });
    expect(
      explorerLinks.some((link) => link.getAttribute("href") === "/vehicles")
    ).toBe(true);

    // Strict branding
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("VehicleDetailView renders 404 not-found cleanly with link back to /vehicles", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ detail: "Vehicle 9999 not found" }, 404)
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<VehicleDetailView vehicleId="9999" />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: /Vehicle Not Found/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/Vehicle 9999 not found/i)).toBeInTheDocument();
    const backLink = screen.getByRole("link", {
      name: /Back to Global EV Explorer/i,
    });
    expect(backLink).toHaveAttribute("href", "/vehicles");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("VehicleComparisonMatrix renders side-by-side matrix with per-cell provenance badges for 2 vehicles", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(SAMPLE_COMPARE_RESPONSE));
    vi.stubGlobal("fetch", fetchMock);

    render(<VehicleComparisonMatrix vehicleIds={[1, 2]} />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: /Side-by-Side EV Comparison/i,
        })
      ).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/api/v1/vehicles/compare?ids=1,2",
      expect.objectContaining({ method: "GET" })
    );

    const table = screen.getByRole("table");
    expect(
      within(table).getByText("Tata Nexon EV Empowered+ LR")
    ).toBeInTheDocument();
    expect(within(table).getByText("Ather 450X 3.7 kWh")).toBeInTheDocument();

    // Battery row verifies both values and provenance badges
    const batteryRow = within(table)
      .getByText("Battery Capacity")
      .closest("tr") as HTMLTableRowElement;
    expect(within(batteryRow).getByText("40.5 kWh")).toBeInTheDocument();
    expect(within(batteryRow).getByText("3.7 kWh")).toBeInTheDocument();
    expect(within(batteryRow).getAllByText("Verified")).toHaveLength(2);

    const sourceLinks = within(batteryRow).getAllByRole("link", {
      name: /source/i,
    });
    expect(
      sourceLinks.some(
        (link) => link.getAttribute("href") === "https://www.atherenergy.com/450x"
      )
    ).toBe(true);

    // DC Fast Charging row compares Tata (50 kW Verified) vs Ather (Unavailable)
    const dcRow = within(table)
      .getByText("Max DC Charging Power")
      .closest("tr") as HTMLTableRowElement;
    expect(within(dcRow).getByText("50 kW")).toBeInTheDocument();
    expect(within(dcRow).getByText("Verified")).toBeInTheDocument();
    expect(within(dcRow).getAllByText("Unavailable")).toHaveLength(2);

    // Frontal Area row shows Unknown honestly for missing values
    const areaRow = within(table)
      .getByText("Frontal Area")
      .closest("tr") as HTMLTableRowElement;
    expect(within(areaRow).getAllByText("Unknown").length).toBeGreaterThanOrEqual(2);

    // Full Specs links point to /vehicles/[id]
    const fullSpecsLinks = within(table).getAllByRole("link", {
      name: /Full Specs/i,
    });
    expect(fullSpecsLinks[0]).toHaveAttribute("href", "/vehicles/1");
    expect(fullSpecsLinks[1]).toHaveAttribute("href", "/vehicles/2");

    // Removing 1 of 2 remaining vehicles drops below 2 and shows guidance without breaking
    fireEvent.click(
      within(table).getByRole("button", { name: /Remove Tata Nexon EV/i })
    );
    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: /Select 2 to 4 EVs to Compare/i,
        })
      ).toBeInTheDocument();
    });

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("VehicleComparisonMatrix guards invalid <2 vehicle selection without firing fetch", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<VehicleComparisonMatrix vehicleIds={[1]} />);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /Select 2 to 4 EVs to Compare/i,
      })
    ).toBeInTheDocument();

    const explorerLink = screen.getByRole("link", {
      name: /Select 2–4 EVs in Explorer/i,
    });
    expect(explorerLink).toHaveAttribute("href", "/vehicles");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("HomePage links EV Explorer pillar card directly to /vehicles with VoltPath branding intact", () => {
    render(<HomePage />);

    const explorerCta = screen.getByRole("link", {
      name: /Explore Global EV Database/i,
    });
    expect(explorerCta).toHaveAttribute("href", "/vehicles");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });
});
