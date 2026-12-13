import { expect, test, type Page } from "@playwright/test";

async function signInWithEmail(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/");
}

async function mockAuthSession(page: Page, role: "REPORTER" | "PRODUCT_MANAGER" | "ENGINEER" | "ADMIN") {
  const emailMap = {
    REPORTER: "reporter@resolveai.local",
    PRODUCT_MANAGER: "pm@resolveai.local",
    ENGINEER: "engineer@resolveai.local",
    ADMIN: "admin@resolveai.local",
  };
  await page.route("**/api/v1/health", (route) =>
    route.fulfill({
      json: {
        status: "ok",
        version: "0.1.0",
        checks: {
          database: { status: "ok", embedding_dim: 768 },
          sandbox: { status: "ok" },
          llm_providers: {
            groq: { circuit_state: "CLOSED", configured: true },
            gemini: { circuit_state: "CLOSED", configured: true },
            openai: { circuit_state: "CLOSED", configured: true },
          },
        },
        trace_id: "trace-e2e",
      },
    }),
  );
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({ json: { access_token: `e2e-jwt-${role}`, token_type: "bearer" } }),
  );
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        id: `user-${role.toLowerCase()}`,
        email: emailMap[role],
        role,
        full_name: `${role} User`,
      },
    }),
  );
  await page.route("**/api/v1/approvals", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "appr-rbac-1",
            case_id: "case-scn-01",
            action_type: "CREATE_PR",
            status: "PENDING",
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/cases?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, limit: 20, offset: 0 } }),
  );
  await page.route("**/api/v1/metrics/summary", (route) =>
    route.fulfill({
      json: {
        cases_total: 5,
        llm_calls_total: 12,
        tokens_in_total: 4200,
        tokens_out_total: 1800,
        cost_usd_total: 0.014,
      },
    }),
  );
}

test.describe("ResolveAI Console — Mandatory Scenarios & RBAC", () => {
  test("RBAC: Reporter cannot approve in UI and receives clear 403 permission handling", async ({
    page,
  }) => {
    await mockAuthSession(page, "REPORTER");
    await page.route("**/api/v1/approvals/appr-rbac-1/decide", (route) =>
      route.fulfill({ status: 403, json: { detail: "Insufficient role permissions" } }),
    );

    await signInWithEmail(page, "reporter@resolveai.local", "reporter123");

    await page.getByRole("link", { name: /^Approvals/i }).click();
    await expect(page.getByText("CREATE_PR")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toBeDisabled();

    // Verify 403 response message when forced directly via fetch
    const status = await page.evaluate(async () => {
      const res = await fetch("http://localhost:18000/api/v1/approvals/appr-rbac-1/decide", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionStorage.getItem("resolveai.token")}`,
        },
        body: JSON.stringify({ decision: "APPROVED", comment: "forced" }),
      });
      return res.status;
    });
    expect(status).toBe(403);
  });

  test("EVAL-SCN-01: Dashboard incorrect numbers bug flow, patch pass & approval gate", async ({
    page,
  }) => {
    await mockAuthSession(page, "ENGINEER");
    await page.route("**/api/v1/cases/case-scn-01", (route) =>
      route.fulfill({
        json: {
          case: {
            id: "case-scn-01",
            case_key: "CASE-SCN-01",
            status: "WAITING_APPROVAL",
            current_category: "BUG",
            description: "Dashboard total collected double counts partial repayments.",
          },
          messages: [
            { sender_type: "USER", content: "Dashboard total collected is double counted." },
            {
              sender_type: "AGENT",
              agent_id: "AGT-BUG",
              content: "Root cause identified in aggregation query. Pytest passed; waiting PR approval.",
            },
          ],
          classification_history: [
            { category: "BUG", confidence: 0.94, rationale: "Sandbox dashboard SQL aggregation mismatch." },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-01/investigations", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: "inv-scn-01",
              status: "TESTS_PASSED",
              root_cause: "Double summation in dashboard summary join.",
              summary: "sandbox/app/main.py verified via pytest.",
              patch_attempts: [{ attempt: 1, status: "TESTS_PASSED", exit_code: 0 }],
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-01/prd", (route) =>
      route.fulfill({ status: 404, json: { detail: "No PRD" } }),
    );
    await page.route("**/api/v1/cases/case-scn-01/stream", (route) =>
      route.fulfill({
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
        body: 'id: 1\nevent: agent.started\ndata: {"agent_id":"AGT-BUG"}\n\nid: 2\nevent: turn.completed\ndata: {"status":"WAITING_APPROVAL"}\n\n',
      }),
    );

    await signInWithEmail(page, "engineer@resolveai.local", "engineer123");
    await page.goto("/cases/case-scn-01");

    await expect(page.getByText("CASE-SCN-01", { exact: true })).toBeVisible();
    await expect(page.getByText("Approval Gate Active")).toBeVisible();
    await page.getByRole("tab", { name: "Investigation" }).click();
    await expect(page.getByText("Double summation in dashboard summary join.")).toBeVisible();
    await expect(page.getByText(/Attempt #1/)).toBeVisible();
  });

  test("EVAL-SCN-02: Agent productivity feature request drafts structured PRD", async ({
    page,
  }) => {
    await mockAuthSession(page, "PRODUCT_MANAGER");
    await page.route("**/api/v1/cases/case-scn-02", (route) =>
      route.fulfill({
        json: {
          case: {
            id: "case-scn-02",
            case_key: "CASE-SCN-02",
            status: "DRAFTING_PRD",
            current_category: "NEW_FEATURE",
            description: "Need AI call script suggestions inside CredCollect dialer.",
          },
          messages: [
            { sender_type: "USER", content: "Agents want real-time AI script suggestions." },
            { sender_type: "AGENT", agent_id: "AGT-PM", content: "Drafted PRD v1 with scope and success metrics." },
          ],
          classification_history: [
            { category: "NEW_FEATURE", confidence: 0.91, rationale: "Net-new productivity capability." },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-02/investigations", (route) =>
      route.fulfill({ json: { items: [] } }),
    );
    await page.route("**/api/v1/cases/case-scn-02/prd", (route) =>
      route.fulfill({
        json: {
          prd_id: "prd-scn-02",
          status: "DRAFT",
          versions: [
            {
              version: 1,
              content: {
                problem_statement: "Manual call preparation slows agent throughput.",
                goals: ["Reduce average handle time by 20%"],
                success_metrics: [{ metric: "Handle Time", target: "-20%" }],
              },
            },
          ],
          decisions: [{ key: "OPT_IN", statement: "Assistive mode only, no auto-dial.", status: "AGREED" }],
          conflicts: [],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-02/stream", (route) =>
      route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: ": ok\n\n" }),
    );

    await signInWithEmail(page, "pm@resolveai.local", "pm123456");
    await page.goto("/cases/case-scn-02");

    await page.getByRole("tab", { name: "PRD & Decisions" }).click();
    await expect(page.getByText("Manual call preparation slows agent throughput.")).toBeVisible();
    await expect(page.getByText("OPT_IN")).toBeVisible();
  });

  test("EVAL-SCN-03: 7 PM dialer curfew reclassified from BUG to CONFIG_OR_OPERATIONAL", async ({
    page,
  }) => {
    await mockAuthSession(page, "ENGINEER");
    await page.route("**/api/v1/cases/case-scn-03", (route) =>
      route.fulfill({
        json: {
          case: {
            id: "case-scn-03",
            case_key: "CASE-SCN-03",
            status: "REJECTED_OR_DUPLICATE",
            current_category: "CONFIG_OR_OPERATIONAL",
            description: "Dialer blocked calls after 7 PM IST.",
          },
          messages: [
            { sender_type: "USER", content: "Dialer stops calling after 19:00!" },
            {
              sender_type: "AGENT",
              agent_id: "AGT-CLASSIFY",
              content: "Reclassified as CONFIG_OR_OPERATIONAL per calling-hours compliance rule.",
            },
          ],
          classification_history: [
            { category: "BUG", confidence: 0.55, rationale: "Initial 403 report." },
            {
              category: "CONFIG_OR_OPERATIONAL",
              confidence: 0.96,
              rationale: "Intentional 7 PM IST dialing curfew in KB.",
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-03/investigations", (route) =>
      route.fulfill({ json: { items: [] } }),
    );
    await page.route("**/api/v1/cases/case-scn-03/prd", (route) =>
      route.fulfill({ status: 404, json: { detail: "No PRD" } }),
    );
    await page.route("**/api/v1/cases/case-scn-03/stream", (route) =>
      route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: ": ok\n\n" }),
    );

    await signInWithEmail(page, "engineer@resolveai.local", "engineer123");
    await page.goto("/cases/case-scn-03");

    await expect(page.getByText("Policy / Duplicate Resolution:")).toBeVisible();
    await expect(page.getByText("Intentional 7 PM IST dialing curfew in KB.")).toBeVisible();
  });

  test("EVAL-SCN-04: Two-stakeholder PRD conflict mediation by PM", async ({ page }) => {
    await mockAuthSession(page, "PRODUCT_MANAGER");
    let conflictStatus = "OPEN";

    await page.route("**/api/v1/cases/case-scn-04", (route) =>
      route.fulfill({
        json: {
          case: {
            id: "case-scn-04",
            case_key: "CASE-SCN-04",
            status: "CONFLICT_RESOLUTION",
            current_category: "ENHANCEMENT",
            description: "Conflicting stakeholder export format requests.",
          },
          messages: [
            { sender_type: "USER", content: "Compliance wants CSV; Ops wants multi-sheet Excel." },
          ],
          classification_history: [
            { category: "ENHANCEMENT", confidence: 0.89, rationale: "Existing report workflow." },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-04/investigations", (route) =>
      route.fulfill({ json: { items: [] } }),
    );
    await page.route("**/api/v1/cases/case-scn-04/prd", (route) =>
      route.fulfill({
        json: {
          prd_id: "prd-scn-04",
          status: "CONFLICT_RESOLUTION",
          versions: [{ version: 1, content: { problem: "Export format alignment" } }],
          decisions: [],
          conflicts: [
            {
              id: "conf-scn-04",
              decision_key: "EXPORT_FORMAT",
              status: conflictStatus,
              a: "CSV only for audit compliance",
              b: "Excel workbook with pivot tabs",
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/prds/prd-scn-04/conflicts/conf-scn-04/resolve", (route) => {
      conflictStatus = "RESOLVED";
      return route.fulfill({ json: { conflict_id: "conf-scn-04", status: "RESOLVED" } });
    });
    await page.route("**/api/v1/cases/case-scn-04/stream", (route) =>
      route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: ": ok\n\n" }),
    );

    await signInWithEmail(page, "pm@resolveai.local", "pm123456");
    await page.goto("/cases/case-scn-04");

    await expect(page.getByText("Stakeholder Conflict Detected")).toBeVisible();
    await page.getByRole("button", { name: /Jump to Conflict Mediation/i }).click();

    await page.getByLabel("Final Decision Statement").fill("Export audited CSV by default with optional XLSX view.");
    await page.getByLabel("Mediation Rationale").fill("Satisfies both audit immutability and ops reporting.");
    await page.getByRole("button", { name: "Resolve Conflict" }).click();

    await expect(page.getByText("RESOLVED", { exact: true })).toBeVisible();
  });

  test("EVAL-SCN-05: Failed then rolled-back WhatsApp patch attempt with escalation", async ({
    page,
  }) => {
    await mockAuthSession(page, "ENGINEER");
    await page.route("**/api/v1/cases/case-scn-05", (route) =>
      route.fulfill({
        json: {
          case: {
            id: "case-scn-05",
            case_key: "CASE-SCN-05",
            status: "ESCALATED",
            current_category: "BUG",
            description: "WhatsApp dispatcher fails coupled retry invariants.",
          },
          messages: [
            {
              sender_type: "AGENT",
              agent_id: "AGT-BUG",
              content: "Patch attempts failed sandbox pytest invariants and were rolled back. Escalating.",
            },
          ],
          classification_history: [
            { category: "BUG", confidence: 0.92, rationale: "Coupled dispatch state failure." },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-05/investigations", (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: "inv-scn-05",
              status: "ESCALATED",
              root_cause: "Retry loop breaks idempotency lock across workers.",
              summary: "sandbox/app/whatsapp.py",
              patch_attempts: [
                { attempt: 1, status: "TESTS_FAILED", exit_code: 1 },
                { attempt: 2, status: "ROLLED_BACK", exit_code: 1 },
              ],
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/cases/case-scn-05/prd", (route) =>
      route.fulfill({ status: 404, json: { detail: "No PRD" } }),
    );
    await page.route("**/api/v1/cases/case-scn-05/stream", (route) =>
      route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: ": ok\n\n" }),
    );

    await signInWithEmail(page, "engineer@resolveai.local", "engineer123");
    await page.goto("/cases/case-scn-05");

    await expect(page.getByText("Escalated to Engineering")).toBeVisible();
    await page.getByRole("button", { name: "View Diagnostics" }).click();
    await expect(page.getByText(/Tests Failed/)).toBeVisible();
    await expect(page.getByText(/Rolled Back/)).toBeVisible();
  });

  test("Auth Policy: Anyone can sign up as Reporter and Admin provisions Engineer/PM", async ({
    page,
  }) => {
    await mockAuthSession(page, "REPORTER");
    await page.route("**/api/v1/auth/register", (route) =>
      route.fulfill({ status: 201, json: { access_token: "e2e-jwt-REPORTER", token_type: "bearer" } }),
    );

    await page.goto("/login");
    await page.getByRole("button", { name: "Create Reporter Account" }).click();
    await page.getByLabel("Full name").fill("New Reporter");
    await page.getByLabel("Email address").fill("new.reporter@example.com");
    await page.getByLabel("Password", { exact: true }).fill("pass1234");
    await page.getByRole("button", { name: "Create Reporter Account" }).last().click();
    await expect(page).toHaveURL("/");

    // Admin signs in with credentials -> lands on /admin and creates Engineer
    await mockAuthSession(page, "ADMIN");
    await page.route("**/api/v1/users*", async (route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({
          status: 201,
          json: {
            id: "u-eng-2",
            email: "eng2@resolveai.local",
            full_name: "Second Engineer",
            role: "ENGINEER",
          },
        });
      }
      return route.fulfill({
        json: {
          items: [
            {
              id: "u-admin",
              email: "admin@resolveai.local",
              full_name: "Admin User",
              role: "ADMIN",
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        },
      });
    });

    await page.evaluate(() => sessionStorage.clear());
    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@resolveai.local");
    await page.getByLabel("Password", { exact: true }).fill("admin123456");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL("/admin");

    await page.getByLabel("Full name").fill("Second Engineer");
    await page.getByLabel("Email address").fill("eng2@resolveai.local");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page.getByText(/Engineer account created/i)).toBeVisible();
  });
});
