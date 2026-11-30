import type { Employee, ScheduleContext, Visit } from "../models/types";
import { laborCost } from "../money";
import { addDays, formatTime } from "../time";
import { getEmployeeDayVisits, summarizeStops, toStops, type DaySummary } from "./dayRoute";
import { validateAssignment, type ValidationIssue } from "./validation";
import { SCHEDULING_RULES } from "./rules";

/**
 * Substitute recommendation engine.
 *
 * Algorithm (deterministic, rule based — no AI):
 * 1. **Filter**: every other employee is validated with the same engine that
 *    guards manual edits. First the original time is tried; if it fails, start
 *    times inside the customer's window are tried in 15 min steps, closest to
 *    the original first. Employees with no valid time are *rejected* and the
 *    blocking reasons at the original time are returned for transparency.
 * 2. **Score** only feasible candidates (0–100, higher is better):
 *
 *    | factor      | weight | normalisation                                   |
 *    |-------------|--------|-------------------------------------------------|
 *    | travel      | 0.35   | 1 − added travel min / 60, clamped to 0…1        |
 *    | cost        | 0.25   | min–max over candidates (cheapest = 1)           |
 *    | workload    | 0.20   | 1 − day utilisation after the change             |
 *    | familiarity | 0.10   | preferred = 1, has served before = 0.5, else 0   |
 *    | time shift  | 0.10   | 1 − |shift| / 120 min                             |
 *
 *    Travel gets the biggest weight because it drives both cost and lateness
 *    risk; workload is weighted above familiarity because employee welfare is
 *    prioritised over customer preference. Ties are broken by employee id so
 *    the ordering is fully reproducible.
 *
 * Limitations: candidates are evaluated one visit at a time (greedy). When an
 * absence affects several visits the list is simply recomputed after each
 * accepted change, which is transparent but not a global optimum.
 */

export const SUBSTITUTE_WEIGHTS = {
  travel: 0.35,
  cost: 0.25,
  workload: 0.2,
  familiarity: 0.1,
  timeShift: 0.1,
} as const;

const TRAVEL_NORMALIZATION_MINUTES = 60;
const TIME_SHIFT_NORMALIZATION_MINUTES = 120;

export interface MarginalRouteImpact {
  addedTravelMinutes: number;
  addedTravelKm: number;
  /** Labour cost of the visit itself + added travel labour + added mileage. */
  costCents: number;
  dayAfter: DaySummary;
}

/** Cost and workload impact of adding `visit` (at start/end) into `employee`'s day. */
export function marginalImpact(
  ctx: ScheduleContext,
  employee: Employee,
  visit: Visit,
  start: number,
  end: number,
): MarginalRouteImpact {
  const customer = ctx.customers.find((c) => c.id === visit.customerId);
  if (!customer) throw new Error(`Unknown customer ${visit.customerId}`);
  const baseStops = toStops(ctx, getEmployeeDayVisits(ctx, employee.id, visit.date, visit.id));
  const before = summarizeStops(employee, baseStops);
  const after = summarizeStops(employee, [
    ...baseStops,
    { visitId: visit.id, area: customer.area, start, end },
  ]);
  const addedTravelMinutes = after.travelMinutes - before.travelMinutes;
  const addedTravelKm = after.travelKm - before.travelKm;
  return {
    addedTravelMinutes,
    addedTravelKm,
    costCents:
      laborCost(end - start, employee.hourlyCostCents) +
      laborCost(addedTravelMinutes, employee.hourlyCostCents) +
      addedTravelKm * employee.kmCostCents,
    dayAfter: after,
  };
}

export interface SubstituteCandidate {
  employee: Employee;
  start: number;
  end: number;
  shiftMinutes: number;
  addedTravelMinutes: number;
  dayTotalMinutes: number;
  utilization: number;
  /** Estimated cost compared with the original plan; positive = more expensive. */
  extraCostCents: number;
  /** Effect on the customer's margin (= −extraCostCents). */
  marginImpactCents: number;
  score: number;
  reasons: string[];
  warnings: ValidationIssue[];
}

export interface RejectedEmployee {
  employee: Employee;
  reasons: ValidationIssue[];
}

export interface SubstituteAnalysis {
  visit: Visit;
  candidates: SubstituteCandidate[];
  rejected: RejectedEmployee[];
}

/** Candidate start times inside the customer window, ordered by distance from the original. */
export function candidateStartTimes(
  originalStart: number,
  duration: number,
  windowStart: number,
  windowEnd: number,
  step: number = SCHEDULING_RULES.slotSearchStepMinutes,
): number[] {
  const starts: number[] = [];
  for (let s = windowStart; s + duration <= windowEnd; s += step) starts.push(s);
  return starts.sort(
    (a, b) => Math.abs(a - originalStart) - Math.abs(b - originalStart) || a - b,
  );
}

function familiarity(ctx: ScheduleContext, employeeId: string, customerId: string): number {
  const customer = ctx.customers.find((c) => c.id === customerId);
  if (customer?.preferredEmployeeId === employeeId) return 1;
  const served = ctx.visits.some(
    (v) => v.customerId === customerId && v.employeeId === employeeId && v.status === "completed",
  );
  return served ? 0.5 : 0;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Returns ranked substitute candidates and rejected employees for a visit.
 * `excludeEmployeeIds` defaults to the visit's current (absent) employee.
 */
export function findSubstitutes(
  ctx: ScheduleContext,
  visitId: string,
  excludeEmployeeIds?: readonly string[],
): SubstituteAnalysis {
  const visit = ctx.visits.find((v) => v.id === visitId);
  if (!visit) throw new Error(`Unknown visit ${visitId}`);
  const customer = ctx.customers.find((c) => c.id === visit.customerId);
  if (!customer) throw new Error(`Unknown customer ${visit.customerId}`);
  const excluded = new Set(excludeEmployeeIds ?? [visit.employeeId]);
  const duration = visit.end - visit.start;
  const originalEmployee = ctx.employees.find((e) => e.id === visit.employeeId);
  const baselineCost = originalEmployee
    ? marginalImpact(ctx, originalEmployee, visit, visit.start, visit.end).costCents
    : 0;

  const feasible: Omit<SubstituteCandidate, "score" | "reasons">[] = [];
  const rejected: RejectedEmployee[] = [];
  const starts = candidateStartTimes(visit.start, duration, customer.windowStart, customer.windowEnd);

  for (const employee of [...ctx.employees].sort((a, b) => a.id.localeCompare(b.id))) {
    if (excluded.has(employee.id)) continue;
    const proposal = { visitId: visit.id, customerId: customer.id, employeeId: employee.id, date: visit.date };
    const atOriginal = validateAssignment(ctx, { ...proposal, start: visit.start, end: visit.end });
    let chosen: { start: number; warnings: ValidationIssue[] } | null = atOriginal.valid
      ? { start: visit.start, warnings: atOriginal.warnings }
      : null;
    // Only search other times when the failure is time-related; a missing skill
    // or an absence cannot be fixed by moving the visit within the day.
    const timeFixable = atOriginal.errors.every((e) =>
      ["OVERLAP", "TRAVEL_FROM_PREVIOUS", "TRAVEL_TO_NEXT", "OUTSIDE_WORKING_HOURS"].includes(e.code),
    );
    if (!chosen && timeFixable) {
      for (const start of starts) {
        const result = validateAssignment(ctx, { ...proposal, start, end: start + duration });
        if (result.valid) {
          chosen = { start, warnings: result.warnings };
          break;
        }
      }
    }
    if (!chosen) {
      rejected.push({ employee, reasons: atOriginal.errors });
      continue;
    }
    const impact = marginalImpact(ctx, employee, visit, chosen.start, chosen.start + duration);
    const extraCostCents = impact.costCents - baselineCost;
    feasible.push({
      employee,
      start: chosen.start,
      end: chosen.start + duration,
      shiftMinutes: chosen.start - visit.start,
      addedTravelMinutes: impact.addedTravelMinutes,
      dayTotalMinutes: impact.dayAfter.totalMinutes,
      utilization: impact.dayAfter.utilization,
      extraCostCents,
      marginImpactCents: -extraCostCents,
      warnings: chosen.warnings,
    });
  }

  const costs = feasible.map((c) => c.extraCostCents);
  const minCost = Math.min(...costs);
  const maxCost = Math.max(...costs);

  const candidates: SubstituteCandidate[] = feasible
    .map((c) => {
      const fam = familiarity(ctx, c.employee.id, customer.id);
      const parts = {
        travel: clamp01(1 - c.addedTravelMinutes / TRAVEL_NORMALIZATION_MINUTES),
        cost: maxCost === minCost ? 1 : 1 - (c.extraCostCents - minCost) / (maxCost - minCost),
        workload: clamp01(1 - c.utilization),
        familiarity: fam,
        timeShift: clamp01(1 - Math.abs(c.shiftMinutes) / TIME_SHIFT_NORMALIZATION_MINUTES),
      };
      const score = Math.round(
        100 *
          (parts.travel * SUBSTITUTE_WEIGHTS.travel +
            parts.cost * SUBSTITUTE_WEIGHTS.cost +
            parts.workload * SUBSTITUTE_WEIGHTS.workload +
            parts.familiarity * SUBSTITUTE_WEIGHTS.familiarity +
            parts.timeShift * SUBSTITUTE_WEIGHTS.timeShift),
      );
      const reasons: string[] = [`Lisäsiirtymä ${c.addedTravelMinutes} min`];
      if (c.shiftMinutes === 0) reasons.push("Alkuperäinen ajankohta sopii");
      else reasons.push(`Ajankohta siirtyy ${c.shiftMinutes > 0 ? "+" : ""}${c.shiftMinutes} min (${formatTime(c.start)})`);
      reasons.push(`Päivän kuormitus ${Math.round(c.utilization * 100)} %`);
      if (fam === 1) reasons.push("Asiakkaan tuttu työntekijä");
      else if (fam === 0.5) reasons.push("On siivonnut kohteen aiemmin");
      return { ...c, score, reasons };
    })
    .sort((a, b) => b.score - a.score || a.employee.id.localeCompare(b.employee.id));

  return { visit, candidates, rejected };
}

export interface AlternativeSlot {
  employee: Employee;
  date: string;
  start: number;
  end: number;
  addedTravelMinutes: number;
}

/**
 * Searches valid slots on the following days when nobody can take the visit
 * on its original day. Returns at most `maxResults` slots, earliest day first,
 * at most one per employee per day (the start closest to the original time).
 */
export function findAlternativeSlots(
  ctx: ScheduleContext,
  visitId: string,
  options: { daysAhead?: number; maxResults?: number } = {},
): AlternativeSlot[] {
  const { daysAhead = 7, maxResults = 6 } = options;
  const visit = ctx.visits.find((v) => v.id === visitId);
  if (!visit) throw new Error(`Unknown visit ${visitId}`);
  const customer = ctx.customers.find((c) => c.id === visit.customerId);
  if (!customer) throw new Error(`Unknown customer ${visit.customerId}`);
  const duration = visit.end - visit.start;
  const starts = candidateStartTimes(visit.start, duration, customer.windowStart, customer.windowEnd);
  const results: AlternativeSlot[] = [];

  for (let d = 1; d <= daysAhead && results.length < maxResults; d++) {
    const date = addDays(visit.date, d);
    const dayResults: AlternativeSlot[] = [];
    for (const employee of ctx.employees) {
      for (const start of starts) {
        const res = validateAssignment(ctx, {
          visitId: visit.id,
          customerId: customer.id,
          employeeId: employee.id,
          date,
          start,
          end: start + duration,
        });
        if (res.valid) {
          const moved = { ...visit, date };
          const impact = marginalImpact(ctx, employee, moved, start, start + duration);
          dayResults.push({ employee, date, start, end: start + duration, addedTravelMinutes: impact.addedTravelMinutes });
          break;
        }
      }
    }
    dayResults.sort((a, b) => a.addedTravelMinutes - b.addedTravelMinutes || a.employee.id.localeCompare(b.employee.id));
    results.push(...dayResults.slice(0, maxResults - results.length));
  }
  return results;
}
