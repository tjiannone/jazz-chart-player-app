import * as Tone from "tone";

/**
 * A saxophone for the chiptune band, made of the plainest waves there are.
 *
 * It cannot be a recording of a saxophone, and does not try to be. It aims to be a
 * horn that sounds well and is played simply and cleanly, which is to say like a good
 * player on a good day: in tune, even from note to note, each phrase one breath.
 *
 *  - One note at a time, and the air does not stop inside a phrase. Through a slur the
 *    pitch moves under the fingers while the sound goes on. A tongued note starts fresh,
 *    softly: there is no bite to it.
 *  - Four waves locked to one pitch (one horn, not a section): a narrow pulse for the
 *    reed's edge, a sawtooth for the body, a triangle underneath, and a hollow square
 *    that an attack opens out of. They are built from harmonics that all add, so the
 *    second to fifth harmonics are nearly as strong as the fundamental, as a saxophone's
 *    are, and nothing fizzes above the note.
 *  - The body of the horn does not move when the note does: three gentle resonances sit
 *    where a saxophone's are. Because fixed resonances favour some notes over others,
 *    each note's loudness is trimmed (EVEN_DB) so that a line comes out level.
 *  - Vibrato only where a player would use it: late in a properly long note.
 *  - It stands in a little room.
 *
 * What is played on it (which notes are tongued, how loud the line is) is decided in
 * `hornPhrasing`; this only carries it out.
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
  /** Tongued lightly: marked, but the air does not stop. */
  soft: boolean;
  /** Held right into the next note. */
  slurNext: boolean;
  /** Cents under the note the attack starts from, and how long it takes to arrive. */
  scoop: number;
  scoopTime: number;
  vibrato: { onset: number; bloom: number; depth: number; rate: number } | null;
}

/** The widest the vibrato goes, in cents either side of the note. */
const VIBRATO_CENTS = 24;
/** Set to sit level with the other melody sounds of the chiptune band. */
const LEVEL_DB = -12;
/** How much of the horn goes to the room. */
const ROOM = 0.12;

/**
 * How much each note is trimmed, in dB, so that all are equally loud to the ear at the same
 * blowing. Measured (A-weighted) from this instrument itself, G3 to E6; see the README.
 */
const EVEN_FROM = 55;
// prettier-ignore
const EVEN_DB: number[] = [4.7, 4.4, 4.1, 3.8, 3.5, 3.1, 2.8, 2.5, 2.2, 1.9, 1.7, 1.3, 1.1, 0.9, 0.5, 0.2, 0.0, -0.1, -0.5, -0.8, -1.2, -1.5, -1.9, -2.1, -2.6, -3.1, -3.5, -4.1, -4.4, -4.4, -4.9, -4.8, -5.0, -4.8];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const even = (midi: number) => {
  if (!EVEN_DB.length) return 1;
  const at = clamp(midi - EVEN_FROM, 0, EVEN_DB.length - 1);
  const lo = Math.floor(at);
  const hi = Math.min(EVEN_DB.length - 1, lo + 1);
  return 10 ** ((EVEN_DB[lo]! + (EVEN_DB[hi]! - EVEN_DB[lo]!) * (at - lo)) / 20);
};

/** A short burst of plain noise, for the breath at the start of a phrase. */
function breathNoise(): Tone.ToneAudioBuffer {
  const data = new Float32Array(Math.round(Tone.getContext().sampleRate * 1.1));
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return Tone.ToneAudioBuffer.fromArray(data);
}

/**
 * The four waves, each as a list of harmonic strengths. Made this way for two reasons: there are
 * no hard edges, so nothing fizzes above the note; and every harmonic of every wave points the same
 * way, so that mixed together they add. (Ordinary pulse and sawtooth waves locked to one pitch
 * cancel half of each other's harmonics, which leaves a hollow hoot.)
 */
const HARMONICS = 56;
const partials = (strength: (n: number) => number) => Array.from({ length: HARMONICS }, (_, k) => strength(k + 1));
const WAVES = {
  /** Every harmonic, falling away evenly: the body. */
  saw: partials((n) => 1 / n),
  /** A narrow pulse (27% wide): strong low harmonics with gaps higher up, the nasal edge of a reed. */
  pulse: partials((n) => Math.abs(Math.sin(n * Math.PI * 0.27)) / n),
  /** Odd harmonics only: hollow, a closed reed. */
  square: partials((n) => (n % 2 ? 1 / n : 0)),
  /** Hardly more than the fundamental: the breathy bottom of the horn. */
  triangle: partials((n) => (n % 2 ? 1 / (n * n) : 0)),
};

/** What the horn is set to for a note of this pitch, blown this hard. */
function timbre(midi: number, level: number) {
  // 0 at the bottom of the horn (G3), 1 at the top (C6).
  const r = clamp((midi - 55) / 29, 0, 1);
  const v = clamp(level, 0, 1);
  return {
    square: 0.03,
    pulse: 0.2 + 0.36 * v,
    saw: (0.26 + 0.4 * v) * (0.85 + 0.15 * r),
    // The plain fundamental only when soft and low: subtone.
    tri: 0.42 * (1 - v) * (1 - v) * (1.2 - 0.6 * r),
    // Brighter the harder it is blown, and a little brighter going up.
    cutoff: 1500 + 2600 * v * v + 700 * r,
    // The horn's own resonances: they lean up a little with the register, as a player's throat does.
    f1: 640 + 320 * r,
    f2: 1500 + 600 * r,
    f3: 2800 + 400 * r,
    gain: v ** 1.3 * even(midi),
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

  // --- pitch: one frequency for all the waves, and what bends it, in cents
  const freq = own(new Tone.Signal({ value: 440, units: "frequency" }));
  const bend = own(new Tone.Signal({ value: 0, units: "cents" }));

  // --- the waves
  const square = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.square }));
  const pulse = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.pulse }));
  const saw = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.saw }));
  const tri = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.triangle }));
  const gSquare = own(new Tone.Gain(0.03));
  const gPulse = own(new Tone.Gain(0.3));
  const gSaw = own(new Tone.Gain(0.3));
  const gTri = own(new Tone.Gain(0.1));
  const mix = own(new Tone.Gain(0.8));
  for (const [osc, gain] of [[square, gSquare], [pulse, gPulse], [saw, gSaw], [tri, gTri]] as const) {
    freq.connect(osc.frequency);
    bend.connect(osc.detune);
    osc.connect(gain);
    gain.connect(mix);
    osc.start();
  }

  // --- the horn: its brightness, and its three resonances, kept broad and gentle
  const drive = own(new Tone.WaveShaper((x) => Math.tanh(1.2 * x) / Math.tanh(1.2), 2048));
  const bright = own(new Tone.Filter({ type: "lowpass", frequency: 2800, Q: 0.7, rolloff: -12 }));
  // A saxophone's second to fifth harmonics are nearly as strong as its fundamental. That is also
  // where a phone's speaker can be heard, which it cannot be at the fundamental of most of these notes.
  const presence = own(new Tone.Filter({ type: "highshelf", frequency: 700, gain: 4 }));
  const f1 = own(new Tone.Filter({ type: "peaking", frequency: 800, Q: 1.1, gain: 4 }));
  const f2 = own(new Tone.Filter({ type: "peaking", frequency: 1800, Q: 1.5, gain: 4.5 }));
  const f3 = own(new Tone.Filter({ type: "peaking", frequency: 3000, Q: 2, gain: 3 }));
  const floor = own(new Tone.Filter({ type: "highpass", frequency: 160, Q: 0.5 }));
  const top = own(new Tone.Filter({ type: "lowpass", frequency: 5600, Q: 0.5 }));
  const amp = own(new Tone.Gain(0));
  const level = own(new Tone.Volume(LEVEL_DB));
  mix.chain(drive, bright, presence, f1, f2, f3, floor, top, amp, level);
  level.connect(out);

  // --- the room it stands in
  const room = own(new Tone.Reverb({ decay: 1.2, preDelay: 0.012, wet: 1 }));
  const toRoom = own(new Tone.Gain(ROOM));
  level.chain(toRoom, room);
  room.connect(out);

  // --- breath: a soft puff as a phrase starts, and nothing after it
  const air = own(new Tone.Player(breathNoise()));
  air.loop = true;
  const airTone = own(new Tone.Filter({ type: "bandpass", frequency: 2200, Q: 0.6 }));
  const breath = own(new Tone.Gain(0));
  air.chain(airTone, breath, level);
  air.start();

  // --- vibrato: the pitch, and the loudness a very little with it
  const vibLfo = own(new Tone.Oscillator({ frequency: 5.2, type: "sine" })).start();
  const vib = own(new Tone.Gain(0));
  vibLfo.connect(vib);
  const vibPitch = own(new Tone.Gain(VIBRATO_CENTS));
  const vibLoud = own(new Tone.Gain(0.02));
  vib.fan(vibPitch, vibLoud);
  vibPitch.connect(bend);
  vibLoud.connect(amp.gain);

  /** When the note sounding now will have died away, and what it is: for telling a slur from a fresh start. */
  let soundingUntil = -1;
  let soundingMidi = 60;
  /** Keys held down, in the order they went down. */
  let held: number[] = [];

  type Setting = ReturnType<typeof timbre>;
  /** Move the tone to what this note asks for, over `over` seconds. */
  const settle = (T: Setting, t: number, over: number) => {
    const to: [Tone.Param<"gain"> | Tone.Signal<"frequency">, number][] = [
      [gSquare.gain, T.square],
      [gPulse.gain, T.pulse],
      [gSaw.gain, T.saw],
      [gTri.gain, T.tri],
      [bright.frequency, T.cutoff],
      [f1.frequency, T.f1],
      [f2.frequency, T.f2],
      [f3.frequency, T.f3],
    ];
    for (const [param, value] of to) {
      param.cancelAndHoldAtTime(t);
      param.setTargetAtTime(value, t, over);
    }
  };

  const vibrate = (t: number, end: number, shape: HornGesture["vibrato"]) => {
    const depth = vib.gain;
    depth.cancelAndHoldAtTime(t);
    depth.linearRampToValueAtTime(0, t + 0.03);
    if (!shape) return;
    vibLfo.frequency.setValueAtTime(shape.rate, t);
    depth.setValueAtTime(0, t + shape.onset);
    if (!Number.isFinite(end)) {
      depth.linearRampToValueAtTime(shape.depth, t + shape.onset + shape.bloom);
      return;
    }
    depth.linearRampToValueAtTime(shape.depth * 0.8, t + shape.onset + shape.bloom);
    depth.linearRampToValueAtTime(shape.depth, end);
    depth.linearRampToValueAtTime(0, end + 0.03);
  };

  const phrase = (g: HornGesture) => {
    const t = Math.max(g.time, Tone.immediate());
    const end = t + g.seconds;
    const T = timbre(g.midi, g.level);
    const f = hz(g.midi);
    // A slur or a light tongue needs a note to carry on from. (None, if the tune was started in mid-phrase
    // or the last note was muted: then the note simply starts.)
    const sounding = t <= soundingUntil + 0.03;

    if (!g.tongued && sounding) {
      // A slur: the air goes on and the fingers move. The pitch slides the short way a pad takes to close.
      const slide = clamp(0.009 + 0.0016 * Math.abs(g.midi - soundingMidi), 0.009, 0.03);
      freq.cancelAndHoldAtTime(t);
      freq.exponentialRampToValueAtTime(f, t + slide);
      bend.cancelAndHoldAtTime(t);
      bend.setTargetAtTime(0, t, 0.02);
      amp.gain.cancelAndHoldAtTime(t);
      amp.gain.setTargetAtTime(T.gain, t, 0.03);
      settle(T, t, 0.025);
    } else if (g.tongued && g.soft && sounding) {
      // The light tongue: the reed is touched and let go. The sound dips a little and comes back; it never stops.
      freq.cancelAndHoldAtTime(t);
      freq.exponentialRampToValueAtTime(f, t + 0.008);
      bend.cancelAndHoldAtTime(t);
      bend.setTargetAtTime(0, t, 0.01);
      amp.gain.cancelAndHoldAtTime(t);
      amp.gain.setTargetAtTime(T.gain * 0.72, t, 0.006);
      amp.gain.setTargetAtTime(T.gain, t + 0.012, 0.012);
      settle(T, t, 0.015);
    } else {
      // A fresh start: whatever was sounding stops for an instant, and the note comes in softly.
      const start = t + 0.006;
      amp.gain.cancelAndHoldAtTime(t);
      amp.gain.linearRampToValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(T.gain, start + 0.02);
      freq.cancelScheduledValues(t);
      freq.setValueAtTime(f, t);
      bend.cancelScheduledValues(t);
      bend.setValueAtTime(-g.scoop, t);
      bend.setTargetAtTime(0, t, Math.max(0.004, g.scoopTime / 3));
      settle(T, t, 0.004);
      // The reed opens: a shade duller and hollower for the first few hundredths of a second.
      bright.frequency.cancelScheduledValues(t);
      bright.frequency.setValueAtTime(T.cutoff * 0.7, t);
      bright.frequency.linearRampToValueAtTime(T.cutoff, start + 0.045);
      gSquare.gain.cancelScheduledValues(t);
      gSquare.gain.setValueAtTime(T.pulse * 0.4, t);
      gSquare.gain.setTargetAtTime(T.square, start, 0.015);
      gPulse.gain.cancelScheduledValues(t);
      gPulse.gain.setValueAtTime(T.pulse * 0.6, t);
      gPulse.gain.setTargetAtTime(T.pulse, start, 0.015);
      // A soft puff of air.
      breath.gain.cancelScheduledValues(t);
      breath.gain.setValueAtTime(0, t);
      breath.gain.linearRampToValueAtTime(0.02 + 0.03 * g.level, start + 0.004);
      breath.gain.setTargetAtTime(0, start + 0.004, 0.02);
    }

    vibrate(t, end, g.vibrato);

    if (Number.isFinite(end)) {
      // Held into the next note when that one carries on from this: it takes over when it comes. Should it
      // never come (the tune was stopped, or its turn came late), the note lets go by itself just after.
      const at = g.slurNext ? end + 0.09 : end;
      amp.gain.setTargetAtTime(0, at, 0.025);
      soundingUntil = at + (g.slurNext ? 0 : 0.04);
    } else soundingUntil = Infinity;
    soundingMidi = g.midi;
  };

  /** A plain note, for a key pressed or a sound tried out. */
  const plain = (midi: number, time: number, seconds: number, velocity: number, tongued: boolean): HornGesture => ({
    midi,
    time,
    seconds,
    level: clamp(velocity * 0.9, 0.2, 1),
    tongued,
    soft: false,
    slurNext: false,
    scoop: 0,
    scoopTime: 0,
    // Under a held key the vibrato comes in after a moment, as it would late in a long note.
    vibrato: Number.isFinite(seconds) ? null : { onset: 0.55, bloom: 0.6, depth: 0.8, rate: 5.2 },
  });
  const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);
  const quiet = [amp.gain, breath.gain, vib.gain];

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
      if (back !== undefined) phrase(plain(back, at, Infinity, 0.8, false));
      else {
        for (const p of quiet) p.cancelAndHoldAtTime(at);
        vib.gain.linearRampToValueAtTime(0, at + 0.03);
        amp.gain.setTargetAtTime(0, at, 0.025);
        soundingUntil = at + 0.04;
      }
    },
    releaseAll() {
      const now = Tone.immediate();
      held = [];
      for (const p of quiet) {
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
