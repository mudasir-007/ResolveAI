import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckSquare } from "lucide-react";
import { approvalKeys, fetchApprovals } from "@/api/approvals";
import { ApprovalActionCard } from "@/components/approvals/ApprovalActionCard";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";

export default function ApprovalsPage() {
  const approvalsQuery = useQuery({
    queryKey: approvalKeys.all,
    queryFn: ({ signal }) => fetchApprovals(signal),
  });

  const { pending, history } = useMemo(() => {
    const all = approvalsQuery.data?.items ?? [];
    return {
      pending: all.filter((a) => a.status.toUpperCase() === "PENDING"),
      history: all.filter((a) => a.status.toUpperCase() !== "PENDING"),
    };
  }, [approvalsQuery.data?.items]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Approvals</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Human-in-the-loop governance for PR creation and PRD adoption gates.
        </p>
      </div>

      {approvalsQuery.isError && (
        <ErrorAlert error={approvalsQuery.error} onRetry={() => void approvalsQuery.refetch()} />
      )}

      {approvalsQuery.isLoading ? (
        <Card className="space-y-3 p-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </Card>
      ) : (
        <Tabs defaultValue="pending">
          <TabsList aria-label="Approval queues">
            <TabsTrigger value="pending">Pending ({pending.length})</TabsTrigger>
            <TabsTrigger value="history">History ({history.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="pending" className="space-y-3">
            {pending.length === 0 ? (
              <EmptyState
                icon={CheckSquare}
                title="No pending approvals"
                description="All human-in-the-loop gates have been reviewed."
              />
            ) : (
              pending.map((item) => <ApprovalActionCard key={item.id} item={item} />)
            )}
          </TabsContent>

          <TabsContent value="history" className="space-y-3">
            {history.length === 0 ? (
              <EmptyState
                icon={CheckSquare}
                title="No historical decisions yet"
                description="Completed approval and rejection decisions appear here."
              />
            ) : (
              history.map((item) => <ApprovalActionCard key={item.id} item={item} />)
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
