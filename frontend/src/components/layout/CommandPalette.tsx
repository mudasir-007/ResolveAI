import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BookOpen,
  CheckSquare,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  Plus,
  Search,
  Server,
  Settings,
  Shield,
  Ticket,
} from "lucide-react";
import { caseKeys, fetchCases } from "@/api/cases";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { useHotkeys } from "@/hooks/useHotkeys";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/cn";
import { useUiStore } from "@/stores/ui";

interface PaletteItem {
  id: string;
  label: string;
  meta: string;
  to: string;
  icon: typeof LayoutDashboard;
}

export function CommandPalette() {
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const perms = usePermissions();

  useHotkeys({ key: "k", metaOrCtrl: true }, (e) => {
    e.preventDefault();
    setOpen(!open);
  });

  const casesQuery = useQuery({
    queryKey: caseKeys.list(50, 0),
    queryFn: ({ signal }) => fetchCases(50, 0, signal),
    enabled: open,
    staleTime: 30_000,
  });

  const staticItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      { id: "nav-dash", label: "Dashboard", meta: "Overview & queues", to: "/", icon: LayoutDashboard },
      { id: "nav-new", label: "New Issue / Feature Request", meta: "Action · Create case", to: "/cases/new", icon: Plus },
      { id: "nav-cases", label: "Cases", meta: "Browse & filter cases", to: "/cases", icon: FolderKanban },
      { id: "nav-approvals", label: "Approvals", meta: "Human-in-the-loop gates", to: "/approvals", icon: CheckSquare },
      { id: "nav-tickets", label: "Tickets & Follow-ups", meta: "Delivery ownership", to: "/tickets", icon: Ticket },
      { id: "nav-knowledge", label: "Knowledge Base", meta: "Hybrid vector + FTS RAG", to: "/knowledge", icon: BookOpen },
      { id: "nav-sandbox", label: "CredCollect Sandbox", meta: "Target app status", to: "/sandbox", icon: Server },
      { id: "nav-settings", label: "Settings", meta: "Theme, density & shortcuts", to: "/settings", icon: Settings },
    ];
    if (perms.canViewAuditAndMetrics) {
      items.push({
        id: "nav-obs",
        label: "Observability & Audit",
        meta: "Tokens, circuit breakers & traces",
        to: "/observability",
        icon: Activity,
      });
    }
    if (perms.canRunEvals) {
      items.push({
        id: "nav-evals",
        label: "Evals Harness",
        meta: "Regression & security suites",
        to: "/evals",
        icon: FlaskConical,
      });
    }
    if (perms.canAccessAdmin) {
      items.push({
        id: "nav-admin",
        label: "Admin & Users",
        meta: "Role access & providers",
        to: "/admin",
        icon: Shield,
      });
    }
    return items;
  }, [perms]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const caseItems: PaletteItem[] = (casesQuery.data?.items ?? []).map((c) => ({
      id: `case-${c.case_id}`,
      label: `${c.case_key}: ${c.title}`,
      meta: `${c.status} · ${c.current_category}`,
      to: `/cases/${c.case_id}`,
      icon: FolderKanban,
    }));
    const combined = [...caseItems, ...staticItems];
    if (!q) return combined.slice(0, 14);
    return combined
      .filter((item) => item.label.toLowerCase().includes(q) || item.meta.toLowerCase().includes(q))
      .slice(0, 14);
  }, [casesQuery.data?.items, query, staticItems]);

  const handleSelect = (to: string) => {
    setOpen(false);
    setQuery("");
    navigate(to);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <DialogContent className="p-0 overflow-hidden w-[min(94vw,38rem)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-default)] px-4 py-3 pr-12">
          <Search className="h-4 w-4 text-[var(--fg-muted)]" aria-hidden="true" />
          <label htmlFor="command-palette-input" className="sr-only">
            Search cases, pages, and actions
          </label>
          <input
            id="command-palette-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a case, page, or action..."
            autoComplete="off"
            spellCheck={false}
            className="w-full bg-transparent text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:outline-none"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Command palette results">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--fg-muted)]">
              No matching cases or destinations found.
            </div>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => handleSelect(item.to)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2 text-left text-sm cursor-pointer",
                    "hover:bg-[var(--bg-subtle)] focus:bg-[var(--bg-subtle)]",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span className="truncate font-medium text-[var(--fg-primary)]">{item.label}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--fg-muted)]">{item.meta}</span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
