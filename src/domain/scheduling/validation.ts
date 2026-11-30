import type { IsoDate, ScheduleContext } from "../models/types";
import { SERVICE_TYPE_LABELS } from "../models/labels";
import { formatTime, isDateInRange, isoWeekday, rangesOverlap } from "../time";
import { getEmployeeDayVisits, summarizeStops, toStops } from "./dayRoute";
import { getTravel } from "./travel";
import { SCHEDULING_RULES } from "./rules";

/**
 * Schedule validation engine.
 *
 * Every command that creates or changes a visit's employee, date or time
 * calls `validateAssignment` (see domain/commands.ts) — the UI only displays
 * its result. Rules are evaluated independently so the supervisor sees all
 * problems at once, not just the first one.
 *
 * Severity:
 * - `error`   blocks saving (would break law-like rules, double-book a person
 *              or break the customer contract).
 * - `warning` informs but allows saving (e.g. missing break, unfamiliar employee).
 */

export type IssueCode =
  | "UNKNOWN_EMPLOYEE"
  | "UNKNOWN_CUSTOMER"
  | "INVALID_TIME"
  | "EMPLOYEE_INACTIVE"
  | "NOT_A_WORKDAY"
  | "EMPLOYEE_ABSENT"
  | "MISSING_SKILL"
  | "OUTSIDE_CUSTOMER_WINDOW"
  | "OUTSIDE_WORKING_HOURS"
  | "OVERLAP"
  | "TRAVEL_FROM_PREVIOUS"
  | "TRAVEL_TO_NEXT"
  | "DAILY_LIMIT_EXCEEDED"
  | "BREAK_RULE"
  | "HIGH_UTILIZATION"
  | "NOT_PREFERRED_EMPLOYEE";

export interface ValidationIssue {
  code: IssueCode;
  severity: "error" | "warning";
  message: string;
  /** Optional concrete fix, e.g. the earliest feasible start time. */
  suggestion?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface AssignmentProposal {
  /** Existing visit being changed (excluded from conflict checks), or null for a new visit. */
  visitId: string | null;
  customerId: string;
  employeeId: string;
  date: IsoDate;
  start: number;
  end: number;
}

/** Validates placing a visit for an employee at a given date and time. Pure function. */
export function validateAssignment(
  ctx: ScheduleContext,
  proposal: AssignmentProposal,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const error = (code: IssueCode, message: string, suggestion?: string) =>
    issues.push({ code, severity: "error", message, ...(suggestion ? { suggestion } : {}) });
  const warn = (code: IssueCode, message: string) =>
    issues.push({ code, severity: "warning", message });

  const employee = ctx.employees.find((e) => e.id === proposal.employeeId);
  const customer = ctx.customers.find((c) => c.id === proposal.customerId);
  if (!employee) error("UNKNOWN_EMPLOYEE", "Työntekijää ei löydy.");
  if (!customer) error("UNKNOWN_CUSTOMER", "Asiakasta ei löydy.");
  if (proposal.end <= proposal.start) {
    error("INVALID_TIME", "Lopetusajan on oltava aloitusajan jälkeen.");
  }
  if (!employee || !customer || proposal.end <= proposal.start) return finalize(issues);

  // --- Availability --------------------------------------------------------
  if (!employee.active) error("EMPLOYEE_INACTIVE", `${employee.name} ei ole aktiivinen työntekijä.`);
  if (!employee.workDays.includes(isoWeekday(proposal.date))) {
    error("NOT_A_WORKDAY", `${employee.name} ei työskentele tänä viikonpäivänä.`);
  }
  const absence = ctx.absences.find(
    (a) => a.employeeId === employee.id && isDateInRange(proposal.date, a.startDate, a.endDate),
  );
  if (absence) {
    error("EMPLOYEE_ABSENT", `${employee.name} on poissa (${absence.reason}).`);
  }

  // --- Skill and contract --------------------------------------------------
  if (!employee.skills.includes(customer.serviceType)) {
    error(
      "MISSING_SKILL",
      `${employee.name} ei ole perehdytetty palveluun "${SERVICE_TYPE_LABELS[customer.serviceType]}".`,
    );
  }
  if (proposal.start < customer.windowStart || proposal.end > customer.windowEnd) {
    error(
      "OUTSIDE_CUSTOMER_WINDOW",
      `Käynnin on mahduttava asiakkaan aikaikkunaan ${formatTime(customer.windowStart)}–${formatTime(customer.windowEnd)}.`,
    );
  }
  // A visit ending exactly at workEnd is allowed (inclusive boundary).
  if (proposal.start < employee.workStart || proposal.end > employee.workEnd) {
    error(
      "OUTSIDE_WORKING_HOURS",
      `Käynti ylittää työntekijän työajan ${formatTime(employee.workStart)}–${formatTime(employee.workEnd)}.`,
    );
  }

  // --- Conflicts with the employee's other visits --------------------------
  const others = getEmployeeDayVisits(ctx, employee.id, proposal.date, proposal.visitId);
  const otherStops = toStops(ctx, others);
  for (const stop of otherStops) {
    if (rangesOverlap(proposal.start, proposal.end, stop.start, stop.end)) {
      error(
        "OVERLAP",
        `Päällekkäinen käynti ${formatTime(stop.start)}–${formatTime(stop.end)}.`,
      );
    }
  }
  const nonOverlapping = otherStops.filter(
    (s) => !rangesOverlap(proposal.start, proposal.end, s.start, s.end),
  );
  const previous = nonOverlapping.filter((s) => s.end <= proposal.start).at(-1);
  const next = nonOverlapping.find((s) => s.start >= proposal.end);
  if (previous) {
    const travel = getTravel(previous.area, customer.area).minutes;
    const earliest = previous.end + travel;
    if (earliest > proposal.start) {
      error(
        "TRAVEL_FROM_PREVIOUS",
        `Siirtymäaika edellisestä kohteesta ei riitä (tarvitaan ${travel} min, käytettävissä ${proposal.start - previous.end} min).`,
        `Aikaisin mahdollinen aloitus ${formatTime(earliest)}.`,
      );
    }
  }
  if (next) {
    const travel = getTravel(customer.area, next.area).minutes;
    const latestEnd = next.start - travel;
    if (proposal.end > latestEnd) {
      error(
        "TRAVEL_TO_NEXT",
        `Siirtymäaika seuraavaan kohteeseen ei riitä (tarvitaan ${travel} min, käytettävissä ${next.start - proposal.end} min).`,
        `Käynnin on päätyttävä viimeistään ${formatTime(latestEnd)}.`,
      );
    }
  }

  // --- Daily workload (welfare limits come before cost) --------------------
  const summary = summarizeStops(employee, [
    ...otherStops,
    { visitId: proposal.visitId ?? "__proposal__", area: customer.area, start: proposal.start, end: proposal.end },
  ]);
  if (summary.totalMinutes > employee.maxDailyMinutes) {
    error(
      "DAILY_LIMIT_EXCEEDED",
      `Päivän kokonaistyöaika ${summary.totalMinutes} min ylittäisi enimmäismäärän ${employee.maxDailyMinutes} min.`,
    );
  } else if (summary.utilization > SCHEDULING_RULES.highUtilizationRatio) {
    warn("HIGH_UTILIZATION", `Päivän käyttöaste nousee ${Math.round(summary.utilization * 100)} %:iin.`);
  }
  if (summary.missingBreak) {
    warn("BREAK_RULE", "Yli 6 tunnin päivään ei jää vähintään 30 minuutin taukoa.");
  }
  if (customer.preferredEmployeeId && customer.preferredEmployeeId !== employee.id) {
    warn("NOT_PREFERRED_EMPLOYEE", "Työntekijä ei ole asiakkaalle tuttu.");
  }

  return finalize(issues);
}

function finalize(issues: ValidationIssue[]): ValidationResult {
  const errors = issues.filter((i) => i.severity === "error");
  return { valid: errors.length === 0, errors, warnings: issues.filter((i) => i.severity === "warning") };
}
