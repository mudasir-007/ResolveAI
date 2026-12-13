const rawApiBase =
  (import.meta.env.VITE_API_BASE as string | undefined) || "http://localhost:18000/api/v1";

// Redirect stale un-suffixed Render URL (occupied by another Render app) to the deployed ResolveAI service.
const resolvedApiBase =
  rawApiBase.replace(/\/+$/, "") === "https://resolveai-backend.onrender.com/api/v1"
    ? "https://resolveai-backend-astn.onrender.com/api/v1"
    : rawApiBase;

const grafanaUrl =
  (import.meta.env.VITE_GRAFANA_URL as string | undefined) || "http://localhost:13001";

const defaultLokiExploreUrl = `${grafanaUrl.replace(/\/+$/, "")}/explore?schemaVersion=1&panes=${encodeURIComponent(
  JSON.stringify({
    loki: {
      datasource: "loki",
      queries: [{ refId: "A", expr: '{compose_service=~"backend|sandbox"}' }],
    },
  }),
)}`;

export const env = {
  apiBase: resolvedApiBase,
  sandboxBase: (import.meta.env.VITE_SANDBOX_BASE as string | undefined) || "/sandbox-api",
  grafanaUrl,
  prometheusUrl: (import.meta.env.VITE_PROMETHEUS_URL as string | undefined) || "http://localhost:19090",
  lokiUrl: (import.meta.env.VITE_LOKI_URL as string | undefined) || defaultLokiExploreUrl,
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
