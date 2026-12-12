import * as RadixTabs from "@radix-ui/react-tabs";
import { cn } from "@/lib/cn";

export const Tabs = RadixTabs.Root;

export function TabsList({ className, ...props }: RadixTabs.TabsListProps) {
  return (
    <RadixTabs.List
      className={cn(
        "flex items-center gap-1 overflow-x-auto border-b border-[var(--border-default)] px-1",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: RadixTabs.TabsTriggerProps) {
  return (
    <RadixTabs.Trigger
      className={cn(
        "shrink-0 cursor-pointer border-b-2 border-transparent px-3 py-2.5 text-xs font-medium text-[var(--fg-muted)] transition-colors",
        "hover:text-[var(--fg-primary)]",
        "data-[state=active]:border-[var(--accent)] data-[state=active]:text-[var(--fg-primary)]",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: RadixTabs.TabsContentProps) {
  return <RadixTabs.Content className={cn("pt-4 focus:outline-none", className)} {...props} />;
}
