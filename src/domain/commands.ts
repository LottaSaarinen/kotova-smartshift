import type { AppState, LogEntry, LogEventType, NotificationDraft, Visit } from "./models/types";
import { formatDateFi, formatTime, isDateInRange, isIsoDate } from "./time";
import { validateAssignment, type ValidationResult } from "./scheduling/validation";

/**
 * Commands: the only way the application changes state.
 *
 * Every command is a pure function `(state, input, now) => CommandResult`.
 * It never mutates its input, takes the current timestamp as a parameter
 * (deterministic tests) and runs `validateAssignment` before any change to a
 * visit's employee, date or time. The UI only calls commands and renders the
 * returned errors — it contains no business rules of its own.
 */

export type CommandResult =
  | { ok: true; state: AppState }
  | { ok: false; error: string; validation?: ValidationResult };

const fail = (error: string, validation?: ValidationResult): CommandResult => ({
  ok: false,
  error,
  ...(validation ? { validation } : {}),
});

/** Deterministic id generator; returns the id and the advanced counter. */
function nextId(state: AppState, prefix: string): [string, number] {
  const counter = state.idCounter + 1;
  return [`${prefix}-${counter}`, counter];
}

function logEntry(
  state: AppState,
  now: string,
  type: LogEventType,
  target: string,
  before: string | null,
  after: string | null,
  reason: string | null,
): [LogEntry, number] {
  const [id, counter] = nextId(state, "log");
  return [{ id, timestamp: now, type, target, before, after, reason }, counter];
}

/** Human-readable description of a visit for log entries and notifications. */
export function describeVisit(state: AppState, visit: Visit): string {
  const customer = state.customers.find((c) => c.id === visit.customerId);
  return `${customer?.name ?? visit.customerId} ${formatDateFi(visit.date)} ${formatTime(visit.start)}–${formatTime(visit.end)}`;
}

function employeeName(state: AppState, id: string): string {
  return state.employees.find((e) => e.id === id)?.name ?? id;
}

/** Appends a log entry and returns the new state (helper for command bodies). */
function withLog(
  state: AppState,
  now: string,
  type: LogEventType,
  target: string,
  before: string | null,
  after: string | null,
  reason: string | null,
): AppState {
  const [entry, idCounter] = logEntry(state, now, type, target, before, after, reason);
  return { ...state, idCounter, log: [entry, ...state.log] };
}

function replaceVisit(state: AppState, visit: Visit): AppState {
  return { ...state, visits: state.visits.map((v) => (v.id === visit.id ? visit : v)) };
}

// ---------------------------------------------------------------------------

export interface ReportAbsenceInput {
  employeeId: string;
  startDate: string;
  endDate: string;
  reason: string;
}

/**
 * Records an absence. Every planned visit of the employee inside the range
 * becomes `needs_reassignment` and gets an open exception case. The visit
 * keeps its original employee id so the history is preserved.
 */
export function reportAbsence(state: AppState, input: ReportAbsenceInput, now: string): CommandResult {
  if (!state.employees.some((e) => e.id === input.employeeId)) return fail("Työntekijää ei löydy.");
  if (!isIsoDate(input.startDate) || !isIsoDate(input.endDate)) return fail("Virheellinen päivämäärä.");
  if (input.endDate < input.startDate) return fail("Poissaolon loppupäivä ei voi olla ennen alkupäivää.");
  const reason = input.reason.trim() || "Ei syytä";
  const overlapping = state.absences.some(
    (a) => a.employeeId === input.employeeId && a.startDate <= input.endDate && input.startDate <= a.endDate,
  );
  if (overlapping) return fail("Työntekijällä on jo poissaolo tälle ajalle.");

  let [absenceId, idCounter] = nextId(state, "abs");
  let next: AppState = {
    ...state,
    idCounter,
    absences: [
      ...state.absences,
      { id: absenceId, employeeId: input.employeeId, startDate: input.startDate, endDate: input.endDate, reason, createdAt: now },
    ],
  };
  const name = employeeName(state, input.employeeId);
  next = withLog(next, now, "absence_reported", name, null, `${input.startDate}–${input.endDate}`, reason);

  const affected = next.visits.filter(
    (v) =>
      v.employeeId === input.employeeId &&
      v.status === "planned" &&
      isDateInRange(v.date, input.startDate, input.endDate),
  );
  for (const visit of affected) {
    next = replaceVisit(next, { ...visit, status: "needs_reassignment" });
    let exceptionId: string;
    [exceptionId, idCounter] = nextId(next, "exc");
    next = {
      ...next,
      idCounter,
      exceptions: [
        ...next.exceptions,
        { id: exceptionId, kind: "absence", visitId: visit.id, absenceId, status: "open", createdAt: now, resolvedAt: null, resolution: null },
      ],
    };
    next = withLog(next, now, "visit_updated", describeVisit(next, visit), "Suunniteltu", "Odottaa uudelleenjärjestelyä", `Poissaolo: ${name}`);
  }
  return { ok: true, state: next };
}

export interface AssignInput {
  visitId: string;
  employeeId: string;
  date: string;
  start: number;
  reason: string;
}

/**
 * Moves a visit to an employee / date / start time (duration is kept).
 * Used both for approving a substitute and for manual rescheduling.
 * Blocked when validation reports errors. Resolves a related open exception
 * and creates notification drafts for the customer and the new employee.
 */
export function assignVisit(state: AppState, input: AssignInput, now: string): CommandResult {
  const visit = state.visits.find((v) => v.id === input.visitId);
  if (!visit) return fail("Käyntiä ei löydy.");
  if (visit.status === "completed" || visit.status === "cancelled") {
    return fail("Suoritettua tai peruttua käyntiä ei voi siirtää.");
  }
  const end = input.start + (visit.end - visit.start);
  const validation = validateAssignment(state, {
    visitId: visit.id,
    customerId: visit.customerId,
    employeeId: input.employeeId,
    date: input.date,
    start: input.start,
    end,
  });
  if (!validation.valid) return fail("Muutos rikkoo aikataulusääntöjä.", validation);

  const updated: Visit = { ...visit, employeeId: input.employeeId, date: input.date, start: input.start, end, status: "planned" };
  let next = replaceVisit(state, updated);
  const before = `${employeeName(state, visit.employeeId)}, ${describeVisit(state, visit)}`;
  const after = `${employeeName(state, input.employeeId)}, ${describeVisit(next, updated)}`;
  const type: LogEventType = visit.employeeId !== input.employeeId ? "employee_changed" : "visit_updated";
  next = withLog(next, now, type, describeVisit(state, visit), before, after, input.reason || null);

  next = resolveExceptionsFor(next, visit.id, now, `Siirretty: ${after}`);
  next = addNotifications(next, updated, now);
  return { ok: true, state: next };
}

function resolveExceptionsFor(state: AppState, visitId: string, now: string, resolution: string): AppState {
  let next = state;
  for (const exc of state.exceptions.filter((e) => e.visitId === visitId && e.status !== "resolved")) {
    next = {
      ...next,
      exceptions: next.exceptions.map((e) => (e.id === exc.id ? { ...e, status: "resolved", resolvedAt: now, resolution } : e)),
    };
    next = withLog(next, now, "exception_resolved", `Poikkeama ${exc.id}`, "Avoin", "Ratkaistu", resolution);
  }
  return next;
}

/** Draft messages only — the demo never sends anything. */
function addNotifications(state: AppState, visit: Visit, now: string): AppState {
  const customer = state.customers.find((c) => c.id === visit.customerId);
  const employee = state.employees.find((e) => e.id === visit.employeeId);
  if (!customer || !employee) return state;
  const when = `${formatDateFi(visit.date)} klo ${formatTime(visit.start)}–${formatTime(visit.end)}`;
  let [id1, counter] = nextId(state, "ntf");
  const drafts: NotificationDraft[] = [
    {
      id: id1, createdAt: now, recipientType: "customer", recipientName: customer.name, visitId: visit.id,
      subject: "Siivouskäyntinne tiedot ovat muuttuneet",
      body: `Hei! Siivouskäyntinne ajankohta on ${when}. Siivoojananne toimii ${employee.name}. Ystävällisin terveisin, Kotova`,
    },
  ];
  const id2 = `ntf-${counter + 1}`;
  counter += 1;
  drafts.push({
    id: id2, createdAt: now, recipientType: "employee", recipientName: employee.name, visitId: visit.id,
    subject: "Uusi käynti työlistallasi",
    body: `Hei ${employee.name}! Sinulle on lisätty käynti: ${customer.name}, ${when}.`,
  });
  return { ...state, idCounter: counter, notifications: [...drafts, ...state.notifications] };
}

/** Cancels a visit (also resolves an open exception for it). Reason is required. */
export function cancelVisit(state: AppState, visitId: string, reason: string, now: string): CommandResult {
  const visit = state.visits.find((v) => v.id === visitId);
  if (!visit) return fail("Käyntiä ei löydy.");
  if (visit.status === "completed" || visit.status === "cancelled") return fail("Käyntiä ei voi enää perua.");
  if (!reason.trim()) return fail("Peruutuksen syy on pakollinen.");
  let next = replaceVisit(state, { ...visit, status: "cancelled", cancelReason: reason.trim() });
  next = withLog(next, now, "visit_cancelled", describeVisit(state, visit), visit.status, "cancelled", reason.trim());
  return { ok: true, state: resolveExceptionsFor(next, visitId, now, `Käynti peruttu: ${reason.trim()}`) };
}

/** Marks an exception as waiting (e.g. waiting for the customer's reply). */
export function markExceptionWaiting(state: AppState, exceptionId: string, note: string, now: string): CommandResult {
  const exc = state.exceptions.find((e) => e.id === exceptionId);
  if (!exc || exc.status === "resolved") return fail("Avointa poikkeamaa ei löydy.");
  let next: AppState = { ...state, exceptions: state.exceptions.map((e) => (e.id === exceptionId ? { ...e, status: "waiting" } : e)) };
  next = withLog(next, now, "exception_waiting", `Poikkeama ${exceptionId}`, exc.status, "waiting", note || null);
  return { ok: true, state: next };
}

/** Starts a planned visit. */
export function startVisit(state: AppState, visitId: string, now: string): CommandResult {
  const visit = state.visits.find((v) => v.id === visitId);
  if (!visit || visit.status !== "planned") return fail("Vain suunnitellun käynnin voi aloittaa.");
  const next = replaceVisit(state, { ...visit, status: "in_progress" });
  return { ok: true, state: withLog(next, now, "visit_started", describeVisit(state, visit), "planned", "in_progress", null) };
}

/**
 * Records actual working minutes and completes the visit. Actual time feeds
 * the profitability calculation (labour cost uses actual time when known).
 */
export function recordActualTime(state: AppState, visitId: string, minutes: number, now: string): CommandResult {
  const visit = state.visits.find((v) => v.id === visitId);
  if (!visit) return fail("Käyntiä ei löydy.");
  if (visit.status === "cancelled" || visit.status === "needs_reassignment") {
    return fail("Peruttuun tai uudelleenjärjestelyä odottavaan käyntiin ei voi kirjata aikaa.");
  }
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 16 * 60) return fail("Työajan on oltava 1–960 minuuttia.");
  const next = replaceVisit(state, { ...visit, actualMinutes: minutes, status: "completed" });
  return {
    ok: true,
    state: withLog(next, now, "actual_time_recorded", describeVisit(state, visit), visit.actualMinutes?.toString() ?? null, `${minutes} min`, null),
  };
}

/** Updates a customer's price per visit (affects future visits' price snapshot). */
export function updateCustomerPrice(state: AppState, customerId: string, priceCents: number, now: string): CommandResult {
  const customer = state.customers.find((c) => c.id === customerId);
  if (!customer) return fail("Asiakasta ei löydy.");
  if (!Number.isInteger(priceCents) || priceCents < 0) return fail("Virheellinen hinta.");
  let next: AppState = {
    ...state,
    customers: state.customers.map((c) => (c.id === customerId ? { ...c, priceCents } : c)),
    // Only future planned visits get the new price; history is never rewritten.
    visits: state.visits.map((v) =>
      v.customerId === customerId && v.status === "planned" && !v.isRework && v.date >= state.demoToday ? { ...v, priceCents } : v,
    ),
  };
  next = withLog(next, now, "customer_updated", customer.name, `${customer.priceCents / 100} €`, `${priceCents / 100} €`, "Hinnanmuutos");
  return { ok: true, state: next };
}

/**
 * Employee obstacle for a single visit (e.g. car broke down). Unlike a
 * customer cancellation, the visit is still owed to the customer: it moves to
 * `needs_reassignment` and gets an open exception, so it appears in the
 * substitute search. A customer cancellation uses `cancelVisit`, which frees
 * the employee's capacity (cancelled visits never occupy time or routes).
 */
export function reportEmployeeObstacle(state: AppState, visitId: string, reason: string, now: string): CommandResult {
  const visit = state.visits.find((v) => v.id === visitId);
  if (!visit || visit.status !== "planned") return fail("Vain suunnitellulle käynnille voi ilmoittaa esteen.");
  if (!reason.trim()) return fail("Esteen syy on pakollinen.");
  let next = replaceVisit(state, { ...visit, status: "needs_reassignment" });
  const [exceptionId, idCounter] = nextId(next, "exc");
  next = {
    ...next,
    idCounter,
    exceptions: [
      ...next.exceptions,
      { id: exceptionId, kind: "absence", visitId, absenceId: "", status: "open", createdAt: now, resolvedAt: null, resolution: null },
    ],
  };
  return { ok: true, state: withLog(next, now, "visit_updated", describeVisit(state, visit), "Suunniteltu", "Odottaa uudelleenjärjestelyä", `Työntekijän este: ${reason.trim()}`) };
}
