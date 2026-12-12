import { useQuery } from "@tanstack/react-query";
import { Shield, ShieldBan, Users } from "lucide-react";
import { fetchHealth, fetchUsers } from "@/api/auth";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { usePermissions } from "@/hooks/usePermissions";
import { formatRoleLabel } from "@/lib/permissions";

export default function AdminPage() {
  const perms = usePermissions();

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: ({ signal }) => fetchUsers(50, 0, signal),
    enabled: perms.canAccessAdmin,
  });

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
    enabled: perms.canAccessAdmin,
  });

  if (!perms.canAccessAdmin) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon={ShieldBan}
          title="Administrator access required"
          description="User directory and system administration controls are restricted to Admin accounts."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Administration</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Manage platform users, inspect RBAC roles, and monitor provider readiness.
        </p>
      </div>

      {usersQuery.isError && <ErrorAlert error={usersQuery.error} />}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Platform Users
          </CardTitle>
          <CardDescription>Accounts and RBAC assignments configured in ResolveAI</CardDescription>
        </CardHeader>
        <CardContent>
          {usersQuery.isLoading ? (
            <Skeleton className="h-36 w-full" />
          ) : (
            <div className="table-scroll-container rounded-[var(--radius-md)] border border-[var(--border-default)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      Name
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Email
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Role
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      User ID
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {(usersQuery.data?.items ?? []).map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-2.5 font-semibold text-[var(--fg-primary)]">
                        {u.full_name}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[var(--fg-secondary)]">{u.email}</td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium">
                          {formatRoleLabel(u.role)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[var(--fg-muted)]">{u.id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Detailed System Health
          </CardTitle>
        </CardHeader>
        <CardContent>
          {healthQuery.data ? (
            <pre className="overflow-auto rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 font-mono text-xs">
              {JSON.stringify(healthQuery.data, null, 2)}
            </pre>
          ) : (
            <Skeleton className="h-28 w-full" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
