import Markdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/cn";

export function SafeMarkdown({ content, className }: { content: string; className?: string }) {
  return (
    <div
      className={cn(
        "prose prose-sm prose-slate dark:prose-invert max-w-none break-words",
        "prose-pre:bg-[var(--bg-subtle)] prose-pre:text-[var(--fg-primary)] prose-pre:border prose-pre:border-[var(--border-default)]",
        "prose-code:before:content-none prose-code:after:content-none prose-code:rounded prose-code:bg-[var(--bg-subtle)] prose-code:px-1 prose-code:py-0.5",
        className,
      )}
    >
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
        {content}
      </Markdown>
    </div>
  );
}
