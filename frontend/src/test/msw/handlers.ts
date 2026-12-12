import { http, HttpResponse } from "msw";

export const handlers = [
  http.get("*/api/v1/health", () =>
    HttpResponse.json({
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
      trace_id: "trace-health-1",
    }),
  ),

  http.post("*/api/v1/auth/login", () =>
    HttpResponse.json({
      access_token: "test-jwt-token",
      token_type: "bearer",
    }),
  ),

  http.get("*/api/v1/auth/me", () =>
    HttpResponse.json({
      id: "user-1",
      email: "engineer@resolveai.local",
      role: "ENGINEER",
      full_name: "Elena Engineer",
    }),
  ),

  http.get("*/api/v1/cases", () =>
    HttpResponse.json({
      items: [
        {
          case_id: "case-1",
          case_key: "CASE-101",
          title: "CredCollect dashboard total collected mismatch",
          status: "WAITING_APPROVAL",
          current_category: "BUG",
          updated_at: "2026-12-12T12:00:00Z",
        },
      ],
      total: 1,
      limit: 20,
      offset: 0,
    }),
  ),
];
