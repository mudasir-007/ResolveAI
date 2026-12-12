import { apiFetch } from "@/api/client";
import { metricsSummaryResponseSchema } from "@/types/schemas";

export async function fetchMetricsSummary(signal?: AbortSignal) {
  return apiFetch("/metrics/summary", {
    signal,
    schema: metricsSummaryResponseSchema,
  });
}
