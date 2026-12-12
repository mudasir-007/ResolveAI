import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Clock, ExternalLink, Play, Ticket } from "lucide-react";
import { fetchTickets, runFollowupCycle, ticketKeys, updateTicket } from "@/api/tickets";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/Drawer";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import { formatDateTime } from "@/lib/format";
import type { TicketItem } from "@/types/api";

const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "BLOCKED", "DELIVERED", "CLOSED"];

function isOverdue(iso?: string | null): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return !Number.isNaN(ts) && ts < Date.now();
}

export default function TicketsPage() {
  const perms = usePermissions();
  const queryClient = useQueryClient();

  const [selectedTicket, setSelectedTicket] = useState<TicketItem | null>(null);
  const [nextStatus, setNextStatus] = useState("DELIVERED");
  const [blockerReason, setBlockerReason] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState("");

  const ticketsQuery = useQuery({
    queryKey: ticketKeys.all,
    queryFn: ({ signal }) => fetchTickets(50, 0, signal),
  });

  const followupMutation = useMutation({
    mutationFn: runFollowupCycle,
    onSuccess: (res) => {
      toast({
        title: "Follow-up cycle completed",
        description: `Processed ${res.processed} ticket(s), generated ${res.nudges.length} nudge(s).`,
        tone: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ticketKeys.all });
    },
    onError: (err) => {
      toast({
        title: "Follow-up cycle failed",
        description: err instanceof Error ? err.message : "Could not run follow-ups",
        tone: "danger",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!selectedTicket) throw new Error("No ticket selected");
      return updateTicket(selectedTicket.id, {
        status: nextStatus,
        blocker_reason: blockerReason.trim() || undefined,
        resolution_notes: resolutionNotes.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast({
        title: "Ticket updated",
        description: `Status set to ${res.status}`,
        tone: "success",
      });
      setSelectedTicket(null);
      void queryClient.invalidateQueries({ queryKey: ticketKeys.all });
    },
    onError: (err) => {
      toast({
        title: "Update failed",
        description: err instanceof Error ? err.message : "Could not update ticket",
        tone: "danger",
      });
    },
  });

  const openDrawer = (t: TicketItem) => {
    setSelectedTicket(t);
    setNextStatus(t.status || "DELIVERED");
    setBlockerReason(t.blockers || "");
    setResolutionNotes("");
  };

  const tickets = ticketsQuery.data?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Tickets & Follow-Ups</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Track engineering & product delivery ownership and run closed-loop follow-up cycles.
          </p>
        </div>

        {perms.canRunFollowups ? (
          <Button
            loading={followupMutation.isPending}
            onClick={() => followupMutation.mutate()}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Run Follow-Up Cycle Now
          </Button>
        ) : (
          <Tooltip content="Staff role required to trigger follow-up nudges.">
            <span className="inline-block">
              <Button disabled>Run Follow-Up Cycle Now</Button>
            </span>
          </Tooltip>
        )}
      </div>

      {ticketsQuery.isError && (
        <ErrorAlert error={ticketsQuery.error} onRetry={() => void ticketsQuery.refetch()} />
      )}

      {ticketsQuery.isLoading ? (
        <Card className="space-y-3 p-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={Ticket}
          title="No tickets created yet"
          description="Approved bug fixes and feature PRDs automatically create tracked delivery tickets here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="table-scroll-container">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Delivery tickets table</caption>
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Title
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Case
                  </th>
                  <th scope="col" className="px-4 py-3">
                    SLA / Blockers
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {tickets.map((t) => {
                  const overdue = isOverdue(t.sla_due_at) && t.status !== "DELIVERED" && t.status !== "CLOSED";
                  return (
                    <tr key={t.id} className="hover:bg-[var(--bg-subtle)]/50">
                      <td className="px-4 py-3 font-medium text-[var(--fg-primary)]">{t.title}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[var(--fg-secondary)]">{t.type}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold">
                          {t.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <Link
                          to={`/cases/${t.case_id}`}
                          className="inline-flex items-center gap-1 font-mono text-[var(--accent-fg)] hover:underline"
                        >
                          {t.case_id.slice(0, 8)}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {t.sla_due_at ? (
                            <span
                              className={`inline-flex items-center gap-1 font-mono ${
                                overdue ? "font-semibold text-red-600 dark:text-red-400" : "text-[var(--fg-muted)]"
                              }`}
                            >
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {overdue ? `Overdue (${formatDateTime(t.sla_due_at)})` : formatDateTime(t.sla_due_at)}
                            </span>
                          ) : (
                            <span className="text-[var(--fg-muted)]">—</span>
                          )}
                          {t.blockers && (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                              <AlertCircle className="h-3 w-3" aria-hidden="true" />
                              {t.blockers}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {perms.canManageTickets ? (
                          <Button size="sm" variant="outline" onClick={() => openDrawer(t)}>
                            Update
                          </Button>
                        ) : (
                          <Tooltip content="Only staff roles can update ticket status.">
                            <span className="inline-block">
                              <Button size="sm" variant="outline" disabled>
                                Update
                              </Button>
                            </span>
                          </Tooltip>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Drawer
        open={selectedTicket !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedTicket(null);
        }}
      >
        <DrawerContent>
          <DrawerTitle>{selectedTicket?.title ?? "Update Ticket"}</DrawerTitle>
          <DrawerDescription>
            Change delivery state (e.g. simulate DELIVERED to trigger reporter validation).
          </DrawerDescription>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="mt-6 space-y-4"
          >
            <div className="space-y-1.5">
              <label htmlFor="ticket-status-select" className="block text-xs font-semibold">
                Status
              </label>
              <select
                id="ticket-status-select"
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value)}
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
              >
                {TICKET_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ticket-blocker" className="block text-xs font-semibold">
                Blocker Reason <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
              </label>
              <input
                id="ticket-blocker"
                type="text"
                value={blockerReason}
                onChange={(e) => setBlockerReason(e.target.value)}
                placeholder="Dependency or environment blocker..."
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ticket-notes" className="block text-xs font-semibold">
                Resolution Notes <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
              </label>
              <textarea
                id="ticket-notes"
                rows={4}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="PR merged, sandbox verified, ready for validation..."
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setSelectedTicket(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={updateMutation.isPending}>
                Save Ticket
              </Button>
            </div>
          </form>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
