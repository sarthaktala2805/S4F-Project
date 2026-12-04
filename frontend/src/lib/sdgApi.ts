import { buildAuthHeaders } from "@/lib/authApi";
import { ApiError, getApiBaseUrl } from "@/lib/vehiclesApi";
import type {
  SDGCollaborationCreatePayload,
  SDGCollaborationItem,
  SDGCollaborationListResponse,
  SDGCollaborationQueryParams,
  SDGCollaborationStatus,
  SDGPartnerCreatePayload,
  SDGPartnerDetailItem,
  SDGPartnerItem,
  SDGPartnerListResponse,
  SDGPartnerQueryParams,
} from "@/types/sdg";

type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

interface SdgRequestOptions {
  method?: HttpMethod;
  token?: string | null;
  body?: unknown;
  signal?: AbortSignal;
}

async function extractSdgErrorDetail(response: Response): Promise<string> {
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

async function requestSdgJson<T>(
  path: string,
  options: SdgRequestOptions = {}
): Promise<T> {
  const method: HttpMethod = options.method ?? "GET";
  const url = `${getApiBaseUrl()}${path}`;
  let response: Response;

  try {
    response = await fetch(url, {
      method,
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
    const detail = await extractSdgErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function requireToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new ApiError(401, "Authentication required to manage SDG 17 entries.");
  }
  return trimmed;
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildSdgPartnerSearchParams(
  params: SDGPartnerQueryParams = {}
): URLSearchParams {
  const searchParams = new URLSearchParams();

  const q = params.q?.trim();
  if (q) {
    searchParams.set("q", q);
  }
  if (params.sector) {
    searchParams.set("sector", params.sector);
  }
  if (params.sdg_focus_area) {
    searchParams.set("sdg_focus_area", params.sdg_focus_area);
  }
  const country = params.country?.trim();
  if (country) {
    searchParams.set("country", country);
  }
  if (params.verification_status) {
    searchParams.set("verification_status", params.verification_status);
  }
  if (typeof params.include_samples === "boolean") {
    searchParams.set("include_samples", String(params.include_samples));
  }
  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    searchParams.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number" && Number.isFinite(params.offset)) {
    searchParams.set("offset", String(params.offset));
  }

  return searchParams;
}

export function buildSdgCollaborationSearchParams(
  params: SDGCollaborationQueryParams = {}
): URLSearchParams {
  const searchParams = new URLSearchParams();

  const q = params.q?.trim();
  if (q) {
    searchParams.set("q", q);
  }
  if (params.sector) {
    searchParams.set("sector", params.sector);
  }
  if (params.sdg_focus_area) {
    searchParams.set("sdg_focus_area", params.sdg_focus_area);
  }
  if (params.collaboration_type) {
    searchParams.set("collaboration_type", params.collaboration_type);
  }
  if (params.status) {
    searchParams.set("status", params.status);
  }
  if (typeof params.partner_id === "number" && Number.isInteger(params.partner_id) && params.partner_id > 0) {
    searchParams.set("partner_id", String(params.partner_id));
  }
  if (typeof params.include_samples === "boolean") {
    searchParams.set("include_samples", String(params.include_samples));
  }
  if (typeof params.limit === "number" && Number.isFinite(params.limit)) {
    searchParams.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number" && Number.isFinite(params.offset)) {
    searchParams.set("offset", String(params.offset));
  }

  return searchParams;
}

export async function fetchSdgPartners(
  params: SDGPartnerQueryParams = {},
  signal?: AbortSignal
): Promise<SDGPartnerListResponse> {
  const qs = buildSdgPartnerSearchParams(params).toString();
  return requestSdgJson<SDGPartnerListResponse>(
    `/api/v1/sdg/partners${qs ? `?${qs}` : ""}`,
    { method: "GET", signal }
  );
}

export async function fetchSdgPartnerDetail(
  partnerId: number | string,
  signal?: AbortSignal
): Promise<SDGPartnerDetailItem> {
  const cleanId = encodeURIComponent(String(partnerId).trim());
  return requestSdgJson<SDGPartnerDetailItem>(`/api/v1/sdg/partners/${cleanId}`, {
    method: "GET",
    signal,
  });
}

export async function createSdgPartner(
  token: string,
  payload: SDGPartnerCreatePayload,
  signal?: AbortSignal
): Promise<SDGPartnerItem> {
  const trimmedToken = requireToken(token);
  return requestSdgJson<SDGPartnerItem>("/api/v1/sdg/partners", {
    method: "POST",
    token: trimmedToken,
    body: {
      organization_name: payload.organization_name.trim(),
      sector: payload.sector,
      sdg_focus_area: payload.sdg_focus_area,
      country: payload.country?.trim() || "India",
      city: normalizeOptionalString(payload.city),
      website_url: normalizeOptionalString(payload.website_url),
      contact_email: normalizeOptionalString(payload.contact_email),
      description: payload.description.trim(),
    },
    signal,
  });
}

export async function fetchSdgCollaborations(
  params: SDGCollaborationQueryParams = {},
  signal?: AbortSignal
): Promise<SDGCollaborationListResponse> {
  const qs = buildSdgCollaborationSearchParams(params).toString();
  return requestSdgJson<SDGCollaborationListResponse>(
    `/api/v1/sdg/collaborations${qs ? `?${qs}` : ""}`,
    { method: "GET", signal }
  );
}

export async function createSdgCollaboration(
  token: string,
  payload: SDGCollaborationCreatePayload,
  signal?: AbortSignal
): Promise<SDGCollaborationItem> {
  const trimmedToken = requireToken(token);
  return requestSdgJson<SDGCollaborationItem>("/api/v1/sdg/collaborations", {
    method: "POST",
    token: trimmedToken,
    body: {
      partner_id: payload.partner_id ?? null,
      title: payload.title.trim(),
      summary: payload.summary.trim(),
      sector: payload.sector,
      sdg_focus_area: payload.sdg_focus_area,
      collaboration_type: payload.collaboration_type,
      region_focus: payload.region_focus?.trim() || "India",
      status: payload.status ?? "open",
      contact_email: normalizeOptionalString(payload.contact_email),
      external_url: normalizeOptionalString(payload.external_url),
    },
    signal,
  });
}

export async function updateSdgCollaborationStatus(
  token: string,
  collabId: number,
  status: SDGCollaborationStatus,
  signal?: AbortSignal
): Promise<SDGCollaborationItem> {
  const trimmedToken = requireToken(token);
  const cleanId = encodeURIComponent(String(collabId));
  return requestSdgJson<SDGCollaborationItem>(
    `/api/v1/sdg/collaborations/${cleanId}`,
    {
      method: "PATCH",
      token: trimmedToken,
      body: { status },
      signal,
    }
  );
}

export async function deleteSdgCollaboration(
  token: string,
  collabId: number,
  signal?: AbortSignal
): Promise<void> {
  const trimmedToken = requireToken(token);
  const cleanId = encodeURIComponent(String(collabId));
  return requestSdgJson<void>(`/api/v1/sdg/collaborations/${cleanId}`, {
    method: "DELETE",
    token: trimmedToken,
    signal,
  });
}
