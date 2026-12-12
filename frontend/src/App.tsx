import { Suspense, lazy, useEffect } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fetchMe } from "@/api/auth";
import { AppShell } from "@/components/layout/AppShell";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toaster } from "@/components/ui/Toast";
import { TooltipProvider } from "@/components/ui/Tooltip";
import { useAuthStore } from "@/stores/auth";
import { applyThemeToDom, useUiStore } from "@/stores/ui";

const LoginPage = lazy(() => import("@/pages/LoginPage"));
const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const CasesListPage = lazy(() => import("@/pages/CasesListPage"));
const NewCasePage = lazy(() => import("@/pages/NewCasePage"));
const CaseWorkspacePage = lazy(() => import("@/pages/CaseWorkspacePage"));
const ApprovalsPage = lazy(() => import("@/pages/ApprovalsPage"));
const TicketsPage = lazy(() => import("@/pages/TicketsPage"));
const KnowledgePage = lazy(() => import("@/pages/KnowledgePage"));
const ObservabilityPage = lazy(() => import("@/pages/ObservabilityPage"));
const EvalsPage = lazy(() => import("@/pages/EvalsPage"));
const SandboxPage = lazy(() => import("@/pages/SandboxPage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteLoader() {
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function RequireAuth() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const clearSession = useAuthStore((s) => s.clearSession);
  const location = useLocation();

  useEffect(() => {
    if (!token || user) return;
    const controller = new AbortController();
    fetchMe(undefined, controller.signal)
      .then((profile) => setUser(profile))
      .catch(() => clearSession());
    return () => controller.abort();
  }, [clearSession, setUser, token, user]);

  if (!token) {
    const nextPath = location.pathname + location.search;
    const target =
      nextPath && nextPath !== "/" ? `/login?next=${encodeURIComponent(nextPath)}` : "/login";
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}

function withLazy(node: React.ReactNode) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteLoader />}>{node}</Suspense>
    </ErrorBoundary>
  );
}

const router = createBrowserRouter([
  {
    path: "/login",
    element: withLazy(<LoginPage />),
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: "/", element: withLazy(<DashboardPage />) },
          { path: "/cases", element: withLazy(<CasesListPage />) },
          { path: "/cases/new", element: withLazy(<NewCasePage />) },
          { path: "/cases/:caseId", element: withLazy(<CaseWorkspacePage />) },
          { path: "/approvals", element: withLazy(<ApprovalsPage />) },
          { path: "/tickets", element: withLazy(<TicketsPage />) },
          { path: "/knowledge", element: withLazy(<KnowledgePage />) },
          { path: "/observability", element: withLazy(<ObservabilityPage />) },
          { path: "/evals", element: withLazy(<EvalsPage />) },
          { path: "/sandbox", element: withLazy(<SandboxPage />) },
          { path: "/admin", element: withLazy(<AdminPage />) },
          { path: "/settings", element: withLazy(<SettingsPage />) },
          { path: "*", element: withLazy(<NotFoundPage />) },
        ],
      },
    ],
  },
]);

export function App() {
  const theme = useUiStore((s) => s.theme);

  useEffect(() => {
    applyThemeToDom(theme);
    if (theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      useUiStore.getState().setTheme("system");
    };
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [theme]);

  return (
    <ErrorBoundary fallbackTitle="ResolveAI Console encountered a fatal error">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
