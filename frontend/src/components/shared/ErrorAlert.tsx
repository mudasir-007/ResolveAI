import type * as React from "react";
import { AlertTriangle, Cpu, RefreshCw, ShieldBan } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { ApiError } from "@/types/api";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 px-6 py-10 text-center",
        className,
      )}
    >
      {Icon && <Icon className="mb-3 h-8 w-8 text-[var(--fg-muted)]" aria-hidden={true} />}
      <h3 className="text-sm font-semibold text-[var(--fg-primary)]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-[var(--fg-muted)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorAlert({
  error,
  title,
  onRetry,
  className,
}: {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  className?: string;
}) {
  const apiErr = error instanceof ApiError ? error : null;
  const isAiUnavailable = apiErr?.code === "AI_PROVIDER_UNAVAILABLE" || apiErr?.status === 503;
  const isForbidden = apiErr?.status === 403;

  const resolvedTitle =
    title ??
    (isAiUnavailable
      ? "AI providers are temporarily unavailable"
      : isForbidden
        ? "Permission required"
        : "Something went wrong");

  const resolvedMessage =
    error instanceof Error
      ? error.message
      : "An unexpected error occurred while communicating with the backend.";

  const Icon = isAiUnavailable ? Cpu : isForbidden ? ShieldBan : AlertTriangle;

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-3 rounded-[var(--radius-lg)] border p-4 sm:flex-row sm:items-start sm:justify-between",
        isAiUnavailable
          ? "border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)] text-[var(--tone-warning-fg)]"
          : "border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)]",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">{resolvedTitle}</h3>
          <p className="text-xs leading-relaxed opacity-95">{resolvedMessage}</p>
          {apiErr?.traceId && (
            <p className="font-mono text-[11px] opacity-80">Trace ID: {apiErr.traceId}</p>
          )}
        </div>
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry} className="shrink-0">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}
