# Project Overview

> **Document Status:** Engineering Architecture Specification (Pre-Implementation)
> **Legend:** Every requirement, design element, or question across this documentation is explicitly tagged as **`[Specified]`** (explicitly required in the assignment PDF), **`[Proposed]`** (recommended engineering design by the architecture team), or **`[Unresolved]`** (open ambiguity requiring confirmation).

---

## 1. Executive Summary (Plain Language)

In fast-growing operations and fintech teams, business users, operations managers, and support staff constantly encounter problems or request improvements in vague, conversational terms—for example: *"The dashboard is not working"*, *"Customers are not receiving WhatsApp messages"*, *"Collection numbers are not matching"*, or *"We need AI to improve agent productivity."*

Normally, product managers and software engineers lose hours every day playing telephone: asking basic clarifying questions over chat, trying to figure out whether an issue is actually a bug, a missing feature, a configuration error, or an intentional compliance rule, digging through logs and databases, writing PRDs, chasing stakeholders for approvals, and checking whether a deployed fix actually worked.

**ResolveAI** (`[Proposed]` platform name) is an **Autonomous AI Product & Engineering Agent Platform** designed to take end-to-end ownership of those incoming requests. A user describes a problem in plain English. Instead of blindly dumping a blank ticket onto an engineer's board or running a rigid form-like questionnaire, the AI:

1. **Converses intelligently** to fill in missing context and challenge vague assumptions.
2. **Investigates and classifies** the request (and updates its mind if evidence contradicts its first guess).
3. **Fixes bugs autonomously when safe and authorized**—inspecting logs, APIs, databases, and source code in an authorized target environment, writing a fix, running tests, and opening a Pull Request for human review (or escalating with full evidence if tests fail or permissions forbid auto-fixing).
4. **Acts like a senior Product Manager** when the request is a feature or enhancement—pushing back on weak solutions, analyzing business impact and edge cases, maintaining a living Product Requirements Document (PRD) without losing prior agreements or silently overwriting conflicting views, getting approvals, and filing actionable engineering tickets.
5. **Follows through until real closure**—tracking tickets, chasing blockers and approvals, updating the requester, verifying that delivered changes actually solved the original issue, and learning from historical resolutions and human corrections.

---

## 2. Technical Summary

`[Specified]` Build an AI-native platform enabling natural-language problem intake, dynamic multi-turn context gathering, explainable classification & reclassification, autonomous bug investigation/patching/PR creation (without unauthorized production changes), autonomous PM requirement management & living PRDs, post-ticket ownership/follow-ups, and continuous organizational knowledge learning.

`[Proposed]` Technically, **ResolveAI** is structured as an **event-persisted, policy-gated multi-agent orchestration system** rather than a hardcoded workflow or thin LLM chat wrapper:

- **Core Orchestrator (`orchestrator_engine`):** A deterministic Python/FastAPI state machine backed by PostgreSQL checkpoints that dynamically invokes specialized AI agents (`AGT-INTAKE`, `AGT-CLASSIFY`, `AGT-BUG`, `AGT-PM`, `AGT-FOLLOWUP`, `AGT-KNOWLEDGE`) based on live state, evidence sufficiency, classification confidence, RBAC permissions, and token/cost budgets.
- **Authorized Tool Execution (`tool_runtime`):** Strongly typed, RBAC-scoped tools allowing agents to inspect logs, query read-only databases, probe APIs, read/search code repositories, reproduce bugs, execute test suites in an isolated sandbox, create Git branches/PRs, and manage PRDs/tickets.
- **Persistent Memory & Hybrid Knowledge (`context_memory_manager`, `knowledge_service`):** Multi-conversation thread memory + `pgvector` hybrid semantic/keyword retrieval over past bugs, product docs, historical PRDs, business/compliance rules, and explicit human corrections, complete with conflict & staleness tracking.
- **Target Sandbox (`CredCollect Sandbox`):** `[Proposed]` implementation of the `[Specified]` Deliverable #4—a realistic debt-collections & contact-center application containing seeded defects, compliance rules (e.g., 7 PM calling curfew), logs, DB records, APIs, and automated `pytest` tests to demonstrate end-to-end autonomous debugging, test failures, and PR workflows safely.
- **Built-in Evaluation & Side-by-Side Observability (`audit_observability`, `eval_runner`):** `[Confirmed]` Multi-plane observability combining **LangSmith** (`@traceable` spans), **Prometheus** (`/metrics`), **Grafana** (provisioned dashboards), and PostgreSQL immutable audit logs (`audit_events` & `llm_usage_logs`), alongside an automated scenario/regression evaluation suite.
- **Resilient LLM Fallback Chain (`llm_gateway`):** `[Confirmed]` Ordered failover **Groq API (Primary)** -> **Gemini API (Fallback 1)** -> **OpenAI API (Fallback 2)** plus dedicated Gemini/OpenAI embeddings.

---

## 3. Problem Statement & Motivation

### 3.1 Original Problem Statement `[Specified]` (PDF Section 1, Page 1)
Fast-growing organizations face high volumes of operational and business requests such as:
- *"The dashboard is not working."*
- *"Customers are not receiving WhatsApp messages."*
- *"The dialer is very slow."*
- *"We need an option to download reports."*
- *"Collection numbers are not matching."*
- *"We need to improve agent productivity."*

Most incoming requests are:
- **Incomplete** and **lack technical/business context**.
- **Dependent on multiple manual back-and-forth conversations** before product or engineering can take action.
- **Expensive in engineering/PM bandwidth**, pulling builders away from high-leverage work.

### 3.2 Engineering Motivation `[Specified]` (PDF Sections 1, 3, 8)
- Simple LLM-plus-chat wrappers fail because they hallucinate answers, follow rigid scripted forms, create noisy low-value Jira tickets by default, overwrite stakeholder decisions, lack auditability/RBAC, or cannot recover when a proposed fix breaks tests.
- The platform must demonstrate **first-principles AI systems engineering**: dynamic reasoning, verifiable tool grounding, strict safety/authorization boundaries, persistent state, human-in-the-loop governance, measurable evaluation, and true ownership of outcomes.

---

## 4. Project Objectives `[Specified]`

1. **Eliminate unnecessary manual triage:** Collect complete, unambiguous context dynamically through natural-language dialogue without predefined questionnaires.
2. **Accurate, revisitable triage:** Classify requests across 5 categories (`BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, `DUPLICATE`), explain the reasoning, and dynamically reclassify when new evidence emerges.
3. **Autonomous first-line bug resolution:** Attempt reproducible root-cause analysis, safe sandboxed patching, test validation, and human-reviewed PR creation before assigning engineers—while strictly prohibiting unauthorized production changes.
4. **Autonomous PM rigor:** Challenge proposed solutions, discover business impact/edge cases/dependencies, produce versioned implementation-ready PRDs, preserve agreed decisions, surface stakeholder conflicts explicitly, secure approvals, and generate engineering tickets.
5. **Closed-loop ownership:** Track tickets, blockers, dependencies, and pending approvals; chase missing information; update requesters; validate delivered fixes; reopen unsuccessful resolutions; and keep an immutable audit trail.
6. **Institutional continuous learning:** Leverage past bugs, docs, PRDs, business rules, duplicate history, human feedback corrections, and conflict/staleness handling to improve future decisions.

---

## 5. Target Users & System Actors

| Actor / Role ID | Type | Description | Status |
|---|---|---|---|
| **Business / Operations Reporter (`REPORTER`)** | Human User | Raises natural-language issues or requests, answers clarifying questions, validates delivered resolutions. | `[Specified]` (PDF Sec 1, 2.E); role ID `[Proposed]` |
| **Product Manager / Stakeholder (`PRODUCT_MANAGER`)** | Human User | Provides/reviews feature requirements, resolves conflicting requirements, approves PRDs and success metrics. | `[Specified]` (PDF Sec 2.D, 4); role ID `[Proposed]` |
| **Software Engineer (`ENGINEER`)** | Human User | Reviews AI-generated PRs, receives escalated root-cause packets, resolves complex bugs, updates engineering tickets. | `[Specified]` (PDF Sec 2.C, 2.D); role ID `[Proposed]` |
| **Platform Administrator (`ADMIN`)** | Human User | Manages RBAC permissions, authorized integrations, business rule documents, budgets, and AI evaluation runs. | `[Proposed]` (derived from PDF Sec 3 RBAC) |
| **Autonomous AI Agents (`AGT-*`)** | AI Actor | Six specialized agents (`AGT-INTAKE`, `AGT-CLASSIFY`, `AGT-BUG`, `AGT-PM`, `AGT-FOLLOWUP`, `AGT-KNOWLEDGE`) operating under strict RBAC tool boundaries. | `[Proposed]` architecture implementing `[Specified]` capabilities |
| **Target Systems / Integrations** | External / Sandbox | Application logs, DBs (read-only), APIs, Git repository, test runner, ticketing, and notification channels. | `[Specified]` (PDF Sec 2.C, 5) |

---

## 6. Core Capabilities & Main Use Cases

| Capability Pillar | Summary of Capabilities | Primary Actors |
|---|---|---|
| **A. Intelligent Requirement Gathering** `[Specified]` | Intent extraction, ambiguity/gap detection, dynamic non-redundant contextual questioning, challenging assumptions, multi-turn memory, sufficiency determination. | `REPORTER`, `AGT-INTAKE` |
| **B. Intelligent Classification** `[Specified]` | Explainable 5-way classification (`BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, `DUPLICATE`), evidence checking, dynamic reclassification on new facts. | `AGT-CLASSIFY`, `ENGINEER` |
| **C. Autonomous Bug Resolution** `[Specified]` | Expected vs actual mapping, reproduction, authorized log/DB/API/code inspection, RCA, sandboxed fix, test execution, PR creation for review, failure recovery & detailed escalation. | `AGT-BUG`, `ENGINEER` |
| **D. Autonomous Product Requirement Management** `[Specified]` | Solution challenging, affected user/impact analysis, dependency checks, alternative exploration, edge-case surfacing, living versioned PRD, decision preservation, conflict flagging, approval routing, ticket generation. | `AGT-PM`, `PRODUCT_MANAGER` |
| **E. Ownership and Follow-ups** `[Specified]` | Ticket/blocker/dependency tracking, stakeholder reminders, approval chasing, requester updates, post-delivery validation, automated reopening, immutable audit log. | `AGT-FOLLOWUP`, `REPORTER`, `ENGINEER`, `PRODUCT_MANAGER` |
| **F. Knowledge & Continuous Learning** `[Specified]` | Retrieval & learning from resolved bugs, product docs, historical PRDs, duplicates, org business rules, human feedback corrections, and outdated/conflicting info handling. | `AGT-KNOWLEDGE`, `ADMIN` |

### Mandatory Demonstration Use Cases `[Specified]` (PDF Section 4, Pages 4–5)
1. **Scenario 1 — Ambiguous Bug:** *"The collection dashboard is showing incorrect numbers."*
2. **Scenario 2 — Ambiguous Requirement:** *"We need AI to improve agent productivity."*
3. **Scenario 3 — Incorrect Initial Classification:** *"The system is not allowing agents to call customers after 7 PM. Please fix this."*
4. **Scenario 4 — Conflicting Information:** Two stakeholders provide contradictory requirements for the same feature.
5. **Scenario 5 — Failed Autonomous Resolution:** AI proposes a bug fix, but test cases fail.

---

## 7. Scope, Constraints & Non-Goals

### In Scope `[Specified]` + `[Proposed]`
- Full-stack web platform (`frontend/` + `backend/`) with multi-conversation threads, live agent activity trace, HITL approval workflows, PRD viewer/diff/conflict resolver, ticket/follow-up dashboard, audit log viewer, and knowledge base manager `[Proposed]`.
- Isolated **CredCollect Sandbox** application (`sandbox/`) with real seeded bugs, intentional compliance config, logs, database, APIs, tests, and local Git branch/PR workflow `[Proposed]` (fulfilling Deliverable #4 `[Specified]`).
- Automated AI Evaluation Harness (`evals/`) covering accuracy, grounding/hallucination, tool selection, schema compliance, latency, and cost across scenarios `[Specified]`.
- Prioritization of a **working end-to-end solution over breadth of decorative features** within the 7-day timeline `[Specified]` (PDF Sec 7).

### Explicit Constraints `[Specified]`
- **No predefined questionnaire** during requirement gathering (PDF Sec 2.A).
- **No unauthorized production changes** under any circumstances (PDF Sec 2.C).
- **Ticket creation must not be the default outcome** when a bug can be investigated/resolved autonomously (PDF Sec 2.C).
- **PRDs must not silently lose previously agreed decisions** or overwrite conflicting stakeholder input (PDF Sec 2.D, Sec 4 Scenario 4).
- **Dynamic decision-making** rather than hardcoded workflows (PDF Sec 3).

### Explicit Non-Goals / Out-of-Scope for Initial 7-Day Build `[Proposed]`
- Direct live deployment to real external cloud production environments without human PR approval.
- Live SaaS integrations requiring paid third-party enterprise accounts (e.g., production Jira/Slack/GitHub Enterprise) as mandatory runtime blockers—these are implemented behind clean integration adapters with local/mock implementations by default and optional live connectors (`[Proposed]`, see [INTEGRATION_SPECIFICATIONS.md](INTEGRATION_SPECIFICATIONS.md)).
- Multi-tenant enterprise SSO/SAML (replaced by JWT + RBAC local auth for self-contained deployment, `[Proposed]`).

---

## 8. Expected Deliverables & Success Criteria

### Required Deliverables `[Specified]` (PDF Section 5, Page 5)
1. Working, deployable application (`backend/` + `frontend/` + Docker Compose).
2. Complete source code with meaningful Git commit history.
3. Architecture and design documentation (`docs/`, including decision log).
4. Sample application / sandbox (`sandbox/`) for demonstrating bug investigation and resolution.
5. AI evaluation framework (`evals/`) with test cases and measured results.
6. Setup instructions (`README.md`, [DEPLOYMENT_AND_INFRASTRUCTURE.md](DEPLOYMENT_AND_INFRASTRUCTURE.md)).
7. Short demonstration video (recording all 5 mandatory scenarios + failure recovery).
8. Documentation of known limitations and unresolved problems ([ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md), [PROJECT_STATE.md](PROJECT_STATE.md)).

### Success Criteria `[Specified]` + `[Proposed]`
- **Functional:** All 5 mandatory demonstration scenarios execute end-to-end against real persisted state and real sandbox tools (`[Specified]`).
- **Live Resilience:** The architecture survives unseen problem statements, deliberate failures, contradictory info, and live core-workflow modification during evaluation (`[Specified]`, PDF Sec 6).
- **Measurable Quality:** Automated eval suite achieves target thresholds defined in [EVALUATION_AND_BENCHMARKS.md](EVALUATION_AND_BENCHMARKS.md) without silently passing skipped or mocked assertions (`[Proposed]` targets).
- **Zero Unauthorized Side Effects:** RBAC tests confirm agents cannot mutate production state, bypass approval gates, or overwrite agreed PRD decisions (`[Specified]`).

---

## 9. Related Documentation
- Start Navigation: [README.md](README.md)
- Detailed Requirements Matrix: [REQUIREMENTS.md](REQUIREMENTS.md)
- Architecture & Blueprint: [SYSTEM_BLUEPRINT.md](SYSTEM_BLUEPRINT.md)
- Current Handoff State: [PROJECT_STATE.md](PROJECT_STATE.md)
