import { memo, useRef } from "react";
import { pcToName, type GuideNote, type NoteGuide } from "@jcp/core";

export type KeyboardView = "keys" | "pads";

/** A part of the band whose notes a keyboard can show as they sound. */
export type KeyboardPart = "melody" | "keys" | "bass";
export const KEYBOARD_PARTS: { id: KeyboardPart; label: string; hint: string }[] = [
  { id: "melody", label: "Melody", hint: "The melody note sounding" },
  { id: "keys", label: "Keys", hint: "The chords the piano is comping" },
  { id: "bass", label: "Bass", hint: "The bass note sounding" },
];

/** One keyboard on the screen: a part's notes as they sound, in that part's own register. */
export interface KeyboardRow {
  /** Whose notes it shows; null for the plain keyboard with no part marked. */
  part: KeyboardPart | null;
  guide: NoteGuide | null;
  /** Lowest note shown (a white key) and how many octaves. */
  low: number;
  octaves: number;
  /** The part's notes sounding now. */
  now: number[];
  /** Whether a sounding key says what it is against the chord even where the level leaves it unlit. */
  labelNow: boolean;
}

/** What a key under a finger is lit in: a right note, a wrong one, or simply a key played. */
export type KeyTone = "right" | "wrong" | "plain";

interface Props {
  guide: NoteGuide | null;
  view: KeyboardView;
  /** Lowest MIDI note shown (a white key). */
  low: number;
  octaves: number;
  /** The highest note shown (a white key), for a keyboard cut to the notes a tune needs; otherwise `octaves` above `low`. */
  high?: number;
  /** When true, notes outside the current level can't be played. */
  lock: boolean;
  /** Notes sounding now (marked on the keys): the melody's, or a chord of the comping, or the bass's. */
  now?: number[];
  /** Say what the sounding note is against the chord on its key, even where the level leaves that key unlit. */
  labelNow?: boolean;
  /**
   * `now` are keys shown, not keys sounding (the key to play next, when that is asked for): they
   * are lit, but stay up. A sounding key is seen to go down.
   */
  nowShown?: boolean;
  /**
   * A key goes down. Where this answers with a tone, the key under the finger is lit in it (the
   * whole key, as a sounding key is), and the colour fades away when the finger leaves.
   */
  onNoteOn: (midi: number) => KeyTone | void;
  onNoteOff: (midi: number) => void;
}

const BLACK = new Set([1, 3, 6, 8, 10]);

/**
 * Touch keyboard that re-colours itself for the chord being played.
 * Supports multi-touch and sliding a finger across keys (glissando).
 */
export const ImprovKeyboard = memo(function ImprovKeyboard({ guide, view, low, octaves, high: top, lock, now, labelNow, nowShown, onNoteOn, onNoteOff }: Props) {
  const sounding = (midi: number) => !!now && now.includes(midi);
  const active = useRef(new Map<number, number>()); // pointerId -> midi
  const lit = useRef(new Map<number, HTMLElement>()); // pointerId -> the key it has lit
  const high = top ?? low + octaves * 12;

  const noteInfo = (midi: number): GuideNote | undefined => guide?.notes[midi % 12];
  const playable = (midi: number) => !lock || !guide || noteInfo(midi)?.enabled === true;

  const keyAt = (x: number, y: number): HTMLElement | null => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-midi]") ?? null;

  const start = (pointerId: number, key: HTMLElement | null) => {
    const midi = key ? Number(key.dataset.midi) : null;
    if (key === null || midi === null || !playable(midi)) return;
    active.current.set(pointerId, midi);
    const tone = onNoteOn(midi);
    // The key goes down under the finger. (Set on the element itself, and as attributes React does not manage: at once, and kept through a redraw.)
    key.dataset.down = "1";
    lit.current.set(pointerId, key);
    // Where the keyboard answers what was played, the key is lit in that tone; otherwise any tone it had is gone.
    if (tone) key.dataset.tone = tone;
    else delete key.dataset.tone;
  };
  const end = (pointerId: number) => {
    const midi = active.current.get(pointerId);
    if (midi !== undefined) onNoteOff(midi);
    active.current.delete(pointerId);
    // The tone stays on the key, for the colour to fade in; only the finger is gone.
    const key = lit.current.get(pointerId);
    if (key) delete key.dataset.down;
    lit.current.delete(pointerId);
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        /* (a pointer that cannot be captured still plays) */
      }
      start(e.pointerId, keyAt(e.clientX, e.clientY));
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!active.current.has(e.pointerId)) return;
      const key = keyAt(e.clientX, e.clientY);
      const midi = key ? Number(key.dataset.midi) : null;
      if (midi !== null && midi !== active.current.get(e.pointerId) && playable(midi)) {
        end(e.pointerId);
        start(e.pointerId, key);
      }
    },
    onPointerUp: (e: React.PointerEvent) => end(e.pointerId),
    onPointerCancel: (e: React.PointerEvent) => end(e.pointerId),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };

  if (view === "pads") {
    const pads: number[] = [];
    for (let m = low; m <= high; m++) if (!guide || noteInfo(m)?.enabled) pads.push(m);
    return (
      <div className="pads" {...handlers}>
        {pads.map((m) => {
          const info = noteInfo(m);
          return (
            <div key={m} data-midi={m} className={`pad role-${info?.role ?? "scale"} ${sounding(m) ? "melody-now" : ""}`}>
              <span className="pad-name">{pcToName(m % 12)}</span>
              <span className="pad-degree">{info?.degree}</span>
            </div>
          );
        })}
      </div>
    );
  }

  const whites: number[] = [];
  for (let m = low; m <= high; m++) if (!BLACK.has(m % 12)) whites.push(m);
  const whiteWidth = 100 / whites.length;

  return (
    <div className={`keys${labelNow ? " labelled" : ""}${nowShown ? " now-shown" : ""}`} {...handlers}>
      {whites.map((m) => (
        <Key key={m} midi={m} info={noteInfo(m)} playable={playable(m)} guided={!!guide} melody={sounding(m)} labelNow={labelNow} style={{ width: `${whiteWidth}%` }} />
      ))}
      {Array.from({ length: high - low + 1 }, (_, i) => low + i)
        .filter((m) => BLACK.has(m % 12))
        .map((m) => {
          const whiteIndex = whites.findIndex((w) => w > m);
          return (
            <Key
              key={m}
              midi={m}
              black
              info={noteInfo(m)}
              playable={playable(m)}
              guided={!!guide}
              melody={sounding(m)}
              labelNow={labelNow}
              style={{ left: `${whiteIndex * whiteWidth - whiteWidth * 0.32}%`, width: `${whiteWidth * 0.64}%` }}
            />
          );
        })}
    </div>
  );
});

function Key({
  midi,
  black,
  info,
  playable,
  guided,
  melody,
  labelNow,
  style,
}: {
  midi: number;
  black?: boolean;
  info?: GuideNote;
  playable: boolean;
  guided: boolean;
  melody?: boolean;
  labelNow?: boolean;
  style: React.CSSProperties;
}) {
  const lit = guided && info?.enabled;
  const named = lit || (guided && melody && labelNow && !!info);
  const cls = ["key", black ? "black" : "white", lit ? `lit role-${info!.role}` : "", playable ? "" : "disabled", melody ? "melody-now" : ""].join(" ");
  return (
    <div data-midi={midi} className={cls} style={style}>
      {named && <span className="key-degree">{info!.degree}</span>}
      {!black && midi % 12 === 0 && <span className="key-c">C{Math.floor(midi / 12) - 1}</span>}
    </div>
  );
}
