import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AuthView, { resolveSafeNextPath } from "@/components/auth/AuthView";
import {
  AUTH_TOKEN_STORAGE_KEY,
  AuthProvider,
  useAuth,
} from "@/context/AuthContext";
import {
  buildAuthHeaders,
  fetchCurrentUser,
  loginUser,
  registerUser,
} from "@/lib/authApi";
import { ApiError } from "@/lib/vehiclesApi";
import type { TokenResponse, UserProfile } from "@/types/auth";

const mockPush = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/lib/authApi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authApi")>(
    "@/lib/authApi"
  );
  return {
    ...actual,
    loginUser: vi.fn(),
    registerUser: vi.fn(),
    fetchCurrentUser: vi.fn(),
  };
});

const SAMPLE_DRIVER_USER: UserProfile = {
  id: 1,
  email: "driver@voltpath.org",
  full_name: "Asha Driver",
  role: "user",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

const SAMPLE_PARTNER_USER: UserProfile = {
  id: 2,
  email: "partner@voltpath.org",
  full_name: "Meera Nair",
  role: "partner",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

const SAMPLE_ADMIN_USER: UserProfile = {
  id: 99,
  email: "admin@voltpath.org",
  full_name: "Platform Steward",
  role: "admin",
  is_active: true,
  created_at: "2026-12-04T00:00:00Z",
};

function StandaloneAuthProbe() {
  const auth = useAuth();
  return (
    <div data-testid="standalone-auth-probe">
      <span>{auth.isAuthenticated ? "authenticated" : "guest"}</span>
      <span>{auth.isLoading ? "loading" : "ready"}</span>
      <span>{auth.user === null ? "no-user" : auth.user.email}</span>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mockSearchParams = new URLSearchParams();
});

afterEach(() => {
  cleanup();
});

describe("VoltPath authentication context and AuthView", () => {
  it("hydrates stored token via /auth/me and clears expired 401 token cleanly", async () => {
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "expired-jwt");
    vi.mocked(fetchCurrentUser).mockRejectedValueOnce(
      new ApiError(401, "Invalid or expired authentication token")
    );

    render(
      <AuthProvider>
        <AuthView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(fetchCurrentUser).toHaveBeenCalledWith(
        "expired-jwt",
        expect.any(AbortSignal)
      );
      expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
    });

    expect(
      screen.getByRole("button", { name: /sign in to voltpath/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("signs in user, persists JWT, and redirects safely to /dashboard or validated ?next=", async () => {
    const tokenResponse: TokenResponse = {
      access_token: "fresh-jwt-token",
      token_type: "bearer",
      user: SAMPLE_DRIVER_USER,
    };
    vi.mocked(loginUser).mockResolvedValueOnce(tokenResponse);
    mockSearchParams = new URLSearchParams("next=//evil.example.com");

    render(
      <AuthProvider>
        <AuthView />
      </AuthProvider>
    );

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "driver@voltpath.org" },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /sign in to voltpath/i })
    );

    await waitFor(() => {
      expect(loginUser).toHaveBeenCalledWith({
        email: "driver@voltpath.org",
        password: "password123",
      });
      expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe(
        "fresh-jwt-token"
      );
      expect(mockPush).toHaveBeenCalledWith("/dashboard");
    });

    expect(resolveSafeNextPath("/navigate")).toBe("/navigate");
    expect(resolveSafeNextPath("/estimate?vehicleId=4")).toBe(
      "/estimate?vehicleId=4"
    );
    expect(resolveSafeNextPath("https://evil.com")).toBe("/dashboard");
    expect(resolveSafeNextPath("//evil.com")).toBe("/dashboard");
    expect(resolveSafeNextPath("/\\evil.com")).toBe("/dashboard");
  });

  it("supports partner registration without admin self-assignment and shows 409 error alert", async () => {
    vi.mocked(registerUser)
      .mockRejectedValueOnce(
        new ApiError(409, "An account with this email already exists")
      )
      .mockResolvedValueOnce({
        access_token: "partner-jwt-token",
        token_type: "bearer",
        user: SAMPLE_PARTNER_USER,
      });

    render(
      <AuthProvider>
        <AuthView />
      </AuthProvider>
    );

    fireEvent.click(screen.getByRole("tab", { name: /create account/i }));

    const roleRadios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(roleRadios.map((radio) => radio.value)).toEqual(["user", "partner"]);
    expect(screen.queryByDisplayValue("admin")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("radio", { name: /admin/i })
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: "Meera Nair" },
    });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "partner@voltpath.org" },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "securepass123" },
    });
    fireEvent.click(
      screen.getByRole("radio", { name: /sdg 17 partner/i })
    );

    fireEvent.click(
      screen.getByRole("button", { name: /create voltpath account/i })
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "An account with this email already exists"
      );
    });
    expect(mockPush).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: /create voltpath account/i })
    );

    await waitFor(() => {
      expect(registerUser).toHaveBeenLastCalledWith({
        full_name: "Meera Nair",
        email: "partner@voltpath.org",
        password: "securepass123",
        role: "partner",
      });
      expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe(
        "partner-jwt-token"
      );
      expect(mockPush).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("renders strict VoltPath branding, supports guest fallback outside AuthProvider, and handles admin session + logout", async () => {
    expect(buildAuthHeaders("token-123")).toEqual({
      Authorization: "Bearer token-123",
    });
    expect(buildAuthHeaders(null)).toEqual({});

    const { unmount } = render(<StandaloneAuthProbe />);
    expect(screen.getByTestId("standalone-auth-probe")).toHaveTextContent(
      "guestreadyno-user"
    );
    unmount();

    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "admin-jwt");
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce(SAMPLE_ADMIN_USER);

    render(
      <AuthProvider>
        <AuthView />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("authenticated-status-card")
      ).toBeInTheDocument();
    });

    const emblem = screen.getByRole("img", { name: /voltpath/i });
    expect(emblem).toHaveAttribute("src", "/VoltPath_Neon_Emblem.png");
    expect(document.body.textContent ?? "").not.toMatch(/VoltPath\s+AI/i);

    expect(
      screen.getByRole("link", { name: /user dashboard/i })
    ).toHaveAttribute("href", "/dashboard");
    expect(
      screen.getByRole("link", { name: /sdg 17 hub/i })
    ).toHaveAttribute("href", "/sdg-hub");
    expect(
      screen.getByRole("link", { name: /admin console/i })
    ).toHaveAttribute("href", "/admin");

    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    expect(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBeNull();
    expect(
      screen.getByRole("button", { name: /sign in to voltpath/i })
    ).toBeInTheDocument();
  });
});
