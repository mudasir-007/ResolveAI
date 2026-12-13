import { apiFetch } from "@/api/client";
import type { AuthUser, HealthResponse } from "@/types/api";
import {
  authLoginResponseSchema,
  authUserSchema,
  healthResponseSchema,
  usersListSchema,
} from "@/types/schemas";

export async function loginRequest(email: string, password: string): Promise<{ access_token: string }> {
  return apiFetch("/auth/login", {
    method: "POST",
    body: { email, password },
    skipAuth: true,
    schema: authLoginResponseSchema,
  });
}

export async function registerReporterRequest(input: {
  full_name: string;
  email: string;
  password: string;
}): Promise<{ access_token: string }> {
  return apiFetch("/auth/register", {
    method: "POST",
    body: input,
    skipAuth: true,
    schema: authLoginResponseSchema,
  });
}

export async function createStaffUser(input: {
  full_name: string;
  email: string;
  password: string;
  role: "PRODUCT_MANAGER" | "ENGINEER";
}): Promise<AuthUser> {
  return apiFetch("/users", {
    method: "POST",
    body: input,
    schema: authUserSchema,
  });
}

export async function fetchMe(tokenOverride?: string, signal?: AbortSignal): Promise<AuthUser> {
  return apiFetch("/auth/me", {
    signal,
    headers: tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : undefined,
    skipAuth: Boolean(tokenOverride),
    schema: authUserSchema,
  });
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiFetch("/health", {
    signal,
    skipAuth: true,
    retries: 1,
    schema: healthResponseSchema,
  });
}

export async function fetchUsers(limit = 50, offset = 0, signal?: AbortSignal) {
  return apiFetch(`/users?limit=${limit}&offset=${offset}`, {
    signal,
    schema: usersListSchema,
  });
}
