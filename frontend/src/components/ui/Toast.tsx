import * as RadixToast from "@radix-ui/react-toast";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { create } from "zustand";
import { cn } from "@/lib/cn";

export type ToastTone = "info" | "success" | "warning" | "danger";

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastState {
  toasts: ToastMessage[];
  push: (toast: Omit<ToastMessage, "id">) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) =>
    set((s) => ({
      toasts: [...s.toasts, { ...toast, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }].slice(-5),
    })),
  dismiss: (id) =>
    set((s) => ({
      toasts: s.toasts.filter((t) => t.id !== id),
    })),
}));

export function toast(input: Omit<ToastMessage, "id">) {
  useToastStore.getState().push(input);
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <RadixToast.Provider swipeDirection="right" duration={5000}>
      {toasts.map((item) => {
        const tone = item.tone ?? "info";
        const Icon =
          tone === "success" ? CheckCircle2 : tone === "warning" || tone === "danger" ? AlertTriangle : Info;
        return (
          <RadixToast.Root
            key={item.id}
            open
            onOpenChange={(open) => {
              if (!open) dismiss(item.id);
            }}
            className={cn(
              "flex items-start gap-3 rounded-[var(--radius-lg)] border p-3.5 shadow-[var(--shadow-lg)]",
              "bg-[var(--bg-elevated)] text-[var(--fg-primary)] border-[var(--border-strong)]",
            )}
          >
            <Icon
              className={cn(
                "mt-0.5 h-4 w-4 shrink-0",
                tone === "success" && "text-emerald-600 dark:text-emerald-400",
                tone === "warning" && "text-amber-600 dark:text-amber-400",
                tone === "danger" && "text-red-600 dark:text-red-400",
                tone === "info" && "text-blue-600 dark:text-blue-400",
              )}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <RadixToast.Title className="text-sm font-semibold">{item.title}</RadixToast.Title>
              {item.description && (
                <RadixToast.Description className="mt-0.5 text-xs text-[var(--fg-secondary)]">
                  {item.description}
                </RadixToast.Description>
              )}
            </div>
            <RadixToast.Close
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </RadixToast.Close>
          </RadixToast.Root>
        );
      })}
      <RadixToast.Viewport className="fixed bottom-4 right-4 z-[60] flex w-[min(92vw,24rem)] flex-col gap-2 outline-none" />
    </RadixToast.Provider>
  );
}
