import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AppState } from "@/domain/models/types";
import type { CommandResult } from "@/domain/commands";
import { createDemoState } from "@/domain/demoData";
import { loadState, saveState } from "./storage";

/**
 * Holds the app state in React and persists it to LocalStorage.
 * The server render uses the demo seed; the browser swaps in stored data
 * after mount (avoids reading localStorage during SSR).
 */
interface AppStateContextValue {
  state: AppState;
  /** Runs a command; applies and persists its state when ok. */
  run: (command: (state: AppState, now: string) => CommandResult) => CommandResult;
  resetDemo: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(createDemoState);
  const stateRef = useRef(state);
  const loaded = useRef(false);

  useEffect(() => {
    const stored = loadState(window.localStorage);
    stateRef.current = stored;
    setState(stored);
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (loaded.current) saveState(window.localStorage, state);
  }, [state]);

  const run = useCallback<AppStateContextValue["run"]>((command) => {
    const result = command(stateRef.current, new Date().toISOString());
    if (result.ok) {
      stateRef.current = result.state;
      setState(result.state);
    }
    return result;
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = createDemoState();
    stateRef.current = fresh;
    setState(fresh);
  }, []);

  return <AppStateContext.Provider value={{ state, run, resetDemo }}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error("useAppState must be used inside AppStateProvider");
  return ctx;
}
