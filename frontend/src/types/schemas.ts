import { z } from "zod";

export const userRoleSchema = z.enum(["REPORTER", "PRODUCT_MANAGER", "ENGINEER", "ADMIN"]);

export const authLoginResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.string().optional(),
});

export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: userRoleSchema,
  full_name: z.string(),
});

export const usersListSchema = z.object({
  items: z.array(authUserSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export const healthResponseSchema = z
  .object({
    status: z.string(),
    version: z.string(),
    app_env: z.string().optional(),
    checks: z.object({
      database: z
        .object({
          status: z.string(),
          embedding_dim: z.number().optional(),
          message: z.string().optional(),
        })
        .passthrough(),
      sandbox: z
        .object({
          status: z.string(),
          message: z.string().optional(),
        })
        .passthrough(),
      llm_providers: z.record(
        z.string(),
        z
          .object({
            circuit_state: z.string(),
            configured: z.boolean(),
          })
          .passthrough(),
      ),
    }),
    trace_id: z.string(),
  })
  .passthrough();

export const caseSummarySchema = z
  .object({
    case_id: z.string(),
    case_key: z.string(),
    title: z.string(),
    status: z.string(),
    current_category: z.string(),
    updated_at: z.string().optional(),
  })
  .passthrough();

export const caseListResponseSchema = z.object({
  items: z.array(caseSummarySchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export const caseMessageSchema = z
  .object({
    id: z.string().optional(),
    content: z.string(),
    sender_type: z.string(),
    agent_id: z.string().nullable().optional(),
    sender_name: z.string().nullable().optional(),
    sender_role: z.string().nullable().optional(),
    created_at: z.string().optional(),
  })
  .passthrough();

export const classificationHistoryItemSchema = z
  .object({
    category: z.string(),
    confidence: z.number(),
    rationale: z.string(),
    created_at: z.string().optional(),
  })
  .passthrough();

export const caseDetailResponseSchema = z
  .object({
    case: z
      .object({
        id: z.string(),
        case_key: z.string(),
        title: z.string().optional(),
        status: z.string(),
        current_category: z.string(),
        description: z.string(),
        reporter_id: z.string().optional(),
        created_at: z.string().optional(),
        updated_at: z.string().optional(),
        cost_usd_total: z.number().optional(),
      })
      .passthrough(),
    messages: z.array(caseMessageSchema),
    classification_history: z.array(classificationHistoryItemSchema),
  })
  .passthrough();

export const createCaseResponseSchema = z
  .object({
    case_id: z.string(),
    conversation_id: z.string(),
    status: z.string(),
    current_category: z.string(),
    classification_confidence: z.number().optional(),
    initial_response: z
      .object({
        content: z.string(),
        agent_id: z.string().nullable().optional(),
      })
      .passthrough(),
    stream_url: z.string(),
    trace_id: z.string(),
  })
  .passthrough();

export const postMessageResponseSchema = z
  .object({
    case_id: z.string(),
    status: z.string(),
    message: z.string(),
    agent_id: z.string().nullable().optional(),
    trace_id: z.string(),
  })
  .passthrough();

export const prdDetailResponseSchema = z
  .object({
    prd_id: z.string(),
    status: z.string(),
    versions: z.array(z.record(z.string(), z.unknown())),
    decisions: z.array(
      z
        .object({
          key: z.string(),
          statement: z.string(),
          status: z.string(),
        })
        .passthrough(),
    ),
    conflicts: z.array(
      z
        .object({
          id: z.string(),
          decision_key: z.string(),
          status: z.string(),
          a: z.unknown().optional(),
          b: z.unknown().optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export const investigationsResponseSchema = z.object({
  items: z.array(
    z
      .object({
        id: z.string(),
        status: z.string(),
        summary: z.string().nullable().optional(),
        root_cause: z.string().nullable().optional(),
        patch_attempts: z.array(
          z
            .object({
              attempt: z.number(),
              status: z.string(),
              exit_code: z.number().nullable().optional(),
              diff_summary: z.string().nullable().optional(),
              test_output: z.string().nullable().optional(),
            })
            .passthrough(),
        ),
      })
      .passthrough(),
  ),
});

export const approvalsResponseSchema = z.object({
  items: z.array(
    z
      .object({
        id: z.string(),
        case_id: z.string(),
        action_type: z.string(),
        status: z.string(),
        required_role: z.string().optional(),
        context_json: z.record(z.string(), z.unknown()).optional(),
        decision_comment: z.string().nullable().optional(),
        decided_at: z.string().nullable().optional(),
      })
      .passthrough(),
  ),
});

export const ticketsResponseSchema = z.object({
  items: z.array(
    z
      .object({
        id: z.string(),
        case_id: z.string(),
        title: z.string(),
        status: z.string(),
        type: z.string(),
        sla_due_at: z.string().nullable().optional(),
        blockers: z.string().nullable().optional(),
        followup_tasks: z.array(z.record(z.string(), z.unknown())).optional(),
      })
      .passthrough(),
  ),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export const knowledgeResponseSchema = z.object({
  items: z.array(
    z
      .object({
        id: z.string(),
        external_id: z.string(),
        title: z.string(),
        snippet: z.string(),
        body: z.string(),
        authority: z.string(),
        status: z.string(),
        score: z.number(),
        vector_distance: z.number().nullable().optional(),
        match_sources: z.array(z.string()),
        superseded_by_external_id: z.string().nullable().optional(),
      })
      .passthrough(),
  ),
  total: z.number(),
});

export const auditEventsResponseSchema = z.object({
  items: z.array(
    z
      .object({
        action: z.string(),
        actor: z.string(),
        trace_id: z.string(),
        payload: z.record(z.string(), z.unknown()),
        created_at: z.string().optional(),
      })
      .passthrough(),
  ),
});

export const metricsSummaryResponseSchema = z
  .object({
    cases_total: z.number(),
    llm_calls_total: z.number(),
    tokens_in_total: z.number(),
    tokens_out_total: z.number(),
    cost_usd_total: z.number(),
    note: z.string().optional(),
  })
  .passthrough();

export const evalRunsResponseSchema = z.object({
  items: z.array(
    z
      .object({
        run_id: z.string(),
        suite_name: z.string(),
        status: z.string(),
        summary: z.record(z.string(), z.unknown()),
      })
      .passthrough(),
  ),
});

export const evalRunDetailSchema = z
  .object({
    run_id: z.string(),
    suite_name: z.string(),
    status: z.string(),
    summary: z.record(z.string(), z.unknown()),
    results: z.array(
      z
        .object({
          case_key: z.string(),
          passed: z.boolean(),
          score: z.number(),
          details: z.record(z.string(), z.unknown()),
        })
        .passthrough(),
    ),
  })
  .passthrough();
