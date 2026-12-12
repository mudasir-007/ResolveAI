import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FlaskConical, Play, ShieldBan, XCircle } from "lucide-react";
import { evalKeys, fetchEvalRunDetail, fetchEvalRuns, triggerEvalRun } from "@/api/evals";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/Drawer";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import type { EvalResultItem } from "@/types/api";

const EVAL_SUITES = [
  { value: "mandatory_scenarios", label: "Mandatory Scenarios (5 Canonical Flows)" },
  { value: "pillar_regression", label: "Pillar Regression Suite" },
  { value: "adversarial_security", label: "Adversarial & Prompt-Injection Security" },
];

export default function EvalsPage() {
  const perms = usePermissions();
  const queryClient = useQueryClient();

  const [suite, setSuite] = useState("mandatory_scenarios");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedScenario, setSelectedScenario] = useState<EvalResultItem | null>(null);

  const runsQuery = useQuery({
    queryKey: evalKeys.runs,
    queryFn: ({ signal }) => fetchEvalRuns(signal),
    enabled: perms.canRunEvals,
  });

  const activeRunId = selectedRunId ?? runsQuery.data?.items[0]?.run_id ?? null;

  const detailQuery = useQuery({
    queryKey: evalKeys.detail(activeRunId ?? ""),
    queryFn: ({ signal }) => fetchEvalRunDetail(activeRunId!, signal),
    enabled: perms.canRunEvals && Boolean(activeRunId),
    refetchInterval: (query) => {
      const status = query.state.data?.status?.toUpperCase();
      return status === "RUNNING" || status === "QUEUED" ? 2000 : false;
    },
  });

  const runMutation = useMutation({
    mutationFn: () => triggerEvalRun(suite),
    onSuccess: (res) => {
      setSelectedRunId(res.eval_run_id);
      toast({
        title: "Eval run started",
        description: `Suite ${suite} (${res.status})`,
        tone: "success",
      });
      void queryClient.invalidateQueries({ queryKey: evalKeys.runs });
      void queryClient.invalidateQueries({ queryKey: evalKeys.detail(res.eval_run_id) });
    },
    onError: (err) => {
      toast({
        title: "Eval execution failed",
        description: err instanceof Error ? err.message : "Could not run eval suite",
        tone: "danger",
      });
    },
  });

  if (!perms.canRunEvals) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon={ShieldBan}
          title="Engineering or Admin role required"
          description="Evaluation suites and regression harnesses can only be triggered and inspected by Engineer or Admin accounts."
        />
      </div>
    );
  }

  const runs = runsQuery.data?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Evaluation Harness</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Run deterministic + LLM-judge suites against ResolveAI workflows and inspect scenario pass/fail scores.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="eval-suite-select" className="sr-only">
            Evaluation suite
          </label>
          <select
            id="eval-suite-select"
            value={suite}
            onChange={(e) => setSuite(e.target.value)}
            className="min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
          >
            {EVAL_SUITES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <Button loading={runMutation.isPending} onClick={() => runMutation.mutate()}>
            <Play className="h-4 w-4" aria-hidden="true" />
            Run Suite
          </Button>
        </div>
      </div>

      {runsQuery.isError && <ErrorAlert error={runsQuery.error} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Run History */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Run History</CardTitle>
            <CardDescription>Select a run to inspect scenario scores</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {runsQuery.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : runs.length === 0 ? (
              <EmptyState
                icon={FlaskConical}
                title="No eval runs yet"
                description="Trigger a suite above to generate baseline scores."
              />
            ) : (
              runs.map((run) => {
                const selected = run.run_id === activeRunId;
                return (
                  <button
                    key={run.run_id}
                    type="button"
                    onClick={() => setSelectedRunId(run.run_id)}
                    className={`w-full rounded-[var(--radius-md)] border p-3 text-left text-xs cursor-pointer ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]/60"
                        : "border-[var(--border-default)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[var(--fg-primary)]">
                        {run.suite_name}
                      </span>
                      <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                        {run.status}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--fg-muted)]">
                      {run.run_id.slice(0, 12)}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Results Detail */}
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>
              {detailQuery.data ? `Run: ${detailQuery.data.suite_name}` : "Run Results"}
            </CardTitle>
            <CardDescription>
              {detailQuery.data
                ? `Status: ${detailQuery.data.status} · Summary: ${JSON.stringify(detailQuery.data.summary)}`
                : "Select or trigger an evaluation run."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {detailQuery.isLoading ? (
              <Skeleton className="h-44 w-full" />
            ) : !detailQuery.data ? (
              <EmptyState
                title="No run selected"
                description="Pick a run on the left or click Run Suite."
              />
            ) : detailQuery.data.results.length === 0 ? (
              <EmptyState
                title="No scenario rows recorded"
                description={`Run finished with summary: ${JSON.stringify(detailQuery.data.summary)}`}
              />
            ) : (
              <div className="table-scroll-container rounded-[var(--radius-md)] border border-[var(--border-default)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">
                        Scenario Key
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        Result
                      </th>
                      <th scope="col" className="px-3 py-2.5">
                        Score
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right">
                        Details
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {detailQuery.data.results.map((r, i) => (
                      <tr key={`${r.case_key}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                        <td className="px-3 py-2.5 font-mono font-semibold">{r.case_key}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                              r.passed
                                ? "bg-[var(--tone-success-bg)] text-[var(--tone-success-fg)]"
                                : "bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)]"
                            }`}
                          >
                            {r.passed ? (
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <XCircle className="h-3 w-3" aria-hidden="true" />
                            )}
                            {r.passed ? "PASS" : "FAIL"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono">{r.score.toFixed(2)}</td>
                        <td className="px-3 py-2.5 text-right">
                          <Button size="sm" variant="ghost" onClick={() => setSelectedScenario(r)}>
                            Inspect
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Drawer
        open={selectedScenario !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedScenario(null);
        }}
      >
        <DrawerContent>
          <DrawerTitle>{selectedScenario?.case_key ?? "Scenario Detail"}</DrawerTitle>
          <DrawerDescription>
            Score: {selectedScenario?.score.toFixed(2)} · {selectedScenario?.passed ? "Passed" : "Failed"}
          </DrawerDescription>
          <pre className="mt-4 overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 font-mono text-xs">
            {JSON.stringify(selectedScenario?.details ?? {}, null, 2)}
          </pre>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
