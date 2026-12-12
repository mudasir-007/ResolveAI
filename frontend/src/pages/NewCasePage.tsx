import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Paperclip, Send, Sparkles } from "lucide-react";
import { caseKeys, createCase } from "@/api/cases";
import { ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { toast } from "@/components/ui/Toast";
import { env } from "@/lib/env";

const EXAMPLE_PROMPTS = [
  {
    label: "Dashboard total mismatch bug",
    title: "CredCollect dashboard total collected does not match payments table",
    description:
      "The CredCollect dashboard summary shows a higher collected total than the actual settled payments. When checking loan LN-1001 and recent partial repayments, the aggregated number looks double-counted.",
  },
  {
    label: "Dialer blocked after 7 PM",
    title: "Outbound dialer fails after 19:00",
    description:
      "Agents in the CredCollect dialer get a 403 error saying calls are blocked after 7 PM IST. Is this a bug in the dialer or an intentional compliance policy?",
  },
  {
    label: "New Feature: Batch CSV Export",
    title: "Export filtered borrower delinquency report to CSV",
    description:
      "Operations team wants a batch CSV export feature in CredCollect so supervisors can download overdue loan buckets with EMI breakdown and agent notes.",
  },
];

export default function NewCasePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      createCase({
        title: title.trim() || undefined,
        description: description.trim(),
        channel: "web_console",
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: caseKeys.all });
      toast({
        title: "Case created",
        description: `Triage initialized (${res.current_category})`,
        tone: "success",
      });
      navigate(`/cases/${res.case_id}`);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (description.trim().length < 10) {
      setValidationError("Please provide at least 10 characters describing what happened, expected vs. actual behavior, and where it occurred.");
      return;
    }
    setValidationError(null);
    mutation.mutate();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Report Issue or Request Feature</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Describe what happened or what you want to build. ResolveAI will classify, check policy memory, and route to engineering or product agents.
        </p>
      </div>

      {/* Example Chips */}
      <section aria-label="Example scenarios" className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-secondary)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          Try an example CredCollect scenario
        </div>
        <div className="flex flex-wrap gap-2">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => {
                setTitle(ex.title);
                setDescription(ex.description);
                setValidationError(null);
              }}
              className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:border-[var(--accent)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              {ex.label}
            </button>
          ))}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Case Composer</CardTitle>
          <CardDescription>
            Include expected vs. actual behavior, affected loan/record IDs, or target business rules.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mutation.isError && <ErrorAlert error={mutation.error} />}
            {validationError && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)] px-3 py-2 text-xs text-[var(--tone-danger-fg)]"
              >
                {validationError}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="case-title" className="block text-xs font-semibold text-[var(--fg-primary)]">
                Summary Title <span className="font-normal text-[var(--fg-muted)]">(optional)</span>
              </label>
              <input
                id="case-title"
                name="title"
                type="text"
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Dashboard total collected double-counts partial repayments"
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="case-description"
                className="block text-xs font-semibold text-[var(--fg-primary)]"
              >
                Details <span aria-hidden="true" className="text-red-500">*</span>
              </label>
              <textarea
                id="case-description"
                name="description"
                required
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What happened? What did you expect instead? Which endpoint or CredCollect screen is affected?"
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
              />
            </div>

            {env.enableAttachmentsUi && (
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 p-3 text-xs text-[var(--fg-muted)]">
                <div className="flex items-center gap-2 font-medium text-[var(--fg-secondary)]">
                  <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                  Attachments (UI preview — upload integration behind feature flag)
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => navigate("/cases")} disabled={mutation.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                <Send className="h-4 w-4" aria-hidden="true" />
                Submit & Start Triage
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
