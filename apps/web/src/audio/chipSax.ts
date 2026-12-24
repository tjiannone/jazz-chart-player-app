import * as Tone from "tone";
import type { VibratoShape } from "@jcp/core";

/**
 * A saxophone for the chiptune band, made of the plainest waves there are, and
 * played the way a bebop horn is played.
 *
 * It cannot be a recording of a saxophone, and does not try to be. What it copies
 * is how a saxophone behaves, because that is most of what the ear knows one by:
 *
 *  - One note at a time, and the air does not stop between slurred notes: the pitch
 *    moves under the fingers while the sound goes on. A tongued note really starts.
 *  - The body of the horn does not move when the note does. Two fixed resonances sit
 *    where a saxophone's are, whatever is played, so the tone has a throat to it
 *    instead of being the same wave at every pitch.
 *  - It gets brighter as it gets louder, and a soft low note is mostly air and
 *    fundamental (subtone). Three waves are mixed by how hard the note is blown:
 *    a pulse for the reed's edge, a sawtooth for the body, a triangle underneath.
 *  - Every attack has breath and a reed in it: a puff of noise, the pulse opening
 *    from a hollow square to a narrow reedy one (the oldest trick on a sound chip),
 *    and often a bend up into the note from underneath.
 *
 * What is played on it (which notes are tongued, leaned on, ghosted, bent into) is
 * decided in `hornPhrasing`; this only carries it out.
 */

/** One note as it is to be played: the sounding half of a `HornNote`. */
export interface HornGesture {
  midi: number;
  /** When it starts, on the audio clock. */
  time: number;
  /** How long it sounds. Infinity: until it is let go (a key held down). */
  seconds: number;
  /** 0 to 1. */
  level: number;
  tongued: boolean;
  slurNext: boolean;
  accent: boolean;
  ghost: boolean;
  /** Cents under the note the attack starts from, and how long it takes to arrive. */
  scoop: number;
  scoopTime: number;
  /** Cents the pitch sinks as the note is let go. */
  sag: number;
  /** Cents sharp or flat for the whole note. */
  drift: number;
  vibrato: VibratoShape | null;
}

/** The widest the vibrato goes, in cents either side of the note. */
const VIBRATO_CENTS = 15;
/** Set to sit level with the other melody sounds of the chiptune band. */
const LEVEL_DB = -9.5;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Coarse one-bit noise, as from a console's noise channel: the breath in the horn. */
function chipNoise(): Tone.ToneAudioBuffer {
  const data = new Float32Array(Math.round(Tone.getContext().sampleRate * 1.3));
  let value = 1;
  for (let i = 0; i < data.length; i++) {
    if (i % 3 === 0) value = Math.random() < 0.5 ? -1 : 1;
    data[i] = value;
  }
  return Tone.ToneAudioBuffer.fromArray(data);
}

/** What the horn is set to for a note of this pitch, blown this hard. */
function timbre(midi: number, level: number, ghost: boolean) {
  // 0 at the bottom of the horn (G3), 1 at the top (C6).
  const r = clamp((midi - 55) / 29, 0, 1);
  const v = clamp(level, 0, 1);
  if (ghost) {
    // Half-valved and half-blown: hardly any edge, the top shut off.
    return { pulse: 0.07, saw: 0.1, tri: 0.6, cutoff: 650 + 450 * r, f1: 600 + 300 * r, f2: 1400 + 600 * r, width: 0.2, breath: 0.05, gain: 0.62 * v };
  }
  return {
    pulse: 0.16 + 0.3 * v,
    saw: (0.2 + 0.4 * v) * (0.8 + 0.2 * r),
    // More of the plain fundamental when soft and low: subtone.
    tri: (0.6 - 0.34 * v) * (1.1 - 0.35 * r),
    // Brighter the harder it is blown, and a little brighter going up.
    cutoff: 950 + 2500 * v * v + 800 * r,
    // The horn's own resonances: they lean up a little with the register, as a player's throat does.
    f1: 620 + 330 * r,
    f2: 1450 + 650 * r,
    // Pulse width (0 is a square): narrower and reedier the louder the note.
    width: 0.34 + 0.16 * v,
    breath: (0.025 + 0.05 * (1 - v)) * (1.25 - 0.5 * r),
    // The top of the horn sits right on its first resonance and would shout: eased back as it climbs.
    gain: v ** 1.25 * (1 - 0.38 * r * r),
  };
}

export interface ChipSax {
  /** Play one note of a phrased line. */
  phrase(g: HornGesture): void;
  triggerAttackRelease(freq: number, duration: Tone.Unit.Time, time?: number, velocity?: number): void;
  /** A key goes down: tongued if it is the only one, slurred from the one already held. */
  triggerAttack(freq: number, time?: number, velocity?: number): void;
  triggerRelease(freq: number, time?: number): void;
  releaseAll(): void;
  dispose(): void;
}

export function createChipSax(out: Tone.InputNode): ChipSax {
  const nodes: { dispose(): unknown }[] = [];
  const own = <T extends { dispose(): unknown }>(n: T): T => (nodes.push(n), n);

  // --- pitch: one frequency for all three waves, and everything that bends it, in cents
  const freq = own(new Tone.Signal({ value: 440, units: "frequency" }));
  const bend = own(new Tone.Signal({ value: 0, units: "cents" }));
  const vibLfo = own(new Tone.Oscillator({ frequency: 5.2, type: "sine" })).start();
  const vibDepth = own(new Tone.Gain(0));
  vibLfo.connect(vibDepth);
  vibDepth.connect(bend);

  // --- the three waves
  const pulse = own(new Tone.PulseOscillator({ frequency: 440, width: 0.4 }));
  const saw = own(new Tone.Oscillator({ frequency: 440, type: "sawtooth" }));
  const tri = own(new Tone.Oscillator({ frequency: 440, type: "triangle" }));
  const gPulse = own(new Tone.Gain(0.3));
  const gSaw = own(new Tone.Gain(0.3));
  const gTri = own(new Tone.Gain(0.4));
  const mix = own(new Tone.Gain(0.8));
  for (const [osc, gain] of [[pulse, gPulse], [saw, gSaw], [tri, gTri]] as const) {
    freq.connect(osc.frequency);
    bend.connect(osc.detune);
    osc.connect(gain);
    gain.connect(mix);
    osc.start();
  }

  // --- the horn: pushed a little (it hardens when blown), then its brightness and its two resonances
  const drive = own(new Tone.WaveShaper((x) => Math.tanh(1.5 * x) / Math.tanh(1.5), 2048));
  const bright = own(new Tone.Filter({ type: "lowpass", frequency: 2000, Q: 0.8, rolloff: -12 }));
  const f1 = own(new Tone.Filter({ type: "peaking", frequency: 800, Q: 1.5, gain: 5.5 }));
  const f2 = own(new Tone.Filter({ type: "peaking", frequency: 1800, Q: 2.2, gain: 6 }));
  const floor = own(new Tone.Filter({ type: "highpass", frequency: 160, Q: 0.5 }));
  const amp = own(new Tone.Gain(0));
  const level = own(new Tone.Volume(LEVEL_DB));
  mix.chain(drive, bright, f1, f2, floor, amp, level);
  level.connect(out);

  // --- breath: noise through the mouth of the horn, on its own gate
  const air = own(new Tone.Player(chipNoise()));
  air.loop = true;
  const airTone = own(new Tone.Filter({ type: "bandpass", frequency: 2600, Q: 0.7 }));
  const breath = own(new Tone.Gain(0));
  air.chain(airTone, breath, level);
  air.start();

  /** When the note sounding now will have died away, and what it is: for telling a slur from a fresh start. */
  let soundingUntil = -1;
  let soundingMidi = 60;
  /** Keys held down, in the order they went down. */
  let held: number[] = [];

  /** Let the note go at `at`: the air stops, the pitch sinks a little if asked. */
  const letGo = (at: number, quick: boolean, sag: number, drift: number) => {
    amp.gain.setTargetAtTime(0, at, quick ? 0.011 : 0.02);
    breath.gain.setTargetAtTime(0, at, 0.02);
    bright.frequency.setTargetAtTime(600, at, 0.05);
    if (sag > 0) bend.setTargetAtTime(drift - sag, at - 0.03, 0.07);
  };

  const vibrate = (t: number, end: number, shape: VibratoShape | null) => {
    const depth = vibDepth.gain;
    depth.cancelAndHoldAtTime(t);
    depth.linearRampToValueAtTime(0, t + 0.03);
    if (!shape) return;
    const peak = VIBRATO_CENTS * shape.depth;
    vibLfo.frequency.setValueAtTime(shape.rate, t);
    depth.setValueAtTime(0, t + shape.onset);
    if (!Number.isFinite(end)) {
      depth.linearRampToValueAtTime(peak, t + shape.onset + shape.bloom);
      return;
    }
    depth.linearRampToValueAtTime(peak * 0.8, t + shape.onset + shape.bloom);
    depth.linearRampToValueAtTime(peak, end);
    depth.linearRampToValueAtTime(0, end + 0.12);
  };

  const phrase = (g: HornGesture) => {
    const t = Math.max(g.time, Tone.immediate());
    const end = t + g.seconds;
    const T = timbre(g.midi, g.level, g.ghost);
    const f = hz(g.midi);
    // A slur needs a note to slur from. (None, if the tune was started in mid-phrase or the last note was muted.)
    const slurred = !g.tongued && t <= soundingUntil + 0.03;
    const sustain = T.gain * 0.84;

    if (!slurred) {
      // The tongue: whatever was sounding is stopped for an instant, and the note starts from nothing.
      const start = t + 0.005;
      const attack = g.ghost ? 0.03 : g.accent ? 0.008 : 0.013;
      amp.gain.cancelAndHoldAtTime(t);
      amp.gain.linearRampToValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(T.gain * (g.accent ? 1.1 : 1), start + attack);
      amp.gain.setTargetAtTime(sustain, start + attack, 0.07);

      freq.cancelScheduledValues(t);
      freq.setValueAtTime(f, t);
      // Up into the note from underneath, quickly at first.
      bend.cancelScheduledValues(t);
      bend.setValueAtTime(g.drift - g.scoop, t);
      bend.setTargetAtTime(g.drift, t, Math.max(0.004, g.scoopTime / 3));

      // The tone opens as the reed speaks: dull to bright, hollow square to narrow pulse.
      bright.frequency.cancelScheduledValues(t);
      bright.frequency.setValueAtTime(T.cutoff * 0.45, t);
      bright.frequency.linearRampToValueAtTime(T.cutoff * (g.accent ? 1.3 : 1.1), start + 0.03);
      bright.frequency.setTargetAtTime(T.cutoff, start + 0.03, 0.09);
      pulse.width.cancelScheduledValues(t);
      pulse.width.setValueAtTime(g.ghost ? T.width : 0.04, t);
      pulse.width.linearRampToValueAtTime(T.width, start + 0.05);
      for (const [gain, to] of [[gPulse, T.pulse], [gSaw, T.saw], [gTri, T.tri]] as const) {
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(to, t, 0.004);
      }
      f1.frequency.cancelScheduledValues(t);
      f1.frequency.setValueAtTime(T.f1, t);
      f2.frequency.cancelScheduledValues(t);
      f2.frequency.setValueAtTime(T.f2, t);

      // A puff of air on the attack, then only as much as the note has in it.
      const puff = g.ghost ? 0.05 : (0.12 + 0.2 * g.level) * (g.accent ? 1.3 : 1);
      breath.gain.cancelScheduledValues(t);
      breath.gain.setValueAtTime(0, t);
      breath.gain.linearRampToValueAtTime(puff, start + 0.004);
      breath.gain.setTargetAtTime(T.breath, start + 0.004, 0.02);
    } else {
      // A slur: the air goes on and the fingers move. The pitch slides the short way a pad takes to close.
      const interval = Math.abs(g.midi - soundingMidi);
      const slide = clamp(0.009 + 0.0016 * interval, 0.009, 0.03);
      freq.cancelAndHoldAtTime(t);
      freq.exponentialRampToValueAtTime(f, t + slide);
      bend.cancelAndHoldAtTime(t);
      bend.setTargetAtTime(g.drift, t, 0.02);

      amp.gain.cancelAndHoldAtTime(t);
      if (g.accent) {
        // Leaned on with the breath, not the tongue.
        amp.gain.setTargetAtTime(T.gain * 1.12, t, 0.012);
        amp.gain.setTargetAtTime(sustain, t + 0.05, 0.07);
      } else amp.gain.setTargetAtTime(sustain, t, 0.022);

      bright.frequency.cancelAndHoldAtTime(t);
      bright.frequency.setTargetAtTime(T.cutoff, t, 0.025);
      pulse.width.cancelAndHoldAtTime(t);
      pulse.width.setTargetAtTime(T.width, t, 0.03);
      for (const [gain, to] of [[gPulse, T.pulse], [gSaw, T.saw], [gTri, T.tri]] as const) {
        gain.gain.cancelAndHoldAtTime(t);
        gain.gain.setTargetAtTime(to, t, 0.02);
      }
      f1.frequency.cancelAndHoldAtTime(t);
      f1.frequency.setTargetAtTime(T.f1, t, 0.03);
      f2.frequency.cancelAndHoldAtTime(t);
      f2.frequency.setTargetAtTime(T.f2, t, 0.03);
      breath.gain.cancelAndHoldAtTime(t);
      breath.gain.setTargetAtTime(T.breath, t, 0.02);
    }

    vibrate(t, end, g.vibrato);

    // A held note is not held still: it fills out a little, then eases as the breath is spent.
    if (Number.isFinite(end) && g.seconds >= 0.5 && !g.ghost) {
      amp.gain.setTargetAtTime(sustain * 1.1, t + 0.12, g.seconds * 0.2);
      bright.frequency.setTargetAtTime(T.cutoff * 1.12, t + 0.12, g.seconds * 0.2);
      amp.gain.setTargetAtTime(sustain * 0.82, t + g.seconds * 0.62, g.seconds * 0.22);
      bright.frequency.setTargetAtTime(T.cutoff * 0.85, t + g.seconds * 0.62, g.seconds * 0.22);
    }

    if (Number.isFinite(end)) {
      // Held into the next note if that one is slurred from this: it takes over when it comes. Should it
      // never come (the tune was stopped, or its turn came late), the note lets go by itself just after.
      const at = g.slurNext ? end + 0.09 : end;
      letGo(at, !g.slurNext && g.seconds < 0.14, g.slurNext ? 0 : g.sag, g.drift);
      soundingUntil = g.slurNext ? end + 0.09 : end + 0.04;
    } else soundingUntil = Infinity;
    soundingMidi = g.midi;
  };

  /** A plain note, for a key pressed or a sound tried out: tongued, with a small bend into it. */
  const plain = (midi: number, time: number, seconds: number, velocity: number, tongued: boolean): HornGesture => ({
    midi,
    time,
    seconds,
    level: clamp(velocity, 0.2, 1),
    tongued,
    slurNext: false,
    accent: false,
    ghost: false,
    scoop: tongued ? 24 : 0,
    scoopTime: 0.03,
    sag: 0,
    drift: 0,
    // Under a held key the vibrato comes in after a moment, as it would at the end of a phrase.
    vibrato: Number.isFinite(seconds) ? null : { onset: 0.45, bloom: 0.6, depth: 0.8, rate: 5.3 },
  });
  const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);

  return {
    phrase,
    triggerAttackRelease(f, duration, time, velocity = 0.8) {
      phrase(plain(midiOf(f), time ?? Tone.immediate(), Tone.Time(duration).toSeconds(), velocity, true));
    },
    triggerAttack(f, time, velocity = 0.8) {
      const midi = midiOf(f);
      phrase(plain(midi, time ?? Tone.immediate(), Infinity, velocity, held.length === 0));
      held = held.filter((m) => Math.abs(m - midi) > 0.01).concat(midi);
    },
    triggerRelease(f, time) {
      const midi = midiOf(f);
      const at = time ?? Tone.immediate();
      const wasSounding = held.length > 0 && Math.abs(held[held.length - 1]! - midi) < 0.01;
      held = held.filter((m) => Math.abs(m - midi) > 0.01);
      if (!wasSounding) return;
      const back = held[held.length - 1];
      // Lifting the top key of two falls back to the one still down, slurred; lifting the last lets the note go.
      if (back !== undefined) phrase(plain(back, at, Infinity, 0.75, false));
      else {
        amp.gain.cancelAndHoldAtTime(at);
        breath.gain.cancelAndHoldAtTime(at);
        vibDepth.gain.cancelAndHoldAtTime(at);
        vibDepth.gain.linearRampToValueAtTime(0, at + 0.08);
        letGo(at, false, 0, 0);
        soundingUntil = at + 0.04;
      }
    },
    releaseAll() {
      const now = Tone.immediate();
      held = [];
      for (const p of [amp.gain, breath.gain, vibDepth.gain]) {
        p.cancelAndHoldAtTime(now);
        p.setTargetAtTime(0, now, 0.015);
      }
      soundingUntil = -1;
    },
    dispose() {
      nodes.forEach((n) => n.dispose());
    },
  };
}
