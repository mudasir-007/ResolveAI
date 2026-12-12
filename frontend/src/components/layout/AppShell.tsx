import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Activity,
  BookOpen,
  CheckSquare,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Server,
  Settings,
  Shield,
  Sun,
  Ticket,
  WifiOff,
  X,
} from "lucide-react";
import { approvalKeys, fetchApprovals } from "@/api/approvals";
import { fetchHealth } from "@/api/auth";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { NotificationsPopover } from "@/components/layout/NotificationsPopover";
import { PersonaSwitcher } from "@/components/layout/PersonaSwitcher";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/cn";
import { isDevelopmentEnv } from "@/lib/env";
import { formatRoleLabel } from "@/lib/permissions";
import { useUiStore } from "@/stores/ui";

interface NavItem {
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
  badge?: number;
}

export function AppShell() {
  const { user, logout } = useAuth();
  const perms = usePermissions();
  const location = useLocation();
  const navigate = useNavigate();

  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const resolvedTheme = useUiStore((s) => s.resolvedTheme);
  const setTheme = useUiStore((s) => s.setTheme);
  const density = useUiStore((s) => s.density);

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname, setMobileNavOpen]);

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: 45_000,
    retry: 1,
  });

  const approvalsQuery = useQuery({
    queryKey: approvalKeys.all,
    queryFn: ({ signal }) => fetchApprovals(signal),
    staleTime: 20_000,
  });

  const pendingApprovalsCount = useMemo(
    () =>
      (approvalsQuery.data?.items ?? []).filter(
        (a) => a.status.toUpperCase() === "PENDING",
      ).length,
    [approvalsQuery.data?.items],
  );

  const navItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      { label: "Dashboard", to: "/", icon: LayoutDashboard },
      { label: "Cases", to: "/cases", icon: FolderKanban },
      {
        label: "Approvals",
        to: "/approvals",
        icon: CheckSquare,
        badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
      },
      { label: "Tickets", to: "/tickets", icon: Ticket },
      { label: "Knowledge", to: "/knowledge", icon: BookOpen },
      { label: "Sandbox", to: "/sandbox", icon: Server },
    ];
    if (perms.canViewAuditAndMetrics) {
      items.push({ label: "Observability", to: "/observability", icon: Activity });
    }
    if (perms.canRunEvals) {
      items.push({ label: "Evals", to: "/evals", icon: FlaskConical });
    }
    if (perms.canAccessAdmin) {
      items.push({ label: "Admin", to: "/admin", icon: Shield });
    }
    items.push({ label: "Settings", to: "/settings", icon: Settings });
    return items;
  }, [pendingApprovalsCount, perms]);

  const breadcrumbs = useMemo(() => {
    const segments = location.pathname.split("/").filter(Boolean);
    if (segments.length === 0) return [{ label: "Dashboard", to: "/" }];
    const crumbs: Array<{ label: string; to: string }> = [{ label: "Console", to: "/" }];
    let acc = "";
    segments.forEach((seg, idx) => {
      acc += `/${seg}`;
      const label =
        idx === 1 && segments[0] === "cases" && seg !== "new"
          ? `Case ${seg.slice(0, 8)}`
          : seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, " ");
      crumbs.push({ label, to: acc });
    });
    return crumbs;
  }, [location.pathname]);

  const showDevPersonas = isDevelopmentEnv(healthQuery.data?.app_env);
  const healthOk = healthQuery.data?.status === "ok";

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-[var(--border-default)] px-3.5">
        <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent)] font-mono text-xs font-bold text-white">
            RA
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="truncate font-semibold text-sm text-[var(--fg-primary)]">ResolveAI</div>
              <div className="truncate text-[10px] font-medium uppercase tracking-wider text-[var(--fg-muted)]">
                Ops Console
              </div>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={toggleSidebar}
          className="hidden h-8 w-8 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] lg:inline-flex cursor-pointer"
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] lg:hidden cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-3">
        <Button
          variant="primary"
          size="sm"
          className={cn("w-full justify-center", sidebarCollapsed && "px-0")}
          onClick={() => navigate("/cases/new")}
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!sidebarCollapsed && <span>New Case</span>}
        </Button>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex items-center justify-between gap-2.5 rounded-[var(--radius-md)] px-2.5 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-[var(--accent-soft)] text-[var(--accent-fg)]"
                    : "text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]",
                  sidebarCollapsed && "justify-center px-0",
                )
              }
              title={sidebarCollapsed ? item.label : undefined}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!sidebarCollapsed && item.badge !== undefined && (
                <span className="rounded-full bg-[var(--tone-warning-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--tone-warning-fg)]">
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {!sidebarCollapsed && user && (
        <div className="border-t border-[var(--border-default)] p-3 text-xs">
          <div className="truncate font-semibold text-[var(--fg-primary)]">{user.full_name}</div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[var(--fg-muted)]">
            <span className="truncate">{formatRoleLabel(user.role)}</span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "flex min-h-dvh bg-[var(--bg-canvas)] text-[var(--fg-primary)]",
        density === "compact" && "text-[13px]",
      )}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-[var(--border-default)] bg-[var(--bg-surface)] transition-[width] duration-200 lg:block",
          sidebarCollapsed ? "w-16" : "w-60",
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-[var(--border-default)] bg-[var(--bg-surface)]">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {isOffline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 bg-amber-600 px-4 py-1.5 text-xs font-medium text-white"
          >
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            You are offline. Requests will resume when connectivity is restored.
          </div>
        )}

        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-xs sm:flex">
              {breadcrumbs.map((crumb, idx) => (
                <span key={crumb.to} className="flex items-center gap-1.5 truncate">
                  {idx > 0 && <span className="text-[var(--fg-muted)]">/</span>}
                  {idx === breadcrumbs.length - 1 ? (
                    <span className="truncate font-semibold text-[var(--fg-primary)]">{crumb.label}</span>
                  ) : (
                    <Link
                      to={crumb.to}
                      className="truncate text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                    >
                      {crumb.label}
                    </Link>
                  )}
                </span>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--fg-muted)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)] cursor-pointer"
              aria-label="Open command palette"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Search cases or jump...</span>
              <kbd className="hidden rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[10px] sm:inline">
                ⌘K
              </kbd>
            </button>

            <Link
              to="/observability"
              title="System health status"
              className={cn(
                "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium xl:inline-flex",
                healthQuery.isError
                  ? "border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)]"
                  : healthOk
                    ? "border-[var(--tone-success-border)] bg-[var(--tone-success-bg)] text-[var(--tone-success-fg)]"
                    : "border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)] text-[var(--tone-warning-fg)]",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  healthQuery.isError ? "bg-red-500" : healthOk ? "bg-emerald-500" : "bg-amber-500",
                )}
                aria-hidden="true"
              />
              {healthQuery.isError ? "API Offline" : healthOk ? "Healthy" : "Degraded"}
            </Link>

            {showDevPersonas && <PersonaSwitcher compact />}

            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
              aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              aria-pressed={resolvedTheme === "dark"}
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <NotificationsPopover pendingApprovalsCount={pendingApprovalsCount} />

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                  aria-label="Account menu"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[10px] font-bold text-[var(--accent-fg)]">
                    {(user?.full_name?.[0] || "U").toUpperCase()}
                  </span>
                  <span className="hidden max-w-28 truncate md:inline">{user?.full_name || "User"}</span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 w-56 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-lg)]"
                >
                  <div className="border-b border-[var(--border-default)] px-2.5 py-2 text-xs">
                    <div className="font-semibold text-[var(--fg-primary)]">{user?.full_name}</div>
                    <div className="truncate text-[var(--fg-muted)]">{user?.email}</div>
                    <div className="mt-1 inline-block rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fg-secondary)]">
                      {formatRoleLabel(user?.role)}
                    </div>
                  </div>
                  <DropdownMenu.Item
                    onSelect={() => navigate("/settings")}
                    className="mt-1 flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-xs text-[var(--fg-primary)] outline-none hover:bg-[var(--bg-subtle)]"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    Preferences & Shortcuts
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => {
                      logout();
                      navigate("/login");
                    }}
                    className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-xs text-red-600 dark:text-red-400 outline-none hover:bg-[var(--bg-subtle)]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign out
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 focus:outline-none">
          <Outlet />
        </main>
      </div>

      <CommandPalette />
    </div>
  );
}
