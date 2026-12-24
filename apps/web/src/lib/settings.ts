/**
 * How the app is set up: the mix, the vibe, the piano style and the rest.
 *
 * Every setting is kept in this browser's storage. That alone is not enough where the
 * app runs as a claude.ai artifact: a viewer's storage may be missing, and the page is
 * reloaded whenever a new version of it is put up, so a mix set a minute ago could be
 * back at its defaults without a word. There the settings are also kept with the
 * person's Claude account, in one private document, and brought back when the page
 * opens. Each setting carries the time it was last changed; the newer copy wins.
 */

// The parts of the artifact runtime's `db` and `user` capabilities used here.
interface DocSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean };
}
interface Doc {
  set(data: Record<string, unknown>): Promise<void>;
  onSnapshot(next: (snap: DocSnapshot) => void, error?: (e: unknown) => void): () => void;
}
interface Runtime {
  use(name: "db"): Promise<{ doc(path: string): Doc } | null>;
  use(name: "user"): Promise<{ id(): Promise<string | null> } | null>;
}

/**
 * The settings that follow the person. The chart lives in the tune library, and so do a
 * tune's tempo and feel: those are not here, or the tempo set on one device would be
 * written into whatever tune happened to be open on another.
 */
const FOLLOWS = new Set([
  "levels", "mute", "vibe", "warble", "vinyl", "vibeSounds", "harmony", "drums", "drumFills", "functionMarks", "functionStyle", "bassStyle", "comping", "backing", "leadSound", "melodySound",
  "showDegrees", "swing", "countIn", "shortsView", "sheetLayout", "pageKeys", "sheetZoom", "improv", "mode", "keyboardParts",
  "currentTune",
]);
const STAMPS_KEY = "jcp:settingsStamps";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether a value from the account can stand in for this setting: the same kind of thing, with the parts the app expects. */
function fits(model: unknown, value: unknown): boolean {
  if (value === undefined) return false;
  // A setting that may be empty (no swing chosen, no tune open) takes any plain value.
  if (model === null) return value === null || typeof value !== "object";
  if (value === null) return false;
  if (typeof model !== typeof value || Array.isArray(model) !== Array.isArray(value)) return false;
  if (typeof model !== "object" || Array.isArray(model)) return true;
  const want = model as Record<string, unknown>;
  const got = value as Record<string, unknown>;
  return Object.keys(want).every((k) => k in got && typeof got[k] === typeof want[k]);
}

class Settings {
  private values = new Map<string, unknown>();
  private defaults = new Map<string, unknown>();
  /** What this browser had stored when the page opened. */
  private local = new Set<string>();
  /** When each setting was last changed (ms since 1970). */
  private stamps: Record<string, number> = {};
  private listeners = new Map<string, Set<(value: unknown) => void>>();

  private doc: Doc | null = null;
  private remote: { v: Record<string, unknown>; t: Record<string, number> } = { v: {}, t: {} };
  /** The account has given a complete answer: only then is anything written to it. */
  private answered = false;
  private dirty = false;
  private writing = false;
  private retries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private tune: string | null = null;
  private tuneListeners = new Set<() => void>();

  constructor() {
    try {
      this.stamps = JSON.parse(localStorage.getItem(STAMPS_KEY) ?? "{}") as Record<string, number>;
    } catch {
      this.stamps = {};
    }
    void this.connect();
  }

  /** A setting's value when the page opens: what this browser has stored, or the default. */
  read<T>(key: string, initial: T): T {
    let value = initial;
    try {
      const raw = localStorage.getItem(`jcp:${key}`);
      if (raw) {
        value = JSON.parse(raw) as T;
        this.local.add(key);
        // Stored before settings were stamped: old, but the person's own, so it counts over nothing at all.
        if (FOLLOWS.has(key) && !this.stamps[key]) this.stamps[key] = 1;
      }
    } catch {
      /* storage missing or unreadable: the default */
    }
    this.defaults.set(key, initial);
    // A value that came from the account before this setting was first read.
    if (this.values.has(key) && !this.local.has(key) && fits(initial, this.values.get(key))) return this.values.get(key) as T;
    this.values.set(key, value);
    return value;
  }

  /** Record a setting. Does nothing when the value is the one already held. */
  write(key: string, value: unknown): void {
    if (this.values.has(key) && same(this.values.get(key), value)) return;
    this.values.set(key, value);
    this.store(`jcp:${key}`, value);
    if (!FOLLOWS.has(key)) return;
    this.stamps[key] = Date.now();
    this.store(STAMPS_KEY, this.stamps);
    this.dirty = true;
    this.retries = 0;
    this.schedule(900);
  }

  subscribe(key: string, fn: (value: unknown) => void): () => void {
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key)!.add(fn);
    return () => this.listeners.get(key)?.delete(fn);
  }

  /**
   * The tune that was open last time, when this browser remembers nothing of its own
   * (a fresh viewer, or one that keeps no storage). It is offered rather than set: the
   * app has to open the tune, chart and all, not just point at it.
   */
  restoreTune = (): string | null => this.tune;
  subscribeRestore = (fn: () => void): (() => void) => {
    this.tuneListeners.add(fn);
    return () => this.tuneListeners.delete(fn);
  };
  doneRestoring(): void {
    if (this.tune === null) return;
    this.tune = null;
    this.tuneListeners.forEach((fn) => fn());
  }

  private store(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or disabled */
    }
  }

  private async connect(): Promise<void> {
    const runtime = (window as unknown as { claude?: Runtime }).claude;
    if (!runtime?.use) return;
    try {
      const [db, user] = await Promise.all([runtime.use("db"), runtime.use("user")]);
      const uid = user ? await user.id() : null;
      if (!db || !uid) return;
      // data/users/<id>/ is private to each person, the artifact's owner included.
      this.doc = db.doc(`data/users/${uid}/settings`);
      this.doc.onSnapshot(
        (snap) => this.merge(snap),
        () => {
          this.doc = null;
        },
      );
    } catch {
      this.doc = null;
    }
  }

  /** Take from the account whatever is newer there, and note what is newer here. */
  private merge(snap: DocSnapshot): void {
    const data = snap.exists ? snap.data() : undefined;
    const v = (data?.v && typeof data.v === "object" ? data.v : {}) as Record<string, unknown>;
    const t = (data?.t && typeof data.t === "object" ? data.t : {}) as Record<string, number>;
    this.remote = { v: { ...v }, t: { ...t } };
    let stamped = false;
    for (const key of FOLLOWS) {
      if (!(key in v)) continue;
      const theirs = Number(t[key]) || 0;
      if (theirs <= (this.stamps[key] ?? 0)) continue;
      if (key === "currentTune") {
        // Only a browser that holds neither a tune nor a chart of its own takes up the last one.
        if (typeof v[key] === "string" && !this.local.has("currentTune") && !this.local.has("chartText") && this.values.get("currentTune") == null) {
          this.tune = v[key];
          this.tuneListeners.forEach((fn) => fn());
        }
        continue;
      }
      if (this.defaults.has(key) && !fits(this.defaults.get(key), v[key])) continue;
      this.values.set(key, v[key]);
      this.store(`jcp:${key}`, v[key]);
      this.stamps[key] = theirs;
      stamped = true;
      this.listeners.get(key)?.forEach((fn) => fn(v[key]));
    }
    if (stamped) this.store(STAMPS_KEY, this.stamps);
    if (snap.metadata.fromCache) return;
    this.answered = true;
    // Anything changed here that the account hasn't got yet (set while it couldn't be reached, or before it was used).
    if ([...FOLLOWS].some((key) => (this.stamps[key] ?? 0) > (Number(t[key]) || 0) && this.values.has(key))) this.dirty = true;
    if (this.dirty) this.schedule(300);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  /** Send the settings to the account: one write at a time, and only when something changed. */
  private async flush(): Promise<void> {
    if (!this.doc || !this.answered || this.writing || !this.dirty) return;
    const v = { ...this.remote.v };
    const t = { ...this.remote.t };
    for (const key of FOLLOWS) {
      const mine = this.stamps[key] ?? 0;
      if (!mine || mine < (Number(t[key]) || 0) || !this.values.has(key)) continue;
      v[key] = this.values.get(key);
      t[key] = mine;
    }
    this.writing = true;
    this.dirty = false;
    try {
      await this.doc.set(JSON.parse(JSON.stringify({ v, t })) as Record<string, unknown>); // plain JSON, no undefined
      this.remote = { v, t };
      this.retries = 0;
    } catch {
      // Tried again a few times, then left until the next change.
      this.dirty = true;
      this.retries++;
    }
    this.writing = false;
    if (this.dirty && this.retries < 4) this.schedule(this.retries ? 15000 : 600);
  }
}

export const settings = new Settings();
