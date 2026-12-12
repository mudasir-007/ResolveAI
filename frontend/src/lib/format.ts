import { format, formatDistanceToNow, isValid, parseISO } from "date-fns";

export function formatRelativeTime(isoString?: string | null): string {
  if (!isoString) return "Recently";
  const parsed = parseISO(isoString);
  if (!isValid(parsed)) return isoString;
  return formatDistanceToNow(parsed, { addSuffix: true });
}

export function formatDateTime(isoString?: string | null): string {
  if (!isoString) return "—";
  const parsed = parseISO(isoString);
  if (!isValid(parsed)) return isoString;
  return format(parsed, "MMM d, yyyy · HH:mm");
}

export function formatCompactNumber(num: number | undefined | null): string {
  if (num === undefined || num === null || Number.isNaN(num)) return "0";
  return new Intl.NumberFormat("en-US", {
    notation: num >= 10000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(num);
}

export function formatCurrencyUsd(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return "$0.00";
  if (amount > 0 && amount < 0.01) {
    return `$${amount.toFixed(4)}`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(amount);
}

export function formatConfidence(confidence?: number | null): string {
  if (confidence === undefined || confidence === null || Number.isNaN(confidence)) return "—";
  return `${Math.round(confidence * 100)}%`;
}

export function truncateId(id: string | undefined | null, chars = 8): string {
  if (!id) return "—";
  if (id.length <= chars) return id;
  return `${id.slice(0, chars)}…`;
}
