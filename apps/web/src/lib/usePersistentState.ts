import { useEffect, useState } from "react";
import { settings } from "./settings";

/** useState that survives reloads: kept in this browser's storage (see settings.ts). */
export function usePersistentState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => settings.read(key, initial));
  useEffect(() => settings.write(key, value), [key, value]);
  return [value, setValue];
}
