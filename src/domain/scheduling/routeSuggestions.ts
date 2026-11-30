import type { IsoDate, ScheduleContext } from "../models/types";
import { marginalImpact } from "./substitutes";
import { validateAssignment } from "./validation";

/**
 * Simple rule-based route improvement hints.
 *
 * For each upcoming planned visit we check whether another employee could do
 * it at the same time with clearly less travel (e.g. lives in the same area
 * or already works nearby that day). Only moves that pass full validation are
 * suggested. This is a greedy local heuristic, not an optimal routing solver.
 */
export const ROUTE_SUGGESTION_MIN_SAVING_MINUTES = 15;

export interface RouteSuggestion {
  visitId: string;
  fromEmployeeId: string;
  toEmployeeId: string;
  savedTravelMinutes: number;
  savedCostCents: number;
}

export function findRouteSuggestions(
  ctx: ScheduleContext,
  fromDate: IsoDate,
  toDate: IsoDate,
): RouteSuggestion[] {
  const suggestions: RouteSuggestion[] = [];
  const visits = ctx.visits.filter((v) => v.status === "planned" && v.date >= fromDate && v.date <= toDate);
  for (const visit of visits) {
    const current = ctx.employees.find((e) => e.id === visit.employeeId);
    if (!current) continue;
    const currentImpact = marginalImpact(ctx, current, visit, visit.start, visit.end);
    let best: RouteSuggestion | null = null;
    for (const employee of ctx.employees) {
      if (employee.id === current.id) continue;
      const result = validateAssignment(ctx, {
        visitId: visit.id,
        customerId: visit.customerId,
        employeeId: employee.id,
        date: visit.date,
        start: visit.start,
        end: visit.end,
      });
      if (!result.valid) continue;
      const impact = marginalImpact(ctx, employee, visit, visit.start, visit.end);
      const saved = currentImpact.addedTravelMinutes - impact.addedTravelMinutes;
      if (saved >= ROUTE_SUGGESTION_MIN_SAVING_MINUTES && (!best || saved > best.savedTravelMinutes)) {
        best = {
          visitId: visit.id,
          fromEmployeeId: current.id,
          toEmployeeId: employee.id,
          savedTravelMinutes: saved,
          savedCostCents: currentImpact.costCents - impact.costCents,
        };
      }
    }
    if (best) suggestions.push(best);
  }
  return suggestions.sort((a, b) => b.savedTravelMinutes - a.savedTravelMinutes || a.visitId.localeCompare(b.visitId));
}
