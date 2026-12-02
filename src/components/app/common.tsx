import type { ReactNode } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import type { VisitStatus } from "@/domain/models/types";
import { VISIT_STATUS_LABELS } from "@/domain/models/labels";
import type { CommandResult } from "@/domain/commands";
import type { ValidationIssue } from "@/domain/scheduling/validation";
import type { ProfitClass } from "@/domain/profitability";

/** Small shared presentation helpers. No business rules live here. */

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const STATUS_VARIANT: Record<VisitStatus, "default" | "secondary" | "destructive" | "outline"> = {
  planned: "outline", in_progress: "default", completed: "secondary", cancelled: "secondary", needs_reassignment: "destructive",
};
export function StatusBadge({ status }: { status: VisitStatus }) {
  return <Badge variant={STATUS_VARIANT[status]}>{VISIT_STATUS_LABELS[status]}</Badge>;
}

export const PROFIT_LABELS: Record<ProfitClass, string> = { good: "Hyvä", ok: "Kohtalainen", weak: "Heikko", loss: "Tappiollinen" };
export function ProfitBadge({ value }: { value: ProfitClass }) {
  const v = value === "good" ? "default" : value === "loss" ? "destructive" : value === "weak" ? "outline" : "secondary";
  return <Badge variant={v}>{PROFIT_LABELS[value]}</Badge>;
}

export function IssueList({ errors, warnings }: { errors: ValidationIssue[]; warnings: ValidationIssue[] }) {
  if (!errors.length && !warnings.length) return null;
  return (
    <ul className="space-y-1 text-sm">
      {errors.map((i, n) => (
        <li key={`e${n}`} className="text-destructive">⛔ {i.message}{i.suggestion && <span className="text-muted-foreground"> {i.suggestion}</span>}</li>
      ))}
      {warnings.map((i, n) => (
        <li key={`w${n}`} className="text-muted-foreground">⚠️ {i.message}</li>
      ))}
    </ul>
  );
}

/** Shows a toast for a command result and returns whether it succeeded. */
export function notify(result: CommandResult, success: string): boolean {
  if (result.ok) toast.success(success);
  else toast.error(result.error, { description: result.validation?.errors.map((e) => e.message).join(" ") });
  return result.ok;
}

export const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

export function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
