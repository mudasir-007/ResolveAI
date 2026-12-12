import type { ApprovalItem, UserRole } from "@/types/api";

export interface PermissionSet {
  canReclassify: boolean;
  canResolveConflict: boolean;
  canDecideApproval: (actionTypeOrRequiredRole?: string) => boolean;
  canManageTickets: boolean;
  canRunFollowups: boolean;
  canWriteKnowledge: boolean;
  canViewAuditAndMetrics: boolean;
  canRunEvals: boolean;
  canAccessAdmin: boolean;
  canValidateResolution: boolean;
  canFlagFeedback: boolean;
}

export function inferRequiredRolesForApproval(approval: Pick<ApprovalItem, "action_type" | "required_role">): UserRole[] {
  if (approval.required_role) {
    const r = approval.required_role.toUpperCase();
    if (r === "ADMIN") return ["ADMIN"];
    if (r === "PRODUCT_MANAGER") return ["PRODUCT_MANAGER", "ADMIN"];
    if (r === "ENGINEER") return ["ENGINEER", "ADMIN"];
  }
  const action = approval.action_type.toUpperCase();
  if (action.includes("PRD")) return ["PRODUCT_MANAGER", "ADMIN"];
  if (action.includes("PR") || action.includes("PATCH") || action.includes("DEPLOY")) return ["ENGINEER", "ADMIN"];
  return ["ENGINEER", "PRODUCT_MANAGER", "ADMIN"];
}

export function getPermissions(role: UserRole | undefined | null): PermissionSet {
  const r = role ?? "REPORTER";
  const isStaff = r === "ENGINEER" || r === "PRODUCT_MANAGER" || r === "ADMIN";
  const isPmOrAdmin = r === "PRODUCT_MANAGER" || r === "ADMIN";
  const isEngOrAdmin = r === "ENGINEER" || r === "ADMIN";
  const isAdmin = r === "ADMIN";

  return {
    canReclassify: isStaff,
    canResolveConflict: isPmOrAdmin,
    canDecideApproval: (actionTypeOrRole?: string) => {
      if (r === "REPORTER") return false;
      if (r === "ADMIN") return true;
      if (!actionTypeOrRole) return isStaff;
      const key = actionTypeOrRole.toUpperCase();
      if (key === "PRODUCT_MANAGER" || key.includes("PRD")) return r === "PRODUCT_MANAGER";
      if (key === "ENGINEER" || key.includes("PR") || key.includes("PATCH")) return r === "ENGINEER";
      return isStaff;
    },
    canManageTickets: isStaff,
    canRunFollowups: isStaff,
    canWriteKnowledge: isStaff,
    canViewAuditAndMetrics: isStaff,
    canRunEvals: isEngOrAdmin,
    canAccessAdmin: isAdmin,
    canValidateResolution: true,
    canFlagFeedback: true,
  };
}

export function formatRoleLabel(role: string | undefined | null): string {
  switch ((role || "").toUpperCase()) {
    case "ADMIN":
      return "Admin";
    case "PRODUCT_MANAGER":
      return "Product Manager";
    case "ENGINEER":
      return "Engineer";
    case "REPORTER":
      return "Reporter";
    default:
      return role || "Member";
  }
}
