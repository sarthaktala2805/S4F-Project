import { buildAuthHeaders } from "@/lib/authApi";
import { ApiError, getApiBaseUrl } from "@/lib/vehiclesApi";
import type {
  AdminMLActivateUpdatePayload,
  AdminMLEvaluateRequestPayload,
  AdminMLModelListResponse,
  AdminOverviewResponse,
  AdminReportQueryParams,
  AdminSDGPartnerQueryParams,
  AdminSDGVerifyUpdatePayload,
  AdminStationCreatePayload,
  AdminStationUpdatePayload,
  AdminUserListResponse,
  AdminUserQueryParams,
  AdminUserUpdatePayload,
  AdminVehicleCreatePayload,
  AdminVehicleUpdatePayload,
  ReportCreatePayload,
  ReportResponse,
  ReportReviewUpdatePayload,
} from "@/types/admin";
import type { UserProfile } from "@/types/auth";
import type { ChargingStation } from "@/types/navigation";
import type { MLModelInfo } from "@/types/predict";
import type { SDGCollaborationItem, SDGCollaborationStatus, SDGPartnerItem } from "@/types/sdg";
import type { VehicleDetail } from "@/types/vehicle";

type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

interface AdminRequestOptions {
  method?: HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
}

async function extractAdminErrorDetail(response: Response): Promise<string> {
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
 * Shared authenticated JSON request wrapper for /api/v1/reports and /api/v1/admin/*.
 * Safely skips JSON parsing on HTTP 204 No Content responses.
 */
async function requestAdminJson<T>(
  path: string,
  token: string,
  options: AdminRequestOptions = {}
): Promise<T> {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    throw new ApiError(401, "Authentication required for VoltPath governance actions.");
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
    const detail = await extractAdminErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function submitCorrectionReport(
  token: string,
  payload: ReportCreatePayload,
  signal?: AbortSignal
): Promise<ReportResponse> {
  return requestAdminJson<ReportResponse>("/api/v1/reports", token, {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function fetchMyReports(
  token: string,
  signal?: AbortSignal
): Promise<ReportResponse[]> {
  return requestAdminJson<ReportResponse[]>("/api/v1/reports/mine", token, {
    method: "GET",
    signal,
  });
}

export async function fetchAdminOverview(
  token: string,
  signal?: AbortSignal
): Promise<AdminOverviewResponse> {
  return requestAdminJson<AdminOverviewResponse>("/api/v1/admin/overview", token, {
    method: "GET",
    signal,
  });
}

export async function adminCreateVehicle(
  token: string,
  payload: AdminVehicleCreatePayload,
  signal?: AbortSignal
): Promise<VehicleDetail> {
  return requestAdminJson<VehicleDetail>("/api/v1/admin/vehicles", token, {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function adminUpdateVehicle(
  token: string,
  vehicleId: number,
  payload: AdminVehicleUpdatePayload,
  signal?: AbortSignal
): Promise<VehicleDetail> {
  return requestAdminJson<VehicleDetail>(
    `/api/v1/admin/vehicles/${encodeURIComponent(String(vehicleId))}`,
    token,
    {
      method: "PATCH",
      body: payload,
      signal,
    }
  );
}

export async function adminDeleteVehicle(
  token: string,
  vehicleId: number,
  signal?: AbortSignal
): Promise<void> {
  return requestAdminJson<void>(
    `/api/v1/admin/vehicles/${encodeURIComponent(String(vehicleId))}`,
    token,
    {
      method: "DELETE",
      signal,
    }
  );
}

export async function adminCreateStation(
  token: string,
  payload: AdminStationCreatePayload,
  signal?: AbortSignal
): Promise<ChargingStation> {
  return requestAdminJson<ChargingStation>("/api/v1/admin/stations", token, {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function adminUpdateStation(
  token: string,
  stationId: number,
  payload: AdminStationUpdatePayload,
  signal?: AbortSignal
): Promise<ChargingStation> {
  return requestAdminJson<ChargingStation>(
    `/api/v1/admin/stations/${encodeURIComponent(String(stationId))}`,
    token,
    {
      method: "PATCH",
      body: payload,
      signal,
    }
  );
}

export async function adminDeleteStation(
  token: string,
  stationId: number,
  signal?: AbortSignal
): Promise<void> {
  return requestAdminJson<void>(
    `/api/v1/admin/stations/${encodeURIComponent(String(stationId))}`,
    token,
    {
      method: "DELETE",
      signal,
    }
  );
}

export async function adminFetchUsers(
  token: string,
  params: AdminUserQueryParams = {},
  signal?: AbortSignal
): Promise<AdminUserListResponse> {
  const searchParams = new URLSearchParams();
  if (params.q?.trim()) {
    searchParams.set("q", params.q.trim());
  }
  if (params.role) {
    searchParams.set("role", params.role);
  }
  if (typeof params.is_active === "boolean") {
    searchParams.set("is_active", String(params.is_active));
  }
  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    searchParams.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number" && Number.isFinite(params.offset)) {
    searchParams.set("offset", String(params.offset));
  }
  const qs = searchParams.toString();
  return requestAdminJson<AdminUserListResponse>(
    `/api/v1/admin/users${qs ? `?${qs}` : ""}`,
    token,
    { method: "GET", signal }
  );
}

export async function adminUpdateUser(
  token: string,
  userId: number,
  payload: AdminUserUpdatePayload,
  signal?: AbortSignal
): Promise<UserProfile> {
  return requestAdminJson<UserProfile>(
    `/api/v1/admin/users/${encodeURIComponent(String(userId))}`,
    token,
    {
      method: "PATCH",
      body: payload,
      signal,
    }
  );
}

export async function adminFetchSdgPartners(
  token: string,
  params: AdminSDGPartnerQueryParams = {},
  signal?: AbortSignal
): Promise<SDGPartnerItem[]> {
  const searchParams = new URLSearchParams();
  if (params.verification_status) {
    searchParams.set("verification_status", params.verification_status);
  }
  if (params.q?.trim()) {
    searchParams.set("q", params.q.trim());
  }
  const qs = searchParams.toString();
  return requestAdminJson<SDGPartnerItem[]>(
    `/api/v1/admin/sdg/partners${qs ? `?${qs}` : ""}`,
    token,
    { method: "GET", signal }
  );
}

export async function adminVerifySdgPartner(
  token: string,
  partnerId: number,
  payload: AdminSDGVerifyUpdatePayload,
  signal?: AbortSignal
): Promise<SDGPartnerItem> {
  return requestAdminJson<SDGPartnerItem>(
    `/api/v1/admin/sdg/partners/${encodeURIComponent(String(partnerId))}/verify`,
    token,
    {
      method: "PATCH",
      body: payload,
      signal,
    }
  );
}

export async function adminFetchSdgCollaborations(
  token: string,
  signal?: AbortSignal
): Promise<SDGCollaborationItem[]> {
  return requestAdminJson<SDGCollaborationItem[]>(
    "/api/v1/admin/sdg/collaborations",
    token,
    { method: "GET", signal }
  );
}

export async function adminUpdateSdgCollaborationStatus(
  token: string,
  collabId: number,
  status: SDGCollaborationStatus,
  signal?: AbortSignal
): Promise<SDGCollaborationItem> {
  return requestAdminJson<SDGCollaborationItem>(
    `/api/v1/admin/sdg/collaborations/${encodeURIComponent(String(collabId))}`,
    token,
    {
      method: "PATCH",
      body: { status },
      signal,
    }
  );
}

export async function adminDeleteSdgCollaboration(
  token: string,
  collabId: number,
  signal?: AbortSignal
): Promise<void> {
  await requestAdminJson<void>(
    `/api/v1/admin/sdg/collaborations/${encodeURIComponent(String(collabId))}`,
    token,
    { method: "DELETE", signal }
  );
}

export async function adminFetchReports(
  token: string,
  params: AdminReportQueryParams = {},
  signal?: AbortSignal
): Promise<ReportResponse[]> {
  const searchParams = new URLSearchParams();
  if (params.status) {
    searchParams.set("status", params.status);
  }
  if (params.target_type) {
    searchParams.set("target_type", params.target_type);
  }
  const qs = searchParams.toString();
  return requestAdminJson<ReportResponse[]>(
    `/api/v1/admin/reports${qs ? `?${qs}` : ""}`,
    token,
    { method: "GET", signal }
  );
}

export async function adminReviewReport(
  token: string,
  reportId: number,
  payload: ReportReviewUpdatePayload,
  signal?: AbortSignal
): Promise<ReportResponse> {
  return requestAdminJson<ReportResponse>(
    `/api/v1/admin/reports/${encodeURIComponent(String(reportId))}`,
    token,
    {
      method: "PATCH",
      body: payload,
      signal,
    }
  );
}

export async function adminFetchMlModels(
  token: string,
  signal?: AbortSignal
): Promise<AdminMLModelListResponse> {
  return requestAdminJson<AdminMLModelListResponse>("/api/v1/admin/ml-models", token, {
    method: "GET",
    signal,
  });
}

export async function adminSetMlModelActive(
  token: string,
  modelId: number,
  payload: AdminMLActivateUpdatePayload | boolean,
  signal?: AbortSignal
): Promise<MLModelInfo> {
  const body: AdminMLActivateUpdatePayload =
    typeof payload === "boolean" ? { is_active: payload } : payload;

  return requestAdminJson<MLModelInfo>(
    `/api/v1/admin/ml-models/${encodeURIComponent(String(modelId))}/activate`,
    token,
    {
      method: "PATCH",
      body,
      signal,
    }
  );
}

export async function adminEvaluateMlModel(
  token: string,
  payload: AdminMLEvaluateRequestPayload,
  signal?: AbortSignal
): Promise<MLModelInfo> {
  return requestAdminJson<MLModelInfo>("/api/v1/admin/ml-models/evaluate", token, {
    method: "POST",
    body: payload,
    signal,
  });
}
