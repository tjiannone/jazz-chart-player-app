import { useSyncExternalStore } from "react";

/** A saved tune: the chart text plus how it was last played. */
export interface Tune {
  id: string;
  title: string;
  text: string;
  /** When it last changed (ms since 1970). */
  updated: number;
  tempo?: number;
  feel?: string;
}

export interface LibraryState {
  tunes: Tune[];
}

const TUNES_KEY = "jcp:library";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or disabled */
  }
}

const isTune = (d: unknown): d is Tune => {
  const t = d as Tune | undefined;
  return !!t && typeof t.id === "string" && typeof t.text === "string" && typeof t.title === "string" && typeof t.updated === "number";
};

export function newTuneId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** The tune library, kept in this browser's storage on the device. Every change is written at once. */
class Library {
  private state: LibraryState = { tunes: read<unknown[]>(TUNES_KEY, []).filter(isTune) };
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  snapshot = (): LibraryState => this.state;

  private update(tunes: Tune[]): void {
    this.state = { tunes };
    write(TUNES_KEY, tunes);
    this.listeners.forEach((fn) => fn());
  }

  /** Add a tune or replace the one with the same id. */
  save(tune: Tune): void {
    this.update([tune, ...this.state.tunes.filter((t) => t.id !== tune.id)]);
  }

  remove(id: string): void {
    this.update(this.state.tunes.filter((t) => t.id !== id));
  }

  get(id: string | null): Tune | undefined {
    return id ? this.state.tunes.find((t) => t.id === id) : undefined;
  }
}

export const library = new Library();

export function useLibrary(): LibraryState {
  return useSyncExternalStore(library.subscribe, library.snapshot);
}
