import { useSyncExternalStore } from "react";

/** A saved tune: the chart text plus how it was last played. */
export interface Tune {
  id: string;
  title: string;
  text: string;
  /** When it last changed (ms since 1970); the newer copy wins when two devices disagree. */
  updated: number;
  tempo?: number;
  feel?: string;
}

/**
 * Where the library lives right now.
 * - "device": only in this browser's storage.
 * - "connecting": asking for the account storage.
 * - "account": also kept with your Claude account, so other devices see it.
 * - "unreachable": the account storage isn't answering; changes wait on this device.
 */
export type LibraryStatus = "device" | "connecting" | "account" | "unreachable";

export interface LibraryState {
  tunes: Tune[];
  status: LibraryStatus;
  /** Set when a save to the account failed for a reason retrying won't fix. */
  problem: string | null;
}

// The parts of the artifact runtime's `db` and `user` capabilities used here.
interface Snapshot {
  id: string;
  data(): Record<string, unknown> | undefined;
}
interface QuerySnapshot {
  docs: Snapshot[];
  metadata: { fromCache: boolean };
}
interface Collection {
  doc(id: string): { set(data: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
  onSnapshot(next: (snap: QuerySnapshot) => void, error?: (e: { code: string; message: string }) => void): () => void;
}
interface Runtime {
  use(name: "db"): Promise<{ doc(path: string): { collection(path: string): Collection } } | null>;
  use(name: "user"): Promise<{ id(): Promise<string | null> } | null>;
}

const TUNES_KEY = "jcp:library";
const PENDING_KEY = "jcp:libraryPending";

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

/**
 * The tune library. Every change is written to this device at once. Where the
 * app runs as a claude.ai artifact it is also kept in the artifact's private
 * per-person storage, one document per tune, so it follows you between devices.
 * Changes made while that storage can't be reached are remembered and sent later.
 */
class Library {
  private state: LibraryState = { tunes: read<unknown[]>(TUNES_KEY, []).filter(isTune), status: "device", problem: null };
  /** What still has to reach the account storage, by tune id. */
  private pending: Record<string, "save" | "delete"> = read(PENDING_KEY, {});
  private listeners = new Set<() => void>();
  private collection: Collection | null = null;
  private writing = new Set<string>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    void this.connect();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  snapshot = (): LibraryState => this.state;

  private update(patch: Partial<LibraryState>): void {
    this.state = { ...this.state, ...patch };
    if (patch.tunes) write(TUNES_KEY, patch.tunes);
    this.listeners.forEach((fn) => fn());
  }

  private setPending(id: string, what: "save" | "delete" | null): void {
    if (what) this.pending[id] = what;
    else delete this.pending[id];
    write(PENDING_KEY, this.pending);
  }

  /** Add a tune or replace the one with the same id. */
  save(tune: Tune): void {
    const others = this.state.tunes.filter((t) => t.id !== tune.id);
    this.update({ tunes: [tune, ...others] });
    this.setPending(tune.id, "save");
    this.send(tune.id, 1200);
  }

  remove(id: string): void {
    this.update({ tunes: this.state.tunes.filter((t) => t.id !== id) });
    this.setPending(id, "delete");
    this.send(id, 0);
  }

  get(id: string | null): Tune | undefined {
    return id ? this.state.tunes.find((t) => t.id === id) : undefined;
  }

  private async connect(): Promise<void> {
    const runtime = (window as unknown as { claude?: Runtime }).claude;
    if (!runtime?.use) return;
    this.update({ status: "connecting" });
    try {
      const [db, user] = await Promise.all([runtime.use("db"), runtime.use("user")]);
      const uid = user ? await user.id() : null;
      if (!db || !uid) {
        this.update({ status: "device" });
        return;
      }
      // data/users/<id>/ is private to each person, the artifact's owner included.
      this.collection = db.doc(`data/users/${uid}/library`).collection("tunes");
    } catch {
      this.update({ status: "device" });
      return;
    }
    // If the store stays silent, say so, and keep listening: it answers when it can.
    const slow = setTimeout(() => this.state.status === "connecting" && this.update({ status: "unreachable" }), 10000);
    this.collection.onSnapshot(
      (snap) => {
        if (!snap.metadata.fromCache) clearTimeout(slow);
        this.merge(snap);
      },
      () => {
        clearTimeout(slow);
        this.collection = null;
        this.update({ status: "unreachable" });
      },
    );
  }

  /** Bring this device's copy in line with the account's, without losing unsent changes. */
  private merge(snap: QuerySnapshot): void {
    const cloud = new Map<string, Tune>();
    for (const d of snap.docs) {
      const data = d.data();
      if (isTune(data)) cloud.set(d.id, { ...data, id: d.id });
    }
    const definitive = !snap.metadata.fromCache;
    const next: Tune[] = [];
    let changed = false;
    for (const local of this.state.tunes) {
      const theirs = cloud.get(local.id);
      const mine = this.pending[local.id] === "save";
      if (!theirs) {
        // Saved here and not sent yet: keep. Otherwise it was deleted on another device
        // (only a complete answer from the store can tell us that).
        if (mine || !definitive) next.push(local);
        else changed = true;
      } else if (theirs.updated > local.updated) {
        next.push(theirs);
        changed = true;
        if (mine) this.setPending(local.id, null);
      } else next.push(local);
    }
    for (const [id, theirs] of cloud) {
      if (this.state.tunes.some((t) => t.id === id) || this.pending[id] === "delete") continue;
      next.push(theirs);
      changed = true;
    }
    if (changed) this.update({ tunes: next.sort((a, b) => b.updated - a.updated) });
    if (definitive) {
      if (this.state.status !== "account") this.update({ status: "account" });
      for (const id of Object.keys(this.pending)) this.send(id, 0);
    }
  }

  /** Send one tune's latest state to the account: one write at a time per tune, bursts of edits coalesced. */
  private send(id: string, delay: number): void {
    if (!this.collection) return;
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => void this.flush(id), delay),
    );
  }

  private async flush(id: string): Promise<void> {
    const collection = this.collection;
    const want = this.pending[id];
    if (!collection || !want || this.writing.has(id)) return;
    const tune = this.get(id);
    this.writing.add(id);
    let ok = true;
    try {
      if (want === "delete" || !tune) await collection.doc(id).delete();
      else await collection.doc(id).set(JSON.parse(JSON.stringify(tune)) as Record<string, unknown>); // plain JSON, no undefined
      if (this.state.problem) this.update({ problem: null });
    } catch (e) {
      ok = false;
      const code = (e as { code?: string } | null)?.code;
      // A full store or a refused write won't succeed on a retry; anything else is tried again later.
      if (code === "quota_exceeded") this.update({ problem: "Your account storage for this app is full. New tunes are kept on this device only." });
      else if (code === "invalid_argument") this.update({ problem: "This tune couldn't be saved to your account. It is kept on this device." });
    }
    this.writing.delete(id);
    if (!ok) return;
    const now = this.get(id);
    const unchanged = want === "delete" ? this.pending[id] === "delete" : this.pending[id] === "save" && now?.updated === tune?.updated;
    if (unchanged) this.setPending(id, null);
    else if (this.pending[id]) this.send(id, 300); // it changed while this write was on its way
  }
}

export const library = new Library();

export function useLibrary(): LibraryState {
  return useSyncExternalStore(library.subscribe, library.snapshot);
}
