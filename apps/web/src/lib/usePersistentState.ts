import { useEffect, useState, useSyncExternalStore } from "react";
import { settings } from "./settings";

/**
 * useState that survives reloads: kept in this browser's storage and, for the settings
 * that follow the person, with their account (see settings.ts). A newer value arriving
 * from the account replaces the one on screen.
 */
export function usePersistentState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => settings.read(key, initial));
  useEffect(() => settings.subscribe(key, (v) => setValue(v as T)), [key]);
  useEffect(() => settings.write(key, value), [key, value]);
  return [value, setValue];
}

/** The id of the tune to reopen, where this browser has none of its own to show (see settings.ts). */
export function useTuneToRestore(): string | null {
  return useSyncExternalStore(settings.subscribeRestore, settings.restoreTune);
}
