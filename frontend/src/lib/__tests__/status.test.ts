import { describe, expect, it } from "vitest";
import {
  getCaseStatusMeta,
  getCategoryMeta,
  getKnowledgeStatusMeta,
  getPatchStatusMeta,
  toneClasses,
} from "@/lib/status";

describe("status mapping helpers", () => {
  it("maps known case statuses with non-empty labels, descriptions, and icons", () => {
    for (const status of [
      "NEW",
      "WAITING_USER_INPUT",
      "WAITING_APPROVAL",
      "DRAFTING_PRD",
      "CONFLICT_RESOLUTION",
      "VALIDATING_RESOLUTION",
      "RESOLVED_CLOSED",
      "REJECTED_OR_DUPLICATE",
      "ESCALATED",
      "REOPENED",
    ]) {
      const meta = getCaseStatusMeta(status);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
      expect(meta.icon).toBeDefined();
      expect(toneClasses(meta.tone)).toContain("border-");
    }
  });

  it("maps case categories and knowledge/patch statuses cleanly with unknown fallback", () => {
    expect(getCategoryMeta("CONFIG_OR_OPERATIONAL").label).toBe("Config / Policy");
    expect(getCategoryMeta("CUSTOM_UNKNOWN").label).toBe("CUSTOM UNKNOWN");
    expect(getKnowledgeStatusMeta("CONFLICTING").tone).toBe("warning");
    expect(getPatchStatusMeta("TESTS_FAILED").tone).toBe("danger");
    expect(getPatchStatusMeta("TESTS_PASSED").tone).toBe("success");
  });
});
