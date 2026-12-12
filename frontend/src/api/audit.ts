import { apiFetch } from "@/api/client";
import { auditEventsResponseSchema } from "@/types/schemas";

export async function fetchAuditEvents(caseId?: string, limit = 100, signal?: AbortSignal) {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (caseId?.trim()) params.set("case_id", caseId.trim());
  return apiFetch(`/audit-events?${params.toString()}`, {
    signal,
    schema: auditEventsResponseSchema,
  });
}
