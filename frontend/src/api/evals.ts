import { apiFetch } from "@/api/client";
import { evalRunDetailSchema, evalRunsResponseSchema } from "@/types/schemas";

export const evalKeys = {
  runs: ["evals", "runs"] as const,
  detail: (runId: string) => ["evals", "run", runId] as const,
};

export async function fetchEvalRuns(signal?: AbortSignal) {
  return apiFetch("/evals/runs", {
    signal,
    schema: evalRunsResponseSchema,
  });
}

export async function fetchEvalRunDetail(runId: string, signal?: AbortSignal) {
  return apiFetch(`/evals/runs/${encodeURIComponent(runId)}`, {
    signal,
    schema: evalRunDetailSchema,
  });
}

export async function triggerEvalRun(suite_name: string) {
  return apiFetch<{ eval_run_id: string; status: string; summary: Record<string, unknown> }>(
    "/evals/run",
    {
      method: "POST",
      body: { suite_name },
    },
  );
}
