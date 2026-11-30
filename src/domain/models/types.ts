/**
 * Core domain model for Kotova SmartShift.
 *
 * Conventions used everywhere in the domain layer:
 * - Dates are ISO calendar dates (`YYYY-MM-DD`) without time zone. A cleaning
 *   company plans in local calendar days, so we deliberately avoid `Date`
 *   objects in stored data (no DST / time zone drift).
 * - Times of day are integer minutes since midnight (e.g. 8:30 = 510).
 * - Money is integer cents (excluding VAT) to avoid floating point errors.
 */

export const AREAS = [
  "tapiola",
  "matinkyla",
  "leppavaara",
  "westend",
  "kirkkonummi",
  "veikkola",
  "helsinki",
] as const;
export type Area = (typeof AREAS)[number];

export const SERVICE_TYPES = ["home_regular", "one_off", "move_out", "windows", "office"] as const;
/** Service type of a customer; doubles as the skill an employee needs to perform it. */
export type ServiceType = (typeof SERVICE_TYPES)[number];

export type Frequency = "weekly" | "biweekly" | "monthly" | "one_off";

/** ISO calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;
/** Minutes since midnight. */
export type Minutes = number;
/** Integer euro cents, excluding VAT. */
export type Cents = number;

export interface Employee {
  id: string;
  name: string;
  homeArea: Area;
  /** Earliest allowed visit start (minutes since midnight). */
  workStart: Minutes;
  /** Latest allowed visit end; a visit ending exactly here is allowed. */
  workEnd: Minutes;
  /** Max paid minutes per day, cleaning + travel. Welfare limit, never overridden for cost. */
  maxDailyMinutes: Minutes;
  /** ISO weekdays the employee works, 1 = Monday … 7 = Sunday. */
  workDays: number[];
  skills: ServiceType[];
  /** Hourly cost including employer side costs. */
  hourlyCostCents: Cents;
  /** Cost per driven kilometre (mileage allowance / car cost). */
  kmCostCents: Cents;
  active: boolean;
}

export type CustomerStatus = "active" | "paused" | "ended";

export interface Customer {
  id: string;
  name: string;
  area: Area;
  serviceType: ServiceType;
  frequency: Frequency;
  estimatedMinutes: Minutes;
  /** Price per visit excluding VAT. */
  priceCents: Cents;
  /** Consumables cost per visit. */
  suppliesCostCents: Cents;
  /** Time window in which visits must start and end. */
  windowStart: Minutes;
  windowEnd: Minutes;
  preferredEmployeeId: string | null;
  customerSince: IsoDate;
  status: CustomerStatus;
}

export const VISIT_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "cancelled",
  "needs_reassignment",
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export interface Visit {
  id: string;
  customerId: string;
  /**
   * Responsible employee. For `needs_reassignment` visits this is still the
   * original (absent) employee, so history is never lost.
   */
  employeeId: string;
  date: IsoDate;
  start: Minutes;
  end: Minutes;
  status: VisitStatus;
  /** Price snapshot at planning time; 0 for rework visits. */
  priceCents: Cents;
  /** Recorded actual working minutes, null until recorded. */
  actualMinutes: Minutes | null;
  /** True for a free re-do visit caused by a complaint. */
  isRework: boolean;
  /** Other direct costs (parking, special detergents …). */
  otherCostCents: Cents;
  cancelReason: string | null;
}

export interface Absence {
  id: string;
  employeeId: string;
  startDate: IsoDate;
  endDate: IsoDate;
  reason: string;
  createdAt: string;
}

export interface Complaint {
  id: string;
  customerId: string;
  date: IsoDate;
  description: string;
  /** Monetary compensation (credit note) given to the customer. */
  compensationCents: Cents;
  reworkVisitId: string | null;
}

export type ExceptionStatus = "open" | "waiting" | "resolved";

/** A visit that needs a supervisor decision because its employee is absent. */
export interface ExceptionCase {
  id: string;
  kind: "absence";
  visitId: string;
  absenceId: string;
  status: ExceptionStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolution: string | null;
}

export type LogEventType =
  | "visit_created"
  | "visit_updated"
  | "employee_changed"
  | "absence_reported"
  | "exception_resolved"
  | "exception_waiting"
  | "visit_cancelled"
  | "visit_started"
  | "visit_completed"
  | "actual_time_recorded"
  | "customer_updated"
  | "demo_reset";

export interface LogEntry {
  id: string;
  timestamp: string;
  type: LogEventType;
  /** Human readable target, e.g. "Käynti v-12 (As Oy Tapiolan Puisto)". */
  target: string;
  before: string | null;
  after: string | null;
  reason: string | null;
}

export interface NotificationDraft {
  id: string;
  createdAt: string;
  recipientType: "customer" | "employee";
  recipientName: string;
  subject: string;
  body: string;
  visitId: string;
}

export interface AppState {
  schemaVersion: number;
  /** The "today" of the demo world. */
  demoToday: IsoDate;
  employees: Employee[];
  customers: Customer[];
  visits: Visit[];
  absences: Absence[];
  complaints: Complaint[];
  exceptions: ExceptionCase[];
  log: LogEntry[];
  notifications: NotificationDraft[];
  /** Monotonic counter for deterministic id generation inside pure commands. */
  idCounter: number;
}

/** Subset of state the scheduling rules need; keeps rule functions easy to test. */
export type ScheduleContext = Pick<AppState, "employees" | "customers" | "visits" | "absences">;
