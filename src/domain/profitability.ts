import type { AppState, Cents, Customer, IsoDate, Visit } from "./models/types";
import { laborCost } from "./money";
import { buildRouteLegs, occupiesEmployee } from "./scheduling/dayRoute";
import { diffDays } from "./time";

/**
 * Customer profitability.
 *
 * Revenue  = price snapshots of non-cancelled visits in the period (rework = 0 €).
 * Costs    = labour (actual minutes when recorded, otherwise planned)
 *          + allocated travel (labour of travel time + mileage)
 *          + supplies per visit + other direct costs
 *          + complaint compensations dated in the period.
 *
 * Travel allocation: each employee's day is a route home → … → home (see
 * dayRoute.ts). A leg between two visits is split 50/50 between them; the
 * legs from and to home belong entirely to the first / last visit. Thus the
 * travel cost of every route is allocated exactly once, and a far-away
 * customer carries the cost of reaching it.
 */

export const MARGIN_THRESHOLDS = { good: 0.3, weak: 0.15 } as const;
/** Assumed remaining customer lifetime for the lifetime-value estimate. */
export const EXPECTED_LIFETIME_MONTHS = 24;
/** Target margin used when proposing a price. */
export const TARGET_MARGIN = 0.3;

export type ProfitClass = "good" | "ok" | "weak" | "loss";

export interface CustomerProfit {
  customer: Customer;
  visitCount: number;
  revenueCents: Cents;
  laborCents: Cents;
  travelCents: Cents;
  travelMinutes: number;
  suppliesCents: Cents;
  otherCents: Cents;
  complaintCents: Cents;
  totalCostCents: Cents;
  marginCents: Cents;
  /** Margin / revenue; null when there is no revenue. */
  marginRatio: number | null;
  plannedMinutes: number;
  /** Labour minutes used in the calculation (actual when recorded). */
  workedMinutes: number;
  profitClass: ProfitClass;
}

export function classifyMargin(ratio: number | null, marginCents: Cents): ProfitClass {
  if (marginCents < 0 || ratio === null) return "loss";
  if (ratio >= MARGIN_THRESHOLDS.good) return "good";
  if (ratio >= MARGIN_THRESHOLDS.weak) return "ok";
  return "weak";
}

/** Counted visits: not cancelled, not waiting for reassignment, inside the period. */
function countedVisits(state: AppState, from: IsoDate, to: IsoDate): Visit[] {
  return state.visits.filter((v) => v.date >= from && v.date <= to && occupiesEmployee(v));
}

/** Travel cost allocated to each visit id (cents and minutes). */
export function allocateTravel(state: AppState, from: IsoDate, to: IsoDate): Map<string, { cents: number; minutes: number }> {
  const result = new Map<string, { cents: number; minutes: number }>();
  const add = (id: string, cents: number, minutes: number) => {
    const cur = result.get(id) ?? { cents: 0, minutes: 0 };
    result.set(id, { cents: cur.cents + cents, minutes: cur.minutes + minutes });
  };
  const byDay = new Map<string, Visit[]>();
  for (const v of countedVisits(state, from, to)) {
    const key = `${v.employeeId}|${v.date}`;
    byDay.set(key, [...(byDay.get(key) ?? []), v]);
  }
  for (const [key, visits] of byDay) {
    const employee = state.employees.find((e) => e.id === key.split("|")[0]);
    if (!employee) continue;
    const stops = visits.map((v) => ({
      visitId: v.id,
      area: state.customers.find((c) => c.id === v.customerId)!.area,
      start: v.start,
      end: v.end,
    }));
    for (const leg of buildRouteLegs(employee.homeArea, stops)) {
      const cents = laborCost(leg.minutes, employee.hourlyCostCents) + leg.km * employee.kmCostCents;
      if (leg.fromVisitId && leg.toVisitId) {
        const half = Math.round(cents / 2);
        add(leg.fromVisitId, half, leg.minutes / 2);
        add(leg.toVisitId, cents - half, leg.minutes / 2);
      } else {
        add((leg.fromVisitId ?? leg.toVisitId)!, cents, leg.minutes);
      }
    }
  }
  return result;
}

export function calculateProfitability(state: AppState, from: IsoDate, to: IsoDate): CustomerProfit[] {
  const travel = allocateTravel(state, from, to);
  const visits = countedVisits(state, from, to);
  return state.customers.map((customer) => {
    const own = visits.filter((v) => v.customerId === customer.id);
    let revenueCents = 0, laborCents = 0, travelCents = 0, travelMinutes = 0, otherCents = 0;
    let plannedMinutes = 0, workedMinutes = 0;
    for (const v of own) {
      const employee = state.employees.find((e) => e.id === v.employeeId);
      const planned = v.end - v.start;
      const worked = v.actualMinutes ?? planned;
      revenueCents += v.priceCents;
      laborCents += laborCost(worked, employee?.hourlyCostCents ?? 0);
      otherCents += v.otherCostCents;
      plannedMinutes += planned;
      workedMinutes += worked;
      const t = travel.get(v.id);
      travelCents += t?.cents ?? 0;
      travelMinutes += t?.minutes ?? 0;
    }
    const suppliesCents = own.length * customer.suppliesCostCents;
    const complaintCents = state.complaints
      .filter((c) => c.customerId === customer.id && c.date >= from && c.date <= to)
      .reduce((s, c) => s + c.compensationCents, 0);
    const totalCostCents = laborCents + travelCents + suppliesCents + otherCents + complaintCents;
    const marginCents = revenueCents - totalCostCents;
    const marginRatio = revenueCents > 0 ? marginCents / revenueCents : null;
    return {
      customer, visitCount: own.length, revenueCents, laborCents, travelCents, travelMinutes: Math.round(travelMinutes),
      suppliesCents, otherCents, complaintCents, totalCostCents, marginCents, marginRatio,
      plannedMinutes, workedMinutes, profitClass: classifyMargin(marginRatio, marginCents),
    };
  });
}

export interface SimulationInput {
  /** Price change, e.g. 0.1 = +10 %. */
  priceChangeRatio: number;
  /** Change in labour minutes per visit (can be negative). */
  minutesChangePerVisit: number;
  /** Share of travel cost removed by better routing, 0…1. */
  travelReductionRatio: number;
}

export interface SimulationResult {
  revenueCents: Cents;
  totalCostCents: Cents;
  marginCents: Cents;
  marginRatio: number | null;
}

/**
 * What-if simulation on top of a period result. Linear model: labour cost
 * scales with labour minutes, travel cost with the reduction ratio, other
 * costs stay constant.
 */
export function simulate(p: CustomerProfit, input: SimulationInput): SimulationResult {
  const revenueCents = Math.round(p.revenueCents * (1 + input.priceChangeRatio));
  const newMinutes = Math.max(0, p.workedMinutes + input.minutesChangePerVisit * p.visitCount);
  const laborCents = p.workedMinutes > 0 ? Math.round((p.laborCents * newMinutes) / p.workedMinutes) : 0;
  const travelCents = Math.round(p.travelCents * (1 - input.travelReductionRatio));
  const totalCostCents = laborCents + travelCents + p.suppliesCents + p.otherCents + p.complaintCents;
  const marginCents = revenueCents - totalCostCents;
  return { revenueCents, totalCostCents, marginCents, marginRatio: revenueCents > 0 ? marginCents / revenueCents : null };
}

/** Price per visit that would reach TARGET_MARGIN with the period's cost level. */
export function targetPriceCents(p: CustomerProfit): Cents | null {
  if (p.visitCount === 0) return null;
  return Math.ceil(p.totalCostCents / p.visitCount / (1 - TARGET_MARGIN));
}

/** Monthly margin extrapolated from the period × expected lifetime. */
export function lifetimeValueCents(p: CustomerProfit, periodDays: number): Cents {
  if (periodDays <= 0) return 0;
  return Math.round((p.marginCents / periodDays) * 30 * EXPECTED_LIFETIME_MONTHS);
}

export function periodDays(from: IsoDate, to: IsoDate): number {
  return diffDays(from, to) + 1;
}

/** Rule-based improvement suggestions explaining *why* a customer is (un)profitable. */
export function improvementSuggestions(p: CustomerProfit): string[] {
  const out: string[] = [];
  if (p.visitCount === 0) return out;
  if (p.revenueCents > 0 && p.travelCents / p.revenueCents > 0.15) {
    out.push(`Siirtymät vievät ${Math.round((p.travelCents / p.revenueCents) * 100)} % liikevaihdosta. Yhdistä käynnit saman alueen asiakkaisiin tai lisää matkalisä.`);
  }
  if (p.workedMinutes > p.plannedMinutes * 1.1) {
    out.push(`Toteutunut työaika ylittää arvion ${Math.round((p.workedMinutes / p.plannedMinutes - 1) * 100)} %. Päivitä aika-arvio ja hinta.`);
  }
  if (p.complaintCents > 0) out.push("Reklamaatiot ja hyvitykset heikentävät katetta. Tarkista laatu ja perehdytys.");
  const target = targetPriceCents(p);
  if (p.profitClass === "weak" || p.profitClass === "loss") {
    if (target !== null) out.push(`${Math.round(TARGET_MARGIN * 100)} %:n kate vaatisi käyntihinnan ${(target / 100).toFixed(2).replace(".", ",")} € (alv 0).`);
  }
  return out;
}
