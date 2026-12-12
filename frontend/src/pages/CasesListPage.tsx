import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpDown, FolderKanban, Kanban, List, Plus, Search } from "lucide-react";
import { caseKeys, fetchCases } from "@/api/cases";
import { EmptyState, ErrorAlert } from "@/components/shared/ErrorAlert";
import { CaseStatusBadge, CategoryBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useDebounce } from "@/hooks/useDebounce";
import { formatRelativeTime } from "@/lib/format";
import { ALL_CASE_CATEGORIES, ALL_CASE_STATUSES, getCaseStatusMeta, getCategoryMeta } from "@/lib/status";

const PAGE_SIZE = 20;

export default function CasesListPage() {
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const [viewMode, setViewMode] = useState<"table" | "kanban">("table");
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [sortAsc, setSortAsc] = useState(false);

  const debouncedSearch = useDebounce(searchInput, 200);

  const casesQuery = useQuery({
    queryKey: caseKeys.list(PAGE_SIZE, offset),
    queryFn: ({ signal }) => fetchCases(PAGE_SIZE, offset, signal),
  });

  const filteredItems = useMemo(() => {
    const raw = casesQuery.data?.items ?? [];
    const q = debouncedSearch.trim().toLowerCase();
    const list = raw.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (categoryFilter !== "ALL" && item.current_category !== categoryFilter) return false;
      if (q && !`${item.case_key} ${item.title}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const av = a.updated_at || a.case_key;
      const bv = b.updated_at || b.case_key;
      return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [casesQuery.data?.items, categoryFilter, debouncedSearch, sortAsc, statusFilter]);

  const total = casesQuery.data?.total ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--fg-primary)]">Cases</h1>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">
            Browse, filter, and inspect issues, feature proposals, and policy inquiries.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-pressed={viewMode === "table"}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                viewMode === "table"
                  ? "bg-[var(--bg-subtle)] text-[var(--fg-primary)]"
                  : "text-[var(--fg-muted)]"
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("kanban")}
              aria-pressed={viewMode === "kanban"}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                viewMode === "kanban"
                  ? "bg-[var(--bg-subtle)] text-[var(--fg-primary)]"
                  : "text-[var(--fg-muted)]"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
              Board
            </button>
          </div>

          <Link to="/cases/new">
            <Button>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Issue / Request
            </Button>
          </Link>
        </div>
      </div>

      {/* Filters */}
      <search>
        <Card className="p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <label htmlFor="cases-search" className="sr-only">
                Search cases by key or title
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-muted)]"
                aria-hidden="true"
              />
              <input
                id="cases-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Filter visible page by key or title..."
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-9 pr-3 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="cases-status-filter" className="sr-only">
                Filter by status
              </label>
              <select
                id="cases-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)]"
              >
                <option value="ALL">All statuses</option>
                {ALL_CASE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {getCaseStatusMeta(s).label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="cases-category-filter" className="sr-only">
                Filter by classification
              </label>
              <select
                id="cases-category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full min-h-10 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)]"
              >
                <option value="ALL">All classifications</option>
                {ALL_CASE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getCategoryMeta(c).label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end md:col-span-1">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setSortAsc((p) => !p)}
                aria-label="Toggle sort order"
                title={sortAsc ? "Oldest first" : "Newest first"}
              >
                <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      </search>

      {casesQuery.isError && <ErrorAlert error={casesQuery.error} onRetry={() => void casesQuery.refetch()} />}

      {casesQuery.isLoading ? (
        <Card className="space-y-3 p-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No matching cases"
          description="Try clearing your filters or create a new issue or feature request."
          action={
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setStatusFilter("ALL");
                  setCategoryFilter("ALL");
                }}
              >
                Reset filters
              </Button>
              <Link to="/cases/new">
                <Button size="sm">New Case</Button>
              </Link>
            </div>
          }
        />
      ) : viewMode === "table" ? (
        <Card className="overflow-hidden">
          <div className="table-scroll-container">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">ResolveAI cases list</caption>
              <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Key
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Title
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Classification
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Updated
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {filteredItems.map((item) => (
                  <tr
                    key={item.case_id}
                    tabIndex={0}
                    onClick={() => navigate(`/cases/${item.case_id}`)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        navigate(`/cases/${item.case_id}`);
                      }
                    }}
                    className="cursor-pointer transition-colors hover:bg-[var(--bg-subtle)]/70"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[var(--accent-fg)]">
                      {item.case_key}
                    </td>
                    <td className="max-w-md px-4 py-3 font-medium text-[var(--fg-primary)]">
                      <div className="truncate">{item.title}</div>
                    </td>
                    <td className="px-4 py-3">
                      <CategoryBadge category={item.current_category} />
                    </td>
                    <td className="px-4 py-3">
                      <CaseStatusBadge status={item.status} />
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-[var(--fg-muted)] whitespace-nowrap">
                      {formatRelativeTime(item.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 overflow-x-auto pb-2 md:grid-cols-3 xl:grid-cols-4">
          {["NEW", "WAITING_USER_INPUT", "DRAFTING_PRD", "CONFLICT_RESOLUTION", "WAITING_APPROVAL", "ESCALATED", "VALIDATING_RESOLUTION", "RESOLVED_CLOSED"].map(
            (colStatus) => {
              const colCases = filteredItems.filter((c) => c.status === colStatus);
              const meta = getCaseStatusMeta(colStatus);
              return (
                <Card key={colStatus} className="flex flex-col p-3">
                  <div className="mb-3 flex items-center justify-between">
                    <CaseStatusBadge status={colStatus} />
                    <span className="font-mono text-xs text-[var(--fg-muted)]">{colCases.length}</span>
                  </div>
                  <div className="space-y-2">
                    {colCases.length === 0 ? (
                      <div className="rounded border border-dashed border-[var(--border-default)] p-3 text-center text-xs text-[var(--fg-muted)]">
                        No {meta.label.toLowerCase()} cases
                      </div>
                    ) : (
                      colCases.map((c) => (
                        <Link
                          key={c.case_id}
                          to={`/cases/${c.case_id}`}
                          className="block rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 hover:border-[var(--accent)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-[var(--accent-fg)]">
                              {c.case_key}
                            </span>
                            <CategoryBadge category={c.current_category} />
                          </div>
                          <div className="mt-1.5 line-clamp-2 text-xs font-medium text-[var(--fg-primary)]">
                            {c.title}
                          </div>
                        </Link>
                      ))
                    )}
                  </div>
                </Card>
              );
            },
          )}
        </div>
      )}

      {/* Server-side Pagination */}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total} cases
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
