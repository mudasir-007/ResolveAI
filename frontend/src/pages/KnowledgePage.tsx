import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus, Search } from "lucide-react";
import {
  createKnowledgeItem,
  fetchKnowledge,
  knowledgeKeys,
  updateKnowledgeStatus,
} from "@/api/knowledge";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { SafeMarkdown } from "@/components/shared/SafeMarkdown";
import { KnowledgeStatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/Toast";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/cn";

export default function KnowledgePage() {
  const perms = usePermissions();
  const queryClient = useQueryClient();

  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 250);
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [authority, setAuthority] = useState("BUSINESS_RULE");
  const [externalId, setExternalId] = useState("");

  const knowledgeQuery = useQuery({
    queryKey: knowledgeKeys.search(debouncedQuery),
    queryFn: ({ signal }) => fetchKnowledge(debouncedQuery, signal),
  });

  const ingestMutation = useMutation({
    mutationFn: () =>
      createKnowledgeItem({
        external_id: externalId.trim() || undefined,
        title: title.trim(),
        body: body.trim(),
        authority,
        status: "ACTIVE",
      }),
    onSuccess: (res) => {
      toast({
        title: "Knowledge indexed",
        description: `Embedded (${res.embedding_dim}d via ${res.embedding_model})`,
        tone: "success",
      });
      setCreateOpen(false);
      setTitle("");
      setBody("");
      setExternalId("");
      void queryClient.invalidateQueries({ queryKey: ["knowledge"] });
    },
    onError: (err) => {
      toast({
        title: "Ingestion failed",
        description: err instanceof Error ? err.message : "Could not index knowledge item",
        tone: "danger",
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "OUTDATED" }) =>
      updateKnowledgeStatus(id, status),
    onSuccess: (res) => {
      toast({ title: `Marked ${res.status}`, tone: "info" });
      void queryClient.invalidateQueries({ queryKey: ["knowledge"] });
    },
    onError: (err) => {
      toast({
        title: "Status update failed",
        description: err instanceof Error ? err.message : "Could not update knowledge item",
        tone: "danger",
      });
    },
  });

  const items = knowledgeQuery.data?.items ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Institutional Knowledge</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Hybrid pgvector semantic + PostgreSQL full-text RAG memory used by all ResolveAI agents.
          </p>
        </div>

        {perms.canWriteKnowledge ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Ingest Knowledge
          </Button>
        ) : (
          <Tooltip content="Staff role required to add institutional knowledge.">
            <span className="inline-block">
              <Button disabled>Ingest Knowledge</Button>
            </span>
          </Tooltip>
        )}
      </div>

      <search>
        <Card className="p-4">
          <div className="relative">
            <label htmlFor="kb-search" className="sr-only">
              Search institutional knowledge
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]"
              aria-hidden="true"
            />
            <input
              id="kb-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search business rules, dialing curfews, product docs, or past corrections..."
              className="w-full min-h-11 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-4 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
            />
          </div>
        </Card>
      </search>

      {knowledgeQuery.isError && (
        <ErrorAlert error={knowledgeQuery.error} onRetry={() => void knowledgeQuery.refetch()} />
      )}

      {knowledgeQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={debouncedQuery ? "No matching knowledge items" : "Knowledge base is empty"}
          description={
            debouncedQuery
              ? "Try broader terms such as 'curfew', 'dialer', or 'dashboard'."
              : "Ingest BUSINESS_RULE or PRODUCT_DOC entries so agents ground decisions in authoritative facts."
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isOutdated = item.status.toUpperCase() === "OUTDATED";
            return (
              <Card key={item.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--accent-fg)]">
                        {item.external_id}
                      </span>
                      <KnowledgeStatusBadge status={item.status} />
                      <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)]">
                        {item.authority}
                      </span>
                      {item.match_sources.length > 0 && (
                        <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                          via {item.match_sources.join("+")} (score {item.score.toFixed(3)})
                        </span>
                      )}
                    </div>
                    <h2
                      className={cn(
                        "text-sm font-semibold text-[var(--fg-primary)]",
                        isOutdated && "line-through opacity-70",
                      )}
                    >
                      {item.title}
                    </h2>
                    {item.superseded_by_external_id && (
                      <div className="text-xs text-amber-700 dark:text-amber-400">
                        Superseded by{" "}
                        <button
                          type="button"
                          onClick={() => setQuery(item.superseded_by_external_id ?? "")}
                          className="font-mono underline cursor-pointer"
                        >
                          {item.superseded_by_external_id}
                        </button>
                      </div>
                    )}
                  </div>

                  {perms.canWriteKnowledge && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({
                          id: item.id,
                          status: isOutdated ? "ACTIVE" : "OUTDATED",
                        })
                      }
                    >
                      {isOutdated ? "Reactivate" : "Mark Outdated"}
                    </Button>
                  )}
                </div>

                <SafeMarkdown content={item.body || item.snippet} className="text-xs" />
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ingest Institutional Knowledge</DialogTitle>
            <DialogDescription>
              Embeds the entry via Gemini/OpenAI and indexes it for hybrid RAG retrieval.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim() || !body.trim()) return;
              ingestMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="kb-authority" className="block text-xs font-semibold">
                  Type / Authority
                </label>
                <select
                  id="kb-authority"
                  value={authority}
                  onChange={(e) => setAuthority(e.target.value)}
                  className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                >
                  <option value="BUSINESS_RULE">BUSINESS_RULE</option>
                  <option value="PRODUCT_DOC">PRODUCT_DOC</option>
                  <option value="OFFICIAL_DOC">OFFICIAL_DOC</option>
                  <option value="SOURCE_OF_TRUTH">SOURCE_OF_TRUTH</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="kb-ext-id" className="block text-xs font-semibold">
                  External Key (optional)
                </label>
                <input
                  id="kb-ext-id"
                  type="text"
                  value={externalId}
                  onChange={(e) => setExternalId(e.target.value)}
                  placeholder="POL-2026-01"
                  className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kb-title" className="block text-xs font-semibold">
                Title
              </label>
              <input
                id="kb-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Dialer Calling Hours Compliance"
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="kb-body" className="block text-xs font-semibold">
                Content
              </label>
              <textarea
                id="kb-body"
                rows={5}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Authoritative rule or product specification..."
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={ingestMutation.isPending}>
                Save & Embed
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
