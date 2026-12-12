# Frontend Architecture (`React 19 + TypeScript + Vite 6`)

> **Purpose:** Complete UI architecture, routing table, component hierarchy, authenticated SSE streaming client, state management, and screen-by-screen behavior implemented in `frontend/` for the **ResolveAI Console**.

---

## 1. Tech Stack & Directory Layout `[Implemented]`

- **Core:** React 19, TypeScript (`strict: true`), Vite 6 (`@tailwindcss/vite`), Tailwind CSS v4 + `@tailwindcss/typography`, CSS design tokens (`light` + `dark` themes, `prefers-color-scheme` aware with FOUC-prevention script in `index.html`).
- **Routing & State:** React Router v7 (`createBrowserRouter` with route-level `React.lazy()` code splitting), TanStack Query v5 (server state caching, `GET`-only retry backoff, optimistic mutations, cancellation via `AbortSignal`), Zustand v5 (auth session token + UI preferences), Zod v4 runtime response schemas.
- **UI Primitives & Safety:** Radix UI (`Dialog`, `Tabs`, `Tooltip`, `DropdownMenu`, `Toast`), `lucide-react` icons, `recharts` analytics charts, `react-markdown` + `rehype-sanitize` + `remark-gfm` (XSS-safe markdown rendering), `diff` (`diffLines` unified & split comparison), `date-fns`, self-hosted fonts (`@fontsource/space-grotesk`, `@fontsource/inter`, `@fontsource/jetbrains-mono`).
- **Testing & Quality:** ESLint 9 (`eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`), Prettier, Vitest + React Testing Library + MSW (`src/**/*.test.{ts,tsx}`), Playwright (`e2e/scenarios.spec.ts`).

```text
frontend/
├── index.html                        # FOUC-free theme init + color-scheme meta
├── nginx.conf                        # SPA fallback, gzip, /api SSE proxy, /sandbox-api proxy
├── Dockerfile                        # Multi-stage Node 22 build -> Nginx serving SPA
├── eslint.config.js
├── playwright.config.ts
├── vite.config.ts                    # Tailwind plugin, dev proxies, chunk splitting, Vitest config
├── e2e/
│   └── scenarios.spec.ts             # Mandatory Scenarios 1-5 + RBAC 403 Playwright suite
└── src/
    ├── main.tsx                      # Fontsource imports, globals, React root
    ├── App.tsx                       # Lazy browser router, RequireAuth, ErrorBoundary, QueryClient
    ├── styles/
    │   ├── tokens.css                # WCAG-AA light & dark semantic design tokens
    │   └── globals.css               # Base typography, focus-visible rings, reduced-motion
    ├── lib/
    │   ├── env.ts                    # VITE_* environment config & dev mode helper
    │   ├── status.ts                 # Single source of truth for case/category/KB/patch badges
    │   ├── permissions.ts            # Role capability helper mirrored from backend RBAC
    │   ├── format.ts                 # Dates, compact counts, USD cost, confidence formatting
    │   └── cn.ts
    ├── types/
    │   ├── api.ts                    # TypeScript interfaces + ApiError class
    │   └── schemas.ts                # Zod v4 schemas matching backend REST payloads
    ├── stores/
    │   ├── auth.ts                   # Memory + sessionStorage JWT token & profile store
    │   └── ui.ts                     # Theme, density, sidebar state, notifications, command palette
    ├── hooks/
    │   ├── useAuth.ts
    │   ├── usePermissions.ts
    │   ├── useCaseStream.ts          # Connects SSE stream, updates active agent & invalidates queries
    │   ├── useDebounce.ts
    │   └── useHotkeys.ts
    ├── api/
    │   ├── client.ts                 # apiFetch (Bearer auth, 401 redirect, 503/403 parsing, GET retries)
    │   ├── stream.ts                 # fetch() + ReadableStream SSE client (Last-Event-ID reconnect)
    │   ├── auth.ts, cases.ts, prds.ts, approvals.ts, tickets.ts, knowledge.ts,
    │   │   audit.ts, metrics.ts, evals.ts, sandbox.ts
    ├── components/
    │   ├── ui/                       # Button, Card, Dialog, Drawer, Tabs, Tooltip, Toast, Skeleton
    │   ├── layout/                   # AppShell, CommandPalette (⌘/Ctrl+K), NotificationsPopover, PersonaSwitcher
    │   ├── shared/                   # StatusBadge, SafeMarkdown, DiffViewer, ErrorAlert, ErrorBoundary, ConfirmDialog
    │   ├── case/                     # ClassificationPanel, LiveTraceTab, FeedbackModal
    │   ├── prd/                      # PrdInspectorPanel, ConflictMediationCard
    │   ├── bug/                      # PatchAttemptsTimeline
    │   └── approvals/                # ApprovalActionCard
    ├── pages/
    │   ├── LoginPage.tsx             # /login (form + dev Persona Switcher + live health strip)
    │   ├── DashboardPage.tsx         # / (role-aware KPIs, Recharts breakdown, attention queue)
    │   ├── CasesListPage.tsx         # /cases (server pagination, Table + Kanban toggle, search/filters)
    │   ├── NewCasePage.tsx           # /cases/new (guided composer + scenario chips)
    │   ├── CaseWorkspacePage.tsx     # /cases/:caseId (banners, sanitized feed, 4-tab inspector)
    │   ├── ApprovalsPage.tsx         # /approvals (Pending + History tabs, role-gated actions)
    │   ├── TicketsPage.tsx           # /tickets (table + Update Drawer + Run Follow-Up Cycle)
    │   ├── KnowledgePage.tsx         # /knowledge (debounced hybrid search, ingest, status toggle)
    │   ├── ObservabilityPage.tsx     # /observability (Grafana/Prometheus/LangSmith cards, circuits, audit)
    │   ├── EvalsPage.tsx             # /evals (suite runner, history, scenario scores & detail drawer)
    │   ├── SandboxPage.tsx           # /sandbox (CredCollect health/summary via /sandbox-api proxy)
    │   ├── AdminPage.tsx             # /admin (ADMIN-only users table & health JSON)
    │   ├── SettingsPage.tsx          # /settings (theme, density, keyboard shortcuts, sign out)
    │   └── NotFoundPage.tsx          # *
    └── test/
        ├── setup.ts
        └── msw/ (handlers.ts, server.ts)
```

---

## 2. Backend Contract & Graceful Degradation Notes

- **SSE Auth:** `stream.ts` uses `fetch()` + `ReadableStream` (`SseLineParser`) so `Authorization: Bearer <token>` and `Last-Event-ID` are transmitted securely without leaking tokens in URLs.
- **CORS-Free Sandbox Preview:** `vite.config.ts` and `nginx.conf` proxy `/sandbox-api/*` directly to CredCollect Sandbox (`/sandbox/*`), avoiding cross-origin blocks since `sandbox` does not attach CORS headers.
- **Graceful Field Fallbacks:** Where backend list/detail routes omit optional fields present in early design specs (e.g., `app_env` on `/health`, `required_role`/`context_json` on `GET /approvals`, `sla_due_at`/`blockers` on `GET /tickets`, `diff_summary`/`test_output` on `GET /cases/{id}/investigations`, `sender_name`/`created_at` on `GET /cases/{id}` messages), the UI omits absent fields or derives safe display labels without fabricating data.
