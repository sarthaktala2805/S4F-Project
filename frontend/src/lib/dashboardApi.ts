import { buildAuthHeaders } from "@/lib/authApi";
import { ApiError, getApiBaseUrl } from "@/lib/vehiclesApi";
import type {
  DashboardSummaryResponse,
  JourneyCreatePayload,
  JourneyItem,
  JourneyUpdatePayload,
  SavedRouteCreatePayload,
  SavedRouteItem,
  UserVehicleCreatePayload,
  UserVehicleItem,
  UserVehicleUpdatePayload,
} from "@/types/dashboard";

type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

interface DashboardRequestOptions {
  method?: HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
}

async function extractDashboardErrorDetail(response: Response): Promise<string> {
  const fallback = response.statusText
    ? `Request failed (${response.status} ${response.statusText})`
    : `Request failed with HTTP ${response.status}`;

  try {
    const payload = (await response.json()) as {
      detail?:
        | string
        | Array<string | { msg?: string; loc?: Array<string | number> }>;
    } | null;

    if (!payload || payload.detail === undefined || payload.detail === null) {
      return fallback;
    }

    if (typeof payload.detail === "string" && payload.detail.trim().length > 0) {
      return payload.detail.trim();
    }

    if (Array.isArray(payload.detail)) {
      const messages = payload.detail
        .map((item) => {
          if (typeof item === "string") {
            return item.trim();
          }
          if (item && typeof item.msg === "string") {
            const msg = item.msg.trim();
            if (!msg) return "";
            const loc = Array.isArray(item.loc)
              ? item.loc
                  .filter((part) => part !== "body")
                  .map(String)
                  .join(".")
              : "";
            return loc ? `${loc}: ${msg}` : msg;
          }
          return "";
        })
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

/**
 * Shared authenticated JSON request wrapper for /api/v1/dashboard/* endpoints.
 * Safely skips JSON parsing on HTTP 204 No Content responses.
 */
async function requestDashboardJson<T>(
  path: string,
  token: string,
  options: DashboardRequestOptions = {}
): Promise<T> {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    throw new ApiError(401, "Authentication required to access your VoltPath dashboard.");
  }

  const method: HttpMethod = options.method ?? "GET";
  const url = `${getApiBaseUrl()}${path}`;
  let response: Response;

  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...buildAuthHeaders(trimmedToken),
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
    const detail = await extractDashboardErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function fetchDashboardSummary(
  token: string,
  signal?: AbortSignal
): Promise<DashboardSummaryResponse> {
  return requestDashboardJson<DashboardSummaryResponse>(
    "/api/v1/dashboard/summary",
    token,
    { method: "GET", signal }
  );
}

export async function fetchGarageVehicles(
  token: string,
  signal?: AbortSignal
): Promise<UserVehicleItem[]> {
  return requestDashboardJson<UserVehicleItem[]>(
    "/api/v1/dashboard/vehicles",
    token,
    { method: "GET", signal }
  );
}

export async function addGarageVehicle(
  token: string,
  payload: UserVehicleCreatePayload,
  signal?: AbortSignal
): Promise<UserVehicleItem> {
  return requestDashboardJson<UserVehicleItem>(
    "/api/v1/dashboard/vehicles",
    token,
    { method: "POST", body: payload, signal }
  );
}

export async function updateGarageVehicle(
  token: string,
  id: number,
  payload: UserVehicleUpdatePayload,
  signal?: AbortSignal
): Promise<UserVehicleItem> {
  return requestDashboardJson<UserVehicleItem>(
    `/api/v1/dashboard/vehicles/${encodeURIComponent(String(id))}`,
    token,
    { method: "PATCH", body: payload, signal }
  );
}

export async function deleteGarageVehicle(
  token: string,
  id: number,
  signal?: AbortSignal
): Promise<void> {
  return requestDashboardJson<void>(
    `/api/v1/dashboard/vehicles/${encodeURIComponent(String(id))}`,
    token,
    { method: "DELETE", signal }
  );
}

export async function fetchSavedRoutes(
  token: string,
  signal?: AbortSignal
): Promise<SavedRouteItem[]> {
  return requestDashboardJson<SavedRouteItem[]>(
    "/api/v1/dashboard/routes",
    token,
    { method: "GET", signal }
  );
}

export async function createSavedRoute(
  token: string,
  payload: SavedRouteCreatePayload,
  signal?: AbortSignal
): Promise<SavedRouteItem> {
  return requestDashboardJson<SavedRouteItem>(
    "/api/v1/dashboard/routes",
    token,
    { method: "POST", body: payload, signal }
  );
}

export async function deleteSavedRoute(
  token: string,
  id: number,
  signal?: AbortSignal
): Promise<void> {
  return requestDashboardJson<void>(
    `/api/v1/dashboard/routes/${encodeURIComponent(String(id))}`,
    token,
    { method: "DELETE", signal }
  );
}

export async function fetchJourneys(
  token: string,
  signal?: AbortSignal
): Promise<JourneyItem[]> {
  return requestDashboardJson<JourneyItem[]>(
    "/api/v1/dashboard/journeys",
    token,
    { method: "GET", signal }
  );
}

export async function createJourney(
  token: string,
  payload: JourneyCreatePayload,
  signal?: AbortSignal
): Promise<JourneyItem> {
  return requestDashboardJson<JourneyItem>(
    "/api/v1/dashboard/journeys",
    token,
    { method: "POST", body: payload, signal }
  );
}

export async function updateJourney(
  token: string,
  id: number,
  payload: JourneyUpdatePayload,
  signal?: AbortSignal
): Promise<JourneyItem> {
  return requestDashboardJson<JourneyItem>(
    `/api/v1/dashboard/journeys/${encodeURIComponent(String(id))}`,
    token,
    { method: "PATCH", body: payload, signal }
  );
}

export async function deleteJourney(
  token: string,
  id: number,
  signal?: AbortSignal
): Promise<void> {
  return requestDashboardJson<void>(
    `/api/v1/dashboard/journeys/${encodeURIComponent(String(id))}`,
    token,
    { method: "DELETE", signal }
  );
}
