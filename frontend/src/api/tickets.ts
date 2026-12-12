import { apiFetch } from "@/api/client";
import { ticketsResponseSchema } from "@/types/schemas";

export const ticketKeys = {
  all: ["tickets"] as const,
};

export async function fetchTickets(limit = 50, offset = 0, signal?: AbortSignal) {
  return apiFetch(`/tickets?limit=${limit}&offset=${offset}`, {
    signal,
    schema: ticketsResponseSchema,
  });
}

export async function updateTicket(
  ticketId: string,
  input: { status: string; blocker_reason?: string; resolution_notes?: string },
) {
  return apiFetch<{ id: string; status: string }>(`/tickets/${encodeURIComponent(ticketId)}`, {
    method: "PATCH",
    body: input,
  });
}

export async function runFollowupCycle() {
  return apiFetch<{ processed: number; nudges: Array<{ case_id: string; message: string }> }>(
    "/followups/run-cycle",
    {
      method: "POST",
    },
  );
}
