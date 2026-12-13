import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, ShieldBan, UserPlus, Users } from "lucide-react";
import { createStaffUser, fetchHealth, fetchUsers } from "@/api/auth";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { usePermissions } from "@/hooks/usePermissions";
import { formatRoleLabel } from "@/lib/permissions";

export default function AdminPage() {
  const perms = usePermissions();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"ENGINEER" | "PRODUCT_MANAGER">("ENGINEER");
  const [formError, setFormError] = useState<string | null>(null);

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

  const createMutation = useMutation({
    mutationFn: () =>
      createStaffUser({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
      }),
    onSuccess: (created) => {
      toast({
        title: `${formatRoleLabel(created.role)} account created`,
        description: created.email,
        tone: "success",
      });
      setFullName("");
      setEmail("");
      setPassword("");
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : "Could not create user account.");
    },
  });

  if (!perms.canAccessAdmin) {
    return (
      <div className="mx-auto max-w-3xl">
        <EmptyState
          icon={ShieldBan}
          title="Administrator access required"
          description="Only the single ResolveAI Admin account can access this panel or create Engineer and Product Manager accounts."
        />
      </div>
    );
  }

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (fullName.trim().length < 2 || !email.trim() || password.length < 6) {
      setFormError("Provide a full name, valid email, and password (minimum 6 characters).");
      return;
    }
    createMutation.mutate();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Administration</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Provision Product Manager and Engineer accounts, inspect RBAC roles, and monitor provider readiness.
        </p>
      </div>

      {/* Create PM / Engineer Account */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Provision Product Manager or Engineer
          </CardTitle>
          <CardDescription>
            Only the single Admin can create staff accounts. Multiple Product Managers and Engineers are supported; creating additional Admin accounts is disabled.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateUser} className="space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-bg)] px-3 py-2 text-xs text-[var(--tone-danger-fg)]"
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="staff-name" className="block text-xs font-semibold">
                  Full name
                </label>
                <input
                  id="staff-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Sam Engineer"
                  className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="staff-email" className="block text-xs font-semibold">
                  Email address
                </label>
                <input
                  id="staff-email"
                  type="email"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="sam@resolveai.local"
                  className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="staff-password" className="block text-xs font-semibold">
                  Password
                </label>
                <input
                  id="staff-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="staff-role" className="block text-xs font-semibold">
                  Role
                </label>
                <select
                  id="staff-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "ENGINEER" | "PRODUCT_MANAGER")}
                  className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
                >
                  <option value="ENGINEER">Engineer (ENGINEER)</option>
                  <option value="PRODUCT_MANAGER">Product Manager (PRODUCT_MANAGER)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" loading={createMutation.isPending}>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Create Account
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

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
