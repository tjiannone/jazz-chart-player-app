import { useEffect, useState } from "react";

/** useState that survives reloads (localStorage). */
export function usePersistentState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`jcp:${key}`);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(`jcp:${key}`, JSON.stringify(value));
    } catch {
      /* storage full or disabled: ignore */
    }
  }, [key, value]);
  return [value, setValue];
}
