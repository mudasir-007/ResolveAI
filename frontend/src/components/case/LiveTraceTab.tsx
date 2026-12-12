import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Pause, Play, Radio, Trash2 } from "lucide-react";
import type { StreamConnectionState } from "@/api/stream";
import { EmptyState } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { SseEventEnvelope } from "@/types/api";

function eventToneClass(event: string): string {
  if (event === "llm.all_providers_failed" || event === "llm.all_embedding_providers_failed") {
    return "border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)]/50";
  }
  if (
    event === "llm.provider_failed" ||
    event === "llm.retry" ||
    event === "llm.schema_repair_attempt" ||
    event === "approval.requested" ||
    event === "conflict.detected"
  ) {
    return "border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)]/50";
  }
  return "border-[var(--border-default)] bg-[var(--bg-surface)]";
}

export function LiveTraceTab({
  events,
  connectionState,
  paused,
  setPaused,
  clearEvents,
  traceId,
}: {
  events: SseEventEnvelope[];
  connectionState: StreamConnectionState;
  paused: boolean;
  setPaused: (v: boolean) => void;
  clearEvents: () => void;
  traceId?: string;
}) {
  const [filter, setFilter] = useState<"all" | "tools" | "llm">("all");
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});
  const [copiedTrace, setCopiedTrace] = useState(false);

  const visibleEvents = useMemo(() => {
    if (filter === "all") return events;
    if (filter === "tools") {
      return events.filter((e) => e.event.startsWith("tool.") || e.event.startsWith("agent."));
    }
    return events.filter((e) => e.event.startsWith("llm.") || e.event.includes("provider"));
  }, [events, filter]);

  const handleCopyTrace = async () => {
    if (!traceId) return;
    try {
      await navigator.clipboard.writeText(traceId);
      setCopiedTrace(true);
      window.setTimeout(() => setCopiedTrace(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 font-medium",
              connectionState === "open"
                ? "text-emerald-700 dark:text-emerald-400"
                : connectionState === "error"
                  ? "text-red-600 dark:text-red-400"
                  : "text-amber-700 dark:text-amber-400",
            )}
          >
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            SSE: {connectionState}
          </span>
          {traceId && (
            <button
              type="button"
              onClick={handleCopyTrace}
              className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] hover:bg-[var(--bg-muted)] cursor-pointer"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              {copiedTrace ? "Copied trace" : traceId.slice(0, 10)}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setPaused(!paused)}>
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {paused ? "Resume" : "Pause"}
          </Button>
          <Button size="sm" variant="ghost" onClick={clearEvents}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-1.5 text-xs">
        {(
          [
            { key: "all", label: `All (${events.length})` },
            { key: "tools", label: "Agents & Tools" },
            { key: "llm", label: "LLM & Retries" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer",
              filter === tab.key
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-fg)]"
                : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visibleEvents.length === 0 ? (
        <EmptyState
          icon={Radio}
          title="Waiting for live agent events"
          description="Send a message in this case to watch real-time agent decisions, tool calls, and LLM provider fallbacks."
        />
      ) : (
        <ol className="max-h-[34rem] space-y-2 overflow-y-auto pr-1" aria-live="polite">
          {visibleEvents.map((evt, idx) => {
            const expanded = Boolean(expandedMap[idx]);
            return (
              <li
                key={`${evt.id ?? "evt"}-${idx}`}
                className={cn("rounded-[var(--radius-md)] border p-2.5 text-xs", eventToneClass(evt.event))}
              >
                <button
                  type="button"
                  onClick={() => setExpandedMap((m) => ({ ...m, [idx]: !m[idx] }))}
                  className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 font-mono font-semibold text-[var(--fg-primary)]">
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {evt.event}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fg-muted)]">
                    {new Date(evt.receivedAt).toLocaleTimeString()}
                  </span>
                </button>
                {expanded && (
                  <pre className="mt-2 max-h-48 overflow-auto rounded bg-[var(--bg-subtle)] p-2 font-mono text-[11px] text-[var(--fg-secondary)]">
                    {JSON.stringify(evt.data, null, 2)}
                  </pre>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
