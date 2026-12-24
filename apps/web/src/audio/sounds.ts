import * as Tone from "tone";
import { createChipSax, type HornGesture } from "./chipSax";
import { createWind } from "./winds";

export type SoundId =
  | "soft" | "epiano" | "vibes" | "flute" | "sax" | "clarinet" | "oboe" | "trumpet" | "organ" | "bell" | "synth"
  | "pulse" | "square" | "bopsax" | "lofi" | "tape";

export const SOUNDS: { id: SoundId; label: string }[] = [
  { id: "soft", label: "Soft lead" },
  { id: "epiano", label: "Electric piano" },
  { id: "vibes", label: "Vibraphone" },
  { id: "flute", label: "Flute" },
  { id: "sax", label: "Sax" },
  { id: "clarinet", label: "Clarinet" },
  { id: "oboe", label: "Oboe" },
  { id: "trumpet", label: "Muted trumpet" },
  { id: "organ", label: "Organ" },
  { id: "bell", label: "Bells" },
  { id: "synth", label: "Synth lead" },
  { id: "pulse", label: "8-bit pulse" },
  { id: "square", label: "8-bit square" },
  { id: "bopsax", label: "8-bit bop sax" },
  { id: "lofi", label: "Lo-fi keys" },
  { id: "tape", label: "Tape flute" },
];

/** The band as a whole: which instruments play the backing, and the effects around them. */
export type Vibe = "default" | "chiptune" | "lofi";

export const VIBES: { id: Vibe; label: string; hint: string; sounds: { melody: SoundId; lead: SoundId } }[] = [
  { id: "default", label: "Default", hint: "Piano, double bass and drums", sounds: { melody: "sax", lead: "soft" } },
  { id: "chiptune", label: "Chiptune", hint: "Square-wave chords, triangle bass, noise drums", sounds: { melody: "bopsax", lead: "square" } },
  { id: "lofi", label: "Lo-fi", hint: "Tape piano, soft bass, dusty drums, vinyl crackle", sounds: { melody: "tape", lead: "lofi" } },
];

/** A sound that can hold a note has a vibrato to give it: how wide at its fullest, and how quick next to the usual. */
export interface VoiceVibrato {
  node: Tone.Vibrato;
  /** The widest it goes, in cents either side of the note. */
  cents: number;
  /** Its speed, as a multiple of the speed the music asks for. */
  rate: number;
}

/** One oscillator against a detuned pair: this much quieter, to come out as loud as the pair does. */
const SINGLE_DB = -5.2;

/** The delay the vibrato sweeps over. Kept short: half of it is added to every note, played or not. */
export const VIBRATO_DELAY = 0.003;

/** What the engine asks of any instrument: notes of a set length, keys going down and up, silence. */
export interface Playable {
  triggerAttackRelease(freq: number, duration: Tone.Unit.Time, time?: number, velocity?: number): unknown;
  triggerAttack(freq: number, time?: number, velocity?: number): unknown;
  triggerRelease(freq: number, time?: number): unknown;
  releaseAll(): unknown;
}

export interface Voice {
  synth: Playable;
  /** None for sounds that are struck and die away (pianos, vibes, bells), which cannot bend a note. */
  vibrato?: VoiceVibrato;
  /**
   * For an instrument that is played, not just sounded: one note of a phrased line, with how it is
   * to be tongued, leaned on, bent into. The melody goes through this when the sound has it.
   */
  phrase?: (note: HornGesture) => void;
  dispose: () => void;
}

/**
 * Build a polyphonic voice for a sound preset, routed into `out`.
 * All synthesized (nothing to download), except the clarinet and the oboe, which are recordings
 * fetched when first chosen (see winds.ts), with a synth standing in until they arrive.
 *
 * `single`: one oscillator to a note. Three of the sounds (sax, soft lead, synth lead) are made
 * thick with a pair of oscillators tuned a few cents apart, which is two instruments in unison:
 * right under your own fingers, wrong for a melody line, where it is heard as the tune being
 * doubled. The melody is played with `single`, at the level the pair would have had.
 */
export function createVoice(id: SoundId, out: Tone.InputNode, single = false): Voice {
  const effects: Tone.ToneAudioNode[] = [];
  let vibrato: VoiceVibrato | undefined;
  /** This sound's vibrato: silent until a held note asks for it (see the engine). */
  const vib = (cents: number, rate = 1) => {
    const node = new Tone.Vibrato({ frequency: 5.2, depth: 0, maxDelay: VIBRATO_DELAY });
    vibrato = { node, cents, rate };
    return node;
  };
  const chain = (synth: Tone.PolySynth, ...fx: Tone.ToneAudioNode[]): Voice => {
    effects.push(...fx);
    if (fx.length) synth.chain(...fx, out);
    else synth.connect(out);
    synth.maxPolyphony = 12;
    return { synth, vibrato, dispose: () => { synth.dispose(); effects.forEach((e) => e.dispose()); } };
  };

  switch (id) {
    case "bopsax": {
      const sax = createChipSax(out);
      return { synth: sax, phrase: sax.phrase, dispose: sax.dispose };
    }
    case "clarinet":
    case "oboe": {
      // Recorded without vibrato; a held note is given a little, as a player would. An oboe's is the wider.
      const vibrate = vib(id === "oboe" ? 12 : 8).connect(out);
      const wind = createWind(id, vibrate, single);
      return { synth: wind, vibrato, dispose: () => { wind.dispose(); vibrate.dispose(); } };
    }
    case "epiano":
      return chain(
        new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 3,
          modulationIndex: 3.5,
          oscillator: { type: "sine" },
          modulation: { type: "sine" },
          envelope: { attack: 0.003, decay: 1.6, sustain: 0.2, release: 0.8 },
          modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0.1, release: 0.5 },
        }),
        new Tone.Tremolo({ frequency: 4.5, depth: 0.25, spread: 60 }).start(),
      );
    case "vibes":
      return chain(
        new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 4,
          modulationIndex: 1.2,
          oscillator: { type: "sine" },
          modulation: { type: "sine" },
          envelope: { attack: 0.002, decay: 2.2, sustain: 0, release: 1.6 },
          modulationEnvelope: { attack: 0.002, decay: 0.15, sustain: 0, release: 0.2 },
        }),
        new Tone.Tremolo({ frequency: 5.5, depth: 0.45 }).start(),
      );
    case "flute":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "custom", partials: [1, 0.25, 0.08] },
          envelope: { attack: 0.06, decay: 0.2, sustain: 0.8, release: 0.25 },
        }),
        vib(14),
      );
    case "sax":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          ...(single ? { oscillator: { type: "sawtooth" as const }, volume: SINGLE_DB } : { oscillator: { type: "fatsawtooth" as const, count: 2, spread: 8 } }),
          envelope: { attack: 0.03, decay: 0.25, sustain: 0.7, release: 0.2 },
        }),
        new Tone.Filter({ type: "lowpass", frequency: 1600, Q: 1.5 }),
        vib(17),
      );
    case "trumpet":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "pulse", width: 0.3 } as Tone.OmniOscillatorOptions,
          envelope: { attack: 0.02, decay: 0.2, sustain: 0.6, release: 0.15 },
        }),
        new Tone.Filter({ type: "bandpass", frequency: 1200, Q: 1.2 }),
        vib(13),
      );
    case "organ":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "custom", partials: [1, 0.7, 0.4, 0, 0.25, 0, 0, 0.15] },
          envelope: { attack: 0.005, decay: 0.05, sustain: 0.9, release: 0.08 },
        }),
        new Tone.Chorus({ frequency: 6, delayTime: 2.5, depth: 0.4 }).start(),
      );
    case "bell":
      return chain(
        new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 5.07,
          modulationIndex: 8,
          envelope: { attack: 0.001, decay: 1.4, sustain: 0, release: 1.2 },
          modulationEnvelope: { attack: 0.001, decay: 0.6, sustain: 0, release: 0.5 },
        }),
      );
    case "synth":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          ...(single ? { oscillator: { type: "square" as const }, volume: SINGLE_DB } : { oscillator: { type: "fatsquare" as const, count: 2, spread: 14 } }),
          envelope: { attack: 0.005, decay: 0.2, sustain: 0.6, release: 0.3 },
        }),
        new Tone.Filter({ type: "lowpass", frequency: 2600, Q: 2 }),
        vib(13),
      );
    case "pulse":
      // A narrow pulse wave (25% duty), the classic game-console lead. Its vibrato is the console kind: quick.
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "pulse", width: 0.5 } as Tone.OmniOscillatorOptions,
          envelope: { attack: 0.002, decay: 0.08, sustain: 0.7, release: 0.04 },
        }),
        vib(16, 1.18),
        new Tone.Volume(-11),
      );
    case "square":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "square" },
          envelope: { attack: 0.002, decay: 0.05, sustain: 0.8, release: 0.04 },
        }),
        vib(14, 1.18),
        new Tone.Volume(-12),
      );
    case "lofi":
      // Mellow electric piano with the top rolled off and a faint tape drift.
      return chain(
        new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 2,
          modulationIndex: 1.6,
          oscillator: { type: "sine" },
          modulation: { type: "sine" },
          envelope: { attack: 0.006, decay: 1.8, sustain: 0.25, release: 0.9 },
          modulationEnvelope: { attack: 0.004, decay: 0.5, sustain: 0.1, release: 0.5 },
        }),
        new Tone.Vibrato({ frequency: 0.7, depth: 0.3, maxDelay: 0.003 }),
        new Tone.Filter({ type: "lowpass", frequency: 1700, Q: 0.7 }),
        new Tone.Volume(4),
      );
    case "tape":
      // A breathy flute as if played back from worn tape: faint pitch drift, soft top end.
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "custom", partials: [1, 0.35, 0.12, 0.05] },
          envelope: { attack: 0.05, decay: 0.3, sustain: 0.75, release: 0.35 },
        }),
        vib(12),
        new Tone.Vibrato({ frequency: 0.8, depth: 0.3, maxDelay: 0.003 }),
        new Tone.Filter({ type: "lowpass", frequency: 2200, Q: 0.7 }),
        new Tone.Volume(-8),
      );
    case "soft":
    default:
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          ...(single ? { oscillator: { type: "triangle" as const }, volume: SINGLE_DB } : { oscillator: { type: "fattriangle" as const, count: 2, spread: 12 } }),
          envelope: { attack: 0.005, decay: 0.3, sustain: 0.5, release: 0.4 },
        }),
        vib(11),
      );
  }
}
