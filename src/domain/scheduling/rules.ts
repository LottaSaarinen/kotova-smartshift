/**
 * Tunable scheduling rules of the demo. Centralised so that the validation
 * engine, the substitute scoring and the documentation refer to one source.
 */
export const SCHEDULING_RULES = {
  /** If a day's paid time exceeds this, the employee should get a break. */
  breakRequiredAfterMinutes: 6 * 60,
  /** Minimum idle gap (after travel) that counts as a break. */
  minBreakMinutes: 30,
  /** Utilisation above this ratio yields a workload warning. */
  highUtilizationRatio: 0.9,
  /** Step used when searching alternative start times. */
  slotSearchStepMinutes: 15,
  /** Free gaps shorter than this are not shown as "free time". */
  minFreeSlotMinutes: 30,
} as const;
