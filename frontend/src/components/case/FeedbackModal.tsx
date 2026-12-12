import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { submitFeedback } from "@/api/knowledge";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { toast } from "@/components/ui/Toast";

export function FeedbackModal({
  open,
  onOpenChange,
  caseId,
  agentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  agentId?: string | null;
}) {
  const [targetType, setTargetType] = useState("CLASSIFICATION");
  const [note, setNote] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      submitFeedback({
        case_id: caseId,
        target_type: targetType,
        is_correct: false,
        correction_note: `${agentId ? `[${agentId}] ` : ""}${note.trim()}`,
      }),
    onSuccess: (res) => {
      toast({
        title: "Feedback recorded",
        description: res.knowledge_id
          ? "Saved and added to HUMAN_CORRECTION memory."
          : "Feedback logged for evaluation.",
        tone: "success",
      });
      setNote("");
      onOpenChange(false);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : "Could not submit feedback.");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      setErrorMsg("Please describe what the AI got wrong or what should happen instead.");
      return;
    }
    setErrorMsg(null);
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Flag Incorrect AI Decision</DialogTitle>
          <DialogDescription>
            Provide a correction note so engineering & PMs can refine prompts and institutional memory.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg && (
            <div role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errorMsg}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="feedback-target" className="block text-xs font-semibold">
              Decision Area
            </label>
            <select
              id="feedback-target"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
              className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
            >
              <option value="CLASSIFICATION">Classification / Triage</option>
              <option value="ROOT_CAUSE">Bug Root Cause / Patch</option>
              <option value="PRD_DRAFT">PRD / Requirements</option>
              <option value="RESPONSE">Agent Response Quality</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="feedback-note" className="block text-xs font-semibold">
              Correction Note
            </label>
            <textarea
              id="feedback-note"
              rows={4}
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Explain what was inaccurate and the expected ground truth..."
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Submit Feedback
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
