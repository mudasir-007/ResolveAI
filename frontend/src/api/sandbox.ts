import { env } from "@/lib/env";
import { ApiError } from "@/types/api";

export interface SandboxHealthResponse {
  status: string;
  service?: string;
  [key: string]: unknown;
}

export interface SandboxDashboardSummary {
  total_loans?: number;
  total_outstanding_balance?: number;
  payments_count?: number;
  total_payments_amount?: number;
  active_curfew_window?: string;
  [key: string]: unknown;
}

function sandboxUrl(path: string): string {
  const base = env.sandboxBase.replace(/\/+$/, "");
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${base}${clean}`;
}

export async function fetchSandboxHealth(signal?: AbortSignal): Promise<SandboxHealthResponse> {
  const res = await fetch(sandboxUrl("/health"), { signal });
  if (!res.ok) {
    throw new ApiError(`Sandbox health check failed (${res.status})`, res.status);
  }
  return (await res.json()) as SandboxHealthResponse;
}

export async function fetchSandboxDashboardSummary(
  signal?: AbortSignal,
): Promise<SandboxDashboardSummary> {
  const res = await fetch(sandboxUrl("/dashboard/summary"), { signal });
  if (!res.ok) {
    throw new ApiError(`Sandbox summary failed (${res.status})`, res.status);
  }
  return (await res.json()) as SandboxDashboardSummary;
}
