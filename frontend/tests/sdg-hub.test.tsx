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
import SdgHubPage, { metadata as sdgHubMetadata } from "@/app/sdg-hub/page";
import SdgHubView from "@/components/sdg/SdgHubView";
import { AUTH_TOKEN_STORAGE_KEY, AuthProvider } from "@/context/AuthContext";
import * as authApi from "@/lib/authApi";
import * as sdgApi from "@/lib/sdgApi";
import type { UserProfile } from "@/types/auth";
import type {
  SDGCollaborationItem,
  SDGCollaborationListResponse,
  SDGFacets,
  SDGPartnerItem,
  SDGPartnerListResponse,
} from "@/types/sdg";

vi.mock("@/lib/authApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authApi")>(
    "@/lib/authApi"
  );
  return {
    ...actual,
    fetchCurrentUser: vi.fn(),
  };
});

vi.mock("@/lib/sdgApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/sdgApi")>(
    "@/lib/sdgApi"
  );
  return {
    ...actual,
    fetchSdgPartners: vi.fn(),
    fetchSdgPartnerDetail: vi.fn(),
    createSdgPartner: vi.fn(),
    fetchSdgCollaborations: vi.fn(),
    createSdgCollaboration: vi.fn(),
    updateSdgCollaborationStatus: vi.fn(),
    deleteSdgCollaboration: vi.fn(),
  };
});

const DEFAULT_FACETS: SDGFacets = {
  sectors: ["university", "charging_provider", "renewable_energy", "fleet_operator"],
  sdg_focus_areas: [
    "open_telemetry_research",
    "charging_infrastructure",
    "clean_energy_grid",
    "fleet_electrification",
  ],
  countries: ["Germany", "India"],
  verification_statuses: ["pending", "verified"],
  collaboration_types: ["research_data", "pilot_deployment"],
  collaboration_statuses: ["open", "in_progress"],
};

const PARTNER_UNIVERSITY_SAMPLE: SDGPartnerItem = {
  id: 1,
  owner_user_id: null,
  organization_name: "Deccan Institute of Mobility & Power Lab (Sample)",
  sector: "university",
  sdg_focus_area: "open_telemetry_research",
  country: "India",
  city: "Hyderabad",
  website_url: "https://example.org/deccan-mobility",
  contact_email: "deccan-lab@example.org",
  description:
    "Curated sample university partner researching open EV drive-cycle telemetry.",
  verification_status: "verified",
  is_seed_sample: true,
  collaboration_count: 1,
  created_at: "2026-12-01T00:00:00Z",
};

const PARTNER_CHARGING_PENDING: SDGPartnerItem = {
  id: 2,
  owner_user_id: null,
  organization_name: "Bharati Corridor Charge Collective (Sample)",
  sector: "charging_provider",
  sdg_focus_area: "charging_infrastructure",
  country: "India",
  city: "Bengaluru",
  website_url: "javascript:alert(1)",
  contact_email: "charge-sample@example.org",
  description:
    "Curated sample charging provider modeling interoperable CCS2 highway stations.",
  verification_status: "pending",
  is_seed_sample: true,
  collaboration_count: 0,
  created_at: "2026-12-02T00:00:00Z",
};

const COLLAB_SAMPLE: SDGCollaborationItem = {
  id: 101,
  partner_id: 1,
  partner_organization_name: "Deccan Institute of Mobility & Power Lab (Sample)",
  created_by_user_id: null,
  title: "Open 2W & 3W Highway Telemetry Dataset Initiative",
  summary:
    "Seeking OEM and fleet partners to benchmark real-world Wh/km energy usage across Indian corridors.",
  sector: "university",
  sdg_focus_area: "open_telemetry_research",
  collaboration_type: "research_data",
  region_focus: "South India",
  status: "open",
  contact_email: "telemetry-study@example.org",
  external_url: "https://example.org/open-telemetry",
  is_seed_sample: true,
  created_at: "2026-12-02T10:00:00Z",
};

const COLLAB_USER_OWNED: SDGCollaborationItem = {
  id: 102,
  partner_id: null,
  partner_organization_name: null,
  created_by_user_id: 21,
  title: "Last-Mile E-Auto Charging Solar Pilot",
  summary: "Co-designing daytime rooftop solar charging hubs for urban 3-wheeler fleets.",
  sector: "fleet_operator",
  sdg_focus_area: "fleet_electrification",
  collaboration_type: "pilot_deployment",
  region_focus: "Delhi NCR",
  status: "open",
  contact_email: "driver@voltpath.org",
  external_url: null,
  is_seed_sample: false,
  created_at: "2026-12-03T12:00:00Z",
};

const REGULAR_USER: UserProfile = {
  id: 21,
  email: "driver@voltpath.org",
  full_name: "Asha Researcher",
  role: "user",
  is_active: true,
  created_at: "2026-12-01T00:00:00Z",
};

const PARTNER_USER: UserProfile = {
  id: 42,
  email: "partner@voltpath.org",
  full_name: "Vikram Grid Lead",
  role: "partner",
  is_active: true,
  created_at: "2026-12-01T00:00:00Z",
};

function makePartnerListResponse(items: SDGPartnerItem[]): SDGPartnerListResponse {
  return {
    items,
    total: items.length,
    limit: 24,
    offset: 0,
    available_facets: DEFAULT_FACETS,
  };
}

function makeCollabListResponse(
  items: SDGCollaborationItem[]
): SDGCollaborationListResponse {
  return {
    items,
    total: items.length,
    limit: 24,
    offset: 0,
    available_facets: DEFAULT_FACETS,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();

  vi.mocked(sdgApi.fetchSdgPartners).mockImplementation(async (params = {}) => {
    const allPartners = [PARTNER_UNIVERSITY_SAMPLE, PARTNER_CHARGING_PENDING];
    const filtered = params.sector
      ? allPartners.filter((item) => item.sector === params.sector)
      : allPartners;
    return makePartnerListResponse(filtered);
  });

  vi.mocked(sdgApi.fetchSdgCollaborations).mockImplementation(async (params = {}) => {
    const allCollabs = [COLLAB_SAMPLE, COLLAB_USER_OWNED];
    const filtered = allCollabs.filter((item) => {
      if (params.sector && item.sector !== params.sector) return false;
      if (params.status && item.status !== params.status) return false;
      return true;
    });
    return makeCollabListResponse(filtered);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("VoltPath SDG 17 Collaboration Hub (/sdg-hub)", () => {
  it("supports public browsing, sector filtering, safe links, and honest sample/verification badges", async () => {
    render(<SdgHubView />);

    await waitFor(() => {
      expect(
        screen.getByText("Deccan Institute of Mobility & Power Lab (Sample)")
      ).toBeInTheDocument();
    });

    const partnerCard1 = screen.getByTestId("partner-card-1");
    const partnerCard2 = screen.getByTestId("partner-card-2");

    expect(
      within(partnerCard1).getByText("Sample Directory Profile")
    ).toBeInTheDocument();
    expect(within(partnerCard1).getByText("Verified Partner")).toBeInTheDocument();

    expect(
      within(partnerCard2).getByText("Sample Directory Profile")
    ).toBeInTheDocument();
    expect(
      within(partnerCard2).getByText("Pending Admin Verification")
    ).toBeInTheDocument();

    expect(
      within(screen.getByTestId("collab-card-101")).getByText("Sample Initiative")
    ).toBeInTheDocument();

    const safeLink = within(partnerCard1).getByRole("link", {
      name: /^Website$/i,
    });
    expect(safeLink).toHaveAttribute("href", "https://example.org/deccan-mobility");
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");

    const allLinks = screen.getAllByRole("link");
    for (const anchor of allLinks) {
      expect(anchor.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
    }

    const sectorSelect = screen.getByLabelText("Sector");
    fireEvent.change(sectorSelect, { target: { value: "university" } });

    await waitFor(() => {
      expect(sdgApi.fetchSdgPartners).toHaveBeenCalledWith(
        expect.objectContaining({ sector: "university" }),
        expect.any(AbortSignal)
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByText("Bharati Corridor Charge Collective (Sample)")
      ).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /reset filters/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Bharati Corridor Charge Collective (Sample)")
      ).toBeInTheDocument();
    });
  });

  it("shows guest Sign In CTA to /auth?next=/sdg-hub without direct submission forms", async () => {
    render(<SdgHubView />);

    await waitFor(() => {
      expect(
        screen.getByText("Deccan Institute of Mobility & Power Lab (Sample)")
      ).toBeInTheDocument();
    });

    expect(screen.getByRole("link", { name: /^Sign In$/i })).toHaveAttribute(
      "href",
      "/auth?next=/sdg-hub"
    );
    expect(
      screen.getByRole("link", { name: /Register Account/i })
    ).toHaveAttribute("href", "/register?mode=register&next=/sdg-hub");
    expect(
      screen.queryByRole("button", { name: /Publish Collaboration Request/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Register Partner Profile/i })
    ).not.toBeInTheDocument();
  });

  it("lets standard user accounts publish collaborations and manage owned initiatives while guiding partner-only registration", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "user-jwt-token");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(REGULAR_USER);
    vi.mocked(sdgApi.createSdgCollaboration).mockResolvedValue({
      id: 205,
      partner_id: null,
      partner_organization_name: null,
      created_by_user_id: REGULAR_USER.id,
      title: "Pune-Mumbai Corridor Charging Grid Study",
      summary: "Evaluating transformer peak capacity along NH-48 rest stops.",
      sector: "research_institute",
      sdg_focus_area: "clean_energy_grid",
      collaboration_type: "research_data",
      region_focus: "Maharashtra",
      status: "open",
      contact_email: "asha@voltpath.org",
      external_url: null,
      is_seed_sample: false,
      created_at: "2026-12-04T02:00:00Z",
    });
    vi.mocked(sdgApi.updateSdgCollaborationStatus).mockResolvedValue({
      ...COLLAB_USER_OWNED,
      status: "in_progress",
    });
    vi.mocked(sdgApi.deleteSdgCollaboration).mockResolvedValue(undefined);

    const { container } = render(
      <AuthProvider>
        <SdgHubView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Publish Collaboration Request/i })
      ).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Organization directory profiles require a/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Register Partner Profile/i })
    ).not.toBeInTheDocument();

    const collabForm = container.querySelector(
      "#publish-collaboration"
    ) as HTMLElement;
    expect(collabForm).not.toBeNull();

    fireEvent.change(within(collabForm).getByLabelText("Initiative Title"), {
      target: { value: "Pune-Mumbai Corridor Charging Grid Study" },
    });
    fireEvent.change(within(collabForm).getByLabelText(/Summary & Goals/i), {
      target: {
        value: "Evaluating transformer peak capacity along NH-48 rest stops.",
      },
    });
    fireEvent.change(within(collabForm).getByLabelText("Target Sector"), {
      target: { value: "research_institute" },
    });
    fireEvent.change(within(collabForm).getByLabelText("SDG 17 Focus Area"), {
      target: { value: "clean_energy_grid" },
    });
    fireEvent.change(within(collabForm).getByLabelText("Region Focus"), {
      target: { value: "Maharashtra" },
    });
    fireEvent.change(
      within(collabForm).getByLabelText("Contact Email (optional)"),
      {
        target: { value: "asha@voltpath.org" },
      }
    );

    fireEvent.click(
      within(collabForm).getByRole("button", {
        name: /Publish Collaboration Request/i,
      })
    );

    await waitFor(() => {
      expect(sdgApi.createSdgCollaboration).toHaveBeenCalledWith(
        "user-jwt-token",
        expect.objectContaining({
          title: "Pune-Mumbai Corridor Charging Grid Study",
          summary: "Evaluating transformer peak capacity along NH-48 rest stops.",
          sector: "research_institute",
          sdg_focus_area: "clean_energy_grid",
          region_focus: "Maharashtra",
          contact_email: "asha@voltpath.org",
        })
      );
      expect(
        screen.getByText(/Published SDG 17 collaboration request/i)
      ).toBeInTheDocument();
    });

    const ownedCard = screen.getByTestId(`collab-card-${COLLAB_USER_OWNED.id}`);
    fireEvent.change(within(ownedCard).getByLabelText("Update Status"), {
      target: { value: "in_progress" },
    });

    await waitFor(() => {
      expect(sdgApi.updateSdgCollaborationStatus).toHaveBeenCalledWith(
        "user-jwt-token",
        COLLAB_USER_OWNED.id,
        "in_progress"
      );
      expect(
        screen.getByText(/Updated "Last-Mile E-Auto Charging Solar Pilot" status/i)
      ).toBeInTheDocument();
    });

    const refreshedOwnedCard = screen.getByTestId(
      `collab-card-${COLLAB_USER_OWNED.id}`
    );
    const deleteButton = within(refreshedOwnedCard).getByRole("button", {
      name: /Delete/i,
    });
    await waitFor(() => {
      expect(deleteButton).toBeEnabled();
    });
    fireEvent.click(deleteButton);
    await waitFor(() => {
      expect(sdgApi.deleteSdgCollaboration).toHaveBeenCalledWith(
        "user-jwt-token",
        COLLAB_USER_OWNED.id
      );
    });
  });

  it("lets partner accounts register new partner organization profiles starting as pending", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "partner-jwt-token");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(PARTNER_USER);
    vi.mocked(sdgApi.createSdgPartner).mockResolvedValue({
      id: 55,
      owner_user_id: PARTNER_USER.id,
      organization_name: "SolarVolt Highway Microgrids",
      sector: "renewable_energy",
      sdg_focus_area: "clean_energy_grid",
      country: "India",
      city: "Jaipur",
      website_url: "https://solarvolt.example.org",
      contact_email: "partnerships@solarvolt.example.org",
      description:
        "Solar canopy + BESS fast-charging sites across Rajasthan corridors.",
      verification_status: "pending",
      is_seed_sample: false,
      collaboration_count: 0,
      created_at: "2026-12-04T03:00:00Z",
    });

    const { container } = render(
      <AuthProvider>
        <SdgHubView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: /Register Partner Organization Profile/i,
        })
      ).toBeInTheDocument();
    });

    const partnerForm = container.querySelector("#register-partner") as HTMLElement;
    expect(partnerForm).not.toBeNull();

    expect(
      within(partnerForm).getByText(/New partner organization profiles start as/i)
    ).toBeInTheDocument();

    fireEvent.change(within(partnerForm).getByLabelText("Organization Name"), {
      target: { value: "SolarVolt Highway Microgrids" },
    });
    fireEvent.change(within(partnerForm).getByLabelText("Organization Sector"), {
      target: { value: "renewable_energy" },
    });
    fireEvent.change(
      within(partnerForm).getByLabelText("Primary SDG 17 Focus Area"),
      {
        target: { value: "clean_energy_grid" },
      }
    );
    fireEvent.change(within(partnerForm).getByLabelText("City (optional)"), {
      target: { value: "Jaipur" },
    });
    fireEvent.change(
      within(partnerForm).getByLabelText("Website URL (optional)"),
      {
        target: { value: "https://solarvolt.example.org" },
      }
    );
    fireEvent.change(
      within(partnerForm).getByLabelText("Contact Email (optional)"),
      {
        target: { value: "partnerships@solarvolt.example.org" },
      }
    );
    fireEvent.change(
      within(partnerForm).getByLabelText("Organization Description"),
      {
        target: {
          value:
            "Solar canopy + BESS fast-charging sites across Rajasthan corridors.",
        },
      }
    );

    fireEvent.click(
      within(partnerForm).getByRole("button", {
        name: /Register Partner Profile/i,
      })
    );

    await waitFor(() => {
      expect(sdgApi.createSdgPartner).toHaveBeenCalledWith(
        "partner-jwt-token",
        expect.objectContaining({
          organization_name: "SolarVolt Highway Microgrids",
          sector: "renewable_energy",
          sdg_focus_area: "clean_energy_grid",
          country: "India",
          city: "Jaipur",
          website_url: "https://solarvolt.example.org",
          contact_email: "partnerships@solarvolt.example.org",
          description:
            "Solar canopy + BESS fast-charging sites across Rajasthan corridors.",
        })
      );
    });
  });

  it("enforces strict VoltPath branding without VoltPath AI across /sdg-hub page and metadata", async () => {
    expect(String(sdgHubMetadata.title ?? "")).toContain("VoltPath");
    expect(String(sdgHubMetadata.title ?? "")).not.toMatch(/VoltPath\s+AI/i);
    expect(String(sdgHubMetadata.description ?? "")).not.toMatch(
      /VoltPath\s+AI/i
    );

    render(<SdgHubPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: /VoltPath SDG 17 Collaboration Hub/i,
        })
      ).toBeInTheDocument();
    });

    expect(document.body.textContent ?? "").toContain("VoltPath");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });
});
