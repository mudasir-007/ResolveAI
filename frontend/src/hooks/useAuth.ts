import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchMe, loginRequest, registerReporterRequest } from "@/api/auth";
import { useAuthStore } from "@/stores/auth";

export function useAuth() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);
  const setUser = useAuthStore((s) => s.setUser);
  const clearSession = useAuthStore((s) => s.clearSession);
  const queryClient = useQueryClient();

  const login = useCallback(
    async (email: string, password: string) => {
      const { access_token } = await loginRequest(email, password);
      const profile = await fetchMe(access_token);
      setSession(access_token, profile);
      queryClient.clear();
      return profile;
    },
    [queryClient, setSession],
  );

  const registerReporter = useCallback(
    async (fullName: string, email: string, password: string) => {
      const { access_token } = await registerReporterRequest({
        full_name: fullName,
        email,
        password,
      });
      const profile = await fetchMe(access_token);
      setSession(access_token, profile);
      queryClient.clear();
      return profile;
    },
    [queryClient, setSession],
  );

  const refreshProfile = useCallback(async () => {
    const profile = await fetchMe();
    setUser(profile);
    return profile;
  }, [setUser]);

  const logout = useCallback(() => {
    clearSession();
    queryClient.clear();
  }, [clearSession, queryClient]);

  return {
    token,
    user,
    isAuthenticated: Boolean(token),
    login,
    registerReporter,
    refreshProfile,
    logout,
  };
}
