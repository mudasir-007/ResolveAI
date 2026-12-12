import { apiFetch } from "@/api/client";
import { knowledgeResponseSchema } from "@/types/schemas";

export const knowledgeKeys = {
  search: (q: string) => ["knowledge", { q }] as const,
};

export async function fetchKnowledge(q: string, signal?: AbortSignal) {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return apiFetch(`/knowledge${qs}`, {
    signal,
    schema: knowledgeResponseSchema,
  });
}

export async function createKnowledgeItem(input: {
  external_id?: string;
  title: string;
  body: string;
  authority?: string;
  status?: string;
}) {
  return apiFetch<{ id: string; embedding_dim: number; embedding_model: string }>("/knowledge", {
    method: "POST",
    body: input,
  });
}

export async function updateKnowledgeStatus(itemId: string, status: "ACTIVE" | "CONFLICTING" | "OUTDATED") {
  return apiFetch<{ id: string; status: string }>(
    `/knowledge/${encodeURIComponent(itemId)}/status`,
    {
      method: "PATCH",
      body: { status },
    },
  );
}

export async function submitFeedback(input: {
  case_id?: string;
  target_type: string;
  is_correct: boolean;
  correction_note: string;
  langsmith_run_id?: string;
}) {
  return apiFetch<{ feedback_id: string; knowledge_id?: string }>("/feedback", {
    method: "POST",
    body: input,
  });
}
