export type UserRole = "REPORTER" | "PRODUCT_MANAGER" | "ENGINEER" | "ADMIN";

export type CaseStatus =
  | "NEW"
  | "GATHERING_CONTEXT"
  | "WAITING_USER_INPUT"
  | "WAITING_APPROVAL"
  | "DRAFTING_PRD"
  | "CONFLICT_RESOLUTION"
  | "TICKET_CREATED"
  | "FOLLOWUP_PENDING"
  | "VALIDATING_RESOLUTION"
  | "RESOLVED_CLOSED"
  | "REJECTED_OR_DUPLICATE"
  | "ESCALATED"
  | "REOPENED";

export type CaseCategory =
  | "UNCLASSIFIED"
  | "BUG"
  | "NEW_FEATURE"
  | "ENHANCEMENT"
  | "CONFIG_OR_OPERATIONAL"
  | "DUPLICATE";

export type KnowledgeStatus = "ACTIVE" | "CONFLICTING" | "OUTDATED";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  full_name: string;
}

export interface HealthResponse {
  status: string;
  version: string;
  app_env?: string;
  checks: {
    database: { status: string; embedding_dim?: number; message?: string };
    sandbox: { status: string; message?: string };
    llm_providers: Record<string, { circuit_state: string; configured: boolean }>;
  };
  trace_id: string;
}

export interface CaseSummary {
  case_id: string;
  case_key: string;
  title: string;
  status: CaseStatus | string;
  current_category: CaseCategory | string;
  updated_at?: string;
}

export interface CaseListResponse {
  items: CaseSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface CaseMessage {
  id?: string;
  content: string;
  sender_type: "USER" | "AGENT" | "SYSTEM" | string;
  agent_id?: string | null;
  sender_name?: string | null;
  sender_role?: UserRole | string | null;
  created_at?: string;
}

export interface ClassificationHistoryItem {
  category: CaseCategory | string;
  confidence: number;
  rationale: string;
  created_at?: string;
}

export interface CaseDetailResponse {
  case: {
    id: string;
    case_key: string;
    title?: string;
    status: CaseStatus | string;
    current_category: CaseCategory | string;
    description: string;
    reporter_id?: string;
    created_at?: string;
    updated_at?: string;
    cost_usd_total?: number;
  };
  messages: CaseMessage[];
  classification_history: ClassificationHistoryItem[];
}

export interface CreateCaseResponse {
  case_id: string;
  conversation_id: string;
  status: CaseStatus | string;
  current_category: CaseCategory | string;
  classification_confidence?: number;
  initial_response: {
    content: string;
    agent_id?: string | null;
  };
  stream_url: string;
  trace_id: string;
}

export interface PostMessageResponse {
  case_id: string;
  status: CaseStatus | string;
  message: string;
  agent_id?: string | null;
  trace_id: string;
  prd?: Record<string, unknown>;
  investigation?: Record<string, unknown>;
  conflict_id?: string;
  conflicts?: unknown[];
  reclassified?: unknown;
  [key: string]: unknown;
}

export interface PrdDecision {
  key: string;
  statement: string;
  status: string;
}

export interface PrdConflict {
  id: string;
  decision_key: string;
  status: string;
  a?: unknown;
  b?: unknown;
}

export interface PrdDetailResponse {
  prd_id: string;
  status: string;
  versions: Array<Record<string, unknown>>;
  decisions: PrdDecision[];
  conflicts: PrdConflict[];
}

export interface PatchAttempt {
  attempt: number;
  status: string;
  exit_code?: number | null;
  diff_summary?: string | null;
  test_output?: string | null;
}

export interface InvestigationItem {
  id: string;
  status: string;
  summary?: string | null;
  root_cause?: string | null;
  patch_attempts: PatchAttempt[];
}

export interface ApprovalItem {
  id: string;
  case_id: string;
  action_type: string;
  status: string;
  required_role?: UserRole | string;
  context_json?: Record<string, unknown>;
  decision_comment?: string | null;
  decided_at?: string | null;
}

export interface TicketItem {
  id: string;
  case_id: string;
  title: string;
  status: string;
  type: string;
  sla_due_at?: string | null;
  blockers?: string | null;
  followup_tasks?: Array<Record<string, unknown>>;
}

export interface KnowledgeItem {
  id: string;
  external_id: string;
  title: string;
  snippet: string;
  body: string;
  authority: string;
  status: KnowledgeStatus | string;
  score: number;
  vector_distance?: number | null;
  match_sources: string[];
  superseded_by_external_id?: string | null;
}

export interface AuditEventItem {
  action: string;
  actor: string;
  trace_id: string;
  payload: Record<string, unknown>;
  created_at?: string;
}

export interface MetricsSummaryResponse {
  cases_total: number;
  llm_calls_total: number;
  tokens_in_total: number;
  tokens_out_total: number;
  cost_usd_total: number;
  note?: string;
}

export interface EvalRunSummary {
  run_id: string;
  suite_name: string;
  status: string;
  summary: Record<string, unknown>;
}

export interface EvalResultItem {
  case_key: string;
  passed: boolean;
  score: number;
  details: Record<string, unknown>;
}

export interface EvalRunDetail extends EvalRunSummary {
  results: EvalResultItem[];
}

export interface SseEventEnvelope {
  id?: string;
  event: string;
  data: Record<string, unknown>;
  receivedAt: number;
}

export interface ApiErrorDetail {
  code?: string;
  message?: string;
  trace_id?: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  traceId?: string;
  raw?: unknown;

  constructor(message: string, status: number, options?: { code?: string; traceId?: string; raw?: unknown }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = options?.code;
    this.traceId = options?.traceId;
    this.raw = options?.raw;
  }
}
