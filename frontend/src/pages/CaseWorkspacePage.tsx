import { useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Flag,
  MessageSquare,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  User,
} from "lucide-react";
import {
  caseKeys,
  fetchCaseDetail,
  fetchCaseInvestigations,
  postCaseMessage,
  validateCaseResolution,
} from "@/api/cases";
import { fetchCasePrd } from "@/api/prds";
import { PatchAttemptsTimeline } from "@/components/bug/PatchAttemptsTimeline";
import { ClassificationPanel } from "@/components/case/ClassificationPanel";
import { FeedbackModal } from "@/components/case/FeedbackModal";
import { LiveTraceTab } from "@/components/case/LiveTraceTab";
import { PrdInspectorPanel } from "@/components/prd/PrdInspectorPanel";
import { ErrorAlert } from "@/components/shared/ErrorAlert";
import { SafeMarkdown } from "@/components/shared/SafeMarkdown";
import { CaseStatusBadge, CategoryBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { toast } from "@/components/ui/Toast";
import { useAuth } from "@/hooks/useAuth";
import { useCaseStream } from "@/hooks/useCaseStream";
import { cn } from "@/lib/cn";
import { formatConfidence, formatRelativeTime } from "@/lib/format";
import { ApiError, type CaseDetailResponse } from "@/types/api";

export default function CaseWorkspacePage() {
  const { caseId = "" } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState("");
  const [inspectorTab, setInspectorTab] = useState("overview");
  const [mobilePane, setMobilePane] = useState<"feed" | "inspector">("feed");
  const [feedbackAgentId, setFeedbackAgentId] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [lastTraceId, setLastTraceId] = useState<string | undefined>(undefined);
  const [transientInvestigation, setTransientInvestigation] = useState<Record<string, unknown> | null>(
    null,
  );
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const detailQuery = useQuery({
    queryKey: caseKeys.detail(caseId),
    queryFn: ({ signal }) => fetchCaseDetail(caseId, signal),
    enabled: Boolean(caseId),
  });

  const investigationsQuery = useQuery({
    queryKey: caseKeys.investigations(caseId),
    queryFn: ({ signal }) => fetchCaseInvestigations(caseId, signal),
    enabled: Boolean(caseId),
  });

  const prdQuery = useQuery({
    queryKey: caseKeys.prd(caseId),
    queryFn: ({ signal }) => fetchCasePrd(caseId, signal),
    enabled: Boolean(caseId),
    retry: (failureCount, err) => {
      if (err instanceof ApiError && err.status === 404) return false;
      return failureCount < 1;
    },
  });

  const stream = useCaseStream(caseId);

  const sendMessageMutation = useMutation({
    mutationFn: (content: string) => postCaseMessage(caseId, content),
    onMutate: async (content) => {
      await queryClient.cancelQueries({ queryKey: caseKeys.detail(caseId) });
      const previous = queryClient.getQueryData<CaseDetailResponse>(caseKeys.detail(caseId));
      if (previous) {
        queryClient.setQueryData<CaseDetailResponse>(caseKeys.detail(caseId), {
          ...previous,
          messages: [
            ...previous.messages,
            {
              content,
              sender_type: "USER",
              sender_name: user?.full_name || "You",
              sender_role: user?.role,
            },
          ],
        });
      }
      return { previous };
    },
    onError: (err, _content, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(caseKeys.detail(caseId), ctx.previous);
      }
      toast({
        title: "Message failed",
        description: err instanceof Error ? err.message : "Could not send message",
        tone: "danger",
      });
    },
    onSuccess: (res) => {
      setLastTraceId(res.trace_id);
      if (res.investigation && typeof res.investigation === "object") {
        setTransientInvestigation(res.investigation);
      }
      void queryClient.invalidateQueries({ queryKey: caseKeys.detail(caseId) });
      void queryClient.invalidateQueries({ queryKey: caseKeys.investigations(caseId) });
      void queryClient.invalidateQueries({ queryKey: caseKeys.prd(caseId) });
      void queryClient.invalidateQueries({ queryKey: caseKeys.all });
      feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
  });

  const validateMutation = useMutation({
    mutationFn: (isResolved: boolean) =>
      validateCaseResolution(caseId, {
        is_resolved: isResolved,
        feedback_notes: isResolved
          ? "Confirmed resolved from ResolveAI Console."
          : "Reporter marked issue as still broken and reopened the case.",
      }),
    onSuccess: (res) => {
      toast({
        title: res.status === "RESOLVED_CLOSED" ? "Case closed" : "Case reopened",
        description: res.message,
        tone: res.status === "RESOLVED_CLOSED" ? "success" : "warning",
      });
      void queryClient.invalidateQueries({ queryKey: caseKeys.detail(caseId) });
      void queryClient.invalidateQueries({ queryKey: caseKeys.all });
    },
    onError: (err) => {
      toast({
        title: "Validation failed",
        description: err instanceof Error ? err.message : "Unable to update resolution status",
        tone: "danger",
      });
    },
  });

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed || sendMessageMutation.isPending) return;
    setDraft("");
    sendMessageMutation.mutate(trimmed);
  };

  const detail = detailQuery.data;
  const caseRecord = detail?.case;
  const latestHistory = detail?.classification_history?.[detail.classification_history.length - 1];
  const prdData = prdQuery.isError && prdQuery.error instanceof ApiError && prdQuery.error.status === 404
    ? undefined
    : prdQuery.data;

  const statusUpper = (caseRecord?.status || "").toUpperCase();

  const headerTitle = useMemo(() => {
    if (!caseRecord) return "Case Workspace";
    return caseRecord.title || caseRecord.description.slice(0, 96);
  }, [caseRecord]);

  if (detailQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl space-y-4">
        <Skeleton className="h-20 w-full" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Skeleton className="h-[34rem] lg:col-span-7" />
          <Skeleton className="h-[34rem] lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (detailQuery.isError) {
    return (
      <div className="mx-auto max-w-4xl">
        <ErrorAlert error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      </div>
    );
  }

  if (!detail || !caseRecord) return null;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Case Header */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--accent-fg)]">
                {caseRecord.case_key}
              </span>
              <CaseStatusBadge status={caseRecord.status} />
              <CategoryBadge category={caseRecord.current_category} />
              {latestHistory && (
                <span className="font-mono text-xs text-[var(--fg-muted)]">
                  {formatConfidence(latestHistory.confidence)} confidence
                </span>
              )}
            </div>
            <h1 className="text-lg font-bold text-[var(--fg-primary)] sm:text-xl">{headerTitle}</h1>
            <p className="text-xs text-[var(--fg-muted)]">
              ID: <code className="font-mono">{caseRecord.id}</code>
              {caseRecord.updated_at ? ` · Updated ${formatRelativeTime(caseRecord.updated_at)}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void detailQuery.refetch();
                void investigationsQuery.refetch();
                void prdQuery.refetch();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </div>
      </Card>

      {/* State-driven Contextual Banners */}
      {statusUpper === "WAITING_APPROVAL" && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)] p-4 text-xs text-[var(--tone-warning-fg)]"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">Approval Gate Active</div>
              <div>This case is paused awaiting human sign-off (PR creation or PRD approval).</div>
            </div>
          </div>
          <Link to="/approvals">
            <Button size="sm" variant="outline">
              Review in Approvals →
            </Button>
          </Link>
        </div>
      )}

      {statusUpper === "CONFLICT_RESOLUTION" && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)] p-4 text-xs text-[var(--tone-warning-fg)]"
        >
          <div className="flex items-center gap-2.5">
            <Scale className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">Stakeholder Conflict Detected</div>
              <div>Competing PRD requirements require Product Manager mediation before continuing.</div>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setInspectorTab("prd");
              setMobilePane("inspector");
            }}
          >
            Jump to Conflict Mediation →
          </Button>
        </div>
      )}

      {statusUpper === "VALIDATING_RESOLUTION" && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--tone-accent-border)] bg-[var(--tone-accent-bg)] p-4 text-xs text-[var(--tone-accent-fg)]"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">Fix Delivered — Validation Needed</div>
              <div>Please verify the fix in CredCollect and confirm whether the issue is resolved.</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={validateMutation.isPending}
              onClick={() => validateMutation.mutate(true)}
            >
              Confirm Resolved
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={validateMutation.isPending}
              onClick={() => validateMutation.mutate(false)}
            >
              Still Broken — Reopen
            </Button>
          </div>
        </div>
      )}

      {statusUpper === "ESCALATED" && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)] p-4 text-xs text-[var(--tone-danger-fg)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">Escalated to Engineering</div>
              <div>Autonomous repair attempts failed or exceeded policy guardrails; inspect Investigation tab for diagnostic artifacts.</div>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setInspectorTab("investigation");
              setMobilePane("inspector");
            }}
          >
            View Diagnostics
          </Button>
        </div>
      )}

      {statusUpper === "REJECTED_OR_DUPLICATE" && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4 text-xs text-[var(--fg-secondary)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <span className="font-semibold text-[var(--fg-primary)]">Policy / Duplicate Resolution: </span>
            Closed based on institutional knowledge rules, operational configuration, or an existing duplicate case.
          </div>
        </div>
      )}

      {sendMessageMutation.isError && <ErrorAlert error={sendMessageMutation.error} />}

      {/* Mobile View Toggle */}
      <div className="flex gap-2 lg:hidden">
        <Button
          size="sm"
          variant={mobilePane === "feed" ? "primary" : "outline"}
          className="flex-1"
          onClick={() => setMobilePane("feed")}
        >
          Conversation ({detail.messages.length})
        </Button>
        <Button
          size="sm"
          variant={mobilePane === "inspector" ? "primary" : "outline"}
          className="flex-1"
          onClick={() => setMobilePane("inspector")}
        >
          Inspector & Trace
        </Button>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Conversation Feed */}
        <Card
          className={cn(
            "flex flex-col overflow-hidden lg:col-span-7",
            mobilePane !== "feed" && "hidden lg:flex",
          )}
        >
          <div className="flex items-center justify-between border-b border-[var(--border-default)] px-4 py-3">
            <span className="flex items-center gap-2 text-xs font-semibold text-[var(--fg-primary)]">
              <MessageSquare className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              Conversation & Action Feed
            </span>
            <span className="text-[11px] text-[var(--fg-muted)]" aria-live="polite">
              {stream.activeAgent
                ? `${stream.activeAgent} is reasoning...`
                : `${detail.messages.length} messages`}
            </span>
          </div>

          <div className="max-h-[34rem] flex-1 space-y-3 overflow-y-auto p-4">
            {detail.messages.map((msg, idx) => {
              const isAgent = msg.sender_type.toUpperCase() === "AGENT";
              const isSystem = msg.sender_type.toUpperCase() === "SYSTEM";
              return (
                <article
                  key={msg.id ?? idx}
                  className={cn(
                    "rounded-[var(--radius-lg)] border p-3.5 text-sm",
                    isAgent
                      ? "border-[var(--tone-info-border)] bg-[var(--tone-info-bg)]/35"
                      : isSystem
                        ? "border-[var(--border-default)] bg-[var(--bg-subtle)]"
                        : "border-[var(--border-default)] bg-[var(--bg-surface)]",
                  )}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      {isAgent ? (
                        <Bot className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                      ) : (
                        <User className="h-4 w-4 text-[var(--fg-muted)]" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-[var(--fg-primary)]">
                        {msg.sender_name || (isAgent ? msg.agent_id || "ResolveAI Agent" : "Participant")}
                      </span>
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-secondary)]">
                        {msg.agent_id || msg.sender_role || msg.sender_type}
                      </span>
                    </div>

                    {isAgent && (
                      <button
                        type="button"
                        onClick={() => {
                          setFeedbackAgentId(msg.agent_id ?? "AGENT");
                          setFeedbackOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
                      >
                        <Flag className="h-3 w-3" aria-hidden="true" />
                        Flag AI decision
                      </button>
                    )}
                  </div>

                  <SafeMarkdown content={msg.content} />
                </article>
              );
            })}

            {stream.activeAgent && (
              <div
                aria-live="polite"
                className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--tone-info-border)] bg-[var(--tone-info-bg)]/40 px-3 py-2 text-xs text-[var(--tone-info-fg)]"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" aria-hidden="true" />
                <span>{stream.activeAgent} is executing tools and drafting a response...</span>
              </div>
            )}
            <div ref={feedEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3"
          >
            <label htmlFor="case-reply-input" className="sr-only">
              Send a message or stakeholder update
            </label>
            <textarea
              id="case-reply-input"
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Reply with context, test observations, or stakeholder requirements (Enter to send, Shift+Enter for newline)..."
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
            />
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[11px] text-[var(--fg-muted)]">
                Markdown is sanitized before display.
              </span>
              <Button type="submit" size="sm" loading={sendMessageMutation.isPending} disabled={!draft.trim()}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send Message
              </Button>
            </div>
          </form>
        </Card>

        {/* Right Inspector Panel */}
        <Card
          className={cn(
            "flex flex-col overflow-hidden p-4 lg:col-span-5",
            mobilePane !== "inspector" && "hidden lg:flex",
          )}
        >
          <Tabs value={inspectorTab} onValueChange={setInspectorTab}>
            <TabsList aria-label="Case inspection panels">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="trace">Live Trace ({stream.events.length})</TabsTrigger>
              <TabsTrigger value="investigation">Investigation</TabsTrigger>
              <TabsTrigger value="prd">PRD & Decisions</TabsTrigger>
            </TabsList>

            <TabsContent value="overview">
              <ClassificationPanel
                caseId={caseId}
                currentCategory={caseRecord.current_category}
                history={detail.classification_history}
              />
            </TabsContent>

            <TabsContent value="trace">
              <LiveTraceTab
                events={stream.events}
                connectionState={stream.connectionState}
                paused={stream.paused}
                setPaused={stream.setPaused}
                clearEvents={stream.clearEvents}
                traceId={lastTraceId}
              />
            </TabsContent>

            <TabsContent value="investigation">
              <PatchAttemptsTimeline
                items={investigationsQuery.data?.items ?? []}
                transientInvestigation={transientInvestigation}
              />
            </TabsContent>

            <TabsContent value="prd">
              <PrdInspectorPanel caseId={caseId} prd={prdData} />
            </TabsContent>
          </Tabs>
        </Card>
      </div>

      <FeedbackModal
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        caseId={caseId}
        agentId={feedbackAgentId}
      />
    </div>
  );
}
