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
import Navbar from "@/components/Navbar";
import { formatSpecValue } from "@/components/vehicles/ProvenanceBadge";
import VehicleExplorerView from "@/components/vehicles/VehicleExplorerView";
import { ALL_VEHICLE_CATEGORIES, type VehicleListResponse } from "@/types/vehicle";

const SAMPLE_RESPONSE: VehicleListResponse = {
  items: [
    {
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
    },
    {
      id: 3,
      make: "Mahindra",
      model: "Treo",
      variant: "SFT",
      model_year: 2024,
      market_country: "India",
      category: "three_wheeler",
      battery_capacity_kwh: 7.37,
      usable_battery_kwh: null,
      claimed_range_km: 141,
      range_test_cycle: "ARAI",
      motor_power_kw: 8,
      curb_weight_kg: 377,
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
    {
      id: 4,
      make: "BYD",
      model: "Atto 3",
      variant: "Extended Range",
      model_year: 2024,
      market_country: "India",
      category: "car",
      battery_capacity_kwh: 60.48,
      usable_battery_kwh: 59.0,
      claimed_range_km: 521,
      range_test_cycle: "ARAI",
      motor_power_kw: 150,
      curb_weight_kg: 1750,
      drag_coefficient: 0.29,
      frontal_area_m2: 2.52,
      max_ac_kw: 7.0,
      max_dc_kw: 80,
      supported_connectors: ["CCS2", "Type 2"],
      model_3d_category: "car",
      model_3d_asset_url: null,
      is_generic_3d_fallback: true,
      provenance_summary: {
        verified_count: 10,
        estimated_count: 1,
        unknown_count: 0,
        unavailable_count: 0,
        total_fields: 11,
      },
    },
    {
      id: 5,
      make: "Olectra",
      model: "K9",
      variant: "12m Electric",
      model_year: 2023,
      market_country: "India",
      category: "bus",
      battery_capacity_kwh: 324,
      usable_battery_kwh: null,
      claimed_range_km: 250,
      range_test_cycle: null,
      motor_power_kw: 250,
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
        verified_count: 5,
        estimated_count: 0,
        unknown_count: 4,
        unavailable_count: 2,
        total_fields: 11,
      },
    },
  ],
  total: 5,
  limit: 24,
  offset: 0,
  available_facets: {
    categories: ["car", "two_wheeler", "three_wheeler", "bus"],
    market_countries: ["India", "USA"],
    connectors: ["16A Socket", "Ather Grid", "CCS2", "Type 2"],
  },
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

describe("Global EV Explorer (/vehicles) and Provenance UI", () => {
  it("renders all 8 category buttons, vehicle cards, provenance counts, and honest Unknown values without VoltPath AI", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(SAMPLE_RESPONSE)
    );

    render(<VehicleExplorerView />);

    for (const category of ALL_VEHICLE_CATEGORIES) {
      expect(
        screen.getByRole("button", { name: category.label })
      ).toBeInTheDocument();
    }

    await waitFor(() => {
      expect(screen.getByText("Tata Nexon EV")).toBeInTheDocument();
    });

    expect(screen.getByText("Ather 450X")).toBeInTheDocument();
    expect(screen.getByText("Mahindra Treo")).toBeInTheDocument();

    // Ather 450X has null usable_battery_kwh and null max_dc_kw: must display Unknown, never "0 kWh" / "0 kW"
    const atherCard = screen
      .getByRole("heading", { name: "Ather 450X" })
      .closest("article");
    expect(atherCard).not.toBeNull();

    const atherScope = within(atherCard as HTMLElement);
    const atherSpecList = atherCard?.querySelector("dl");
    expect(atherSpecList).not.toBeNull();

    const specScope = within(atherSpecList as HTMLElement);
    expect(specScope.getAllByText("Unknown")).toHaveLength(2);
    expect(specScope.queryByText(/^0(\s|$)/)).not.toBeInTheDocument();
    expect(atherScope.getByText("5 Verified")).toBeInTheDocument();
    expect(atherScope.getByText("0 Estimated")).toBeInTheDocument();
    expect(atherScope.getByText("3 Unknown")).toBeInTheDocument();
    expect(atherScope.getByText("3 Unavailable")).toBeInTheDocument();
    expect(
      atherScope.getByText(/3D Model: Generic Two-Wheelers fallback/i)
    ).toBeInTheDocument();

    // Verify strict VoltPath branding
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("category pill click and search query update /api/v1/vehicles fetch parameters and Navbar routes EV Explorer to /vehicles", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("category=two_wheeler")) {
          return jsonResponse({
            ...SAMPLE_RESPONSE,
            items: SAMPLE_RESPONSE.items.filter(
              (item) => item.category === "two_wheeler"
            ),
            total: 1,
          });
        }
        return jsonResponse(SAMPLE_RESPONSE);
      });

    render(
      <>
        <Navbar />
        <VehicleExplorerView />
      </>
    );

    const explorerLink = screen.getByRole("link", { name: "EV Explorer" });
    expect(explorerLink).toHaveAttribute("href", "/vehicles");

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    const twoWheelerButton = screen.getByRole("button", {
      name: "Two-Wheelers",
    });
    fireEvent.click(twoWheelerButton);
    expect(twoWheelerButton).toHaveAttribute("aria-pressed", "true");

    const searchInput = screen.getByRole("searchbox", { name: "Search EVs" });
    fireEvent.change(searchInput, { target: { value: "Ather" } });

    await waitFor(() => {
      const requestedUrls = fetchSpy.mock.calls.map(([url]) => String(url));
      expect(
        requestedUrls.some(
          (url) =>
            url.includes("/api/v1/vehicles") &&
            url.includes("category=two_wheeler") &&
            url.includes("q=Ather")
        )
      ).toBe(true);
    });
  });

  it("enforces 2-4 EV selection in the Compare tray and builds /vehicles/compare?ids=... link", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(SAMPLE_RESPONSE)
    );

    render(<VehicleExplorerView />);

    await waitFor(() => {
      expect(screen.getByText("Tata Nexon EV")).toBeInTheDocument();
    });

    const compareButtons = screen.getAllByRole("button", { name: /^Compare$/ });
    expect(compareButtons).toHaveLength(5);

    // 1 selected -> prompt to select at least 2
    fireEvent.click(compareButtons[0]);
    expect(
      screen.getByText(/Select at least 2 EVs to compare/i)
    ).toBeInTheDocument();

    // 2 selected -> active compare link
    fireEvent.click(compareButtons[1]);
    const compareLink = screen.getByRole("link", {
      name: /Compare Selected \(2\)/i,
    });
    expect(compareLink).toHaveAttribute("href", "/vehicles/compare?ids=1,2");

    // Select 3rd and 4th, then attempt 5th -> enforces max 4 with clear hint
    fireEvent.click(compareButtons[2]);
    fireEvent.click(compareButtons[3]);
    expect(
      screen.getByRole("link", { name: /Compare Selected \(4\)/i })
    ).toHaveAttribute("href", "/vehicles/compare?ids=1,2,3,4");

    fireEvent.click(compareButtons[4]);
    expect(
      screen.getByText(/You can compare up to 4 EVs at once/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Compare Selected \(4\)/i })
    ).toHaveAttribute("href", "/vehicles/compare?ids=1,2,3,4");
  });

  it("renders actionable error alert and retry button on API failure with zero fake fallback EVs", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ detail: "EV database temporarily unreachable" }, 503)
      )
      .mockResolvedValueOnce(jsonResponse(SAMPLE_RESPONSE, 200));

    render(<VehicleExplorerView />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(
      screen.getByText(/EV database temporarily unreachable/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Tata Nexon EV")).not.toBeInTheDocument();
    expect(screen.queryByText("Ather 450X")).not.toBeInTheDocument();

    const retryButton = screen.getByRole("button", { name: /Retry/i });
    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Tata Nexon EV")).toBeInTheDocument();
    });
  });

  it("formatSpecValue preserves Unknown/Unavailable honesty without inventing zeros", () => {
    expect(formatSpecValue(null, "kWh")).toBe("Unknown");
    expect(formatSpecValue(undefined, "kW", "unavailable")).toBe("Unavailable");
    expect(formatSpecValue([], undefined, "unknown")).toBe("Unknown");
    expect(formatSpecValue(465, "km")).toBe("465 km");
    expect(formatSpecValue(40.5, "kWh")).toBe("40.5 kWh");
    expect(formatSpecValue(0.29)).toBe("0.29");
    expect(formatSpecValue(["CCS2", "Type 2"])).toBe("CCS2, Type 2");
  });
});
