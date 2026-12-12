import { useState } from "react";
import { ChevronDown, UserCheck } from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { toast } from "@/components/ui/Toast";
import { useAuth } from "@/hooks/useAuth";
import { formatRoleLabel } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import type { UserRole } from "@/types/api";

export interface DemoPersona {
  email: string;
  password: string;
  role: UserRole;
  label: string;
  summary: string;
}

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    email: "reporter@resolveai.local",
    password: "reporter123",
    role: "REPORTER",
    label: "Reporter",
    summary: "Submit cases, answer follow-ups, validate fixes",
  },
  {
    email: "pm@resolveai.local",
    password: "pm123456",
    role: "PRODUCT_MANAGER",
    label: "Product Manager",
    summary: "Mediate PRD conflicts, approve PRDs, manage knowledge",
  },
  {
    email: "engineer@resolveai.local",
    password: "engineer123",
    role: "ENGINEER",
    label: "Engineer",
    summary: "Inspect sandbox patches, approve PRs, run evals",
  },
  {
    email: "admin@resolveai.local",
    password: "admin123456",
    role: "ADMIN",
    label: "Admin",
    summary: "Full platform access, user management, health",
  },
];

export function PersonaSwitcher({ compact = false }: { compact?: boolean }) {
  const { user, login } = useAuth();
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);

  const handleSwitch = async (persona: DemoPersona) => {
    setSwitchingEmail(persona.email);
    try {
      await login(persona.email, persona.password);
      toast({
        title: `Switched to ${persona.label}`,
        description: persona.email,
        tone: "success",
      });
    } catch (err) {
      toast({
        title: "Persona switch failed",
        description: err instanceof Error ? err.message : "Could not authenticate demo user",
        tone: "danger",
      });
    } finally {
      setSwitchingEmail(null);
    }
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-muted)] cursor-pointer",
            compact && "px-2 py-1",
          )}
          aria-label="Switch demo persona"
        >
          <UserCheck className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span className="hidden sm:inline">
            {user ? formatRoleLabel(user.role) : "Demo Switch"}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 w-64 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-lg)]"
        >
          <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
            Dev Persona Switcher
          </div>
          {DEMO_PERSONAS.map((persona) => {
            const active = user?.email === persona.email;
            const busy = switchingEmail === persona.email;
            return (
              <DropdownMenu.Item
                key={persona.email}
                disabled={busy}
                onSelect={() => {
                  void handleSwitch(persona);
                }}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 rounded-[var(--radius-md)] px-2.5 py-2 text-left outline-none",
                  "hover:bg-[var(--bg-subtle)] focus:bg-[var(--bg-subtle)]",
                  active && "bg-[var(--accent-soft)]",
                )}
              >
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--fg-primary)]">
                  <span>{persona.label}</span>
                  {active && (
                    <span className="text-[10px] font-medium text-[var(--accent-fg)]">Active</span>
                  )}
                </div>
                <span className="text-[11px] text-[var(--fg-muted)]">{persona.email}</span>
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
