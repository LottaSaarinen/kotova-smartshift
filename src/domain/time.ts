import type { IsoDate, Minutes } from "./models/types";

/**
 * Date and time helpers. All calendar arithmetic is done in UTC on purpose:
 * an ISO date string represents a local calendar day, and doing the math in
 * UTC guarantees that adding days never skips or repeats a day because of DST.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
export const MINUTES_PER_DAY = 24 * 60;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toUtcDate(date: IsoDate): Date {
  if (!isIsoDate(date)) throw new Error(`Invalid ISO date: ${date}`);
  return new Date(`${date}T00:00:00Z`);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = toUtcDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: IsoDate): number {
  const day = toUtcDate(date).getUTCDay();
  return day === 0 ? 7 : day;
}

export function isWeekend(date: IsoDate): boolean {
  return isoWeekday(date) >= 6;
}

/** Adds working days (Mon–Fri). Negative values move backwards. */
export function addWorkingDays(date: IsoDate, days: number): IsoDate {
  let current = date;
  let remaining = Math.abs(days);
  const step = days >= 0 ? 1 : -1;
  while (remaining > 0) {
    current = addDays(current, step);
    if (!isWeekend(current)) remaining -= 1;
  }
  return current;
}

/** Inclusive day difference `to - from`. */
export function diffDays(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / 86_400_000);
}

export function isDateInRange(date: IsoDate, from: IsoDate, to: IsoDate): boolean {
  return date >= from && date <= to; // ISO strings compare lexicographically
}

/** Converts a JS Date to the local calendar date. Only used at the app boundary. */
export function toLocalIsoDate(date: Date): IsoDate {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatTime(minutes: Minutes): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Parses `HH:MM`; returns null for invalid input instead of throwing (user input). */
export function parseTime(value: string): Minutes | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatDuration(minutes: Minutes): string {
  const rounded = Math.round(minutes);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

const WEEKDAY_SHORT_FI = ["ma", "ti", "ke", "to", "pe", "la", "su"];

export function formatDateFi(date: IsoDate): string {
  const [y, m, d] = date.split("-");
  return `${WEEKDAY_SHORT_FI[isoWeekday(date) - 1] ?? ""} ${Number(d)}.${Number(m)}.${y}`;
}

export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}
