import { ApiError, getApiBaseUrl } from "@/lib/vehiclesApi";
import type {
  MLModelListResponse,
  MLPredictRequest,
  MLPredictResponse,
  PhysicsPredictRequest,
  PhysicsPredictResponse,
  RangePredictRequest,
  RangePredictResponse,
} from "@/types/predict";

async function parseErrorDetail(response: Response): Promise<string> {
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

async function requestPredictJson<T>(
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
    const detail = await parseErrorDetail(response);
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export async function predictPhysicsEnergy(
  payload: PhysicsPredictRequest,
  signal?: AbortSignal
): Promise<PhysicsPredictResponse> {
  return requestPredictJson<PhysicsPredictResponse>("/api/v1/predict/physics", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function predictBatteryAndRange(
  payload: RangePredictRequest,
  signal?: AbortSignal
): Promise<RangePredictResponse> {
  return requestPredictJson<RangePredictResponse>("/api/v1/predict/range", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function predictMlEnergy(
  payload: MLPredictRequest,
  signal?: AbortSignal
): Promise<MLPredictResponse> {
  return requestPredictJson<MLPredictResponse>("/api/v1/predict/ml", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function fetchMlModels(
  signal?: AbortSignal
): Promise<MLModelListResponse> {
  return requestPredictJson<MLModelListResponse>("/api/v1/predict/models", {
    method: "GET",
    signal,
  });
}
