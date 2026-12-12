# Frontend Architecture (`React 19 + TypeScript + Vite`)

> **Purpose:** Complete UI architecture, routing map, component hierarchy, SSE streaming hook, state model, and screen-by-screen behavior for the **ResolveAI** web console so frontend implementation aligns 1:1 with `API_SPECIFICATIONS.md`.
> **Categories:** `[Specified]` = UI capabilities implied by PDF features & live demo requirements | `[Proposed]` = concrete React/TypeScript frontend architecture.

---

## 1. Frontend Tech Stack & Directory Layout `[Proposed]`

- **Stack:** React `19`, TypeScript (`strict: true`), Vite, Tailwind CSS, `lucide-react` icons, native `fetch` + `EventSource` (or `fetch` ReadableStream SSE with Authorization header).
- **Important SSE Auth Detail:** Native browser `EventSource` does NOT support custom `Authorization: Bearer <token>` headers cleanly! Therefore, implement `useCaseStream` using `@microsoft/fetch-event-source` OR standard `fetch()` `ReadableStream` SSE parser (`headers: { Authorization: ... }`) so JWT auth works securely on `GET /api/v1/cases/{id}/stream`!

```text
frontend/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── Dockerfile                       # Multi-stage build -> Nginx serving static SPA + /api proxy
├── nginx.conf
└── src/
    ├── main.tsx
    ├── App.tsx                      # Router + AuthContext + AppShell sidebar
    ├── api/
    │   ├── client.ts                # Typed fetch wrapper (JWT injection, 401/403 error parsing)
    │   ├── cases.ts                 # Cases, messages, validate-resolution, reclassify
    │   ├── prds.ts                  # PRDs, versions, decisions, conflict resolution
    │   ├── approvals.ts             # Approvals & tickets & followups
    │   ├── knowledge.ts             # Knowledge search/ingest, feedback, audit, metrics, evals
    │   └── stream.ts                # Authenticated SSE client with auto-reconnect & trace events
    ├── types/
    │   └── api.ts                   # Exact TypeScript mirrors of Pydantic schemas in DATA_DESIGN.md
    ├── context/
    │   └── AuthContext.tsx          # JWT token store + Dev Persona Switcher (REPORTER/PM/ENG/ADMIN)
    ├── components/
    │   ├── Layout/
    │   │   ├── SidebarNav.tsx       # Nav links + active role badge + Grafana/LangSmith links
    │   │   └── PersonaSwitcher.tsx  # Quick login bar in APP_ENV=development for 4 RBAC personas
    │   ├── Case/
    │   │   ├── CaseListSidebar.tsx
    │   │   ├── ChatThread.tsx       # Markdown rendering (sanitized!) + question chips
    │   │   ├── LiveReasoningPanel.tsx # Real-time SSE steps (agent.started, tool.called, fallback)
    │   │   ├── ClassificationCard.tsx # Category badge + confidence + history drawer + Reclassify modal
    │   │   └── ResolutionBanner.tsx # Post-delivery Confirm Resolved / Reopen button bar
    │   ├── PRD/
    │   │   ├── PRDDocumentView.tsx  # Structured PRD sections + Alternatives + Success Metrics table
    │   │   ├── PRDVersionSelector.tsx # Version selector + side-by-side/line diff highlight
    │   │   ├── AgreedDecisionsList.tsx # Locked ACTIVE decisions badge panel
    │   │   └── ConflictMediationCard.tsx # Scenario 4 side-by-side conflict resolution actions
    │   ├── Bug/
    │   │   ├── InvestigationPanel.tsx # Expected vs Actual, Repro status, Grounded Evidence chips
    │   │   ├── PatchAttemptsTimeline.tsx # Shows Attempt 1 FAILED+ROLLED_BACK -> Attempt 2 / Escalation
    │   │   └── DiffAndTestViewer.tsx # Unified git diff + pytest stdout viewer
    │   └── Shared/
    │       ├── StatusBadge.tsx
    │       ├── ApprovalActionCard.tsx
    │       └── FeedbackModal.tsx    # Mark AI output wrong -> feeds POST /api/v1/feedback
    └── pages/
        ├── LoginPage.tsx
        ├── CasesWorkspacePage.tsx   # Main split workspace (Chat + Live Trace + Right Inspector Tabs)
        ├── ApprovalsAndTicketsPage.tsx
        ├── KnowledgeBasePage.tsx
        ├── ObservabilityAndEvalsPage.tsx # Audit log, LLM cost/fallback summary, Evals runner + Grafana/LangSmith links
        └── SandboxPreviewPage.tsx   # Optional helper view hitting CredCollect Sandbox summary/status
```

---

## 2. Screen-by-Screen Functional Specification `[Proposed]`

### 2.1 Login & Demo Persona Switcher (`LoginPage.tsx` + `PersonaSwitcher.tsx`)
- Standard email/password login calling `POST /api/v1/auth/login`.
- When backend `/health` reports `app_env === "development"`, renders a clean **Quick Role Switcher** (`Ops Reporter`, `Product Manager`, `Software Engineer`, `Platform Admin`) allowing live evaluators to test Scenario 4 (two different stakeholders posting!) and RBAC rejections (`403`) in one click without re-typing credentials.

### 2.2 Case Intake & Live Reasoning Workspace (`CasesWorkspacePage.tsx`)
- **Left Rail:** Searchable case list filtered by `status` (`WAITING_USER_INPUT`, `WAITING_APPROVAL`, `CONFLICT_RESOLUTION`, `ESCALATED`, `REOPENED`, etc.) & category + **"New Issue / Request"** composer button.
- **Center Pane (Conversation & Action Feed):**
  - Renders human messages (with speaker name + role badge—critical for Scenario 4 multi-stakeholder clarity!) and agent responses.
  - Displays live SSE status pill while an agent turn runs (`"AGT-BUG querying sandbox DB..."`, `"Groq rate-limited -> fell back to Gemini..."`).
  - Inline action banners when paused:
    - `WAITING_APPROVAL` -> prominent **"Review & Approve / Reject"** banner.
    - `CONFLICT_RESOLUTION` -> jumps directly to Conflict Mediation card.
    - `VALIDATING_RESOLUTION` -> requester sees **"Confirm Issue Resolved"** vs **"Still Broken — Reopen Case"**.
  - Every AI message includes a discreet **"Flag Incorrect AI Decision"** icon opening `FeedbackModal` (`POST /api/v1/feedback`).
- **Right Inspector Tabs:**
  1. **Overview & Classification:** Current `CaseCategory`, calibrated confidence meter, grounded `evidence_refs`, **Classification History timeline** (shows `BUG -> CONFIG_OR_OPERATIONAL` cleanly for Scenario 3!), and `ENGINEER`/`PM` **"Override Classification"** button.
  2. **Live Trace & Tools:** Live chronological timeline of SSE `agent.started`, `tool.called`, `tool.result`, latency ms, and provider/cost used per step.
  3. **Investigation / PR** *(shown for `BUG` cases)*: Expected vs Actual, reproduction status, all `patch_attempts` (Scenario 5 clearly displays `Attempt 1: TESTS_FAILED -> ROLLED_BACK` with pytest output + `EscalationPacket` or PR diff!), and PR branch details.
  4. **PRD & Decisions** *(shown for `NEW_FEATURE` / `ENHANCEMENT`)*: Version selector (`v1`, `v2`), structured PRD rendering, **Locked Agreed Decisions (`prd_decisions`)**, and **Stakeholder Conflicts (`prd_conflicts`)** mediation controls (`Keep Existing`, `Adopt New`, `Compromise` — disabled with tooltip if user lacks `PRODUCT_MANAGER`/`ADMIN` role!).

### 2.3 Approvals & Tickets Queue (`ApprovalsAndTicketsPage.tsx`)
- Two tabs:
  - **Pending HITL Approvals:** Filtered by user role; displays payload preview (PR diff or PRD summary), Approve / Reject buttons with mandatory comment field.
  - **Tickets & Ownership Tracker:** Shows generated tickets, `status`, `blockers`, `sla_due_at`, `followup_tasks` sent history, an **"Update Ticket Status"** drawer (to simulate engineering progress / `DELIVERED` during live evaluation), and **"Run Follow-Up Cycle Now"** button (`POST /api/v1/followups/run-cycle`).

### 2.4 Knowledge Base Console (`KnowledgeBasePage.tsx`)
- Search bar testing hybrid retrieval (`GET /api/v1/knowledge?q=...`).
- Visual status badges: `ACTIVE` (green), `CONFLICTING` (amber warning), `OUTDATED` (gray strikethrough with `superseded_by` link).
- Form to ingest new `BUSINESS_RULE` / `PRODUCT_DOC` and button to mark items `OUTDATED`/`ACTIVE`.

### 2.5 Observability & AI Evaluations Console (`ObservabilityAndEvalsPage.tsx`)
- **Top External Stack Bar:** Quick-launch cards linking to:
  - **Grafana Dashboards** (`http://localhost:3001`)
  - **Prometheus Targets/Metrics** (`http://localhost:9090`)
  - **LangSmith Project Traces** (external URL or disabled notice if key unset)
- **In-App Telemetry Cards:** Total cases, autonomous bug fix rate, total LLM tokens, total USD spend, active provider fallback count (`Groq -> Gemini -> OpenAI`).
- **Audit Events Table:** Filterable by `case_id`, `trace_id`, `actor_type`, `action` with JSON detail modal and LangSmith trace link.
- **AI Eval Runner Panel:** Dropdown (`mandatory_scenarios`, `pillar_regression`, `adversarial_security`), **"Run Evaluation Suite"** button (`POST /api/v1/evals/run`), and scored results table showing deterministic pass/fail + LLM judge rubric scores + latency/cost per scenario.
