import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";
import {
  getCaseStatusMeta,
  getCategoryMeta,
  getKnowledgeStatusMeta,
  getPatchStatusMeta,
  toneClasses,
} from "@/lib/status";

function BadgeChip({
  label,
  description,
  tone,
  icon: Icon,
  className,
}: {
  label: string;
  description: string;
  tone: ReturnType<typeof getCaseStatusMeta>["tone"];
  icon: ReturnType<typeof getCaseStatusMeta>["icon"];
  className?: string;
}) {
  return (
    <Tooltip content={description}>
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
          toneClasses(tone),
          className,
        )}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
        <span>{label}</span>
      </span>
    </Tooltip>
  );
}

export function CaseStatusBadge({ status, className }: { status?: string | null; className?: string }) {
  const meta = getCaseStatusMeta(status);
  return <BadgeChip {...meta} className={className} />;
}

export function CategoryBadge({ category, className }: { category?: string | null; className?: string }) {
  const meta = getCategoryMeta(category);
  return <BadgeChip {...meta} className={className} />;
}

export function KnowledgeStatusBadge({
  status,
  className,
}: {
  status?: string | null;
  className?: string;
}) {
  const meta = getKnowledgeStatusMeta(status);
  return <BadgeChip {...meta} className={className} />;
}

export function PatchStatusBadge({ status, className }: { status?: string | null; className?: string }) {
  const meta = getPatchStatusMeta(status);
  return <BadgeChip {...meta} className={className} />;
}
