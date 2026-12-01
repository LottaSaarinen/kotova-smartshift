import type { AppState, Customer, Employee, Visit } from "./models/types";
import { addDays, diffDays, isoWeekday } from "./time";

/**
 * Fictional demo world. All names, addresses and figures are invented.
 * Deterministic: the same seed always produces the same state, which the
 * tests rely on.
 *
 * Highlighted comparison (spec): customers A, B and C have similar visits,
 * but A is close and well priced, B is far away and cheap, C has quality
 * problems (overruns, a complaint and a free rework visit).
 */

export const SCHEMA_VERSION = 1;
export const DEMO_TODAY = "2026-12-01"; // Tuesday
const HISTORY_DAYS = 28;
const FUTURE_DAYS = 21;
/** Monday used as the anchor for biweekly rhythm. */
const BIWEEKLY_ANCHOR = "2026-11-02";

const h = (hours: number, minutes = 0) => hours * 60 + minutes;

const base = { workStart: h(8), workEnd: h(16), maxDailyMinutes: 450, workDays: [1, 2, 3, 4, 5], hourlyCostCents: 3000, kmCostCents: 53, active: true };

export const DEMO_EMPLOYEES: Employee[] = [
  { ...base, id: "e1", name: "Aino Saarinen", homeArea: "tapiola", skills: ["home_regular", "office", "windows"] },
  { ...base, id: "e2", name: "Mikko Lehtonen", homeArea: "leppavaara", skills: ["home_regular", "office", "one_off"] },
  { ...base, id: "e3", name: "Sanna Kallio", homeArea: "matinkyla", skills: ["home_regular", "office", "one_off", "move_out", "windows"], hourlyCostCents: 3200 },
  { ...base, id: "e4", name: "Jari Rantanen", homeArea: "kirkkonummi", skills: ["home_regular", "office", "move_out"] },
  { ...base, id: "e5", name: "Leena Hakala", homeArea: "helsinki", skills: ["home_regular", "windows", "one_off"] },
];

interface Seed {
  customer: Customer;
  weekday: number;
  start: number;
  /** Actual minutes recorded for past visits (null = as planned). */
  actual: number | null;
}

function customer(c: Omit<Customer, "windowStart" | "windowEnd" | "customerSince" | "status"> & Partial<Customer>): Customer {
  return { windowStart: h(8), windowEnd: h(16), customerSince: "2025-03-01", status: "active", ...c };
}

const SEEDS: Seed[] = [
  { weekday: 2, start: h(8, 30), actual: null, customer: customer({ id: "c1", name: "Asiakas A – Perhe Virtanen", area: "tapiola", serviceType: "home_regular", frequency: "weekly", estimatedMinutes: 180, priceCents: 16500, suppliesCostCents: 400, preferredEmployeeId: "e1" }) },
  { weekday: 2, start: h(12, 30), actual: 185, customer: customer({ id: "c2", name: "Asiakas B – Perhe Laine", area: "kirkkonummi", serviceType: "home_regular", frequency: "weekly", estimatedMinutes: 180, priceCents: 8900, suppliesCostCents: 400, preferredEmployeeId: "e1" }) },
  { weekday: 3, start: h(9), actual: 185, customer: customer({ id: "c3", name: "Asiakas C – Perhe Nieminen", area: "matinkyla", serviceType: "home_regular", frequency: "weekly", estimatedMinutes: 150, priceCents: 13000, suppliesCostCents: 400, preferredEmployeeId: "e3" }) },
  { weekday: 4, start: h(8), actual: null, customer: customer({ id: "c4", name: "As Oy Tapiolan Puisto", area: "tapiola", serviceType: "office", frequency: "weekly", estimatedMinutes: 120, priceCents: 14000, suppliesCostCents: 600, preferredEmployeeId: "e1" }) },
  { weekday: 1, start: h(8), actual: null, customer: customer({ id: "c5", name: "Leppävaaran Hammasklinikka", area: "leppavaara", serviceType: "office", frequency: "weekly", estimatedMinutes: 120, priceCents: 15000, suppliesCostCents: 600, preferredEmployeeId: "e2", windowStart: h(7), windowEnd: h(10, 30) }) },
  { weekday: 2, start: h(9), actual: null, customer: customer({ id: "c6", name: "Perhe Korhonen", area: "leppavaara", serviceType: "home_regular", frequency: "weekly", estimatedMinutes: 180, priceCents: 15000, suppliesCostCents: 400, preferredEmployeeId: "e2" }) },
  { weekday: 2, start: h(8), actual: null, customer: customer({ id: "c7", name: "Westendin Arkkitehdit Oy", area: "westend", serviceType: "office", frequency: "weekly", estimatedMinutes: 150, priceCents: 17500, suppliesCostCents: 600, preferredEmployeeId: "e3" }) },
  { weekday: 2, start: h(9), actual: null, customer: customer({ id: "c8", name: "Perhe Mäkinen", area: "veikkola", serviceType: "home_regular", frequency: "biweekly", estimatedMinutes: 180, priceCents: 13500, suppliesCostCents: 400, preferredEmployeeId: "e4" }) },
  { weekday: 4, start: h(8), actual: null, customer: customer({ id: "c9", name: "Kirkkonummen Apteekki", area: "kirkkonummi", serviceType: "office", frequency: "weekly", estimatedMinutes: 120, priceCents: 13000, suppliesCostCents: 600, preferredEmployeeId: "e4" }) },
  { weekday: 2, start: h(9), actual: null, customer: customer({ id: "c10", name: "Perhe Heikkinen", area: "helsinki", serviceType: "home_regular", frequency: "weekly", estimatedMinutes: 180, priceCents: 16000, suppliesCostCents: 400, preferredEmployeeId: "e5" }) },
  { weekday: 3, start: h(13), actual: null, customer: customer({ id: "c11", name: "Perhe Lindholm", area: "westend", serviceType: "home_regular", frequency: "biweekly", estimatedMinutes: 150, priceCents: 12500, suppliesCostCents: 400, preferredEmployeeId: "e3" }) },
];

/** Builds the full demo state. */
export function createDemoState(): AppState {
  const visits: Visit[] = [];
  let n = 0;
  const from = addDays(DEMO_TODAY, -HISTORY_DAYS);
  for (let d = 0; d <= HISTORY_DAYS + FUTURE_DAYS; d++) {
    const date = addDays(from, d);
    for (const seed of SEEDS) {
      const c = seed.customer;
      if (isoWeekday(date) !== seed.weekday) continue;
      if (c.frequency === "biweekly" && Math.floor(diffDays(BIWEEKLY_ANCHOR, date) / 7) % 2 !== 0) continue;
      const past = date < DEMO_TODAY;
      visits.push({
        id: `v-${++n}`, customerId: c.id, employeeId: c.preferredEmployeeId!, date,
        start: seed.start, end: seed.start + c.estimatedMinutes,
        status: past ? "completed" : "planned", priceCents: c.priceCents,
        actualMinutes: past ? (seed.actual ?? c.estimatedMinutes) : null,
        isRework: false, otherCostCents: 0, cancelReason: null,
      });
    }
  }
  // Customer C: complaint and a free rework visit (Friday after the complaint).
  visits.push({
    id: `v-${++n}`, customerId: "c3", employeeId: "e3", date: "2026-11-20", start: h(10), end: h(12),
    status: "completed", priceCents: 0, actualMinutes: 120, isRework: true, otherCostCents: 0, cancelReason: null,
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    demoToday: DEMO_TODAY,
    employees: DEMO_EMPLOYEES,
    customers: SEEDS.map((s) => s.customer),
    visits,
    absences: [],
    complaints: [
      { id: "cmp-1", customerId: "c3", date: "2026-11-18", description: "Kylpyhuone jäi siivoamatta.", compensationCents: 3000, reworkVisitId: `v-${n}` },
    ],
    exceptions: [],
    log: [],
    notifications: [],
    idCounter: 0,
  };
}
