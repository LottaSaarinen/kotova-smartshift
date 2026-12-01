import type { AppState } from "@/domain/models/types";
import { SCHEMA_VERSION, createDemoState } from "@/domain/demoData";

/**
 * Versioned LocalStorage persistence. Stored data with a different schema
 * version or an unreadable shape is discarded and the demo is reseeded —
 * acceptable for a demo; a real product would migrate instead.
 */
export const STORAGE_KEY = "kotova-smartshift";

type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadState(storage: KeyValueStore): AppState {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return createDemoState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (parsed.schemaVersion !== SCHEMA_VERSION || !Array.isArray(parsed.visits) || !Array.isArray(parsed.customers)) {
      return createDemoState();
    }
    return parsed as AppState;
  } catch {
    return createDemoState();
  }
}

export function saveState(storage: KeyValueStore, state: AppState): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}
