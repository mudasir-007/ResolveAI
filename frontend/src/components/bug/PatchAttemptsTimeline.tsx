import { AlertTriangle, Bug, GitBranch, Terminal } from "lucide-react";
import { DiffViewer } from "@/components/shared/DiffViewer";
import { EmptyState } from "@/components/shared/ErrorAlert";
import { PatchStatusBadge } from "@/components/shared/StatusBadge";
import type { InvestigationItem } from "@/types/api";

export function PatchAttemptsTimeline({
  items,
  transientInvestigation,
}: {
  items: InvestigationItem[];
  transientInvestigation?: Record<string, unknown> | null;
}) {
  const transientDiff =
    typeof transientInvestigation?.diff === "string"
      ? transientInvestigation.diff
      : typeof transientInvestigation?.diff_text === "string"
        ? transientInvestigation.diff_text
        : null;
  const transientBranch =
    typeof transientInvestigation?.branch === "string" ? transientInvestigation.branch : null;
  const transientEscalation =
    transientInvestigation?.escalation_packet &&
    typeof transientInvestigation.escalation_packet === "object"
      ? (transientInvestigation.escalation_packet as Record<string, unknown>)
      : null;

  if (items.length === 0 && !transientInvestigation) {
    return (
      <EmptyState
        icon={Bug}
        title="No sandbox investigation yet"
        description="Bug investigations, root-cause diagnostics, and verified sandbox patch attempts appear here once AGT-BUG executes."
      />
    );
  }

  return (
    <div className="space-y-4">
      {transientBranch && (
        <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
          <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span className="text-[var(--fg-muted)]">Sandbox branch:</span>
          <code className="font-mono font-semibold text-[var(--fg-primary)]">{transientBranch}</code>
        </div>
      )}

      {transientDiff && <DiffViewer unifiedDiff={transientDiff} />}

      {transientEscalation && (
        <div className="rounded-[var(--radius-lg)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)]/50 p-3.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[var(--tone-danger-fg)]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Escalation Packet Summary
          </div>
          <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-[var(--fg-primary)]">
            {JSON.stringify(transientEscalation, null, 2)}
          </pre>
        </div>
      )}

      {items.map((inv) => (
        <div
          key={inv.id}
          className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-[var(--fg-primary)]">
              Investigation {inv.id.slice(0, 8)}
            </span>
            <PatchStatusBadge status={inv.status} />
          </div>

          {inv.root_cause && (
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-3 text-xs">
              <div className="font-semibold text-[var(--fg-primary)]">Root Cause Diagnosis</div>
              <p className="mt-1 whitespace-pre-wrap text-[var(--fg-secondary)]">{inv.root_cause}</p>
            </div>
          )}

          {inv.summary && (
            <div className="text-xs text-[var(--fg-secondary)]">
              <span className="font-semibold text-[var(--fg-primary)]">Grounded Evidence: </span>
              <span className="whitespace-pre-wrap">{inv.summary}</span>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--fg-primary)]">
              Patch Attempts ({inv.patch_attempts.length})
            </div>
            {inv.patch_attempts.length === 0 ? (
              <p className="text-xs text-[var(--fg-muted)]">No patch attempts recorded for this run.</p>
            ) : (
              <ol className="space-y-2 border-l-2 border-[var(--border-strong)] pl-3">
                {inv.patch_attempts.map((pa) => (
                  <li
                    key={pa.attempt}
                    className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[var(--fg-primary)]">
                        Attempt #{pa.attempt}
                      </span>
                      <div className="flex items-center gap-2">
                        {pa.exit_code !== null && pa.exit_code !== undefined && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--fg-muted)]">
                            <Terminal className="h-3 w-3" aria-hidden="true" />
                            exit {pa.exit_code}
                          </span>
                        )}
                        <PatchStatusBadge status={pa.status} />
                      </div>
                    </div>

                    {pa.diff_summary && (
                      <div className="mt-2">
                        <DiffViewer unifiedDiff={pa.diff_summary} />
                      </div>
                    )}
                    {pa.test_output && (
                      <pre className="mt-2 max-h-40 overflow-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 font-mono text-[11px] text-[var(--fg-secondary)]">
                        {pa.test_output}
                      </pre>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
