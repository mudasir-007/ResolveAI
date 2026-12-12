from prometheus_client import Counter, Gauge, Histogram

resolveai_llm_requests_total = Counter(
    "resolveai_llm_requests_total", "LLM requests", ["provider", "tier"]
)

resolveai_llm_requests_status_total = Counter(
    "resolveai_llm_requests_status_total",
    "LLM requests by outcome status",
    ["provider", "model", "tier", "status"],
)

resolveai_llm_fallback_total = Counter(
    "resolveai_llm_fallback_total",
    "LLM provider fallbacks",
    ["from_provider", "to_provider", "reason"],
)

resolveai_llm_latency_seconds = Histogram(
    "resolveai_llm_latency_seconds",
    "LLM call latency in seconds",
    ["provider", "model", "tier"],
    buckets=(0.2, 0.5, 1.0, 2.0, 5.0, 10.0, 20.0, 45.0, 60.0),
)

resolveai_llm_tokens_total = Counter(
    "resolveai_llm_tokens_total",
    "LLM tokens processed",
    ["provider", "model", "direction"],
)

resolveai_llm_cost_usd_total = Counter(
    "resolveai_llm_cost_usd_total",
    "Estimated LLM cost in USD",
    ["provider", "model", "agent_id"],
)

resolveai_llm_circuit_breaker_state = Gauge(
    "resolveai_llm_circuit_breaker_state",
    "Circuit breaker state (0=CLOSED, 1=HALF_OPEN, 2=OPEN)",
    ["provider"],
)

resolveai_tool_executions_total = Counter(
    "resolveai_tool_executions_total",
    "Agent tool executions",
    ["tool_name", "agent_id", "success"],
)