import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/Button";

export default function NotFoundPage() {
  return (
    <main
      id="main-content"
      className="flex min-h-[70dvh] flex-col items-center justify-center p-6 text-center"
    >
      <Compass className="mb-4 h-12 w-12 text-[var(--accent)]" aria-hidden="true" />
      <h1 className="text-3xl font-bold text-[var(--fg-primary)]">Page not found</h1>
      <p className="mt-2 max-w-md text-sm text-[var(--fg-muted)]">
        The ResolveAI Console route you requested does not exist or may have moved.
      </p>
      <div className="mt-6 flex gap-3">
        <Link to="/">
          <Button>Back to Dashboard</Button>
        </Link>
        <Link to="/cases">
          <Button variant="outline">Browse Cases</Button>
        </Link>
      </div>
    </main>
  );
}
