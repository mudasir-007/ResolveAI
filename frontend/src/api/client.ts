import type { z } from "zod";
import { env } from "@/lib/env";
import { getAccessToken, useAuthStore } from "@/stores/auth";
import { ApiError } from "@/types/api";

export interface ApiFetchOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  schema?: z.ZodType<T>;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  baseUrl?: string;
  retries?: number;
}

function buildUrl(baseUrl: string, path: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

export function extractErrorMessage(status: number, payload: unknown): {
  message: string;
  code?: string;
  traceId?: string;
} {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const detail = record.detail;
    if (typeof detail === "string") {
      return { message: friendlyHttpMessage(status, detail) };
    }
    if (detail && typeof detail === "object") {
      const detailObj = detail as Record<string, unknown>;
      const code = typeof detailObj.code === "string" ? detailObj.code : undefined;
      const traceId = typeof detailObj.trace_id === "string" ? detailObj.trace_id : undefined;
      const rawMsg =
        typeof detailObj.message === "string"
          ? detailObj.message
          : typeof detailObj.error === "string"
            ? detailObj.error
            : JSON.stringify(detailObj);
      if (code === "AI_PROVIDER_UNAVAILABLE") {
        return {
          code,
          traceId,
          message:
            rawMsg ||
            "AI providers are temporarily unavailable. Please verify LLM credentials or retry shortly.",
        };
      }
      return {
        code,
        traceId,
        message: friendlyHttpMessage(status, rawMsg),
      };
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as Record<string, unknown>;
      if (first && typeof first.msg === "string") {
        return { message: `Validation error: ${first.msg}` };
      }
    }
  }
  return { message: friendlyHttpMessage(status) };
}

export function friendlyHttpMessage(status: number, fallback?: string): string {
  if (status === 401) {
    return fallback || "Your session expired. Please sign in again.";
  }
  if (status === 403) {
    return fallback || "You do not have permission to perform this action with your current role.";
  }
  if (status === 404) {
    return fallback || "The requested resource was not found.";
  }
  if (status === 409) {
    return fallback || "This action conflicted with the current state. Refresh and try again.";
  }
  if (status === 422) {
    return fallback || "Submitted data failed validation. Please review your inputs.";
  }
  if (status === 429) {
    return fallback || "Rate limit exceeded. Please wait a moment before trying again.";
  }
  if (status === 503) {
    return fallback || "AI providers or backing services are temporarily unavailable.";
  }
  return fallback || `Request failed with status ${status}`;
}

function shouldRetryGet(method: string, status: number | null): boolean {
  if (method !== "GET") return false;
  if (status === null) return true; // network error
  return status >= 500 || status === 429;
}

async function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function handleUnauthorizedRedirect(): void {
  useAuthStore.getState().clearSession();
  if (typeof window !== "undefined") {
    const current = window.location.pathname + window.location.search;
    if (!window.location.pathname.startsWith("/login")) {
      const nextParam = current && current !== "/" ? `?next=${encodeURIComponent(current)}` : "";
      window.location.assign(`/login${nextParam}`);
    }
  }
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions<T> = {}): Promise<T> {
  const method = options.method ?? "GET";
  const maxRetries = options.retries ?? (method === "GET" ? 2 : 0);
  const url = buildUrl(options.baseUrl ?? env.apiBase, path);

  let attempt = 0;
  while (true) {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    };

    const token = options.skipAuth ? null : getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        throw err;
      }
      if (attempt < maxRetries && shouldRetryGet(method, null)) {
        attempt += 1;
        await delayWithSignal(250 * 2 ** (attempt - 1), options.signal);
        continue;
      }
      throw new ApiError("Network error while reaching the ResolveAI backend.", 0, {
        code: "NETWORK_ERROR",
        raw: err,
      });
    }

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        // non-JSON error body
      }
      if (response.status === 401 && !options.skipAuth) {
        handleUnauthorizedRedirect();
      }
      if (attempt < maxRetries && shouldRetryGet(method, response.status)) {
        attempt += 1;
        await delayWithSignal(300 * 2 ** (attempt - 1), options.signal);
        continue;
      }
      const extracted = extractErrorMessage(response.status, payload);
      throw new ApiError(extracted.message, response.status, {
        code: extracted.code,
        traceId: extracted.traceId,
        raw: payload,
      });
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const json = (await response.json()) as unknown;
    if (options.schema) {
      const parsed = options.schema.safeParse(json);
      if (!parsed.success) {
        throw new ApiError("Unexpected response shape from backend API.", response.status, {
          code: "SCHEMA_MISMATCH",
          raw: parsed.error,
        });
      }
      return parsed.data;
    }
    return json as T;
  }
}
