import { useMemo, useState } from "react";
import { CheckCircle2, FileText } from "lucide-react";
import { ConflictMediationCard } from "@/components/prd/ConflictMediationCard";
import { DiffViewer } from "@/components/shared/DiffViewer";
import { EmptyState } from "@/components/shared/ErrorAlert";
import type { PrdDetailResponse } from "@/types/api";

function formatVersionText(version: Record<string, unknown> | undefined): string {
  if (!version) return "";
  const content = version.content ?? version;
  return typeof content === "string" ? content : JSON.stringify(content, null, 2);
}

export function PrdInspectorPanel({
  caseId,
  prd,
}: {
  caseId: string;
  prd: PrdDetailResponse | undefined;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showDiff, setShowDiff] = useState(false);

  const versions = prd?.versions ?? [];
  const activeIdx = Math.min(selectedIdx, Math.max(versions.length - 1, 0));
  const currentVersion = versions[activeIdx];
  const prevVersion = activeIdx + 1 < versions.length ? versions[activeIdx + 1] : versions[0];

  const versionContent = useMemo(() => {
    if (!currentVersion) return null;
    const raw = currentVersion.content;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      return raw as Record<string, unknown>;
    }
    return currentVersion;
  }, [currentVersion]);

  if (!prd) {
    return (
      <EmptyState
        icon={FileText}
        title="No PRD generated yet"
        description="Feature and enhancement cases generate versioned PRDs, agreed decisions, and conflict mediation cards here."
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
        <div>
          <span className="font-mono font-semibold text-[var(--fg-primary)]">
            PRD {prd.prd_id.slice(0, 8)}
          </span>
          <span className="ml-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium">
            {prd.status}
          </span>
        </div>

        {versions.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="prd-version-select" className="text-[var(--fg-muted)]">
              Version:
            </label>
            <select
              id="prd-version-select"
              value={activeIdx}
              onChange={(e) => setSelectedIdx(Number(e.target.value))}
              className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
            >
              {versions.map((v, idx) => (
                <option key={idx} value={idx}>
                  v{String(v.version ?? idx + 1)}
                </option>
              ))}
            </select>
            {versions.length >= 2 && (
              <button
                type="button"
                onClick={() => setShowDiff((d) => !d)}
                className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium hover:bg-[var(--bg-muted)] cursor-pointer"
              >
                {showDiff ? "Hide Diff" : "Compare"}
              </button>
            )}
          </div>
        )}
      </div>

      {prd.conflicts.length > 0 && (
        <section aria-label="PRD Conflicts" className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
            Stakeholder Conflicts ({prd.conflicts.length})
          </h3>
          {prd.conflicts.map((c) => (
            <ConflictMediationCard key={c.id} prdId={prd.prd_id} caseId={caseId} conflict={c} />
          ))}
        </section>
      )}

      {showDiff && versions.length >= 2 && (
        <DiffViewer
          oldText={formatVersionText(prevVersion)}
          newText={formatVersionText(currentVersion)}
          oldLabel="Baseline"
          newLabel={`v${String(currentVersion?.version ?? activeIdx + 1)}`}
        />
      )}

      {versionContent && (
        <section aria-label="PRD content" className="space-y-3">
          {["problem_statement", "problem", "summary"].map((key) =>
            typeof versionContent[key] === "string" ? (
              <div key={key} className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-3 text-xs">
                <div className="font-semibold capitalize text-[var(--fg-primary)]">
                  {key.replace(/_/g, " ")}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[var(--fg-secondary)]">
                  {String(versionContent[key])}
                </p>
              </div>
            ) : null,
          )}

          {["goals", "scope", "in_scope", "out_of_scope", "alternatives"].map((key) => {
            const val = versionContent[key];
            if (!Array.isArray(val) || val.length === 0) return null;
            return (
              <div key={key} className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-3 text-xs">
                <div className="font-semibold capitalize text-[var(--fg-primary)]">
                  {key.replace(/_/g, " ")}
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[var(--fg-secondary)]">
                  {val.map((entry, idx) => (
                    <li key={idx}>
                      {typeof entry === "string" ? entry : JSON.stringify(entry)}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}

          {Array.isArray(versionContent.success_metrics) && versionContent.success_metrics.length > 0 && (
            <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)]">
              <div className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-semibold">
                Success Metrics
              </div>
              <div className="table-scroll-container">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-default)] text-[var(--fg-muted)]">
                      <th scope="col" className="px-3 py-2">
                        Metric
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Target
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {versionContent.success_metrics.map((m, i) => {
                      const rec = (m && typeof m === "object" ? m : { metric: String(m) }) as Record<
                        string,
                        unknown
                      >;
                      return (
                        <tr key={i}>
                          <td className="px-3 py-2 font-medium">
                            {String(rec.metric ?? rec.name ?? JSON.stringify(rec))}
                          </td>
                          <td className="px-3 py-2 text-[var(--fg-secondary)]">
                            {String(rec.target ?? rec.goal ?? "—")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {prd.decisions.length > 0 && (
        <section aria-label="Agreed PRD decisions" className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
            Decisions ({prd.decisions.length})
          </h3>
          <div className="space-y-2">
            {prd.decisions.map((dec) => (
              <div
                key={dec.key}
                className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs"
              >
                <div>
                  <div className="font-mono font-semibold text-[var(--fg-primary)]">{dec.key}</div>
                  <p className="mt-1 text-[var(--fg-secondary)]">{dec.statement}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--tone-success-border)] bg-[var(--tone-success-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tone-success-fg)]">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {dec.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
