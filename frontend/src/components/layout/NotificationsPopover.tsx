import { Link } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useUiStore } from "@/stores/ui";

export function NotificationsPopover({ pendingApprovalsCount }: { pendingApprovalsCount: number }) {
  const notifications = useUiStore((s) => s.notifications);
  const markAllRead = useUiStore((s) => s.markAllNotificationsRead);
  const clearAll = useUiStore((s) => s.clearNotifications);

  const unreadCount = notifications.filter((n) => !n.read).length + (pendingApprovalsCount > 0 ? 1 : 0);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] border border-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
          aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} active)` : ""}`}
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-50 w-80 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-lg)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--fg-primary)]">Notifications</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={markAllRead}
                className="rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                title="Mark all read"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                title="Clear notifications"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto">
            {pendingApprovalsCount > 0 && (
              <Link
                to="/approvals"
                className="block rounded-[var(--radius-md)] border border-[var(--tone-warning-border)] bg-[var(--tone-warning-bg)] p-2.5 text-xs text-[var(--tone-warning-fg)] hover:opacity-90"
              >
                <div className="font-semibold">
                  {pendingApprovalsCount} pending approval{pendingApprovalsCount === 1 ? "" : "s"}
                </div>
                <div className="mt-0.5 opacity-90">Review awaiting sign-offs in Approvals queue.</div>
              </Link>
            )}

            {notifications.length === 0 && pendingApprovalsCount === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--fg-muted)]">
                No recent streamed alerts.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={cn(
                    "rounded-[var(--radius-md)] border border-[var(--border-default)] p-2.5 text-xs",
                    !n.read && "bg-[var(--accent-soft)]/50",
                  )}
                >
                  <div className="font-semibold text-[var(--fg-primary)]">{n.title}</div>
                  <div className="mt-0.5 text-[var(--fg-secondary)]">{n.description}</div>
                  {n.caseId && (
                    <Link
                      to={`/cases/${n.caseId}`}
                      className="mt-1 inline-block font-medium text-[var(--accent-fg)] hover:underline"
                    >
                      Open case →
                    </Link>
                  )}
                </div>
              ))
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
