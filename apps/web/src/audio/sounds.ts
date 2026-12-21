import * as Tone from "tone";

export type SoundId = "soft" | "epiano" | "vibes" | "flute" | "sax" | "trumpet" | "organ" | "bell" | "synth";

export const SOUNDS: { id: SoundId; label: string }[] = [
  { id: "soft", label: "Soft lead" },
  { id: "epiano", label: "Electric piano" },
  { id: "vibes", label: "Vibraphone" },
  { id: "flute", label: "Flute" },
  { id: "sax", label: "Sax" },
  { id: "trumpet", label: "Muted trumpet" },
  { id: "organ", label: "Organ" },
  { id: "bell", label: "Bells" },
  { id: "synth", label: "Synth lead" },
];

export interface Voice {
  synth: Tone.PolySynth;
  dispose: () => void;
}

/**
 * Build a polyphonic voice for a sound preset, routed into `out`.
 * All synthesized (no sample downloads), so they work offline and in artifacts.
 */
export function createVoice(id: SoundId, out: Tone.InputNode): Voice {
  const effects: Tone.ToneAudioNode[] = [];
  const chain = (synth: Tone.PolySynth, ...fx: Tone.ToneAudioNode[]) => {
    effects.push(...fx);
    if (fx.length) synth.chain(...fx, out);
    else synth.connect(out);
    synth.maxPolyphony = 12;
    return { synth, dispose: () => { synth.dispose(); effects.forEach((e) => e.dispose()); } };
  };

  switch (id) {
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
        new Tone.Vibrato({ frequency: 5, depth: 0.08 }),
      );
    case "sax":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "fatsawtooth", count: 2, spread: 8 },
          envelope: { attack: 0.03, decay: 0.25, sustain: 0.7, release: 0.2 },
        }),
        new Tone.Filter({ type: "lowpass", frequency: 1600, Q: 1.5 }),
        new Tone.Vibrato({ frequency: 5, depth: 0.05 }),
      );
    case "trumpet":
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "pulse", width: 0.3 } as Tone.OmniOscillatorOptions,
          envelope: { attack: 0.02, decay: 0.2, sustain: 0.6, release: 0.15 },
        }),
        new Tone.Filter({ type: "bandpass", frequency: 1200, Q: 1.2 }),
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
          oscillator: { type: "fatsquare", count: 2, spread: 14 },
          envelope: { attack: 0.005, decay: 0.2, sustain: 0.6, release: 0.3 },
        }),
        new Tone.Filter({ type: "lowpass", frequency: 2600, Q: 2 }),
      );
    case "soft":
    default:
      return chain(
        new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "fattriangle", count: 2, spread: 12 },
          envelope: { attack: 0.005, decay: 0.3, sustain: 0.5, release: 0.4 },
        }),
      );
  }
}
