import { useMemo, useState } from "react";
import { diffLines } from "diff";
import { Columns2, Copy, Rows2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

interface DiffViewerProps {
  oldText?: string;
  newText?: string;
  unifiedDiff?: string;
  oldLabel?: string;
  newLabel?: string;
  className?: string;
}

export function DiffViewer({
  oldText = "",
  newText = "",
  unifiedDiff,
  oldLabel = "Previous",
  newLabel = "Updated",
  className,
}: DiffViewerProps) {
  const [mode, setMode] = useState<"unified" | "split">("unified");
  const [copied, setCopied] = useState(false);

  const changes = useMemo(() => {
    if (unifiedDiff !== undefined) return null;
    return diffLines(oldText, newText);
  }, [oldText, newText, unifiedDiff]);

  const copyPayload = unifiedDiff ?? newText;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(copyPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked
    }
  };

  if (unifiedDiff !== undefined) {
    const lines = unifiedDiff.split("\n");
    return (
      <div
        className={cn(
          "overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)]",
          className,
        )}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
          <span className="font-mono font-medium text-[var(--fg-secondary)]">Unified Diff</span>
          <Button size="sm" variant="ghost" onClick={handleCopy}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-5">
          {lines.map((line, idx) => {
            const isAdd = line.startsWith("+") && !line.startsWith("+++");
            const isDel = line.startsWith("-") && !line.startsWith("---");
            const isHunk = line.startsWith("@@");
            return (
              <div
                key={`${idx}-${line.slice(0, 24)}`}
                className={cn(
                  "px-2 whitespace-pre-wrap break-all",
                  isAdd && "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
                  isDel && "bg-red-500/12 text-red-800 dark:text-red-300",
                  isHunk && "text-blue-700 dark:text-blue-300 font-semibold",
                )}
              >
                {line || " "}
              </div>
            );
          })}
        </pre>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
        <span className="font-medium text-[var(--fg-secondary)]">
          {oldLabel} → {newLabel}
        </span>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant={mode === "unified" ? "secondary" : "ghost"}
            onClick={() => setMode("unified")}
          >
            <Rows2 className="h-3.5 w-3.5" aria-hidden="true" />
            Unified
          </Button>
          <Button
            size="sm"
            variant={mode === "split" ? "secondary" : "ghost"}
            onClick={() => setMode("split")}
          >
            <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
            Split
          </Button>
          <Button size="sm" variant="ghost" onClick={handleCopy}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>

      {mode === "unified" ? (
        <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-5">
          {changes?.map((part, i) => (
            <div
              key={i}
              className={cn(
                "px-2 whitespace-pre-wrap break-words",
                part.added && "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
                part.removed && "bg-red-500/12 text-red-800 dark:text-red-300",
              )}
            >
              {part.value
                .split("\n")
                .filter((_, lineIdx, arr) => !(lineIdx === arr.length - 1 && _ === ""))
                .map((line, li) => (
                  <div key={li}>
                    <span className="mr-2 select-none opacity-60">
                      {part.added ? "+" : part.removed ? "-" : " "}
                    </span>
                    {line}
                  </div>
                ))}
            </div>
          ))}
        </pre>
      ) : (
        <div className="grid max-h-96 grid-cols-1 divide-y divide-[var(--border-default)] overflow-auto md:grid-cols-2 md:divide-x md:divide-y-0">
          <div className="p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              {oldLabel}
            </div>
            <pre className="font-mono text-xs leading-5 whitespace-pre-wrap break-words">
              {changes
                ?.filter((c) => !c.added)
                .map((part, i) => (
                  <span
                    key={i}
                    className={cn(
                      part.removed && "block bg-red-500/12 text-red-800 dark:text-red-300 px-1.5 rounded",
                    )}
                  >
                    {part.value}
                  </span>
                ))}
            </pre>
          </div>
          <div className="p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
              {newLabel}
            </div>
            <pre className="font-mono text-xs leading-5 whitespace-pre-wrap break-words">
              {changes
                ?.filter((c) => !c.removed)
                .map((part, i) => (
                  <span
                    key={i}
                    className={cn(
                      part.added &&
                        "block bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 px-1.5 rounded",
                    )}
                  >
                    {part.value}
                  </span>
                ))}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
