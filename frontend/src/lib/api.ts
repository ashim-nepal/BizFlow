/**
 * BizFlow API client (T-301).
 *
 * - Cookie sessions (`withCredentials`)
 * - CSRF bootstrap + `X-CSRF-Token` header on every mutation, with a
 *   one-shot retry if the token is missing/stale
 * - Normalized `ApiError` (code / message / details / request_id)
 * - Console error reporting unless `silentError` is set on the request
 */

import axios, { AxiosError, type AxiosRequestConfig } from "axios";

import { env } from "@/config/env";
import { ApiError, type ApiErrorDetail } from "@/lib/errors";
import { logError } from "@/lib/logger";
import type { CsrfResponse } from "@/lib/types";

declare module "axios" {
  export interface AxiosRequestConfig {
    /** Skip the console.error report for expected failures (e.g. capability probes). */
    silentError?: boolean;
    /** Internal: set after a one-shot CSRF retry. */
    _csrfRetried?: boolean;
  }
}

const CSRF_URL = `${env.apiUrl}/api/v1/auth/csrf`;
const MUTATING = new Set(["post", "put", "patch", "delete"]);
const CSRF_CODES = new Set(["CSRF_TOKEN_MISSING", "CSRF_TOKEN_INVALID", "CSRF_ORIGIN_REJECTED"]);

let csrfToken: string | null = null;

/** Fetch (or refresh) the CSRF token — standalone client, no interceptors. */
export async function ensureCsrfToken(force = false): Promise<string> {
  if (csrfToken && !force) return csrfToken;
  const res = await axios.get<CsrfResponse>(CSRF_URL, { withCredentials: true });
  csrfToken = res.data.token;
  return csrfToken;
}

export function resetCsrfToken(): void {
  csrfToken = null;
}

// ---------------------------------------------------------------------------
// Active organization (T-206/T-241): sent as X-Organization-Id on API calls.
// The backend always verifies membership server-side; this only *selects*
// which verified workspace org-scoped endpoints act on. Superadmins may
// select any workspace (platform bypass); members only their own.
// ---------------------------------------------------------------------------

const ORG_STORAGE_KEY = "bizflow:orgId";

let organizationId: string | null = (() => {
  try {
    return localStorage.getItem(ORG_STORAGE_KEY);
  } catch {
    return null;
  }
})();

export function getOrganizationId(): string | null {
  return organizationId;
}

export function setOrganizationId(id: string | null): void {
  organizationId = id;
  try {
    if (id) localStorage.setItem(ORG_STORAGE_KEY, id);
    else localStorage.removeItem(ORG_STORAGE_KEY);
  } catch {
    /* storage unavailable (private mode) — in-memory value still applies */
  }
}

export const api = axios.create({
  baseURL: `${env.apiUrl}/api/v1`,
  withCredentials: true,
  timeout: 20_000,
  headers: { Accept: "application/json" },
});

type RetriableConfig = AxiosRequestConfig & { _csrfRetried?: boolean; silentError?: boolean };

api.interceptors.request.use(async (config) => {
  const method = (config.method ?? "get").toLowerCase();
  if (MUTATING.has(method)) {
    const token = await ensureCsrfToken();
    config.headers.set("X-CSRF-Token", token);
  }
  if (organizationId && !config.headers.has("X-Organization-Id")) {
    config.headers.set("X-Organization-Id", organizationId);
  }
  return config;
});

async function parseError(error: AxiosError): Promise<ApiError> {
  const response = error.response;
  if (!response) {
    return new ApiError(0, "NETWORK_ERROR", "We couldn't reach the server.");
  }
  // Blob responses (file downloads) carry the same JSON error envelope —
  // read it back so exports surface a friendly message, not "Object".
  let raw: unknown = response.data;
  if (typeof Blob !== "undefined" && raw instanceof Blob) {
    try {
      raw = JSON.parse(await raw.text());
    } catch {
      raw = undefined;
    }
  }
  const body = raw as
    | { error?: { code?: string; message?: string; details?: ApiErrorDetail[]; request_id?: string; retry_after?: number } }
    | undefined;
  const envelope = body?.error;
  return new ApiError(
    response.status,
    envelope?.code ?? `HTTP_${response.status}`,
    envelope?.message ?? error.message,
    {
      details: envelope?.details,
      requestId: envelope?.request_id,
      retryAfter: envelope?.retry_after,
    },
  );
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    const apiError = await parseError(error);

    // One-shot CSRF recovery: refresh the token and replay the request.
    if (
      error.response?.status === 403 &&
      CSRF_CODES.has(apiError.code) &&
      config &&
      !config._csrfRetried
    ) {
      config._csrfRetried = true;
      try {
        const token = await ensureCsrfToken(true);
        config.headers = config.headers ?? {};
        (config.headers as Record<string, string>)["X-CSRF-Token"] = token;
        return await api(config);
      } catch {
        /* fall through to normal error handling */
      }
    }

    if (!config?.silentError) {
      logError("api", apiError, {
        method: config?.method,
        url: config?.url,
        status: apiError.status,
        code: apiError.code,
        requestId: apiError.requestId,
      });
    }

    return Promise.reject(apiError);
  },
);

export { ApiError };
