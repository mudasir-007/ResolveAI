import { useNavigate } from "react-router-dom";
import { Keyboard, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { useAuth } from "@/hooks/useAuth";
import { env } from "@/lib/env";
import { formatRoleLabel } from "@/lib/permissions";
import { useUiStore, type ThemePreference } from "@/stores/ui";

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const density = useUiStore((s) => s.density);
  const setDensity = useUiStore((s) => s.setDensity);

  const themeOptions: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Settings</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Customize theme, display density, keyboard shortcuts, and inspect environment endpoints.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Choose your color scheme and table/feed spacing density</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--fg-primary)]">Theme</div>
            <div className="flex flex-wrap gap-2">
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTheme(opt.value)}
                    className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] border px-3.5 py-2 text-xs font-medium cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-fg)]"
                        : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--fg-primary)]">Density</div>
            <div className="flex flex-wrap gap-2">
              {(["comfortable", "compact"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={density === d}
                  onClick={() => setDensity(d)}
                  className={`rounded-[var(--radius-md)] border px-3.5 py-2 text-xs font-medium capitalize cursor-pointer ${
                    density === d
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-fg)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]"
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Keyboard Shortcuts
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y divide-[var(--border-default)] text-xs">
            <div className="flex items-center justify-between py-2">
              <dt className="text-[var(--fg-secondary)]">Open Global Command Palette</dt>
              <dd>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono">
                  ⌘ / Ctrl + K
                </kbd>
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-[var(--fg-secondary)]">Send Case Message</dt>
              <dd>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono">
                  Enter
                </kbd>
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-[var(--fg-secondary)]">Insert Newline in Composer</dt>
              <dd>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono">
                  Shift + Enter
                </kbd>
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Session & API Configuration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[var(--fg-muted)]">Signed in user</div>
              <div className="mt-0.5 font-semibold text-[var(--fg-primary)]">
                {user?.email} ({formatRoleLabel(user?.role)})
              </div>
            </div>
            <div className="rounded bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[var(--fg-muted)]">API Base URL</div>
              <div className="mt-0.5 truncate font-mono text-[var(--fg-primary)]">{env.apiBase}</div>
            </div>
          </div>

          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              logout();
              navigate("/login");
            }}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign Out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
