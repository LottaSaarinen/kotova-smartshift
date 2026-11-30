import type { Area, Employee, IsoDate, ScheduleContext, Visit } from "../models/types";
import { laborCost } from "../money";
import { getTravel } from "./travel";
import { SCHEDULING_RULES } from "./rules";

/**
 * Builds an employee's route for one day and derives workload figures.
 *
 * Assumption (documented in README): travel from the employee's home area
 * to the first site and from the last site back home is paid working time,
 * as is travel between sites. This keeps the daily limit, the cost model and
 * the profitability allocation consistent with each other.
 */

/** Statuses that occupy an employee's time. Cancelled and unassigned visits do not. */
export function occupiesEmployee(visit: Visit): boolean {
  return (
    visit.status === "planned" || visit.status === "in_progress" || visit.status === "completed"
  );
}

export interface RouteStop {
  visitId: string;
  area: Area;
  start: number;
  end: number;
}

export interface RouteLeg {
  fromArea: Area;
  toArea: Area;
  minutes: number;
  km: number;
  /** Visit before the leg, null when the leg starts from home. */
  fromVisitId: string | null;
  /** Visit after the leg, null when the leg ends at home. */
  toVisitId: string | null;
}

/** Ordered legs home → stop1 → … → stopN → home. Empty for a day without stops. */
export function buildRouteLegs(homeArea: Area, stops: readonly RouteStop[]): RouteLeg[] {
  if (stops.length === 0) return [];
  const sorted = [...stops].sort((a, b) => a.start - b.start);
  const legs: RouteLeg[] = [];
  let prevArea: Area = homeArea;
  let prevId: string | null = null;
  for (const stop of sorted) {
    const t = getTravel(prevArea, stop.area);
    legs.push({ fromArea: prevArea, toArea: stop.area, ...t, fromVisitId: prevId, toVisitId: stop.visitId });
    prevArea = stop.area;
    prevId = stop.visitId;
  }
  const back = getTravel(prevArea, homeArea);
  legs.push({ fromArea: prevArea, toArea: homeArea, ...back, fromVisitId: prevId, toVisitId: null });
  return legs;
}

export function getEmployeeDayVisits(
  ctx: ScheduleContext,
  employeeId: string,
  date: IsoDate,
  excludeVisitId: string | null = null,
): Visit[] {
  return ctx.visits
    .filter(
      (v) =>
        v.employeeId === employeeId &&
        v.date === date &&
        v.id !== excludeVisitId &&
        occupiesEmployee(v),
    )
    .sort((a, b) => a.start - b.start);
}

export function toStops(ctx: ScheduleContext, visits: readonly Visit[]): RouteStop[] {
  return visits.map((v) => {
    const customer = ctx.customers.find((c) => c.id === v.customerId);
    if (!customer) throw new Error(`Visit ${v.id} references unknown customer ${v.customerId}`);
    return { visitId: v.id, area: customer.area, start: v.start, end: v.end };
  });
}

export interface DaySummary {
  visitCount: number;
  cleaningMinutes: number;
  travelMinutes: number;
  travelKm: number;
  totalMinutes: number;
  /** totalMinutes / maxDailyMinutes, 0 when the limit is 0. */
  utilization: number;
  travelLaborCents: number;
  mileageCents: number;
  /** True if the day is long enough to need a break but no gap qualifies. */
  missingBreak: boolean;
}

/** Pure workload summary for an arbitrary set of stops (used for "what if" checks too). */
export function summarizeStops(employee: Employee, stops: readonly RouteStop[]): DaySummary {
  const legs = buildRouteLegs(employee.homeArea, stops);
  const cleaningMinutes = stops.reduce((sum, s) => sum + (s.end - s.start), 0);
  const travelMinutes = legs.reduce((sum, l) => sum + l.minutes, 0);
  const travelKm = legs.reduce((sum, l) => sum + l.km, 0);
  const totalMinutes = cleaningMinutes + travelMinutes;
  return {
    visitCount: stops.length,
    cleaningMinutes,
    travelMinutes,
    travelKm,
    totalMinutes,
    utilization: employee.maxDailyMinutes > 0 ? totalMinutes / employee.maxDailyMinutes : 0,
    travelLaborCents: laborCost(travelMinutes, employee.hourlyCostCents),
    mileageCents: travelKm * employee.kmCostCents,
    missingBreak: hasMissingBreak(stops, totalMinutes),
  };
}

/**
 * Break rule of the demo: when paid time exceeds 6 h, at least one idle gap of
 * 30 min (after travel between the sites) must exist between two visits.
 */
function hasMissingBreak(stops: readonly RouteStop[], totalMinutes: number): boolean {
  if (totalMinutes <= SCHEDULING_RULES.breakRequiredAfterMinutes) return false;
  const sorted = [...stops].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const next = sorted[i]!;
    const idle = next.start - prev.end - getTravel(prev.area, next.area).minutes;
    if (idle >= SCHEDULING_RULES.minBreakMinutes) return false;
  }
  return true;
}

export function summarizeEmployeeDay(
  ctx: ScheduleContext,
  employee: Employee,
  date: IsoDate,
): DaySummary {
  return summarizeStops(employee, toStops(ctx, getEmployeeDayVisits(ctx, employee.id, date)));
}

export interface FreeSlot {
  start: number;
  end: number;
}

/** Gaps inside the employee's working hours not occupied by visits (travel not deducted). */
export function findFreeSlots(ctx: ScheduleContext, employee: Employee, date: IsoDate): FreeSlot[] {
  const visits = getEmployeeDayVisits(ctx, employee.id, date);
  const slots: FreeSlot[] = [];
  let cursor = employee.workStart;
  for (const v of visits) {
    if (v.start - cursor >= SCHEDULING_RULES.minFreeSlotMinutes) slots.push({ start: cursor, end: v.start });
    cursor = Math.max(cursor, v.end);
  }
  if (employee.workEnd - cursor >= SCHEDULING_RULES.minFreeSlotMinutes) {
    slots.push({ start: cursor, end: employee.workEnd });
  }
  return slots;
}
