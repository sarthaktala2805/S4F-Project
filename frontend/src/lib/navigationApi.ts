import { ApiError, getApiBaseUrl } from "@/lib/vehiclesApi";
import type {
  AlongRouteStationsRequest,
  AlongRouteStationsResponse,
  GeocodeResponse,
  POICategory,
  POIListResponse,
  RoutePlanRequest,
  RoutePlanResponse,
  StationListResponse,
  StationQueryParams,
} from "@/types/navigation";

async function extractNavigationErrorDetail(response: Response): Promise<string> {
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

async function requestNavigationJson<T>(
  path: string,
  options: {
    method: "GET" | "POST";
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
    const detail = await extractNavigationErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export function buildStationSearchParams(params: StationQueryParams): URLSearchParams {
  const searchParams = new URLSearchParams();

  const trimmedQuery = params.q?.trim();
  if (trimmedQuery) {
    searchParams.set("q", trimmedQuery);
  }

  const trimmedCity = params.city?.trim();
  if (trimmedCity) {
    searchParams.set("city", trimmedCity);
  }

  const trimmedState = params.state?.trim();
  if (trimmedState) {
    searchParams.set("state", trimmedState);
  }

  if (
    typeof params.lat === "number" &&
    Number.isFinite(params.lat) &&
    typeof params.lon === "number" &&
    Number.isFinite(params.lon)
  ) {
    searchParams.set("lat", String(params.lat));
    searchParams.set("lon", String(params.lon));
    if (typeof params.radius_km === "number" && Number.isFinite(params.radius_km)) {
      searchParams.set("radius_km", String(params.radius_km));
    }
  }

  const trimmedBbox = params.bbox?.trim();
  if (trimmedBbox) {
    searchParams.set("bbox", trimmedBbox);
  }

  const trimmedConnector = params.connector?.trim();
  if (trimmedConnector) {
    searchParams.set("connector", trimmedConnector);
  }

  if (
    typeof params.vehicle_id === "number" &&
    Number.isInteger(params.vehicle_id) &&
    params.vehicle_id > 0
  ) {
    searchParams.set("vehicle_id", String(params.vehicle_id));
  }

  const trimmedAccessType = params.access_type?.trim();
  if (trimmedAccessType) {
    searchParams.set("access_type", trimmedAccessType);
  }

  if (
    typeof params.min_power_kw === "number" &&
    Number.isFinite(params.min_power_kw) &&
    params.min_power_kw > 0
  ) {
    searchParams.set("min_power_kw", String(params.min_power_kw));
  }

  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    searchParams.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number" && Number.isFinite(params.offset)) {
    searchParams.set("offset", String(params.offset));
  }

  return searchParams;
}

export async function geocodeIndiaLocation(
  q: string,
  options: { limit?: number; countrycodes?: string; signal?: AbortSignal } = {}
): Promise<GeocodeResponse> {
  const cleanQuery = q.trim();
  if (cleanQuery.length < 2) {
    throw new ApiError(
      422,
      "Location search query must contain at least 2 non-whitespace characters."
    );
  }

  const searchParams = new URLSearchParams();
  searchParams.set("q", cleanQuery);

  if (typeof options.limit === "number" && Number.isFinite(options.limit)) {
    searchParams.set("limit", String(options.limit));
  }

  const cleanCountrycodes = options.countrycodes?.trim().toLowerCase();
  if (cleanCountrycodes) {
    searchParams.set("countrycodes", cleanCountrycodes);
  }

  return requestNavigationJson<GeocodeResponse>(
    `/api/v1/geocode?${searchParams.toString()}`,
    {
      method: "GET",
      signal: options.signal,
    }
  );
}

export async function reverseGeocodeIndiaLocation(
  lat: number,
  lon: number,
  options: { signal?: AbortSignal } = {}
): Promise<GeocodeResponse> {
  const searchParams = new URLSearchParams();
  searchParams.set("lat", lat.toFixed(6));
  searchParams.set("lon", lon.toFixed(6));

  return requestNavigationJson<GeocodeResponse>(
    `/api/v1/geocode/reverse?${searchParams.toString()}`,
    {
      method: "GET",
      signal: options.signal,
    }
  );
}

export async function planEvRoutes(
  payload: RoutePlanRequest,
  signal?: AbortSignal
): Promise<RoutePlanResponse> {
  return requestNavigationJson<RoutePlanResponse>("/api/v1/routes/plan", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function fetchChargingStations(
  params: StationQueryParams = {},
  signal?: AbortSignal
): Promise<StationListResponse> {
  const searchParams = buildStationSearchParams(params);
  const queryString = searchParams.toString();
  const path = `/api/v1/stations${queryString ? `?${queryString}` : ""}`;
  return requestNavigationJson<StationListResponse>(path, {
    method: "GET",
    signal,
  });
}

export async function fetchStationsAlongRoute(
  payload: AlongRouteStationsRequest,
  signal?: AbortSignal
): Promise<AlongRouteStationsResponse> {
  return requestNavigationJson<AlongRouteStationsResponse>(
    "/api/v1/stations/along-route",
    {
      method: "POST",
      body: payload,
      signal,
    }
  );
}

export async function fetchPoisInBbox(
  bbox: string,
  categories: POICategory[],
  limit = 120,
  signal?: AbortSignal
): Promise<POIListResponse> {
  const searchParams = new URLSearchParams();
  searchParams.set("bbox", bbox);
  if (categories.length > 0) {
    searchParams.set("categories", categories.join(","));
  }
  searchParams.set("limit", String(limit));

  return requestNavigationJson<POIListResponse>(
    `/api/v1/pois?${searchParams.toString()}`,
    {
      method: "GET",
      signal,
    }
  );
}
