import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Activity, Eye, EyeOff, Lock, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { fetchHealth } from "@/api/auth";
import { DEMO_PERSONAS } from "@/components/layout/PersonaSwitcher";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/cn";
import { isDevelopmentEnv } from "@/lib/env";

function safeReturnPath(search: string): string {
  const params = new URLSearchParams(search);
  const next = params.get("next");
  if (next && next.startsWith("/") && !next.startsWith("//")) {
    return next;
  }
  return "/";
}

export default function LoginPage() {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ["health", "login"],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: 1,
  });

  if (isAuthenticated) {
    return <Navigate to={safeReturnPath(location.search)} replace />;
  }

  const showPersonas = isDevelopmentEnv(healthQuery.data?.app_env);
  const targetPath = safeReturnPath(location.search);

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await login(targetEmail.trim(), targetPassword);
      navigate(targetPath, { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed. Check credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMsg("Please enter both your email address and password.");
      return;
    }
    void performLogin(email, password);
  };

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-[var(--bg-canvas)] lg:grid-cols-12">
      {/* Left Brand Column */}
      <section className="relative flex flex-col justify-between border-b border-[var(--border-default)] bg-[var(--bg-surface)] p-8 lg:col-span-5 lg:border-b-0 lg:border-r lg:p-12">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--accent)] font-mono text-sm font-bold text-white shadow-[var(--shadow-sm)]">
              RA
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight text-[var(--fg-primary)]">ResolveAI</div>
              <div className="text-xs text-[var(--fg-muted)]">Autonomous Product & Engineering Ops</div>
            </div>
          </div>

          <h1 className="mt-10 text-3xl font-bold tracking-tight text-[var(--fg-primary)] sm:text-4xl">
            Every AI decision, grounded and auditable.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-[var(--fg-secondary)]">
            Triage messy reports into verified root causes, sandbox-tested patches, conflict-free PRDs, and closed-loop delivery tracking across six specialized agents.
          </p>

          <dl className="mt-8 space-y-3 text-xs text-[var(--fg-secondary)]">
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <dt className="font-semibold text-[var(--fg-primary)]">Deterministic Orchestration</dt>
                <dd>Live SSE agent & tool execution trace with Groq → Gemini → OpenAI failover.</dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <dt className="font-semibold text-[var(--fg-primary)]">Human-in-the-Loop Governance</dt>
                <dd>Role-scoped approvals for PR creation, PRD adoption, and knowledge overrides.</dd>
              </div>
            </div>
          </dl>
        </div>

        {/* Live System Health Pill */}
        <div className="mt-8 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-semibold text-[var(--fg-primary)]">
              <Activity className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              System Health
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                healthQuery.isLoading
                  ? "bg-[var(--tone-neutral-bg)] text-[var(--tone-neutral-fg)]"
                  : healthQuery.isError
                    ? "bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)]"
                    : healthQuery.data?.status === "ok"
                      ? "bg-[var(--tone-success-bg)] text-[var(--tone-success-fg)]"
                      : "bg-[var(--tone-warning-bg)] text-[var(--tone-warning-fg)]",
              )}
            >
              {healthQuery.isLoading
                ? "Checking..."
                : healthQuery.isError
                  ? "Offline"
                  : healthQuery.data?.status.toUpperCase()}
            </span>
          </div>

          {healthQuery.data && (
            <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-default)]">
                <div className="text-[var(--fg-muted)]">Database</div>
                <div className="font-mono font-semibold text-[var(--fg-primary)]">
                  {healthQuery.data.checks.database.status}
                </div>
              </div>
              <div className="rounded bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-default)]">
                <div className="text-[var(--fg-muted)]">Sandbox</div>
                <div className="font-mono font-semibold text-[var(--fg-primary)]">
                  {healthQuery.data.checks.sandbox.status}
                </div>
              </div>
              <div className="rounded bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-default)]">
                <div className="text-[var(--fg-muted)]">Providers</div>
                <div className="font-mono font-semibold text-[var(--fg-primary)]">
                  {
                    Object.values(healthQuery.data.checks.llm_providers).filter((p) => p.configured)
                      .length
                  }
                  /{Object.keys(healthQuery.data.checks.llm_providers).length} ready
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Right Sign-In Column */}
      <main id="main-content" className="flex items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md space-y-8">
          <div>
            <h2 className="text-2xl font-bold text-[var(--fg-primary)]">Sign in to ResolveAI</h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Authenticate with your ResolveAI account to access your workspace.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {errorMsg && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--tone-danger-fg)]"
              >
                {errorMsg}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-xs font-semibold text-[var(--fg-primary)]">
                Email address
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                required
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="engineer@resolveai.local"
                className="w-full min-h-11 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-[var(--fg-primary)]"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full min-h-11 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 pr-11 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              <Lock className="h-4 w-4" aria-hidden="true" />
              Sign in
            </Button>
          </form>

          {showPersonas && (
            <section aria-labelledby="demo-personas-heading" className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <h3
                  id="demo-personas-heading"
                  className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]"
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Quick Persona Switcher (Development)
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {DEMO_PERSONAS.map((persona) => (
                  <button
                    key={persona.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => void performLogin(persona.email, persona.password)}
                    className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 disabled:opacity-50 cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--fg-primary)]">
                        {persona.label}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--accent-fg)]">
                        {persona.role}
                      </span>
                    </div>
                    <span className="mt-1 text-[11px] text-[var(--fg-muted)]">{persona.summary}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
