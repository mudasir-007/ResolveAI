import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Copy, Cpu, ExternalLink, Search, ShieldBan } from "lucide-react";
import { fetchAuditEvents } from "@/api/audit";
import { fetchHealth } from "@/api/auth";
import { fetchMetricsSummary } from "@/api/metrics";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/Drawer";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import { env } from "@/lib/env";
import { formatCompactNumber, formatCurrencyUsd } from "@/lib/format";
import type { AuditEventItem } from "@/types/api";

export default function ObservabilityPage() {
  const perms = usePermissions();
  const [caseFilter, setCaseFilter] = useState("");
  const [traceFilter, setTraceFilter] = useState("");
  const [actorFilter, setActorFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [selectedEvent, setSelectedEvent] = useState<AuditEventItem | null>(null);

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
  });

  const metricsQuery = useQuery({
    queryKey: ["metrics", "summary"],
    queryFn: ({ signal }) => fetchMetricsSummary(signal),
    enabled: perms.canViewAuditAndMetrics,
  });

  const auditQuery = useQuery({
    queryKey: ["audit-events", caseFilter],
    queryFn: ({ signal }) => fetchAuditEvents(caseFilter || undefined, 100, signal),
    enabled: perms.canViewAuditAndMetrics,
  });

  const filteredAudit = useMemo(() => {
    const raw = auditQuery.data?.items ?? [];
    return raw.filter((item) => {
      if (traceFilter.trim() && !item.trace_id.toLowerCase().includes(traceFilter.trim().toLowerCase())) {
        return false;
      }
      if (actorFilter.trim() && !item.actor.toLowerCase().includes(actorFilter.trim().toLowerCase())) {
        return false;
      }
      if (actionFilter.trim() && !item.action.toLowerCase().includes(actionFilter.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [actionFilter, actorFilter, auditQuery.data?.items, traceFilter]);

  const fallbackCount = useMemo(
    () =>
      (auditQuery.data?.items ?? []).filter(
        (e) => e.action.toLowerCase().includes("fallback") || e.action.toLowerCase().includes("retry"),
      ).length,
    [auditQuery.data?.items],
  );

  if (!perms.canViewAuditAndMetrics) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon={ShieldBan}
          title="Staff access required"
          description="Observability telemetry and audit logs are restricted to Engineer, Product Manager, and Admin roles."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Observability & Audit</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Inspect LLM provider health, circuit breakers, token spend, and redacted audit events.
        </p>
      </div>

      {/* External Stack Launchers */}
      <section aria-label="External observability stack" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--fg-primary)]">Grafana Dashboards</div>
            <div className="font-mono text-xs text-[var(--fg-muted)]">{env.grafanaUrl}</div>
          </div>
          <a href={env.grafanaUrl} target="_blank" rel="noopener noreferrer">
            <Button size="sm" variant="outline">
              Open <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </a>
        </Card>

        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--fg-primary)]">Loki Logs (Grafana)</div>
            <div className="font-mono text-xs text-[var(--fg-muted)] truncate max-w-[180px]" title={env.lokiUrl}>
              {"{compose_service=~\"backend|sandbox\"}"}
            </div>
          </div>
          <a href={env.lokiUrl} target="_blank" rel="noopener noreferrer">
            <Button size="sm" variant="outline">
              Logs <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </a>
        </Card>

        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--fg-primary)]">Prometheus Metrics</div>
            <div className="font-mono text-xs text-[var(--fg-muted)]">{env.prometheusUrl}</div>
          </div>
          <a href={env.prometheusUrl} target="_blank" rel="noopener noreferrer">
            <Button size="sm" variant="outline">
              Open <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </a>
        </Card>

        <Card className="p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--fg-primary)]">LangSmith Traces</div>
            <div className="text-xs text-[var(--fg-muted)]">
              {env.langsmithUrl ? env.langsmithUrl : "Set VITE_LANGSMITH_URL to enable deep linking"}
            </div>
          </div>
          {env.langsmithUrl ? (
            <a href={env.langsmithUrl} target="_blank" rel="noopener noreferrer">
              <Button size="sm" variant="outline">
                Open <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </a>
          ) : (
            <Button size="sm" variant="outline" disabled>
              Not linked
            </Button>
          )}
        </Card>
      </section>

      {/* Telemetry & Circuit Breakers */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>In-App AI Telemetry</CardTitle>
            <CardDescription>{metricsQuery.data?.note ?? "Aggregated across recorded LLM executions"}</CardDescription>
          </CardHeader>
          <CardContent>
            {metricsQuery.isLoading ? (
              <Skeleton className="h-28 w-full" />
            ) : metricsQuery.isError ? (
              <ErrorAlert error={metricsQuery.error} />
            ) : (
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-3">
                  <dt className="text-[var(--fg-muted)]">LLM Calls</dt>
                  <dd className="mt-1 text-lg font-bold">
                    {formatCompactNumber(metricsQuery.data?.llm_calls_total)}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-3">
                  <dt className="text-[var(--fg-muted)]">USD Spend</dt>
                  <dd className="mt-1 text-lg font-bold">
                    {formatCurrencyUsd(metricsQuery.data?.cost_usd_total)}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-3">
                  <dt className="text-[var(--fg-muted)]">Tokens In / Out</dt>
                  <dd className="mt-1 font-mono text-sm font-bold">
                    {formatCompactNumber(metricsQuery.data?.tokens_in_total)} /{" "}
                    {formatCompactNumber(metricsQuery.data?.tokens_out_total)}
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-3">
                  <dt className="text-[var(--fg-muted)]">Audit Fallbacks / Retries</dt>
                  <dd className="mt-1 text-lg font-bold">{fallbackCount}</dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>LLM Provider Circuit Breakers</CardTitle>
            <CardDescription>Failover chain: Groq → Gemini → OpenAI</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {healthQuery.data ? (
              Object.entries(healthQuery.data.checks.llm_providers).map(([name, info]) => {
                const openCircuit = info.circuit_state.toUpperCase() === "OPEN";
                return (
                  <div
                    key={name}
                    className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold uppercase text-xs">
                        <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                        {name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          openCircuit
                            ? "bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)]"
                            : "bg-[var(--tone-success-bg)] text-[var(--tone-success-fg)]"
                        }`}
                      >
                        {info.circuit_state}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--fg-muted)]">
                      API Key: {info.configured ? "Configured" : "Missing"}
                    </div>
                  </div>
                );
              })
            ) : (
              <Skeleton className="h-24 w-full sm:col-span-3" />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Audit Events */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Audit Events
          </CardTitle>
          <CardDescription>Immutable action trail across orchestrator, tools, and human approvals.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <label htmlFor="audit-case" className="sr-only">
                Filter by case ID
              </label>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
              <input
                id="audit-case"
                type="search"
                value={caseFilter}
                onChange={(e) => setCaseFilter(e.target.value)}
                placeholder="Case ID (server filter)..."
                className="w-full min-h-9 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="audit-trace" className="sr-only">
                Filter by trace ID
              </label>
              <input
                id="audit-trace"
                type="search"
                value={traceFilter}
                onChange={(e) => setTraceFilter(e.target.value)}
                placeholder="Trace ID..."
                className="w-full min-h-9 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="audit-actor" className="sr-only">
                Filter by actor
              </label>
              <input
                id="audit-actor"
                type="search"
                value={actorFilter}
                onChange={(e) => setActorFilter(e.target.value)}
                placeholder="Actor (AGT-*, user...)..."
                className="w-full min-h-9 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="audit-action" className="sr-only">
                Filter by action
              </label>
              <input
                id="audit-action"
                type="search"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                placeholder="Action name..."
                className="w-full min-h-9 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs"
              />
            </div>
          </div>

          {auditQuery.isError && <ErrorAlert error={auditQuery.error} />}

          {auditQuery.isLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : filteredAudit.length === 0 ? (
            <EmptyState
              title="No audit events matched"
              description="Adjust filters or trigger agent workflows to populate audit events."
            />
          ) : (
            <div className="table-scroll-container rounded-[var(--radius-md)] border border-[var(--border-default)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                  <tr>
                    <th scope="col" className="px-3 py-2.5">
                      Action
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Actor
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Trace ID
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Payload
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {filteredAudit.map((evt, idx) => (
                    <tr key={`${evt.trace_id}-${idx}`} className="hover:bg-[var(--bg-subtle)]/50">
                      <td className="px-3 py-2.5 font-mono font-semibold text-[var(--fg-primary)]">
                        {evt.action}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--fg-secondary)]">{evt.actor}</td>
                      <td className="px-3 py-2.5 font-mono text-[var(--fg-muted)]">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(evt.trace_id);
                            toast({ title: "Copied trace ID", description: evt.trace_id, tone: "info" });
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--fg-primary)] cursor-pointer"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          {evt.trace_id.slice(0, 12)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button size="sm" variant="ghost" onClick={() => setSelectedEvent(evt)}>
                          Inspect JSON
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

      <Drawer
        open={selectedEvent !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null);
        }}
      >
        <DrawerContent>
          <DrawerTitle>{selectedEvent?.action ?? "Audit Event"}</DrawerTitle>
          <DrawerDescription>
            Actor: {selectedEvent?.actor} · Trace: {selectedEvent?.trace_id}
          </DrawerDescription>
          <pre className="mt-4 overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 font-mono text-xs">
            {JSON.stringify(selectedEvent?.payload ?? {}, null, 2)}
          </pre>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
