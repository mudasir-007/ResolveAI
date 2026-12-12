import { describe, expect, it } from "vitest";
import { getPermissions, inferRequiredRolesForApproval } from "@/lib/permissions";

describe("RBAC permissions helpers", () => {
  it("restricts Reporter from staff actions and approvals", () => {
    const p = getPermissions("REPORTER");
    expect(p.canReclassify).toBe(false);
    expect(p.canResolveConflict).toBe(false);
    expect(p.canDecideApproval("CREATE_PR")).toBe(false);
    expect(p.canDecideApproval("APPROVE_PRD")).toBe(false);
    expect(p.canManageTickets).toBe(false);
    expect(p.canViewAuditAndMetrics).toBe(false);
    expect(p.canRunEvals).toBe(false);
    expect(p.canAccessAdmin).toBe(false);
    expect(p.canValidateResolution).toBe(true);
  });

  it("scopes Product Manager vs Engineer vs Admin capabilities", () => {
    const pm = getPermissions("PRODUCT_MANAGER");
    expect(pm.canResolveConflict).toBe(true);
    expect(pm.canDecideApproval("APPROVE_PRD")).toBe(true);
    expect(pm.canDecideApproval("CREATE_PR")).toBe(false);
    expect(pm.canRunEvals).toBe(false);

    const eng = getPermissions("ENGINEER");
    expect(eng.canResolveConflict).toBe(false);
    expect(eng.canDecideApproval("CREATE_PR")).toBe(true);
    expect(eng.canDecideApproval("APPROVE_PRD")).toBe(false);
    expect(eng.canRunEvals).toBe(true);

    const admin = getPermissions("ADMIN");
    expect(admin.canAccessAdmin).toBe(true);
    expect(admin.canDecideApproval("CREATE_PR")).toBe(true);
    expect(admin.canDecideApproval("APPROVE_PRD")).toBe(true);
  });

  it("infers approval role requirements from action_type", () => {
    expect(inferRequiredRolesForApproval({ action_type: "CREATE_PR" })).toEqual([
      "ENGINEER",
      "ADMIN",
    ]);
    expect(inferRequiredRolesForApproval({ action_type: "APPROVE_PRD" })).toEqual([
      "PRODUCT_MANAGER",
      "ADMIN",
    ]);
  });
});
