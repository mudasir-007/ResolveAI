import { useMemo } from "react";
import { getPermissions } from "@/lib/permissions";
import { useAuthStore } from "@/stores/auth";

export function usePermissions() {
  const role = useAuthStore((s) => s.user?.role);
  return useMemo(() => getPermissions(role), [role]);
}
