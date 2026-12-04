import type {
  VehicleCompareResponse,
  VehicleDetail,
  VehicleListResponse,
  VehicleQueryParams,
} from "@/types/vehicle";

export class ApiError extends Error {
  public readonly status: number;
  public readonly detail: string;

  constructor(status: number, detail: string, message?: string) {
    super(message ?? detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (raw && raw.length > 0) {
    return raw.replace(/\/+$/, "");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_API_URL must be configured in production builds.");
  }
  return "http://localhost:8000";
}

async function extractErrorDetail(response: Response): Promise<string> {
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

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    const reason = err instanceof Error ? err.message : "Network connection failed";
    throw new ApiError(0, `Unable to reach VoltPath API: ${reason}`);
  }

  if (!response.ok) {
    const detail = await extractErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export function buildVehicleSearchParams(params: VehicleQueryParams): URLSearchParams {
  const searchParams = new URLSearchParams();

  const trimmedQuery = params.q?.trim();
  if (trimmedQuery) {
    searchParams.set("q", trimmedQuery);
  }

  if (Array.isArray(params.category)) {
    for (const cat of params.category) {
      if (cat) {
        searchParams.append("category", cat);
      }
    }
  } else if (params.category) {
    searchParams.set("category", params.category);
  }

  const trimmedCountry = params.market_country?.trim();
  if (trimmedCountry) {
    searchParams.set("market_country", trimmedCountry);
  }

  const trimmedConnector = params.connector?.trim();
  if (trimmedConnector) {
    searchParams.set("connector", trimmedConnector);
  }

  if (
    typeof params.min_range_km === "number" &&
    Number.isFinite(params.min_range_km) &&
    params.min_range_km >= 0
  ) {
    searchParams.set("min_range_km", String(params.min_range_km));
  }

  if (params.sort_by) {
    searchParams.set("sort_by", params.sort_by);
  }

  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    searchParams.set("limit", String(params.limit));
  }

  if (typeof params.offset === "number" && Number.isFinite(params.offset)) {
    searchParams.set("offset", String(params.offset));
  }

  return searchParams;
}

export async function fetchVehicles(
  params: VehicleQueryParams = {},
  signal?: AbortSignal
): Promise<VehicleListResponse> {
  const searchParams = buildVehicleSearchParams(params);
  const queryString = searchParams.toString();
  const url = `${getApiBaseUrl()}/api/v1/vehicles${queryString ? `?${queryString}` : ""}`;
  return fetchJson<VehicleListResponse>(url, signal);
}

export async function fetchVehicleDetail(
  vehicleId: string | number,
  signal?: AbortSignal
): Promise<VehicleDetail> {
  const cleanId = encodeURIComponent(String(vehicleId).trim());
  const url = `${getApiBaseUrl()}/api/v1/vehicles/${cleanId}`;
  return fetchJson<VehicleDetail>(url, signal);
}

export async function compareVehicles(
  ids: number[],
  signal?: AbortSignal
): Promise<VehicleCompareResponse> {
  const uniqueIds = Array.from(
    new Set(ids.filter((id) => Number.isInteger(id) && id > 0))
  );

  if (uniqueIds.length < 2 || uniqueIds.length > 4) {
    throw new ApiError(
      422,
      `Select between 2 and 4 unique vehicles to compare (received ${uniqueIds.length}).`
    );
  }

  const encodedIds = uniqueIds.map((id) => encodeURIComponent(String(id))).join(",");
  const url = `${getApiBaseUrl()}/api/v1/vehicles/compare?ids=${encodedIds}`;
  return fetchJson<VehicleCompareResponse>(url, signal);
}
