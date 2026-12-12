import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApprovalActionCard } from "@/components/approvals/ApprovalActionCard";
import { PatchAttemptsTimeline } from "@/components/bug/PatchAttemptsTimeline";
import { ConflictMediationCard } from "@/components/prd/ConflictMediationCard";
import { SafeMarkdown } from "@/components/shared/SafeMarkdown";
import { CaseStatusBadge, CategoryBadge } from "@/components/shared/StatusBadge";
import { TooltipProvider } from "@/components/ui/Tooltip";
import { useAuthStore } from "@/stores/auth";

function renderWithProviders(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("Key Console UI Components", () => {
  it("renders status and category badges with accessible labels", () => {
    renderWithProviders(
      <div>
        <CaseStatusBadge status="WAITING_APPROVAL" />
        <CategoryBadge category="BUG" />
      </div>,
    );
    expect(screen.getByText("Waiting Approval")).toBeInTheDocument();
    expect(screen.getByText("Bug")).toBeInTheDocument();
  });

  it("disables approval controls for REPORTER and enables for ENGINEER", async () => {
    useAuthStore.getState().setSession("tok", {
      id: "u1",
      email: "reporter@resolveai.local",
      role: "REPORTER",
      full_name: "Rita Reporter",
    });

    const { rerender } = renderWithProviders(
      <ApprovalActionCard
        item={{
          id: "appr-1",
          case_id: "case-12345678",
          action_type: "CREATE_PR",
          status: "PENDING",
        }}
      />,
    );

    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();

    useAuthStore.getState().setSession("tok2", {
      id: "u2",
      email: "engineer@resolveai.local",
      role: "ENGINEER",
      full_name: "Elena Engineer",
    });

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <MemoryRouter>
            <ApprovalActionCard
              item={{
                id: "appr-1",
                case_id: "case-12345678",
                action_type: "CREATE_PR",
                status: "PENDING",
              }}
            />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    const approveBtn = screen.getByRole("button", { name: "Approve" });
    expect(approveBtn).toBeEnabled();
    await userEvent.click(approveBtn);
    expect(screen.getByRole("alert")).toHaveTextContent(/audit comment is required/i);
  });

  it("restricts PRD conflict resolution to PM / Admin", () => {
    useAuthStore.getState().setSession("tok3", {
      id: "u3",
      email: "engineer@resolveai.local",
      role: "ENGINEER",
      full_name: "Elena Engineer",
    });

    renderWithProviders(
      <ConflictMediationCard
        prdId="prd-1"
        caseId="case-1"
        conflict={{
          id: "conf-1",
          decision_key: "EXPORT_FORMAT",
          status: "OPEN",
          a: "CSV only for compliance",
          b: "Excel + CSV batch",
        }}
      />,
    );

    expect(screen.getByText("EXPORT_FORMAT")).toBeInTheDocument();
    expect(screen.getByText(/CSV only for compliance/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /PM \/ Admin only/i })).toBeDisabled();
  });

  it("renders failed + rolled-back patch attempts timeline and escalation packet", () => {
    renderWithProviders(
      <PatchAttemptsTimeline
        items={[
          {
            id: "inv-1",
            status: "ESCALATED",
            root_cause: "Double summation across split repayments",
            summary: "sandbox/app/main.py:42",
            patch_attempts: [
              { attempt: 1, status: "TESTS_FAILED", exit_code: 1 },
              { attempt: 2, status: "ROLLED_BACK", exit_code: 1 },
            ],
          },
        ]}
        transientInvestigation={{
          branch: "resolveai/fix-case-1",
          escalation_packet: { reason: "Max attempts reached" },
        }}
      />,
    );

    expect(screen.getByText(/Attempt #1/)).toBeInTheDocument();
    expect(screen.getByText(/Attempt #2/)).toBeInTheDocument();
    expect(screen.getByText(/Escalation Packet Summary/)).toBeInTheDocument();
  });

  it("sanitizes unsafe HTML/script tags in SafeMarkdown", () => {
    const { container } = renderWithProviders(
      <SafeMarkdown content={'Hello **world** <script>window.__xss=1</script><img src="x" onerror="alert(1)" />'} />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("world")).toBeInTheDocument();
  });
});
