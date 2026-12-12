import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, ShieldAlert, XCircle } from "lucide-react";
import { approvalKeys, decideApproval } from "@/api/approvals";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import { inferRequiredRolesForApproval } from "@/lib/permissions";
import type { ApprovalItem } from "@/types/api";

export function ApprovalActionCard({ item }: { item: ApprovalItem }) {
  const perms = usePermissions();
  const queryClient = useQueryClient();

  const [comment, setComment] = useState("");
  const [confirmDecision, setConfirmDecision] = useState<"APPROVED" | "REJECTED" | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isPending = item.status.toUpperCase() === "PENDING";
  const allowed = perms.canDecideApproval(item.required_role ?? item.action_type);
  const requiredRoles = inferRequiredRolesForApproval(item);

  const mutation = useMutation({
    mutationFn: (decision: "APPROVED" | "REJECTED") =>
      decideApproval(item.id, { decision, comment: comment.trim() }),
    onMutate: async (decision) => {
      await queryClient.cancelQueries({ queryKey: approvalKeys.all });
      const prev = queryClient.getQueryData<{ items: ApprovalItem[] }>(approvalKeys.all);
      if (prev) {
        queryClient.setQueryData(approvalKeys.all, {
          items: prev.items.map((a) =>
            a.id === item.id ? { ...a, status: decision, decision_comment: comment.trim() } : a,
          ),
        });
      }
      return { prev };
    },
    onError: (err, _d, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(approvalKeys.all, ctx.prev);
      }
      toast({
        title: "Decision failed",
        description: err instanceof Error ? err.message : "Could not record approval decision",
        tone: "danger",
      });
    },
    onSuccess: (res) => {
      setConfirmDecision(null);
      toast({
        title: `Approval ${res.status}`,
        description: `${item.action_type} decision recorded.`,
        tone: res.status === "APPROVED" ? "success" : "warning",
      });
      void queryClient.invalidateQueries({ queryKey: approvalKeys.all });
    },
  });

  const openConfirm = (decision: "APPROVED" | "REJECTED") => {
    if (!comment.trim()) {
      setValidationError("A brief audit comment is required before approving or rejecting.");
      return;
    }
    setValidationError(null);
    setConfirmDecision(decision);
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span className="font-mono text-xs font-bold text-[var(--fg-primary)]">
              {item.action_type}
            </span>
            <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold">
              {item.status}
            </span>
          </div>
          <div className="text-xs text-[var(--fg-muted)]">
            Required role: <span className="font-mono">{requiredRoles.join(" / ")}</span> ·{" "}
            <Link
              to={`/cases/${item.case_id}`}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent-fg)] hover:underline"
            >
              Case {item.case_id.slice(0, 8)}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {item.context_json && Object.keys(item.context_json).length > 0 && (
        <pre className="max-h-40 overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 font-mono text-[11px] text-[var(--fg-secondary)]">
          {JSON.stringify(item.context_json, null, 2)}
        </pre>
      )}

      {isPending ? (
        <div className="space-y-2.5 pt-1">
          {validationError && (
            <div role="alert" className="text-xs text-red-600 dark:text-red-400">
              {validationError}
            </div>
          )}
          <div>
            <label htmlFor={`appr-comment-${item.id}`} className="sr-only">
              Decision comment
            </label>
            <input
              id={`appr-comment-${item.id}`}
              type="text"
              disabled={!allowed}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                allowed
                  ? "Enter required audit comment before deciding..."
                  : `Requires ${requiredRoles.join(" or ")} permissions`
              }
              className="w-full min-h-9 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--fg-primary)] disabled:opacity-60"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {allowed ? (
              <>
                <Button size="sm" variant="primary" onClick={() => openConfirm("APPROVED")}>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Approve
                </Button>
                <Button size="sm" variant="danger" onClick={() => openConfirm("REJECTED")}>
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Reject
                </Button>
              </>
            ) : (
              <Tooltip content={`Requires ${requiredRoles.join(" or ")} role to decide.`}>
                <span className="inline-flex gap-2">
                  <Button size="sm" disabled>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger" disabled>
                    Reject
                  </Button>
                </span>
              </Tooltip>
            )}
          </div>
        </div>
      ) : (
        item.decision_comment && (
          <div className="rounded bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--fg-secondary)]">
            <span className="font-semibold text-[var(--fg-primary)]">Decision comment: </span>
            {item.decision_comment}
          </div>
        )
      )}

      <ConfirmDialog
        open={confirmDecision !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDecision(null);
        }}
        title={confirmDecision === "APPROVED" ? `Approve ${item.action_type}?` : `Reject ${item.action_type}?`}
        description={`This records an auditable ${confirmDecision ?? ""} decision with your comment: "${comment}".`}
        confirmLabel={confirmDecision === "APPROVED" ? "Confirm Approval" : "Confirm Rejection"}
        confirmVariant={confirmDecision === "APPROVED" ? "primary" : "danger"}
        loading={mutation.isPending}
        onConfirm={() => {
          if (confirmDecision) mutation.mutate(confirmDecision);
        }}
      />
    </Card>
  );
}
