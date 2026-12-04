import { ApiError, getApiBaseUrl } from "@/lib/vehiclesApi";
import type {
  LoginPayload,
  RegisterPayload,
  TokenResponse,
  UserProfile,
} from "@/types/auth";

export function buildAuthHeaders(token?: string | null): Record<string, string> {
  const trimmed = token?.trim();
  if (!trimmed) {
    return {};
  }
  return {
    Authorization: `Bearer ${trimmed}`,
  };
}

async function extractAuthErrorDetail(response: Response): Promise<string> {
  const fallback = response.statusText
    ? `Request failed (${response.status} ${response.statusText})`
    : `Request failed with HTTP ${response.status}`;

  try {
    const payload = (await response.json()) as {
      detail?: string | Array<{ msg?: string }>;
    } | null;

    if (!payload || payload.detail === undefined || payload.detail === null) {
      return fallback;
    }

    if (typeof payload.detail === "string" && payload.detail.trim().length > 0) {
      return payload.detail.trim();
    }

    if (Array.isArray(payload.detail)) {
      const messages = payload.detail
        .map((item) => (typeof item?.msg === "string" ? item.msg.trim() : ""))
        .filter(Boolean);
      if (messages.length > 0) {
        return messages.join("; ");
      }
    }
  } catch {
    return fallback;
  }

  return fallback;
}

async function requestAuthJson<T>(
  path: string,
  options: {
    method: "GET" | "POST";
    token?: string | null;
    body?: unknown;
    signal?: AbortSignal;
  }
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  let response: Response;

  try {
    response = await fetch(url, {
      method: options.method,
      headers: {
        Accept: "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...buildAuthHeaders(options.token),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    const reason = err instanceof Error ? err.message : "Network connection failed";
    throw new ApiError(0, `Unable to reach VoltPath API: ${reason}`);
  }

  if (!response.ok) {
    const detail = await extractAuthErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export async function registerUser(
  payload: RegisterPayload,
  signal?: AbortSignal
): Promise<TokenResponse> {
  if ((payload.role as string) === "admin") {
    throw new ApiError(403, "Admin role cannot be self-assigned during registration");
  }

  return requestAuthJson<TokenResponse>("/auth/register", {
    method: "POST",
    body: {
      email: payload.email.trim(),
      password: payload.password,
      full_name: payload.full_name.trim(),
      role: payload.role,
    },
    signal,
  });
}

export async function loginUser(
  payload: LoginPayload,
  signal?: AbortSignal
): Promise<TokenResponse> {
  return requestAuthJson<TokenResponse>("/auth/login", {
    method: "POST",
    body: {
      email: payload.email.trim(),
      password: payload.password,
    },
    signal,
  });
}

export async function fetchCurrentUser(
  token: string,
  signal?: AbortSignal
): Promise<UserProfile> {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new ApiError(401, "Authentication token is missing");
  }

  return requestAuthJson<UserProfile>("/auth/me", {
    method: "GET",
    token: trimmed,
    signal,
  });
}
