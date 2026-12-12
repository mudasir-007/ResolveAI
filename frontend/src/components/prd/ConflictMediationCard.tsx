import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Scale } from "lucide-react";
import { caseKeys } from "@/api/cases";
import { resolvePrdConflict } from "@/api/prds";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import type { PrdConflict } from "@/types/api";

function renderSide(side: unknown): string {
  if (side === null || side === undefined) return "Not specified";
  if (typeof side === "string") return side;
  return JSON.stringify(side, null, 2);
}

export function ConflictMediationCard({
  prdId,
  caseId,
  conflict,
}: {
  prdId: string;
  caseId: string;
  conflict: PrdConflict;
}) {
  const perms = usePermissions();
  const queryClient = useQueryClient();
  const [strategy, setStrategy] = useState<"KEEP_EXISTING" | "ADOPT_NEW" | "COMPROMISE">("COMPROMISE");
  const [statement, setStatement] = useState("");
  const [rationale, setRationale] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);

  const isResolved = conflict.status.toUpperCase() === "RESOLVED";

  const mutation = useMutation({
    mutationFn: () =>
      resolvePrdConflict(prdId, conflict.id, {
        resolution_strategy: strategy,
        final_decision_statement: statement.trim(),
        rationale: rationale.trim(),
      }),
    onSuccess: () => {
      toast({ title: "Conflict resolved", description: `Updated decision ${conflict.decision_key}`, tone: "success" });
      void queryClient.invalidateQueries({ queryKey: caseKeys.prd(caseId) });
      void queryClient.invalidateQueries({ queryKey: caseKeys.detail(caseId) });
    },
    onError: (err) => {
      setErrorText(err instanceof Error ? err.message : "Could not resolve conflict.");
    },
  });

  const handleResolve = (e: React.FormEvent) => {
    e.preventDefault();
    if (!statement.trim() || !rationale.trim()) {
      setErrorText("Both a final decision statement and mediation rationale are required.");
      return;
    }
    setErrorText(null);
    mutation.mutate();
  };

  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)]/40 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold text-[var(--fg-primary)]">
            {conflict.decision_key}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold">
          {isResolved && <CheckCircle2 className="h-3 w-3 text-emerald-500" aria-hidden="true" />}
          {conflict.status}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
            Position A (Existing / Stakeholder A)
          </div>
          <pre className="mt-1.5 whitespace-pre-wrap break-words font-sans text-xs text-[var(--fg-primary)]">
            {renderSide(conflict.a)}
          </pre>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
            Position B (Proposed / Stakeholder B)
          </div>
          <pre className="mt-1.5 whitespace-pre-wrap break-words font-sans text-xs text-[var(--fg-primary)]">
            {renderSide(conflict.b)}
          </pre>
        </div>
      </div>

      {!isResolved && (
        <form onSubmit={handleResolve} className="space-y-3 pt-1">
          {errorText && (
            <div role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errorText}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {(["KEEP_EXISTING", "ADOPT_NEW", "COMPROMISE"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={!perms.canResolveConflict}
                onClick={() => setStrategy(opt)}
                className={`rounded-[var(--radius-md)] border px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                  strategy === opt
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-fg)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]"
                }`}
              >
                {opt.replace(/_/g, " ")}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <label htmlFor={`stmt-${conflict.id}`} className="block text-xs font-medium text-[var(--fg-primary)]">
              Final Decision Statement
            </label>
            <textarea
              id={`stmt-${conflict.id}`}
              rows={2}
              disabled={!perms.canResolveConflict}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder="Agreed requirement statement..."
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--fg-primary)] disabled:opacity-60"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor={`rat-${conflict.id}`} className="block text-xs font-medium text-[var(--fg-primary)]">
              Mediation Rationale
            </label>
            <input
              id={`rat-${conflict.id}`}
              type="text"
              disabled={!perms.canResolveConflict}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Why this balances stakeholder needs..."
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] disabled:opacity-60"
            />
          </div>

          {perms.canResolveConflict ? (
            <Button type="submit" size="sm" loading={mutation.isPending}>
              Resolve Conflict
            </Button>
          ) : (
            <Tooltip content="Only Product Managers or Admins can resolve PRD conflicts.">
              <span className="inline-block">
                <Button type="button" size="sm" disabled>
                  Resolve Conflict (PM / Admin only)
                </Button>
              </span>
            </Tooltip>
          )}
        </form>
      )}
    </div>
  );
}
