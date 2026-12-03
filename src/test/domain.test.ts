import { describe, expect, it } from "vitest";
import { createDemoState, DEMO_TODAY } from "@/domain/demoData";
import { assignVisit, cancelVisit, recordActualTime, reportAbsence } from "@/domain/commands";
import { validateAssignment } from "@/domain/scheduling/validation";
import { detectScheduleConflicts } from "@/domain/scheduling/conflicts";
import { findSubstitutes } from "@/domain/scheduling/substitutes";
import { calculateProfitability, classifyMargin, simulate } from "@/domain/profitability";
import { loadState, saveState, STORAGE_KEY } from "@/state/storage";
import type { AppState } from "@/domain/models/types";

const NOW = "2026-12-01T07:00:00.000Z";
const ok = (r: ReturnType<typeof reportAbsence>): AppState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe("demo data", () => {
  it("has no schedule conflicts and every future visit validates", () => {
    const s = createDemoState();
    expect(detectScheduleConflicts(s, "2026-01-01")).toEqual([]);
    for (const v of s.visits.filter((v) => v.status === "planned")) {
      const r = validateAssignment(s, { visitId: v.id, customerId: v.customerId, employeeId: v.employeeId, date: v.date, start: v.start, end: v.end });
      expect(r.errors, v.id).toEqual([]);
    }
  });
});

describe("absence workflow", () => {
  it("marks the employee's visits for reassignment and opens exceptions", () => {
    const s = ok(reportAbsence(createDemoState(), { employeeId: "e1", startDate: DEMO_TODAY, endDate: DEMO_TODAY, reason: "Sairas" }, NOW));
    const affected = s.visits.filter((v) => v.date === DEMO_TODAY && v.employeeId === "e1");
    expect(affected.length).toBe(2);
    expect(affected.every((v) => v.status === "needs_reassignment")).toBe(true);
    expect(s.exceptions.filter((e) => e.status === "open")).toHaveLength(2);
  });

  it("rejects an end date before the start date", () => {
    const r = reportAbsence(createDemoState(), { employeeId: "e1", startDate: "2026-12-02", endDate: "2026-12-01", reason: "x" }, NOW);
    expect(r.ok).toBe(false);
  });

  it("approving the top substitute resolves the exception and keeps the schedule valid", () => {
    let s = ok(reportAbsence(createDemoState(), { employeeId: "e1", startDate: DEMO_TODAY, endDate: DEMO_TODAY, reason: "Sairas" }, NOW));
    const exc = s.exceptions[0]!;
    const best = findSubstitutes(s, exc.visitId).candidates[0];
    expect(best).toBeDefined();
    expect(best!.employee.id).not.toBe("e1");
    s = ok(assignVisit(s, { visitId: exc.visitId, employeeId: best!.employee.id, date: DEMO_TODAY, start: best!.start, reason: "Sijainen" }, NOW));
    expect(s.exceptions.find((e) => e.id === exc.id)!.status).toBe("resolved");
    expect(s.notifications).toHaveLength(2);
    expect(detectScheduleConflicts(s, DEMO_TODAY)).toEqual([]);
  });

  it("never assigns the visit to an absent employee", () => {
    const s = ok(reportAbsence(createDemoState(), { employeeId: "e1", startDate: DEMO_TODAY, endDate: DEMO_TODAY, reason: "Sairas" }, NOW));
    const r = assignVisit(s, { visitId: s.exceptions[0]!.visitId, employeeId: "e1", date: DEMO_TODAY, start: 510, reason: "" }, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.validation?.errors.map((e) => e.code)).toContain("EMPLOYEE_ABSENT");
  });
});

describe("other commands", () => {
  it("blocks a move that would double-book an employee", () => {
    const s = createDemoState();
    // c6 (Mikko, Tue 9:00) moved to Aino who has customer A at 8:30–11:30.
    const v = s.visits.find((v) => v.customerId === "c6" && v.date === DEMO_TODAY)!;
    const r = assignVisit(s, { visitId: v.id, employeeId: "e1", date: DEMO_TODAY, start: v.start, reason: "" }, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.validation?.errors.map((e) => e.code)).toContain("OVERLAP");
  });

  it("requires a cancel reason and records actual time", () => {
    const s = createDemoState();
    const v = s.visits.find((v) => v.status === "planned")!;
    expect(cancelVisit(s, v.id, " ", NOW).ok).toBe(false);
    const r = recordActualTime(s, v.id, 200, NOW);
    expect(r.ok && r.state.visits.find((x) => x.id === v.id)).toMatchObject({ actualMinutes: 200, status: "completed" });
  });
});

describe("profitability", () => {
  const s = createDemoState();
  const rows = calculateProfitability(s, "2026-11-03", "2026-11-30");
  const byId = (id: string) => rows.find((r) => r.customer.id === id)!;

  it("costs add up and margin = revenue − costs", () => {
    for (const r of rows) {
      expect(r.totalCostCents).toBe(r.laborCents + r.travelCents + r.suppliesCents + r.otherCents + r.complaintCents);
      expect(r.marginCents).toBe(r.revenueCents - r.totalCostCents);
    }
  });

  it("allocates every route's travel cost exactly once", () => {
    // Aino's Tuesday: home(Tapiola)→A 10 min/4 km, A→B 30 min/25 km, B→home 30 min/25 km.
    // A gets home leg + half; B gets half + return leg. 4 Tuesdays in the period.
    const legCost = (min: number, km: number) => Math.round((min * 3000) / 60) + km * 53;
    const total = 4 * (legCost(10, 4) + legCost(30, 25) + legCost(30, 25));
    expect(byId("c1").travelCents + byId("c2").travelCents).toBe(total);
  });

  it("ranks A good, B a loss and C below A because of quality costs", () => {
    expect(byId("c1").profitClass).toBe("good");
    expect(byId("c2").profitClass).toBe("loss");
    expect(byId("c3").marginRatio!).toBeLessThan(byId("c1").marginRatio!);
    expect(byId("c3").complaintCents).toBe(3000);
  });

  it("classifies margins at the documented thresholds", () => {
    expect(classifyMargin(0.3, 1)).toBe("good");
    expect(classifyMargin(0.15, 1)).toBe("ok");
    expect(classifyMargin(0.149, 1)).toBe("weak");
    expect(classifyMargin(0.5, -1)).toBe("loss");
  });

  it("simulation with no changes reproduces the result; +10 % price adds 10 % revenue", () => {
    const p = byId("c2");
    expect(simulate(p, { priceChangeRatio: 0, minutesChangePerVisit: 0, travelReductionRatio: 0 }).marginCents).toBe(p.marginCents);
    expect(simulate(p, { priceChangeRatio: 0.1, minutesChangePerVisit: 0, travelReductionRatio: 0 }).marginCents).toBe(p.marginCents + Math.round(p.revenueCents * 0.1));
  });
});

describe("storage", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  };
  it("round-trips state and reseeds on schema mismatch or garbage", () => {
    const store = mem();
    const s = { ...createDemoState(), idCounter: 42 };
    saveState(store, s);
    expect(loadState(store).idCounter).toBe(42);
    store.setItem(STORAGE_KEY, JSON.stringify({ ...s, schemaVersion: 999 }));
    expect(loadState(store).idCounter).toBe(0);
    store.setItem(STORAGE_KEY, "{not json");
    expect(loadState(store).idCounter).toBe(0);
  });
});

describe("cancellation vs employee obstacle", () => {
  it("customer cancellation frees capacity and recalculates the day", async () => {
    const { summarizeEmployeeDay } = await import("@/domain/scheduling/dayRoute");
    const s = createDemoState();
    const e1 = s.employees.find((e) => e.id === "e1")!;
    const before = summarizeEmployeeDay(s, e1, DEMO_TODAY);
    const b = s.visits.find((v) => v.customerId === "c2" && v.date === DEMO_TODAY)!;
    const r = cancelVisit(s, b.id, "Asiakas perui", NOW);
    if (!r.ok) throw new Error(r.error);
    const after = summarizeEmployeeDay(r.state, e1, DEMO_TODAY);
    expect(before.visitCount).toBe(2);
    expect(after.visitCount).toBe(1);
    expect(after.travelMinutes).toBe(20); // home→A→home in Tapiola, 10+10
    expect(after.totalMinutes).toBeLessThan(before.totalMinutes);
    expect(after.missingBreak).toBe(false);
  });

  it("employee obstacle opens an exception with substitutes", async () => {
    const { reportEmployeeObstacle } = await import("@/domain/commands");
    const s = createDemoState();
    const v = s.visits.find((v) => v.customerId === "c1" && v.date === DEMO_TODAY)!;
    const r = reportEmployeeObstacle(s, v.id, "Auto rikki", NOW);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.exceptions).toHaveLength(1);
    expect(findSubstitutes(r.state, v.id).candidates.length).toBeGreaterThan(0);
  });
});
