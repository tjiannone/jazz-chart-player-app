import * as Tone from "tone";
import type { DrumVoice } from "@jcp/core";
import type { Vibe } from "./sounds";

/** Where a kit sends its sound: the mixer channel of each part, and the main output. */
export interface KitOut {
  piano: Tone.InputNode;
  bass: Tone.InputNode;
  drums: Tone.InputNode;
  master: Tone.InputNode;
}

/**
 * The backing band for one vibe: something to play chords, a bass and a drum kit,
 * plus whatever effects give it its character. It plays into the mixer channels,
 * so the volume sliders work the same whichever kit is in use.
 */
export interface Kit {
  /** Where the recorded piano and bass plug in, or null if this kit never uses them. */
  sampledIn: { piano: Tone.InputNode; bass: Tone.InputNode } | null;
  chord(freqs: number[], seconds: number, time: number, velocity: number): void;
  bass(freq: number, seconds: number, time: number, velocity: number): void;
  drum(voice: DrumVoice, time: number, velocity: number): void;
  releaseAll(): void;
  /** Told when playback starts and stops, for background texture such as crackle. */
  running?(on: boolean): void;
  dispose(): void;
}

export function createKit(vibe: Vibe, out: KitOut): Kit {
  return vibe === "chiptune" ? chipKit(out) : vibe === "lofi" ? lofiKit(out) : comboKit(out);
}

interface Disposable {
  dispose(): unknown;
}

/** Collects the nodes a kit creates so they can all be freed together. */
function owner() {
  const nodes: Disposable[] = [];
  return {
    own<T extends Disposable>(node: T): T {
      nodes.push(node);
      return node;
    },
    dispose(): void {
      nodes.forEach((n) => n.dispose());
    },
  };
}

/** A looping noise source behind a gate, opened briefly for each hit. */
function noiseChannel(own: <T extends Disposable>(n: T) => T, buffer: Tone.ToneAudioBuffer, out: Tone.InputNode) {
  const gate = own(new Tone.Gain(0)).connect(out);
  const player = own(new Tone.Player(buffer));
  player.loop = true;
  player.connect(gate);
  player.start();
  return (time: number, level: number, decay: number, attack = 0) => {
    gate.gain.cancelScheduledValues(time);
    if (attack > 0) {
      gate.gain.setValueAtTime(0.0001, time);
      gate.gain.exponentialRampToValueAtTime(level, time + attack);
    } else gate.gain.setValueAtTime(level, time);
    gate.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    gate.gain.setValueAtTime(0, time + attack + decay + 0.001);
  };
}

// ---------------------------------------------------------------------------
// Default: a small jazz group. The recorded piano and double bass play through
// this kit when they are loaded; these synths cover for them until then.
// ---------------------------------------------------------------------------

/** How much louder than the rest of the kit the fill voices (toms, crash, snare head) are set. */
const FILL_DB = 6;

function comboKit(out: KitOut): Kit {
  const { own, dispose } = owner();

  // Soft electric-piano-ish comping voice.
  const piano = own(
    new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3,
      modulationIndex: 2.5,
      oscillator: { type: "sine" },
      modulation: { type: "sine" },
      envelope: { attack: 0.004, decay: 1.4, sustain: 0.25, release: 0.9 },
      modulationEnvelope: { attack: 0.002, decay: 0.4, sustain: 0.1, release: 0.5 },
    }),
  ).connect(out.piano);
  piano.maxPolyphony = 24;

  // Round, plucky upright-ish bass.
  const bass = own(
    new Tone.MonoSynth({
      oscillator: { type: "triangle" },
      filter: { type: "lowpass", Q: 1, rolloff: -24 },
      envelope: { attack: 0.005, decay: 0.35, sustain: 0.45, release: 0.15 },
      filterEnvelope: { attack: 0.002, decay: 0.2, sustain: 0.3, release: 0.2, baseFrequency: 180, octaves: 2.6 },
    }),
  ).connect(out.bass);

  const ride = own(
    new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.9, release: 0.3 },
      harmonicity: 5.1,
      modulationIndex: 24,
      resonance: 5200,
      octaves: 1.2,
    }),
  ).connect(out.drums);
  const hat = own(
    new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.06, release: 0.02 },
      harmonicity: 5.1,
      modulationIndex: 32,
      resonance: 7000,
      octaves: 1,
    }),
  ).connect(out.drums);
  const kick = own(new Tone.MembraneSynth({ pitchDecay: 0.03, octaves: 5, envelope: { attack: 0.001, decay: 0.35, sustain: 0 } })).connect(out.drums);
  const snare = own(new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.001, decay: 0.14, sustain: 0 } })).connect(out.drums);
  const brushFilter = own(new Tone.Filter(2500, "bandpass")).connect(out.drums);
  const brush = own(new Tone.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.03, decay: 0.3, sustain: 0 } })).connect(brushFilter);
  const rim = own(new Tone.MembraneSynth({ pitchDecay: 0.005, octaves: 1.5, envelope: { attack: 0.001, decay: 0.05, sustain: 0 } })).connect(out.drums);
  const stick = own(new Tone.MembraneSynth({ pitchDecay: 0.004, octaves: 1, envelope: { attack: 0.001, decay: 0.04, sustain: 0 } })).connect(out.drums);
  // For fills, which have to carry over the band (and out of a phone's small speaker): one tom
  // tuned three ways, high enough to be heard there; a crash to land on; and a drum-head tone
  // under the snare when it is struck properly, so it is more than a hiss.
  const fill = own(new Tone.Volume(FILL_DB)).connect(out.drums);
  const tom = own(new Tone.MembraneSynth({ pitchDecay: 0.05, octaves: 2.5, envelope: { attack: 0.001, decay: 0.3, sustain: 0 } })).connect(fill);
  const head = own(new Tone.MembraneSynth({ pitchDecay: 0.02, octaves: 1.5, envelope: { attack: 0.001, decay: 0.11, sustain: 0 } })).connect(fill);
  const crash = own(new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.002, decay: 1.4, sustain: 0 } })).connect(
    own(new Tone.Filter(3500, "highpass")).connect(fill),
  );

  return {
    sampledIn: { piano: out.piano, bass: out.bass },
    chord: (freqs, seconds, time, v) => piano.triggerAttackRelease(freqs, seconds, time, v),
    bass: (freq, seconds, time, v) => bass.triggerAttackRelease(freq, seconds, time, v),
    drum(voice, time, v) {
      switch (voice) {
        // The cymbals are pitched instruments to Tone: note first, then length.
        case "ride": ride.triggerAttackRelease(340, 0.05, time, v * 0.25); break;
        case "hihat": hat.triggerAttackRelease(250, 0.05, time, v * 0.3); break;
        case "kick": kick.triggerAttackRelease("C1", "8n", time, v); break;
        case "snare":
          snare.triggerAttackRelease("16n", time, v * 0.6);
          if (v >= 0.5) head.triggerAttackRelease("G3", 0.1, time, (v - 0.3) * 0.7);
          break;
        case "brush": brush.triggerAttackRelease("8n", time, v * 0.7); break;
        case "rim": rim.triggerAttackRelease("E5", "32n", time, v); break;
        case "stick": stick.triggerAttackRelease("G5", "32n", time, v); break;
        case "tom-hi": tom.triggerAttackRelease("A3", 0.28, time, v * 0.8); break;
        case "tom-mid": tom.triggerAttackRelease("E3", 0.28, time, v * 0.8); break;
        case "tom-lo": tom.triggerAttackRelease("B2", 0.28, time, v * 0.8); break;
        case "crash": crash.triggerAttackRelease(1.3, time, v * 0.55); break;
      }
    },
    releaseAll: () => piano.releaseAll(),
    dispose,
  };
}

// ---------------------------------------------------------------------------
// Chiptune: an old game console. Its sound chip had a few one-note channels,
// so a chord is played as a fast run through its notes on a pulse wave; the
// bass is a triangle wave and the drums are bursts of coarse noise. No reverb.
// ---------------------------------------------------------------------------

/** One-bit noise that only changes every `hold` samples: the crunchy hiss of a console noise channel. */
function coarseNoise(hold: number): Tone.ToneAudioBuffer {
  const data = new Float32Array(Math.round(Tone.getContext().sampleRate * 1.5));
  let value = 1;
  for (let i = 0; i < data.length; i++) {
    if (i % hold === 0) value = Math.random() < 0.5 ? -1 : 1;
    data[i] = value;
  }
  return Tone.ToneAudioBuffer.fromArray(data);
}

const CHIP_CHORD_DB = -5;
const CHIP_RELEASE = 0.09;
/** The shortest a chord sounds, in seconds. */
const CHIP_SHORTEST = 0.17;

function chipKit(out: KitOut): Kit {
  const { own, dispose } = owner();

  // Chords are struck whole, every note at once, the way a keyboard plays them: racing one
  // voice through the notes (the classic trick for a chip with three voices) leaves the ear
  // to piece a jazz chord together, and it can't. Each note is a plain square wave, which
  // keeps the console sound; a gentle low-pass takes the fizz off, so that three of them
  // together read as one chord and leave the top of the spectrum to the melody.
  const chordOut = own(new Tone.Volume(CHIP_CHORD_DB)).connect(out.piano);
  const soften = own(new Tone.Filter({ type: "lowpass", frequency: 2600, rolloff: -12, Q: 0.6 })).connect(chordOut);
  const voices = Array.from({ length: 12 }, () => ({
    synth: own(
      new Tone.Synth({
        oscillator: { type: "square" },
        // Struck, then settling: the start of each chord is clear and a held one doesn't drone.
        envelope: { attack: 0.003, decay: 0.3, sustain: 0.6, release: CHIP_RELEASE },
      }),
    ).connect(soften),
    busyUntil: 0,
  }));

  const bassOut = own(new Tone.Volume(-9)).connect(out.bass);
  const bass = own(
    new Tone.Synth({
      // A triangle wave with a little extra edge, so the line still speaks on small speakers.
      oscillator: { type: "custom", partials: [1, 0, 0.2, 0, 0.1, 0, 0.06, 0, 0.04] },
      envelope: { attack: 0.002, decay: 0.03, sustain: 0.9, release: 0.03 },
    }),
  ).connect(bassOut);

  const drumOut = own(new Tone.Volume(2)).connect(out.drums);
  const hiss = noiseChannel(own, coarseNoise(1), own(new Tone.Filter(6000, "highpass")).connect(drumOut));
  const crunch = noiseChannel(own, coarseNoise(6), drumOut);
  const kick = own(
    new Tone.MembraneSynth({
      oscillator: { type: "triangle" },
      pitchDecay: 0.035,
      octaves: 4.5,
      envelope: { attack: 0.001, decay: 0.16, sustain: 0 },
    }),
  ).connect(drumOut);
  const blip = own(
    new Tone.Synth({ oscillator: { type: "square" }, envelope: { attack: 0.001, decay: 0.03, sustain: 0, release: 0.01 } }),
  ).connect(own(new Tone.Volume(-6)).connect(drumOut));
  // For fills: a triangle-wave tom, and a longer burst of hiss on a channel of its own (so the next cymbal doesn't cut it off).
  const tom = own(
    new Tone.MembraneSynth({ oscillator: { type: "square" }, pitchDecay: 0.05, octaves: 2, envelope: { attack: 0.001, decay: 0.15, sustain: 0 } }),
  ).connect(own(new Tone.Volume(-7)).connect(drumOut));
  const splash = noiseChannel(own, coarseNoise(2), own(new Tone.Filter(5000, "highpass")).connect(drumOut));

  return {
    sampledIn: null,
    chord(freqs, seconds, time, v) {
      // However short the stab, the notes sound together long enough to be heard as a chord.
      const length = Math.max(seconds, CHIP_SHORTEST);
      const top = freqs.length - 1;
      freqs.forEach((freq, i) => {
        const voice = voices.find((c) => c.busyUntil <= time) ?? voices.reduce((x, y) => (x.busyUntil < y.busyUntil ? x : y));
        // The top note leads a little, as it does under a pianist's hand, and notes below
        // middle C are eased back: a low square wave is all buzz, and would bury the rest.
        const weight = (i === top ? 1 : 0.8) * Math.min(1, Math.sqrt(freq / 262));
        voice.synth.triggerAttackRelease(freq, length, time, v * weight);
        voice.busyUntil = time + length + CHIP_RELEASE;
      });
    },
    bass: (freq, seconds, time, v) => bass.triggerAttackRelease(freq, seconds, time, v),
    drum(voice, time, v) {
      switch (voice) {
        case "ride": hiss(time, v * 0.5, 0.09); break;
        case "hihat": hiss(time, v * 0.6, 0.035); break;
        case "kick": kick.triggerAttackRelease("C2", 0.16, time, v); break;
        case "snare": crunch(time, v * 0.55, 0.11); break;
        case "brush": hiss(time, v * 0.45, 0.12, 0.02); break;
        case "rim": blip.triggerAttackRelease(1568, 0.03, time, v); break;
        case "stick": blip.triggerAttackRelease(2093, 0.03, time, v); break;
        case "tom-hi": tom.triggerAttackRelease("A3", 0.15, time, v); break;
        case "tom-mid": tom.triggerAttackRelease("E3", 0.15, time, v); break;
        case "tom-lo": tom.triggerAttackRelease("B2", 0.15, time, v); break;
        case "crash": splash(time, v * 0.5, 0.5); break;
      }
    },
    releaseAll() {
      const now = Tone.now();
      for (const c of voices) {
        c.synth.triggerRelease(now);
        c.busyUntil = 0;
      }
      bass.triggerRelease(now);
    },
    dispose,
  };
}

// ---------------------------------------------------------------------------
// Lo-fi: a worn cassette. The piano (the recorded one when it is loaded) has
// lost its top end, the bass is round and soft, the drums are muffled, and
// record crackle runs underneath while the tune plays. The slow pitch drift
// of the tape is applied to the whole band at the output (see engine.ts).
// ---------------------------------------------------------------------------

/** A few seconds of record surface noise: faint hiss with ticks and the odd pop. */
function crackle(): Tone.ToneAudioBuffer {
  const rate = Tone.getContext().sampleRate;
  const seconds = 6;
  const data = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.03;
  for (let p = 0; p < seconds * 10; p++) {
    const at = Math.floor(Math.random() * (data.length - 400));
    const loud = Math.random() < 0.1;
    const amp = (loud ? 0.3 + Math.random() * 0.25 : 0.05 + Math.random() * 0.15) * (Math.random() < 0.5 ? -1 : 1);
    const len = Math.round(rate * (loud ? 0.004 : 0.0015));
    for (let j = 0; j < len; j++) data[at + j]! += amp * Math.exp((-5 * j) / len) * (0.6 + 0.4 * Math.random());
  }
  return Tone.ToneAudioBuffer.fromArray(data);
}

function lofiKit(out: KitOut): Kit {
  const { own, dispose } = owner();

  const pianoIn = own(new Tone.Gain(1));
  pianoIn.chain(own(new Tone.Filter({ type: "lowpass", frequency: 1900, Q: 0.6 })), out.piano);
  const keys = own(
    new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 2,
      modulationIndex: 1.8,
      oscillator: { type: "sine" },
      modulation: { type: "sine" },
      envelope: { attack: 0.006, decay: 1.8, sustain: 0.25, release: 1 },
      modulationEnvelope: { attack: 0.004, decay: 0.5, sustain: 0.1, release: 0.5 },
    }),
  ).connect(own(new Tone.Volume(8)).connect(pianoIn));
  keys.maxPolyphony = 24;

  const bassIn = own(new Tone.Gain(1));
  bassIn.chain(own(new Tone.Filter({ type: "lowpass", frequency: 700, Q: 0.8 })), out.bass);
  const bass = own(
    new Tone.Synth({
      oscillator: { type: "custom", partials: [1, 0.35, 0.12, 0.05] },
      envelope: { attack: 0.01, decay: 0.4, sustain: 0.55, release: 0.18 },
    }),
  ).connect(own(new Tone.Volume(-3)).connect(bassIn));

  // Everything on the drum kit goes through one filter, as if sampled off an old record.
  const drumOut = own(new Tone.Filter({ type: "lowpass", frequency: 6000, Q: 0.5 })).connect(own(new Tone.Volume(5)).connect(out.drums));
  const kick = own(
    new Tone.MembraneSynth({ pitchDecay: 0.06, octaves: 4, envelope: { attack: 0.002, decay: 0.5, sustain: 0 } }),
  ).connect(drumOut);
  const snareTone = own(new Tone.Filter({ type: "bandpass", frequency: 1500, Q: 0.6 })).connect(drumOut);
  const snare = own(new Tone.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.002, decay: 0.19, sustain: 0 } })).connect(snareTone);
  const hatTone = own(new Tone.Filter({ type: "highpass", frequency: 3800 })).connect(drumOut);
  const hat = own(new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.001, decay: 0.045, sustain: 0 } })).connect(hatTone);
  const shaker = own(new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.008, decay: 0.12, sustain: 0 } })).connect(hatTone);
  const brushTone = own(new Tone.Filter({ type: "bandpass", frequency: 1800, Q: 0.5 })).connect(drumOut);
  const brush = own(new Tone.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.03, decay: 0.3, sustain: 0 } })).connect(brushTone);
  const click = own(new Tone.MembraneSynth({ pitchDecay: 0.006, octaves: 1.5, envelope: { attack: 0.001, decay: 0.06, sustain: 0 } })).connect(drumOut);
  // For fills: a soft tom and a wash of cymbal, through the same dull filter as the rest of the kit.
  const tom = own(new Tone.MembraneSynth({ pitchDecay: 0.07, octaves: 2, envelope: { attack: 0.002, decay: 0.36, sustain: 0 } })).connect(drumOut);
  const wash = own(new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.005, decay: 1, sustain: 0 } })).connect(hatTone);

  const surface = own(new Tone.Player(crackle()));
  surface.loop = true;
  surface.chain(own(new Tone.Filter(700, "highpass")), own(new Tone.Volume(-16)), out.master);

  return {
    sampledIn: { piano: pianoIn, bass: bassIn },
    chord: (freqs, seconds, time, v) => keys.triggerAttackRelease(freqs, seconds, time, v),
    bass: (freq, seconds, time, v) => bass.triggerAttackRelease(freq, seconds, time, v),
    drum(voice, time, v) {
      switch (voice) {
        case "ride": shaker.triggerAttackRelease(0.12, time, v * 0.8); break;
        case "hihat": hat.triggerAttackRelease(0.05, time, v * 0.8); break;
        case "kick": kick.triggerAttackRelease("A0", 0.4, time, v); break;
        case "snare": snare.triggerAttackRelease(0.19, time, v * 0.9); break;
        case "brush": brush.triggerAttackRelease(0.3, time, v * 0.7); break;
        case "rim": click.triggerAttackRelease("C5", 0.05, time, v * 0.8); break;
        case "stick": click.triggerAttackRelease("E5", 0.05, time, v * 0.8); break;
        case "tom-hi": tom.triggerAttackRelease("G3", 0.3, time, v * 0.7); break;
        case "tom-mid": tom.triggerAttackRelease("D3", 0.3, time, v * 0.7); break;
        case "tom-lo": tom.triggerAttackRelease("A2", 0.3, time, v * 0.7); break;
        case "crash": wash.triggerAttackRelease(0.9, time, v * 0.6); break;
      }
    },
    releaseAll() {
      keys.releaseAll();
      bass.triggerRelease(Tone.now());
    },
    running(on) {
      if (on && surface.state !== "started") surface.start();
      else if (!on && surface.state === "started") surface.stop();
    },
    dispose,
  };
}
