import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import Navbar from "@/components/Navbar";
import { AUTH_TOKEN_STORAGE_KEY, AuthProvider } from "@/context/AuthContext";
import { fetchCurrentUser } from "@/lib/authApi";
import type { UserProfile } from "@/types/auth";

vi.mock("@/lib/authApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authApi")>(
    "@/lib/authApi"
  );
  return {
    ...actual,
    fetchCurrentUser: vi.fn(),
  };
});

const SAMPLE_DRIVER_USER: UserProfile = {
  id: 101,
  email: "driver@voltpath.org",
  full_name: "Aarav Mehta",
  role: "user",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

const SAMPLE_ADMIN_USER: UserProfile = {
  id: 102,
  email: "admin@voltpath.org",
  full_name: "Priya Nair",
  role: "admin",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("VoltPath branding and navigation", () => {
  it("Navbar renders VoltPath branding and official emblem without VoltPath AI", () => {
    render(<Navbar />);

    const emblem = screen.getByRole("img", { name: /voltpath/i });
    expect(emblem).toHaveAttribute("src", "/VoltPath_Neon_Emblem.png");
    expect(screen.getByText("VoltPath")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/#overview"
    );
    expect(screen.getByRole("link", { name: "EV Explorer" })).toHaveAttribute(
      "href",
      "/vehicles"
    );
    expect(screen.getByRole("link", { name: "Energy Estimator" })).toHaveAttribute(
      "href",
      "/estimate"
    );
    expect(screen.getByRole("link", { name: "Navigate" })).toHaveAttribute(
      "href",
      "/navigate"
    );
    expect(screen.getByRole("link", { name: "SDG 17 Hub" })).toHaveAttribute(
      "href",
      "/sdg-hub"
    );
    expect(screen.getByRole("link", { name: "Sign In" })).toHaveAttribute(
      "href",
      "/auth"
    );
    expect(screen.queryByRole("link", { name: "Dashboard" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("Navbar mobile menu toggles navigation state cleanly", () => {
    render(<Navbar />);

    const toggleButton = screen.getByRole("button", {
      name: /toggle navigation menu/i,
    });

    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("mobile-navigation-menu")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "EV Explorer" })).toHaveLength(1);

    fireEvent.click(toggleButton);

    expect(toggleButton).toHaveAttribute("aria-expanded", "true");
    const mobileMenu = screen.getByTestId("mobile-navigation-menu");
    expect(mobileMenu).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "EV Explorer" })).toHaveLength(2);
    expect(within(mobileMenu).getByRole("link", { name: "SDG 17 Hub" })).toHaveAttribute(
      "href",
      "/sdg-hub"
    );
    expect(within(mobileMenu).getByRole("link", { name: "Sign In" })).toHaveAttribute(
      "href",
      "/auth"
    );

    fireEvent.click(toggleButton);

    expect(toggleButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("mobile-navigation-menu")).not.toBeInTheDocument();
  });

  it("Navbar displays Dashboard and Sign Out (without Admin) for authenticated driver and clears session on Sign Out", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "driver-jwt-token");
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce(SAMPLE_DRIVER_USER);

    render(
      <AuthProvider>
        <Navbar />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
        "href",
        "/dashboard"
      );
    });

    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    expect(screen.getByTestId("navbar-user-badge")).toHaveTextContent("Aarav Mehta");
    expect(screen.getByTestId("navbar-user-badge")).toHaveTextContent(/user/i);

    const signOutBtn = screen.getByRole("button", { name: /sign out/i });
    fireEvent.click(signOutBtn);

    await waitFor(() => {
      expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
      expect(screen.getByRole("link", { name: "Sign In" })).toHaveAttribute(
        "href",
        "/auth"
      );
    });
    expect(screen.queryByRole("link", { name: "Dashboard" })).not.toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("Navbar displays Dashboard and Admin links on desktop and mobile when authenticated as admin", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "admin-jwt-token");
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce(SAMPLE_ADMIN_USER);

    render(
      <AuthProvider>
        <Navbar />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
        "href",
        "/dashboard"
      );
      expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute(
        "href",
        "/admin"
      );
    });

    expect(screen.getByTestId("navbar-user-badge")).toHaveTextContent("Priya Nair");
    expect(screen.getByTestId("navbar-user-badge")).toHaveTextContent(/admin/i);

    fireEvent.click(screen.getByRole("button", { name: /toggle navigation menu/i }));
    const mobileMenu = screen.getByTestId("mobile-navigation-menu");
    expect(within(mobileMenu).getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "href",
      "/dashboard"
    );
    expect(within(mobileMenu).getByRole("link", { name: "Admin" })).toHaveAttribute(
      "href",
      "/admin"
    );
    expect(within(mobileMenu).getByRole("button", { name: /sign out/i })).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });

  it("HomePage renders core VoltPath pillars, /sdg-hub CTA, workspace links, and emblem without VoltPath AI", () => {
    render(<HomePage />);

    const heading = screen.getByRole("heading", { level: 1, name: /voltpath/i });
    expect(heading).toHaveTextContent("VoltPath");

    const emblem = screen.getByRole("img", { name: /voltpath/i });
    expect(emblem).toHaveAttribute("src", "/VoltPath_Neon_Emblem.png");

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /global ev provenance across 8 categories/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /physics vs\. real-data ml energy estimation/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /india static charger discovery & 2d\/3d navigation/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /launch 2d\/3d smart navigation/i })
    ).toHaveAttribute("href", "/navigate");
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /sdg 17 collaboration hub/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /open sdg 17 collaboration hub/i })
    ).toHaveAttribute("href", "/sdg-hub");

    expect(
      screen.getByRole("link", { name: /open user dashboard/i })
    ).toHaveAttribute("href", "/dashboard");
    expect(
      screen.getByRole("link", { name: /sign in \/ create account/i })
    ).toHaveAttribute("href", "/auth");
    expect(screen.getByText("Strict Brand: VoltPath")).toBeInTheDocument();

    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);
  });
});
