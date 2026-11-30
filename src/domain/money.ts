import type { Cents, Minutes } from "./models/types";

/**
 * Money helpers. Amounts are integer cents; every multiplication by a
 * fractional factor is rounded once at the point where it happens, so sums of
 * rounded parts are always integers and reproducible.
 */

/** Labour cost of `minutes` at an hourly rate, rounded to the nearest cent. */
export function laborCost(minutes: Minutes, hourlyCents: Cents): Cents {
  return Math.round((minutes * hourlyCents) / 60);
}

export function scaleCents(cents: Cents, factor: number): Cents {
  return Math.round(cents * factor);
}

const EURO_FORMAT = new Intl.NumberFormat("fi-FI", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const EURO_FORMAT_PRECISE = new Intl.NumberFormat("fi-FI", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatEuro(cents: Cents, precise = false): string {
  return (precise ? EURO_FORMAT_PRECISE : EURO_FORMAT).format(cents / 100);
}

/** Parses user input like "149,90" or "150" to cents; null when invalid or negative. */
export function parseEuroInput(value: string): Cents | null {
  const normalized = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

export function formatPercent(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${value.toLocaleString("fi-FI", { maximumFractionDigits: digits, minimumFractionDigits: digits })} %`;
}
