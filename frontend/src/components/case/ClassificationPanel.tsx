import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, History } from "lucide-react";
import { caseKeys, reclassifyCase } from "@/api/cases";
import { CategoryBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import { formatConfidence } from "@/lib/format";
import { ALL_CASE_CATEGORIES, getCategoryMeta } from "@/lib/status";
import type { ClassificationHistoryItem } from "@/types/api";

export function ClassificationPanel({
  caseId,
  currentCategory,
  history,
}: {
  caseId: string;
  currentCategory: string;
  history: ClassificationHistoryItem[];
}) {
  const perms = usePermissions();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [newCategory, setNewCategory] = useState(currentCategory);
  const [reason, setReason] = useState("");
  const [recordFeedback, setRecordFeedback] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const latestConfidence = history.length > 0 ? history[history.length - 1]?.confidence : undefined;

  const mutation = useMutation({
    mutationFn: () =>
      reclassifyCase(caseId, {
        new_category: newCategory,
        reason: reason.trim(),
        record_as_feedback: recordFeedback,
      }),
    onSuccess: (res) => {
      toast({
        title: "Case reclassified",
        description: `${res.from} → ${res.to}`,
        tone: "success",
      });
      setModalOpen(false);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: caseKeys.detail(caseId) });
      void queryClient.invalidateQueries({ queryKey: caseKeys.all });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : "Failed to reclassify case.");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setErrorMsg("Please explain why the classification is being overridden.");
      return;
    }
    setErrorMsg(null);
    mutation.mutate();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              Current Classification
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <CategoryBadge category={currentCategory} />
              {latestConfidence !== undefined && (
                <span className="font-mono text-xs font-semibold text-[var(--fg-secondary)]">
                  {formatConfidence(latestConfidence)} confidence
                </span>
              )}
            </div>
          </div>

          {perms.canReclassify ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setNewCategory(currentCategory);
                setModalOpen(true);
              }}
            >
              <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Override
            </Button>
          ) : (
            <Tooltip content="Only Engineers, Product Managers, or Admins can override classifications.">
              <span className="inline-block">
                <Button size="sm" variant="outline" disabled>
                  Override
                </Button>
              </span>
            </Tooltip>
          )}
        </div>

        {latestConfidence !== undefined && (
          <div className="space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all"
                style={{ width: `${Math.min(Math.max(latestConfidence * 100, 4), 100)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          Classification Timeline ({history.length})
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-[var(--fg-muted)]">No classification history recorded yet.</p>
        ) : (
          <ol className="space-y-2 border-l-2 border-[var(--border-strong)] pl-3">
            {history.map((item, idx) => (
              <li
                key={idx}
                className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <CategoryBadge category={item.category} />
                  <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                    {formatConfidence(item.confidence)}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-[var(--fg-secondary)]">{item.rationale}</p>
              </li>
            ))}
          </ol>
        )}
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Override Classification</DialogTitle>
            <DialogDescription>
              Reclassify this case and optionally feed the correction into institutional memory.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div role="alert" className="text-xs text-red-600 dark:text-red-400">
                {errorMsg}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="reclassify-select" className="block text-xs font-semibold">
                Target Category
              </label>
              <select
                id="reclassify-select"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
              >
                {ALL_CASE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {getCategoryMeta(cat).label} ({cat})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reclassify-reason" className="block text-xs font-semibold">
                Rationale
              </label>
              <textarea
                id="reclassify-reason"
                rows={3}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this classification is more accurate..."
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                id="reclassify-feedback"
                type="checkbox"
                checked={recordFeedback}
                onChange={(e) => setRecordFeedback(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <label htmlFor="reclassify-feedback" className="text-xs text-[var(--fg-secondary)]">
                Record as HUMAN_CORRECTION feedback in Knowledge Base
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                Save Classification
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
