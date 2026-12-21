import { barTimeline, chartToText, parseChartText } from "./chart";
import type { ParsedKey } from "./key";
import { parsePitch, snapBeats } from "./melody";
import type { Bar, Chart, MelodyNote } from "./types";

/** One melody note, by bar (counted across the whole chart, pickup included) and position in the bar. */
export interface NoteRef {
  bar: number;
  note: number;
}

export type NoteEdit =
  /** Up or down to the next line or space, following the key signature. */
  | { type: "step"; by: 1 | -1 }
  /** Up or down a semitone (a sharp, flat or natural). */
  | { type: "semitone"; by: 1 | -1 }
  | { type: "octave"; by: 1 | -1 }
  | { type: "length"; beats: number }
  /** Turn a note into a rest, or a rest into a note. */
  | { type: "rest" }
  /** Tie into the next note, or remove the tie. */
  | { type: "tie" }
  /** Add a note after this one. */
  | { type: "insert" }
  | { type: "delete" }
  /** Make the bar add up: pad the end with a rest, or trim from the end. */
  | { type: "fit" };

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const LETTER_SEMIS = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];
const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** The accidental the key signature gives a letter: "#", "b" or "". */
export function keyAccidental(letter: string, key: ParsedKey | null | undefined): string {
  const n = key?.accidentals ?? 0;
  if (n > 0 && SHARP_ORDER.slice(0, n).includes(letter)) return "#";
  if (n < 0 && FLAT_ORDER.slice(0, -n).includes(letter)) return "b";
  return "";
}

/** Move a pitch to the next line or space up or down, as the key signature spells it: in F, A4 -> Bb4 -> C5. */
export function stepPitch(pitch: string, by: number, key?: ParsedKey | null): string {
  const p = parsePitch(pitch);
  if (!p) return pitch;
  const index = LETTERS.indexOf(p.letter) + by;
  const letter = LETTERS[((index % 7) + 7) % 7]!;
  const octave = p.octave + Math.floor(index / 7);
  return `${letter}${keyAccidental(letter, key)}${octave}`;
}

/** Spell a MIDI note: as the key spells it when it belongs to the key, otherwise with a sharp or a flat. */
export function spellMidi(midi: number, key: ParsedKey | null | undefined, prefer: "sharp" | "flat"): string {
  const pc = ((midi % 12) + 12) % 12;
  for (let i = 0; i < 7; i++) {
    const letter = LETTERS[i]!;
    const acc = keyAccidental(letter, key);
    const shift = acc === "#" ? 1 : acc === "b" ? -1 : 0;
    if ((((LETTER_SEMIS[i]! + shift) % 12) + 12) % 12 === pc) {
      // The octave belongs to the letter: Cb4 is the B below C4.
      return `${letter}${acc}${Math.floor((midi - shift) / 12) - 1}`;
    }
  }
  return `${(prefer === "sharp" ? SHARP_NAMES : FLAT_NAMES)[pc]!}${Math.floor(midi / 12) - 1}`;
}

/** Raise or lower a pitch by a semitone: raising writes a sharp, lowering a flat, unless the key has the note. */
export function shiftSemitone(pitch: string, by: number, key?: ParsedKey | null): string {
  const p = parsePitch(pitch);
  return p ? spellMidi(p.midi + by, key, by > 0 ? "sharp" : "flat") : pitch;
}

/** A pitch as people read it: "Bb4" -> "B♭4". */
export function prettyPitch(pitch: string): string {
  return pitch.replace(/^([A-G])(##|bb|#|b)?/, (_, l: string, a?: string) => l + (a ?? "").replace(/#/g, "♯").replace(/b/g, "♭"));
}

/** The melody of a bar as the editor sees it: an empty bar is one bar-long rest. */
export function melodyOf(bar: Bar, barBeats: number): MelodyNote[] {
  return bar.melody?.length ? bar.melody : [{ pitch: null, beats: barBeats }];
}

/** How many beats a bar's melody has, and how many the bar holds. */
export function barFill(chart: Chart, barIndex: number): { have: number; want: number } {
  const { bars, timing } = barTimeline(chart);
  const bar = bars[barIndex];
  const want = timing[barIndex]?.beats ?? chart.timeSignature.beats;
  if (!bar?.melody?.length) return { have: want, want };
  return { have: snapBeats(bar.melody.reduce((a, n) => a + n.beats, 0)), want };
}

/** The note before or after this one, crossing bar lines. Null at either end of the chart. */
export function neighbourNote(chart: Chart, ref: NoteRef, dir: 1 | -1): NoteRef | null {
  const { bars, timing } = barTimeline(chart);
  const count = (b: number) => melodyOf(bars[b]!, timing[b]!.beats).length;
  if (!bars[ref.bar]) return null;
  const note = ref.note + dir;
  if (note >= 0 && note < count(ref.bar)) return { bar: ref.bar, note };
  const bar = ref.bar + dir;
  if (bar < 0 || bar >= bars.length) return null;
  return { bar, note: dir > 0 ? 0 : count(bar) - 1 };
}

/** The pitch a rest turns into: the nearest note before it, else after it, else the middle of the staff. */
function pitchNear(notes: MelodyNote[], index: number, key: ParsedKey | null | undefined): string {
  for (let i = index - 1; i >= 0; i--) if (notes[i]!.pitch) return notes[i]!.pitch!;
  for (let i = index + 1; i < notes.length; i++) if (notes[i]!.pitch) return notes[i]!.pitch!;
  return `B${keyAccidental("B", key)}4`;
}

/**
 * Apply one edit to one melody note and return the new chart (the old one is
 * left untouched) with the note to keep selected afterwards.
 */
export function editMelody(chart: Chart, ref: NoteRef, edit: NoteEdit, key?: ParsedKey | null): { chart: Chart; select: NoteRef } {
  const { timing } = barTimeline(chart);
  const want = timing[ref.bar]?.beats ?? chart.timeSignature.beats;
  let seen = 0;
  let select: NoteRef = ref;

  const sections = chart.sections.map((section) => {
    const start = seen;
    seen += section.bars.length;
    if (ref.bar < start || ref.bar >= seen) return section;
    const bars = section.bars.slice();
    const bar = bars[ref.bar - start]!;
    const notes = melodyOf(bar, want).map((n) => ({ ...n }));
    const i = Math.min(Math.max(ref.note, 0), notes.length - 1);
    const note = notes[i]!;

    switch (edit.type) {
      case "step":
        note.pitch = note.pitch ? stepPitch(note.pitch, edit.by, key) : pitchNear(notes, i, key);
        break;
      case "semitone":
        note.pitch = note.pitch ? shiftSemitone(note.pitch, edit.by, key) : pitchNear(notes, i, key);
        break;
      case "octave": {
        const p = note.pitch ? parsePitch(note.pitch) : null;
        if (p) note.pitch = `${p.letter}${p.accidental}${p.octave + edit.by}`;
        else note.pitch = pitchNear(notes, i, key);
        break;
      }
      case "length":
        if (edit.beats > 0) note.beats = snapBeats(edit.beats);
        break;
      case "rest":
        if (note.pitch) {
          note.pitch = null;
          delete note.tie;
        } else note.pitch = pitchNear(notes, i, key);
        break;
      case "tie":
        if (note.tie) delete note.tie;
        else if (note.pitch) note.tie = true;
        break;
      case "insert": {
        const have = notes.reduce((a, n) => a + n.beats, 0);
        // Fill the gap if the bar is short; otherwise copy this note's length.
        const beats = want - have > 0.01 ? snapBeats(want - have) : note.beats;
        notes.splice(i + 1, 0, { pitch: note.pitch ?? pitchNear(notes, i, key), beats });
        select = { bar: ref.bar, note: i + 1 };
        break;
      }
      case "delete":
        notes.splice(i, 1);
        select = { bar: ref.bar, note: Math.max(0, Math.min(i, notes.length - 1)) };
        break;
      case "fit": {
        let have = snapBeats(notes.reduce((a, n) => a + n.beats, 0));
        if (have < want - 0.01) {
          const last = notes[notes.length - 1]!;
          if (!last.pitch) last.beats = snapBeats(last.beats + want - have);
          else notes.push({ pitch: null, beats: snapBeats(want - have) });
        }
        while (have > want + 0.01 && notes.length) {
          const last = notes[notes.length - 1]!;
          const over = have - want;
          if (last.beats > over + 0.01) last.beats = snapBeats(last.beats - over);
          else notes.pop();
          have = snapBeats(notes.reduce((a, n) => a + n.beats, 0));
        }
        select = { bar: ref.bar, note: Math.max(0, Math.min(i, notes.length - 1)) };
        break;
      }
    }

    // A bar holding nothing but rest goes back to being an empty bar.
    const silent = notes.every((n) => !n.pitch);
    const next: Bar = { ...bar };
    if (silent && Math.abs(notes.reduce((a, n) => a + n.beats, 0) - want) < 0.01 && notes.length <= 1) delete next.melody;
    else if (notes.length === 0) delete next.melody;
    else next.melody = notes;
    bars[ref.bar - start] = next;
    return { ...section, bars };
  });

  return { chart: { ...chart, sections }, select };
}

const OWN_HEADERS = new Set(["title", "composer", "key", "time", "pickup"]);

/**
 * Chart text for an edited chart. The text is written afresh, but keeps what the
 * old text had beyond the chart itself: its comment lines (notes left by the
 * reader) and extra headers such as tempo and feel.
 */
export function chartTextAfterEdit(oldText: string, chart: Chart): string {
  const comments = oldText.split("\n").filter((line) => /^(#\s|#$|\/\/)/.test(line.trim()));
  const { meta } = parseChartText(oldText);
  const extra = Object.fromEntries(Object.entries(meta).filter(([k]) => !OWN_HEADERS.has(k)));
  return (comments.length ? comments.join("\n") + "\n" : "") + chartToText(chart, extra);
}
