import { useQuery } from "@tanstack/react-query";
import { MessageSquare, PhoneOff, RefreshCw, Server } from "lucide-react";
import { fetchSandboxDashboardSummary, fetchSandboxHealth } from "@/api/sandbox";
import { ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatCompactNumber, formatCurrencyUsd } from "@/lib/format";

export default function SandboxPage() {
  const healthQuery = useQuery({
    queryKey: ["sandbox", "health"],
    queryFn: ({ signal }) => fetchSandboxHealth(signal),
    retry: 1,
  });

  const summaryQuery = useQuery({
    queryKey: ["sandbox", "summary"],
    queryFn: ({ signal }) => fetchSandboxDashboardSummary(signal),
    retry: 1,
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--fg-primary)]">CredCollect Sandbox</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Live read-only view of the paired target financial collections application inspected by ResolveAI agents.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void healthQuery.refetch();
            void summaryQuery.refetch();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh Sandbox
        </Button>
      </div>

      {(healthQuery.isError || summaryQuery.isError) && (
        <ErrorAlert error={healthQuery.error ?? summaryQuery.error} />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sandbox Status</CardDescription>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Server className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              {healthQuery.isLoading ? (
                <Skeleton className="h-6 w-20" />
              ) : (
                (healthQuery.data?.status ?? "unreachable").toUpperCase()
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--fg-muted)]">
            Service: {String(healthQuery.data?.service ?? "credcollect-sandbox")}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Loans</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                formatCompactNumber(summaryQuery.data?.total_loans)
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--fg-muted)]">Seeded sandbox portfolio</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Settled Payments</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                formatCompactNumber(summaryQuery.data?.payments_count)
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--fg-muted)]">
            {summaryQuery.data?.total_payments_amount !== undefined
              ? `Collected: ${formatCurrencyUsd(Number(summaryQuery.data.total_payments_amount))}`
              : "Collection ledger"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Outstanding Balance</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {summaryQuery.isLoading ? (
                <Skeleton className="h-8 w-24" />
              ) : (
                formatCurrencyUsd(Number(summaryQuery.data?.total_outstanding_balance ?? 0))
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--fg-muted)]">Across active loans</CardContent>
        </Card>
      </div>

      {/* Compliance & Operational Notes */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PhoneOff className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              Dialer Calling-Hours Curfew
            </CardTitle>
            <CardDescription>Intentional compliance behavior (not a defect)</CardDescription>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-[var(--fg-secondary)]">
            CredCollect&apos;s outbound dialer enforces a strict calling-hours window (blocked after 19:00 / 7 PM IST and before 08:00 IST) returning HTTP 403. ResolveAI&apos;s Intake & Knowledge agents detect and classify reports about post-curfew dialer blocks as{" "}
            <code className="font-mono">CONFIG_OR_OPERATIONAL</code> rather than code bugs.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              WhatsApp Dispatcher & Retries
            </CardTitle>
            <CardDescription>Idempotent payment reminder channel</CardDescription>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-[var(--fg-secondary)]">
            Dispatches payment reminders to borrowers with retry simulation support via{" "}
            <code className="font-mono">SANDBOX_FORCE_WHATSAPP_FAIL_ATTEMPTS</code> so ResolveAI&apos;s Bug Agent can diagnose transient dispatch failures and verify idempotency fixes in pytest.
          </CardContent>
        </Card>
      </div>

      {summaryQuery.data && (
        <Card>
          <CardHeader>
            <CardTitle>Raw Sandbox Summary Payload</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 font-mono text-xs">
              {JSON.stringify(summaryQuery.data, null, 2)}
            </pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
