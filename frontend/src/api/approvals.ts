import { apiFetch } from "@/api/client";
import { approvalsResponseSchema } from "@/types/schemas";

export const approvalKeys = {
  all: ["approvals"] as const,
};

export async function fetchApprovals(signal?: AbortSignal) {
  return apiFetch("/approvals", {
    signal,
    schema: approvalsResponseSchema,
  });
}

export async function decideApproval(
  approvalId: string,
  input: { decision: "APPROVED" | "REJECTED"; comment: string },
) {
  return apiFetch<{ approval_id: string; status: string }>(
    `/approvals/${encodeURIComponent(approvalId)}/decide`,
    {
      method: "POST",
      body: input,
    },
  );
}
