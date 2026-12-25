/**
 * How the app is set up: the mix, the vibe, the piano style and the rest. Every setting is
 * kept in this browser's storage, on the device, and read back when the app opens.
 */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

class Settings {
  private values = new Map<string, unknown>();

  /** A setting's value when the app opens: what this browser has stored, or the default. */
  read<T>(key: string, initial: T): T {
    let value = initial;
    try {
      const raw = localStorage.getItem(`jcp:${key}`);
      if (raw) value = JSON.parse(raw) as T;
    } catch {
      /* storage missing or unreadable: the default */
    }
    this.values.set(key, value);
    return value;
  }

  /** Record a setting. Does nothing when the value is the one already held. */
  write(key: string, value: unknown): void {
    if (this.values.has(key) && same(this.values.get(key), value)) return;
    this.values.set(key, value);
    try {
      localStorage.setItem(`jcp:${key}`, JSON.stringify(value));
    } catch {
      /* storage full or disabled */
    }
  }
}

export const settings = new Settings();
