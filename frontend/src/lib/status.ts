import type { ComponentType } from "react";
import {
  AlertTriangle,
  BookOpen,
  Bug,
  CheckCircle2,
  Clock,
  CopyCheck,
  FileText,
  GitPullRequest,
  HelpCircle,
  Layers,
  MessageSquareMore,
  RefreshCw,
  Scale,
  Settings2,
  ShieldAlert,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";

export type SemanticTone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

export interface StatusMeta {
  label: string;
  description: string;
  tone: SemanticTone;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

const STATUS_MAP: Record<string, StatusMeta> = {
  NEW: {
    label: "New",
    description: "Case created and awaiting initial intake or triage.",
    tone: "info",
    icon: Sparkles,
  },
  GATHERING_CONTEXT: {
    label: "Gathering Context",
    description: "Intake agent is analyzing symptoms and querying knowledge.",
    tone: "info",
    icon: MessageSquareMore,
  },
  WAITING_USER_INPUT: {
    label: "Waiting for Input",
    description: "Agent asked clarifying questions before proceeding.",
    tone: "warning",
    icon: HelpCircle,
  },
  WAITING_APPROVAL: {
    label: "Waiting Approval",
    description: "Requires human sign-off before execution.",
    tone: "warning",
    icon: ShieldAlert,
  },
  DRAFTING_PRD: {
    label: "Drafting PRD",
    description: "PM agent is synthesizing requirements and decisions.",
    tone: "accent",
    icon: FileText,
  },
  CONFLICT_RESOLUTION: {
    label: "Conflict Resolution",
    description: "Stakeholder disagreement requires PM mediation.",
    tone: "warning",
    icon: Scale,
  },
  TICKET_CREATED: {
    label: "Ticket Created",
    description: "Actionable ticket or PR workflow initialized.",
    tone: "info",
    icon: GitPullRequest,
  },
  FOLLOWUP_PENDING: {
    label: "Follow-Up Pending",
    description: "Closed-loop delivery tracking active.",
    tone: "info",
    icon: Clock,
  },
  VALIDATING_RESOLUTION: {
    label: "Validating Resolution",
    description: "Awaiting reporter confirmation that the fix resolved the issue.",
    tone: "accent",
    icon: CopyCheck,
  },
  RESOLVED_CLOSED: {
    label: "Resolved & Closed",
    description: "Confirmed resolved and closed.",
    tone: "success",
    icon: CheckCircle2,
  },
  REJECTED_OR_DUPLICATE: {
    label: "Policy / Duplicate",
    description: "Closed as policy compliance, config rule, or duplicate.",
    tone: "neutral",
    icon: XCircle,
  },
  ESCALATED: {
    label: "Escalated",
    description: "Escalated to human engineering with diagnostics packet.",
    tone: "danger",
    icon: AlertTriangle,
  },
  REOPENED: {
    label: "Reopened",
    description: "Reporter indicated the issue still persists.",
    tone: "danger",
    icon: RefreshCw,
  },
};

const CATEGORY_MAP: Record<string, StatusMeta> = {
  BUG: {
    label: "Bug",
    description: "Defect requiring sandbox investigation and patch.",
    tone: "danger",
    icon: Bug,
  },
  NEW_FEATURE: {
    label: "New Feature",
    description: "Net-new product capability requiring a PRD.",
    tone: "accent",
    icon: Sparkles,
  },
  ENHANCEMENT: {
    label: "Enhancement",
    description: "Improvement to an existing capability.",
    tone: "info",
    icon: Layers,
  },
  CONFIG_OR_OPERATIONAL: {
    label: "Config / Policy",
    description: "Operational rule, configuration, or compliance behavior.",
    tone: "warning",
    icon: Settings2,
  },
  DUPLICATE: {
    label: "Duplicate",
    description: "Matches an existing case or known decision.",
    tone: "neutral",
    icon: CopyCheck,
  },
  UNCLASSIFIED: {
    label: "Unclassified",
    description: "Pending sufficient evidence to classify.",
    tone: "neutral",
    icon: HelpCircle,
  },
};

const KNOWLEDGE_STATUS_MAP: Record<string, StatusMeta> = {
  ACTIVE: {
    label: "Active",
    description: "Verified and active in institutional memory.",
    tone: "success",
    icon: CheckCircle2,
  },
  CONFLICTING: {
    label: "Conflicting",
    description: "Contradicts another active rule or decision.",
    tone: "warning",
    icon: AlertTriangle,
  },
  OUTDATED: {
    label: "Outdated",
    description: "Superseded or deprecated from active retrieval.",
    tone: "neutral",
    icon: BookOpen,
  },
};

const PATCH_STATUS_MAP: Record<string, StatusMeta> = {
  TESTS_PASSED: {
    label: "Tests Passed",
    description: "Pytest suite verified cleanly on patched sandbox branch.",
    tone: "success",
    icon: CheckCircle2,
  },
  PASSED: {
    label: "Passed",
    description: "Verification succeeded.",
    tone: "success",
    icon: CheckCircle2,
  },
  TESTS_FAILED: {
    label: "Tests Failed",
    description: "Automated verification failed after patch.",
    tone: "danger",
    icon: XCircle,
  },
  ROLLED_BACK: {
    label: "Rolled Back",
    description: "Reverted failed patch cleanly in sandbox.",
    tone: "warning",
    icon: RefreshCw,
  },
  ESCALATED: {
    label: "Escalated",
    description: "Max patch attempts exhausted; escalation generated.",
    tone: "danger",
    icon: AlertTriangle,
  },
  PROPOSED: {
    label: "Proposed",
    description: "Patch generated and awaiting execution.",
    tone: "info",
    icon: Wrench,
  },
};

export function getCaseStatusMeta(status: string | undefined | null): StatusMeta {
  const key = (status || "NEW").toUpperCase();
  return (
    STATUS_MAP[key] ?? {
      label: key.replace(/_/g, " "),
      description: "Case lifecycle state.",
      tone: "neutral",
      icon: Clock,
    }
  );
}

export function getCategoryMeta(category: string | undefined | null): StatusMeta {
  const key = (category || "UNCLASSIFIED").toUpperCase();
  return (
    CATEGORY_MAP[key] ?? {
      label: key.replace(/_/g, " "),
      description: "Case classification.",
      tone: "neutral",
      icon: HelpCircle,
    }
  );
}

export function getKnowledgeStatusMeta(status: string | undefined | null): StatusMeta {
  const key = (status || "ACTIVE").toUpperCase();
  return (
    KNOWLEDGE_STATUS_MAP[key] ?? {
      label: key,
      description: "Knowledge item status.",
      tone: "neutral",
      icon: BookOpen,
    }
  );
}

export function getPatchStatusMeta(status: string | undefined | null): StatusMeta {
  const key = (status || "PROPOSED").toUpperCase();
  return (
    PATCH_STATUS_MAP[key] ?? {
      label: key.replace(/_/g, " "),
      description: "Patch execution result.",
      tone: "neutral",
      icon: Wrench,
    }
  );
}

export function toneClasses(tone: SemanticTone): string {
  switch (tone) {
    case "success":
      return "bg-[var(--tone-success-bg)] text-[var(--tone-success-fg)] border-[var(--tone-success-border)]";
    case "warning":
      return "bg-[var(--tone-warning-bg)] text-[var(--tone-warning-fg)] border-[var(--tone-warning-border)]";
    case "danger":
      return "bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)] border-[var(--tone-danger-border)]";
    case "info":
      return "bg-[var(--tone-info-bg)] text-[var(--tone-info-fg)] border-[var(--tone-info-border)]";
    case "accent":
      return "bg-[var(--tone-accent-bg)] text-[var(--tone-accent-fg)] border-[var(--tone-accent-border)]";
    default:
      return "bg-[var(--tone-neutral-bg)] text-[var(--tone-neutral-fg)] border-[var(--tone-neutral-border)]";
  }
}

export const ALL_CASE_STATUSES = Object.keys(STATUS_MAP);
export const ALL_CASE_CATEGORIES = Object.keys(CATEGORY_MAP);
