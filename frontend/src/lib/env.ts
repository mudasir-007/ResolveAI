export const env = {
  apiBase: (import.meta.env.VITE_API_BASE as string | undefined) || "http://localhost:18000/api/v1",
  sandboxBase: (import.meta.env.VITE_SANDBOX_BASE as string | undefined) || "/sandbox-api",
  grafanaUrl: (import.meta.env.VITE_GRAFANA_URL as string | undefined) || "http://localhost:13001",
  prometheusUrl: (import.meta.env.VITE_PROMETHEUS_URL as string | undefined) || "http://localhost:19090",
  langsmithUrl: (import.meta.env.VITE_LANGSMITH_URL as string | undefined) || "",
  appEnv: (import.meta.env.VITE_APP_ENV as string | undefined) || "development",
  enableAttachmentsUi: (import.meta.env.VITE_ENABLE_ATTACHMENTS_UI as string | undefined) === "true",
} as const;

export function isDevelopmentEnv(healthAppEnv?: string): boolean {
  if (healthAppEnv) {
    return healthAppEnv.toLowerCase() === "development" || healthAppEnv.toLowerCase() === "dev";
  }
  return env.appEnv.toLowerCase() === "development" || env.appEnv.toLowerCase() === "dev";
}
