import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  FolderKanban,
  Plus,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { approvalKeys, fetchApprovals } from "@/api/approvals";
import { fetchHealth } from "@/api/auth";
import { caseKeys, fetchCases } from "@/api/cases";
import { fetchMetricsSummary } from "@/api/metrics";
import { CaseStatusBadge, CategoryBadge } from "@/components/shared/StatusBadge";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { formatCompactNumber, formatCurrencyUsd, formatRelativeTime } from "@/lib/format";
import { getCaseStatusMeta, getCategoryMeta } from "@/lib/status";

const CHART_COLORS = ["#2563eb", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#6366f1", "#64748b"];

export default function DashboardPage() {
  const { user } = useAuth();
  const perms = usePermissions();

  const casesQuery = useQuery({
    queryKey: caseKeys.list(50, 0),
    queryFn: ({ signal }) => fetchCases(50, 0, signal),
  });

  const approvalsQuery = useQuery({
    queryKey: approvalKeys.all,
    queryFn: ({ signal }) => fetchApprovals(signal),
    enabled: perms.canViewAuditAndMetrics,
  });

  const metricsQuery = useQuery({
    queryKey: ["metrics", "summary"],
    queryFn: ({ signal }) => fetchMetricsSummary(signal),
    enabled: perms.canViewAuditAndMetrics,
  });

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
  });

  const cases = useMemo(() => casesQuery.data?.items ?? [], [casesQuery.data?.items]);
  const totalCases = casesQuery.data?.total ?? cases.length;

  const { openCount, closedCount, statusChartData, categoryChartData, attentionCases } = useMemo(() => {
    const statusMap = new Map<string, number>();
    const catMap = new Map<string, number>();
    let closed = 0;

    for (const c of cases) {
      statusMap.set(c.status, (statusMap.get(c.status) ?? 0) + 1);
      catMap.set(c.current_category, (catMap.get(c.current_category) ?? 0) + 1);
      if (c.status === "RESOLVED_CLOSED" || c.status === "REJECTED_OR_DUPLICATE") {
        closed += 1;
      }
    }

    const attention = cases.filter((c) =>
      [
        "WAITING_APPROVAL",
        "CONFLICT_RESOLUTION",
        "WAITING_USER_INPUT",
        "ESCALATED",
        "VALIDATING_RESOLUTION",
      ].includes(c.status),
    );

    return {
      openCount: Math.max(cases.length - closed, 0),
      closedCount: closed,
      statusChartData: Array.from(statusMap.entries()).map(([key, count]) => ({
        name: getCaseStatusMeta(key).label,
        count,
      })),
      categoryChartData: Array.from(catMap.entries()).map(([key, count]) => ({
        name: getCategoryMeta(key).label,
        count,
      })),
      attentionCases: attention.slice(0, 6),
    };
  }, [cases]);

  const pendingApprovals = useMemo(
    () =>
      (approvalsQuery.data?.items ?? []).filter(
        (a) => a.status.toUpperCase() === "PENDING" && perms.canDecideApproval(a.required_role ?? a.action_type),
      ),
    [approvalsQuery.data?.items, perms],
  );

  const isReporter = user?.role === "REPORTER";

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--fg-primary)]">
            {isReporter ? "My ResolveAI Workspace" : "Operations Cockpit"}
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            {isReporter
              ? "Track your submitted bugs and feature requests, respond to clarifying questions, and confirm fixes."
              : "Real-time overview of triage, autonomous patches, PRD mediation, and LLM telemetry."}
          </p>
        </div>
        <Link to="/cases/new">
          <Button>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Issue / Request
          </Button>
        </Link>
      </div>

      {casesQuery.isError && <ErrorAlert error={casesQuery.error} onRetry={() => void casesQuery.refetch()} />}

      {/* KPI Row */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{isReporter ? "My Total Cases" : "Total Cases"}</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {casesQuery.isLoading ? <Skeleton className="h-8 w-16" /> : formatCompactNumber(totalCases)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--fg-muted)]">
            {openCount} open · {closedCount} closed (visible page)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Needs Attention</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {casesQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                formatCompactNumber(attentionCases.length + pendingApprovals.length)
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--fg-muted)]">
            {isReporter
              ? "Cases awaiting your reply or validation"
              : `${pendingApprovals.length} approvals for your role`}
          </CardContent>
        </Card>

        {!isReporter && (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>LLM Calls & Tokens</CardDescription>
                <CardTitle className="text-2xl font-bold">
                  {metricsQuery.isLoading ? (
                    <Skeleton className="h-8 w-20" />
                  ) : (
                    formatCompactNumber(metricsQuery.data?.llm_calls_total)
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-[var(--fg-muted)]">
                {metricsQuery.data
                  ? `${formatCompactNumber(metricsQuery.data.tokens_in_total)} in · ${formatCompactNumber(metricsQuery.data.tokens_out_total)} out`
                  : "Telemetry unavailable"}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total AI Spend</CardDescription>
                <CardTitle className="text-2xl font-bold">
                  {metricsQuery.isLoading ? (
                    <Skeleton className="h-8 w-20" />
                  ) : (
                    formatCurrencyUsd(metricsQuery.data?.cost_usd_total)
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-[var(--fg-muted)]">
                Tracked across Groq, Gemini & OpenAI
              </CardContent>
            </Card>
          </>
        )}
      </section>

      {/* Staff Charts */}
      {!isReporter && (
        <section aria-label="Case distribution charts" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Cases by Status</CardTitle>
              <CardDescription>Distribution across latest {cases.length} cases</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              {casesQuery.isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : statusChartData.length === 0 ? (
                <EmptyState title="No case data yet" description="Create a case to see status breakdown." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={statusChartData} margin={{ top: 8, right: 12, left: -16, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--fg-muted)" }} interval={0} angle={-15} textAnchor="end" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--fg-muted)" }} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-strong)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {statusChartData.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cases by Classification</CardTitle>
              <CardDescription>AI triage classification breakdown</CardDescription>
            </CardHeader>
            <CardContent className="h-64">
              {casesQuery.isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : categoryChartData.length === 0 ? (
                <EmptyState title="No classifications yet" description="Classified cases appear here." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChartData} margin={{ top: 8, right: 12, left: -16, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--fg-muted)" }} interval={0} angle={-12} textAnchor="end" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--fg-muted)" }} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-strong)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar dataKey="count" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </section>
      )}

      {/* Attention Queue + Recent Cases */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Needs Your Attention</CardTitle>
              <CardDescription>Actionable items waiting on human input or review</CardDescription>
            </div>
            {!isReporter && pendingApprovals.length > 0 && (
              <Link to="/approvals" className="text-xs font-semibold text-[var(--accent-fg)] hover:underline">
                Approvals ({pendingApprovals.length}) →
              </Link>
            )}
          </CardHeader>
          <CardContent>
            {casesQuery.isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : attentionCases.length === 0 && pendingApprovals.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="Queue is clear"
                description="No cases currently require your immediate intervention."
              />
            ) : (
              <div className="space-y-2.5">
                {pendingApprovals.slice(0, 3).map((appr) => (
                  <Link
                    key={appr.id}
                    to="/approvals"
                    className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)]/70 p-3 hover:opacity-90"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--fg-primary)]">
                          Approval: {appr.action_type}
                        </div>
                        <div className="truncate font-mono text-[11px] text-[var(--fg-muted)]">
                          Case {appr.case_id.slice(0, 8)}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
                  </Link>
                ))}

                {attentionCases.map((c) => (
                  <Link
                    key={c.case_id}
                    to={`/cases/${c.case_id}`}
                    className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-default)] p-3 hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--accent-fg)]">
                          {c.case_key}
                        </span>
                        <CaseStatusBadge status={c.status} />
                      </div>
                      <div className="mt-1 truncate text-xs font-medium text-[var(--fg-primary)]">
                        {c.title}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Cases</CardTitle>
              <CardDescription>Latest case updates across the platform</CardDescription>
            </div>
            <Link to="/cases" className="text-xs font-semibold text-[var(--accent-fg)] hover:underline">
              View all →
            </Link>
          </CardHeader>
          <CardContent>
            {casesQuery.isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : cases.length === 0 ? (
              <EmptyState
                icon={FolderKanban}
                title="No cases yet"
                description="Submit an issue or feature request to start autonomous AI triage."
                action={
                  <Link to="/cases/new">
                    <Button size="sm">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      Create First Case
                    </Button>
                  </Link>
                }
              />
            ) : (
              <div className="space-y-2">
                {cases.slice(0, 6).map((c) => (
                  <Link
                    key={c.case_id}
                    to={`/cases/${c.case_id}`}
                    className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-default)] p-3 hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--fg-primary)]">
                          {c.case_key}
                        </span>
                        <CategoryBadge category={c.current_category} />
                        <CaseStatusBadge status={c.status} />
                      </div>
                      <div className="mt-1 truncate text-xs text-[var(--fg-secondary)]">{c.title}</div>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--fg-muted)]">
                      {formatRelativeTime(c.updated_at)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* System Health Strip */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[var(--fg-primary)]">Infrastructure & LLM Gateway</span>
          </div>
          {healthQuery.data ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono">
                DB: {healthQuery.data.checks.database.status}
              </span>
              <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono">
                Sandbox: {healthQuery.data.checks.sandbox.status}
              </span>
              {Object.entries(healthQuery.data.checks.llm_providers).map(([provider, info]) => (
                <span
                  key={provider}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono"
                >
                  <Cpu className="h-3 w-3 text-[var(--fg-muted)]" aria-hidden="true" />
                  {provider}: {info.configured ? info.circuit_state : "unconfigured"}
                </span>
              ))}
            </div>
          ) : (
            <span className="flex items-center gap-1.5 text-xs text-[var(--fg-muted)]">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Health telemetry loading or unavailable
            </span>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
