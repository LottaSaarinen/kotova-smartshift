import type { Area } from "../models/types";

/**
 * Fictional travel matrix between service areas.
 *
 * Values are rough, hand-made estimates of car travel in normal daytime
 * traffic (minutes, kilometres). They are NOT real routing data; replacing
 * this module with a routing API would not affect the callers, which only
 * depend on `getTravel`.
 *
 * Travel inside the same area is a fixed 10 min / 4 km (parking, moving
 * between buildings).
 */
export interface TravelEstimate {
  minutes: number;
  km: number;
}

export const SAME_AREA_TRAVEL: TravelEstimate = { minutes: 10, km: 4 };

type PairKey = `${Area}|${Area}`;

const MATRIX: Partial<Record<PairKey, TravelEstimate>> = {
  "tapiola|matinkyla": { minutes: 10, km: 5 },
  "tapiola|leppavaara": { minutes: 15, km: 8 },
  "tapiola|westend": { minutes: 8, km: 4 },
  "tapiola|kirkkonummi": { minutes: 30, km: 25 },
  "tapiola|veikkola": { minutes: 30, km: 24 },
  "tapiola|helsinki": { minutes: 20, km: 12 },
  "matinkyla|leppavaara": { minutes: 18, km: 11 },
  "matinkyla|westend": { minutes: 10, km: 5 },
  "matinkyla|kirkkonummi": { minutes: 25, km: 20 },
  "matinkyla|veikkola": { minutes: 30, km: 25 },
  "matinkyla|helsinki": { minutes: 25, km: 16 },
  "leppavaara|westend": { minutes: 18, km: 10 },
  "leppavaara|kirkkonummi": { minutes: 30, km: 26 },
  "leppavaara|veikkola": { minutes: 25, km: 20 },
  "leppavaara|helsinki": { minutes: 20, km: 12 },
  "westend|kirkkonummi": { minutes: 28, km: 23 },
  "westend|veikkola": { minutes: 32, km: 27 },
  "westend|helsinki": { minutes: 22, km: 13 },
  "kirkkonummi|veikkola": { minutes: 20, km: 16 },
  "kirkkonummi|helsinki": { minutes: 40, km: 35 },
  "veikkola|helsinki": { minutes: 40, km: 34 },
};

/** Symmetric lookup of the travel estimate between two areas. */
export function getTravel(from: Area, to: Area): TravelEstimate {
  if (from === to) return SAME_AREA_TRAVEL;
  const estimate = MATRIX[`${from}|${to}`] ?? MATRIX[`${to}|${from}`];
  if (!estimate) throw new Error(`Travel matrix is missing pair ${from}–${to}`);
  return estimate;
}
