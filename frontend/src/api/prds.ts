import { apiFetch } from "@/api/client";
import type { PrdDetailResponse } from "@/types/api";
import { prdDetailResponseSchema } from "@/types/schemas";

export async function fetchCasePrd(caseId: string, signal?: AbortSignal): Promise<PrdDetailResponse> {
  return apiFetch(`/cases/${encodeURIComponent(caseId)}/prd`, {
    signal,
    schema: prdDetailResponseSchema,
  });
}

export async function resolvePrdConflict(
  prdId: string,
  conflictId: string,
  input: {
    resolution_strategy: string;
    final_decision_statement: string;
    rationale: string;
  },
) {
  return apiFetch<{ conflict_id: string; status: string }>(
    `/prds/${encodeURIComponent(prdId)}/conflicts/${encodeURIComponent(conflictId)}/resolve`,
    {
      method: "POST",
      body: input,
    },
  );
}
