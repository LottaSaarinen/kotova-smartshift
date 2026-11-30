import type { IsoDate, ScheduleContext } from "../models/types";
import { rangesOverlap } from "../time";
import { getEmployeeDayVisits, toStops } from "./dayRoute";
import { getTravel } from "./travel";

/**
 * Detects conflicts that already exist in the schedule (e.g. data imported
 * from a previous system, or created before an absence was reported).
 * New conflicts cannot be created through the app because every command
 * validates first; this scanner makes legacy problems visible.
 */
export interface ScheduleConflict {
  kind: "overlap" | "short_travel";
  employeeId: string;
  date: IsoDate;
  visitIds: [string, string];
  /** Missing minutes (short travel) or overlapping minutes. */
  minutes: number;
}

export function detectScheduleConflicts(
  ctx: ScheduleContext,
  fromDate: IsoDate,
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  const keys = new Set(
    ctx.visits
      .filter((v) => v.date >= fromDate && (v.status === "planned" || v.status === "in_progress"))
      .map((v) => `${v.employeeId}|${v.date}`),
  );
  for (const key of [...keys].sort()) {
    const [employeeId = "", date = ""] = key.split("|");
    const visits = getEmployeeDayVisits(ctx, employeeId, date).filter((v) => v.status !== "completed");
    const stops = toStops(ctx, visits);
    for (let i = 1; i < stops.length; i++) {
      const prev = stops[i - 1]!;
      const next = stops[i]!;
      if (rangesOverlap(prev.start, prev.end, next.start, next.end)) {
        conflicts.push({ kind: "overlap", employeeId, date, visitIds: [prev.visitId, next.visitId], minutes: prev.end - next.start });
        continue;
      }
      const needed = getTravel(prev.area, next.area).minutes;
      const available = next.start - prev.end;
      if (available < needed) {
        conflicts.push({ kind: "short_travel", employeeId, date, visitIds: [prev.visitId, next.visitId], minutes: needed - available });
      }
    }
  }
  return conflicts;
}
