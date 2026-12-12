import * as React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackTitle?: string },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="mx-auto my-12 max-w-lg rounded-[var(--radius-xl)] border border-[var(--tone-danger-border)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)]"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 text-red-600 dark:text-red-400" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[var(--fg-primary)]">
                {this.props.fallbackTitle ?? "This view encountered an unexpected error"}
              </h2>
              <p className="mt-1 text-xs text-[var(--fg-muted)]">
                {this.state.error?.message || "An unrecoverable render error occurred."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" onClick={this.handleReset}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Try again
                </Button>
                <Button size="sm" variant="outline" onClick={() => window.location.assign("/")}>
                  Go to Dashboard
                </Button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
