import { inKeyScale, type ParsedKey } from "./key";
import { mod12 } from "./notes";
import type { ParsedChord, PitchClass } from "./types";

/**
 * Improvisation guidance: which notes the on-screen keyboard offers over a chord.
 *
 * Levels, from most guided to most open:
 *   chord-tones  root, 3rd, 5th, 7th (or 6th / sus 4th)
 *   extensions   chord tones + the tensions that sound good (9, 11, 13, alterations)
 *   scale        the full scale that best fits the chord (or the one the user picked)
 *   chromatic    everything, with the guide colours still shown
 */
export type GuideLevel = "chord-tones" | "extensions" | "scale" | "chromatic";

export const GUIDE_LEVELS: { id: GuideLevel; label: string; description: string }[] = [
  { id: "chord-tones", label: "Chord tones", description: "Root, 3rd, 5th and 7th: the safest notes" },
  { id: "extensions", label: "+ Extensions", description: "Adds the 9ths, 11ths and 13ths that fit" },
  { id: "scale", label: "Full scale", description: "The whole scale that fits each chord" },
  { id: "chromatic", label: "All notes", description: "Every key, with the chord tones still coloured" },
];

export type ScaleId =
  | "ionian" | "lydian" | "mixolydian" | "lydian-dominant" | "phrygian-dominant" | "altered"
  | "half-whole" | "whole-half" | "whole-tone" | "dorian" | "aeolian" | "phrygian" | "locrian"
  | "locrian-natural-2" | "melodic-minor" | "harmonic-minor" | "lydian-augmented"
  | "major-pentatonic" | "minor-pentatonic" | "blues" | "major-bebop" | "dominant-bebop" | "dorian-bebop";

export interface ScaleDef {
  id: ScaleId;
  /** Friendly name shown first in the UI. */
  name: string;
  /** Theory name / alias shown underneath. */
  aka?: string;
  /** One-line hint about when it sounds good. */
  hint: string;
  intervals: number[];
  group: "Major" | "Minor" | "Dominant" | "Diminished & symmetric" | "Pentatonic & blues" | "Bebop";
}

export const SCALES: ScaleDef[] = [
  { id: "ionian", name: "Major", aka: "Ionian", hint: "Bright and settled; the classic major sound", intervals: [0, 2, 4, 5, 7, 9, 11], group: "Major" },
  { id: "lydian", name: "Lydian", aka: "Major with #4", hint: "Dreamy, modern major; great on maj7", intervals: [0, 2, 4, 6, 7, 9, 11], group: "Major" },
  { id: "lydian-augmented", name: "Lydian augmented", aka: "3rd mode of melodic minor", hint: "For maj7#5: floating and unresolved", intervals: [0, 2, 4, 6, 8, 9, 11], group: "Major" },
  { id: "major-bebop", name: "Major bebop", aka: "Major + #5 passing tone", hint: "Eighth-note lines land chord tones on the beat", intervals: [0, 2, 4, 5, 7, 8, 9, 11], group: "Bebop" },

  { id: "dorian", name: "Dorian", aka: "Minor with natural 6", hint: "The go-to sound for m7 chords", intervals: [0, 2, 3, 5, 7, 9, 10], group: "Minor" },
  { id: "aeolian", name: "Natural minor", aka: "Aeolian", hint: "Darker minor, with a b6", intervals: [0, 2, 3, 5, 7, 8, 10], group: "Minor" },
  { id: "phrygian", name: "Phrygian", aka: "Minor with b2", hint: "Spanish/modal flavour; m7 with b9", intervals: [0, 1, 3, 5, 7, 8, 10], group: "Minor" },
  { id: "melodic-minor", name: "Melodic minor", aka: "Jazz minor", hint: "For m6 and m(maj7): sophisticated minor", intervals: [0, 2, 3, 5, 7, 9, 11], group: "Minor" },
  { id: "harmonic-minor", name: "Harmonic minor", hint: "Exotic minor with a raised 7th", intervals: [0, 2, 3, 5, 7, 8, 11], group: "Minor" },
  { id: "locrian", name: "Locrian", aka: "Half-diminished scale", hint: "Standard choice for m7b5", intervals: [0, 1, 3, 5, 6, 8, 10], group: "Minor" },
  { id: "locrian-natural-2", name: "Locrian ♮2", aka: "6th mode of melodic minor", hint: "Smoother m7b5 sound with a natural 9", intervals: [0, 2, 3, 5, 6, 8, 10], group: "Minor" },
  { id: "dorian-bebop", name: "Dorian bebop", aka: "Dorian + major 7 passing tone", hint: "Bebop lines over minor 7 chords", intervals: [0, 2, 3, 4, 5, 7, 9, 10], group: "Bebop" },

  { id: "mixolydian", name: "Mixolydian", aka: "Dominant scale", hint: "The plain dominant 7 sound", intervals: [0, 2, 4, 5, 7, 9, 10], group: "Dominant" },
  { id: "lydian-dominant", name: "Lydian dominant", aka: "Mixolydian #11", hint: "For 7#11 and backdoor/tritone-sub dominants", intervals: [0, 2, 4, 6, 7, 9, 10], group: "Dominant" },
  { id: "phrygian-dominant", name: "Mixolydian b9 b13", aka: "Phrygian dominant", hint: "Dominant resolving to minor (V7 of ii, iii, vi)", intervals: [0, 1, 4, 5, 7, 8, 10], group: "Dominant" },
  { id: "altered", name: "Altered", aka: "Super-locrian", hint: "Maximum tension: b9 #9 #11 b13", intervals: [0, 1, 3, 4, 6, 8, 10], group: "Dominant" },
  { id: "dominant-bebop", name: "Dominant bebop", aka: "Mixolydian + major 7 passing tone", hint: "Classic bebop lines over dominant chords", intervals: [0, 2, 4, 5, 7, 9, 10, 11], group: "Bebop" },

  { id: "half-whole", name: "Half-whole diminished", aka: "Dominant diminished", hint: "For 7b9 and 13b9: symmetric and edgy", intervals: [0, 1, 3, 4, 6, 7, 9, 10], group: "Diminished & symmetric" },
  { id: "whole-half", name: "Whole-half diminished", hint: "For diminished 7th chords", intervals: [0, 2, 3, 5, 6, 8, 9, 11], group: "Diminished & symmetric" },
  { id: "whole-tone", name: "Whole tone", hint: "For 7#5 / augmented: blurry and floating", intervals: [0, 2, 4, 6, 8, 10], group: "Diminished & symmetric" },

  { id: "major-pentatonic", name: "Major pentatonic", hint: "Five notes, no wrong ones: easy and melodic", intervals: [0, 2, 4, 7, 9], group: "Pentatonic & blues" },
  { id: "minor-pentatonic", name: "Minor pentatonic", hint: "Five-note minor: bluesy and safe", intervals: [0, 3, 5, 7, 10], group: "Pentatonic & blues" },
  { id: "blues", name: "Blues scale", hint: "Minor pentatonic + b5 'blue note'", intervals: [0, 3, 5, 6, 7, 10], group: "Pentatonic & blues" },
];

export function getScale(id: ScaleId): ScaleDef {
  return SCALES.find((s) => s.id === id) ?? SCALES[0]!;
}

/** The user's choice for a chord: a scale, optionally built on a different root
 *  (e.g. "Bb melodic minor over A7alt"). */
export interface ScaleChoice {
  scaleId: ScaleId;
  /** Root of the scale; defaults to the chord root. */
  root?: PitchClass;
}

const has = (c: ParsedChord, n: number) => c.intervals.includes(n);

/** The scale a jazz player would most likely reach for first. */
export function defaultScaleFor(chord: ParsedChord, key?: ParsedKey | null): ScaleId {
  return suggestedScales(chord, key)[0]!;
}

/** Ranked scale suggestions for a chord: the first is the default, the rest are
 *  good alternatives to show at the top of the picker. */
export function suggestedScales(chord: ParsedChord, key?: ParsedKey | null): ScaleId[] {
  const byChord = scalesByChordType(chord);
  // A chord that belongs to the tune's key takes the key's own scale first.
  const diatonic = inKeyScale(chord, key);
  return diatonic ? [diatonic, ...byChord.filter((s) => s !== diatonic)] : byChord;
}

/** Suggestions from the chord symbol alone, ignoring the key. */
function scalesByChordType(chord: ParsedChord): ScaleId[] {
  const b9 = has(chord, 13), s9 = has(chord, 15), s11 = has(chord, 18), b13 = has(chord, 20), n13 = has(chord, 21);
  const b5 = has(chord, 6), s5 = has(chord, 8);
  switch (chord.family) {
    case "major":
      if (s5) return ["lydian-augmented", "whole-tone", "lydian"];
      if (s11) return ["lydian", "ionian", "major-pentatonic"];
      return ["ionian", "lydian", "major-pentatonic", "major-bebop"];
    case "minor":
      if (has(chord, 9) && !has(chord, 10)) return ["melodic-minor", "dorian", "minor-pentatonic"]; // m6
      if (b9) return ["phrygian", "aeolian", "dorian"];
      if (b13) return ["aeolian", "dorian", "minor-pentatonic"];
      if (!has(chord, 10)) return ["dorian", "melodic-minor", "aeolian", "minor-pentatonic"]; // triad
      return ["dorian", "minor-pentatonic", "dorian-bebop", "aeolian", "blues"];
    case "minor-major":
      return ["melodic-minor", "harmonic-minor"];
    case "half-diminished":
      return has(chord, 14) ? ["locrian-natural-2", "locrian"] : ["locrian", "locrian-natural-2"];
    case "diminished":
      return ["whole-half"];
    case "augmented":
      return ["whole-tone", "lydian-augmented"];
    case "sus":
      return b9 ? ["phrygian", "phrygian-dominant"] : ["mixolydian", "dorian", "major-pentatonic"];
    case "power":
      return ["minor-pentatonic", "blues", "mixolydian"];
    case "dominant": {
      const altered = (b9 || s9) && (b13 || s5 || b5);
      if (altered || (s9 && !n13)) return ["altered", "half-whole", "phrygian-dominant"];
      if (b9 && n13) return ["half-whole", "altered"];
      if (b9) return ["phrygian-dominant", "half-whole", "altered"];
      if (s5 || b13) return ["whole-tone", "altered", "phrygian-dominant"];
      if (s11 || b5) return ["lydian-dominant", "whole-tone", "mixolydian"];
      return ["mixolydian", "dominant-bebop", "lydian-dominant", "blues", "major-pentatonic", "altered"];
    }
  }
}

export type NoteRole = "root" | "chord" | "tension" | "scale" | "avoid" | "outside";

export interface GuideNote {
  pc: PitchClass;
  role: NoteRole;
  /** Degree relative to the chord root, e.g. "R", "b3", "9", "#11". */
  degree: string;
  /** Whether the keyboard offers this note at the current level. */
  enabled: boolean;
}

export interface NoteGuide {
  chordSymbol: string;
  level: GuideLevel;
  scale: ScaleDef;
  scaleRoot: PitchClass;
  /** All 12 pitch classes, indexed by pitch class. */
  notes: GuideNote[];
}

/**
 * Build the guide for one chord at one level.
 * `choice` overrides the automatic scale (the user's own pick for this chord).
 */
export function noteGuide(chord: ParsedChord, level: GuideLevel, choice?: ScaleChoice, key?: ParsedKey | null): NoteGuide {
  const scale = getScale(choice?.scaleId ?? defaultScaleFor(chord, key));
  const scaleRoot = choice?.root ?? chord.root;
  const scalePcs = new Set(scale.intervals.map((i) => mod12(scaleRoot + i)));

  const chordToneIv = chord.intervals.filter((i) => i < 12);
  const chordPcs = new Set(chordToneIv.map((i) => mod12(chord.root + i)));
  const writtenTensions = new Set(chord.intervals.filter((i) => i >= 12).map((i) => mod12(chord.root + i)));

  const notes: GuideNote[] = [];
  for (let pc = 0; pc < 12; pc++) {
    const iv = mod12(pc - chord.root);
    let role: NoteRole;
    if (iv === 0) role = "root";
    else if (chordPcs.has(pc)) role = "chord";
    else if (writtenTensions.has(pc)) role = "tension";
    else if (scalePcs.has(pc)) {
      // A scale note a half step above a chord tone clashes when held: an "avoid" note.
      // On dominant chords b9 and b13 are classic colours, not clashes.
      const dominantColour = (chord.family === "dominant" || chord.family === "sus") && (iv === 1 || iv === 8);
      const halfStepAboveChordTone = chordPcs.has(mod12(pc - 1)) && !dominantColour;
      role = halfStepAboveChordTone ? "avoid" : isTensionInterval(iv) ? "tension" : "scale";
    } else role = "outside";

    let enabled: boolean;
    switch (level) {
      case "chord-tones":
        enabled = role === "root" || role === "chord";
        break;
      case "extensions":
        enabled = role === "root" || role === "chord" || role === "tension";
        break;
      case "scale":
        // Exactly the chosen scale (a user's pick may deliberately leave out a chord tone).
        enabled = scalePcs.has(pc);
        break;
      case "chromatic":
        enabled = true;
        break;
    }
    notes.push({ pc, role, degree: degreeName(iv, chord), enabled });
  }
  return { chordSymbol: chord.symbol, level, scale, scaleRoot, notes };
}

/** 9ths, 11ths and 13ths (including altered ones) count as tensions. */
function isTensionInterval(iv: number): boolean {
  return [1, 2, 3, 5, 6, 8, 9].includes(iv);
}

/** Degree label for an interval above the chord root, spelled for the chord type. */
export function degreeName(iv: number, chord: ParsedChord): string {
  const hasMajorThird = chord.intervals.includes(4);
  const isDim7 = chord.family === "diminished";
  const isChordTone = chord.intervals.includes(iv);
  switch (iv) {
    case 0: return "R";
    case 1: return "b9";
    case 2: return isChordTone && !chord.intervals.includes(4) && !chord.intervals.includes(3) ? "2" : "9";
    case 3: return hasMajorThird ? "#9" : "b3";
    case 4: return "3";
    case 5: return chord.family === "sus" || chord.intervals.includes(5) ? "4" : "11";
    case 6: return chord.intervals.includes(6) && !chord.intervals.includes(7) ? "b5" : "#11";
    case 7: return "5";
    case 8: return chord.intervals.includes(8) && !chord.intervals.includes(7) ? "#5" : "b13";
    case 9: return isDim7 ? "bb7" : chord.intervals.includes(10) || chord.intervals.includes(11) ? "13" : "6";
    case 10: return "b7";
    case 11: return "7";
    default: return "";
  }
}

/** Stable key for a chord's position in the chart, for per-chord overrides. */
export function slotKey(barIndex: number, slotIndex: number): string {
  return `${barIndex}:${slotIndex}`;
}

/** User overrides: by exact position in the chart, or for every chord with the same symbol. */
export interface ScaleOverrides {
  bySlot: Record<string, ScaleChoice>;
  bySymbol: Record<string, ScaleChoice>;
}

export function resolveChoice(
  overrides: ScaleOverrides,
  barIndex: number,
  slotIndex: number,
  symbol: string,
): ScaleChoice | undefined {
  return overrides.bySlot[slotKey(barIndex, slotIndex)] ?? overrides.bySymbol[symbol];
}
