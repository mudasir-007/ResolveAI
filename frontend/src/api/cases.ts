import { apiFetch } from "@/api/client";
import type {
  CaseDetailResponse,
  CaseListResponse,
  CreateCaseResponse,
  PostMessageResponse,
} from "@/types/api";
import {
  caseDetailResponseSchema,
  caseListResponseSchema,
  createCaseResponseSchema,
  investigationsResponseSchema,
  postMessageResponseSchema,
} from "@/types/schemas";

export const caseKeys = {
  all: ["cases"] as const,
  list: (limit: number, offset: number) => ["cases", "list", { limit, offset }] as const,
  detail: (caseId: string) => ["cases", "detail", caseId] as const,
  investigations: (caseId: string) => ["cases", "investigations", caseId] as const,
  prd: (caseId: string) => ["cases", "prd", caseId] as const,
};

export async function fetchCases(limit = 20, offset = 0, signal?: AbortSignal): Promise<CaseListResponse> {
  return apiFetch(`/cases?limit=${limit}&offset=${offset}`, {
    signal,
    schema: caseListResponseSchema,
  });
}

export async function fetchCaseDetail(caseId: string, signal?: AbortSignal): Promise<CaseDetailResponse> {
  return apiFetch(`/cases/${encodeURIComponent(caseId)}`, {
    signal,
    schema: caseDetailResponseSchema,
  });
}

export async function createCase(input: {
  title?: string;
  description: string;
  channel?: string;
}): Promise<CreateCaseResponse> {
  return apiFetch("/cases", {
    method: "POST",
    body: input,
    schema: createCaseResponseSchema,
  });
}

export async function postCaseMessage(caseId: string, content: string): Promise<PostMessageResponse> {
  return apiFetch(`/cases/${encodeURIComponent(caseId)}/messages`, {
    method: "POST",
    body: { content },
    schema: postMessageResponseSchema,
  });
}

export async function reclassifyCase(
  caseId: string,
  input: { new_category: string; reason: string; record_as_feedback: boolean },
) {
  return apiFetch<{ case_id: string; from: string; to: string }>(
    `/cases/${encodeURIComponent(caseId)}/reclassify`,
    {
      method: "POST",
      body: input,
    },
  );
}

export async function validateCaseResolution(
  caseId: string,
  input: { is_resolved: boolean; feedback_notes: string },
) {
  return apiFetch<{ case_id: string; status: string; message: string }>(
    `/cases/${encodeURIComponent(caseId)}/validate-resolution`,
    {
      method: "POST",
      body: input,
    },
  );
}

export async function fetchCaseInvestigations(caseId: string, signal?: AbortSignal) {
  return apiFetch(`/cases/${encodeURIComponent(caseId)}/investigations`, {
    signal,
    schema: investigationsResponseSchema,
  });
}
