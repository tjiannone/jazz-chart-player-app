import * as Tone from "tone";

/**
 * A saxophone for the chiptune band, made of the plainest waves there are, and
 * played the way a bebop horn is played.
 *
 * It cannot be a recording of a saxophone, and does not try to be. What it copies
 * is how a saxophone behaves, because that is most of what the ear knows one by:
 *
 *  - One note at a time, and the air does not stop inside a phrase. Through a slur
 *    the pitch moves under the fingers while the sound goes on; a light tongue only
 *    dents the sound; a hard tongue (the start of a phrase, a repeated note) really
 *    starts it again.
 *  - The body of the horn does not move when the note does. Three fixed resonances
 *    sit where a saxophone's are, whatever is played, so the tone has a throat to it
 *    instead of being the same wave at every pitch.
 *  - It gets brighter and buzzier as it gets louder, and a soft low note is mostly
 *    air and fundamental (subtone). Four waves are mixed by how hard the note is
 *    blown: a narrow pulse for the reed's edge, a sawtooth for the body, a triangle
 *    underneath, and a hollow square that every attack opens out of. All four are
 *    locked to one pitch: one horn, not a section. A little noise is chopped by the
 *    reed at the pitch of the note, which is the rasp in a hard-blown saxophone.
 *  - Every attack has breath and a reed in it; a phrase ends with the air going out;
 *    vibrato moves the loudness and the brightness with the pitch, as a jaw does.
 *  - It stands in a room. (A dry lead sounds like a test tone; a horn never does.)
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
  /** Tongued lightly: marked, but the air does not stop. */
  soft: boolean;
  /** Held right into the next note. */
  slurNext: boolean;
  /** The last note before a breath. */
  ends: boolean;
  accent: boolean;
  ghost: boolean;
  /** Cents under the note the attack starts from, and how long it takes to arrive. */
  scoop: number;
  scoopTime: number;
  /** Flicked into from this many cents below, held there for `graceTime`. */
  grace: number;
  graceTime: number;
  /** Cents the pitch sinks as the note is let go. */
  sag: number;
  /** Cents the pitch falls away through the release. */
  fall: number;
  /** Cents sharp or flat for the whole note. */
  drift: number;
  vibrato: { onset: number; bloom: number; depth: number; rate: number } | null;
}

/** The widest the vibrato goes, in cents either side of the note. */
const VIBRATO_CENTS = 24;
/** Set to sit level with the other melody sounds of the chiptune band. */
const LEVEL_DB = -13.5;
/** How much of the horn goes to the room. */
const ROOM = 0.16;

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
function timbre(midi: number, level: number, ghost: boolean, accent: boolean) {
  // 0 at the bottom of the horn (G3), 1 at the top (C6).
  const r = clamp((midi - 55) / 29, 0, 1);
  const v = clamp(level, 0, 1);
  // The horn's own resonances: they lean up a little with the register, as a player's throat does.
  const body = { f1: 640 + 320 * r, f2: 1500 + 600 * r, f3: 2800 + 400 * r };
  if (ghost) {
    // Half-valved and half-blown: hardly any edge, the top shut off.
    return { ...body, square: 0.04, pulse: 0.06, saw: 0.1, tri: 0.5, cutoff: 700 + 500 * r, rasp: 0.002, breath: 0.02, gain: 0.62 * v };
  }
  return {
    ...body,
    square: 0.03 + 0.04 * (1 - v),
    pulse: 0.2 + 0.36 * v,
    saw: (0.26 + 0.4 * v) * (0.85 + 0.15 * r),
    // The plain fundamental only when soft and low: subtone.
    tri: 0.42 * (1 - v) * (1 - v) * (1.2 - 0.6 * r),
    // Brighter the harder it is blown, and a little brighter going up.
    cutoff: 1300 + 2900 * v * v + 700 * r,
    // The reed's buzz comes in only when the horn is pushed.
    rasp: (0.004 + 0.035 * v * v) * (accent ? 1.35 : 1),
    breath: (0.008 + 0.022 * (1 - v)) * (1.25 - 0.5 * r),
    // The top of the horn sits right on its first resonance and would shout: eased back as it climbs.
    gain: v ** 1.3 * (1 - 0.38 * r * r),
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

  // --- pitch: one frequency for all the waves, and everything that bends it, in cents
  const freq = own(new Tone.Signal({ value: 440, units: "frequency" }));
  const bend = own(new Tone.Signal({ value: 0, units: "cents" }));

  // --- the waves, each made from harmonics (no hard edges, so no fizz above the note)
  const square = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.square }));
  const pulse = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.pulse }));
  const saw = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.saw }));
  const tri = own(new Tone.Oscillator({ frequency: 440, type: "custom", partials: WAVES.triangle }));
  const gSquare = own(new Tone.Gain(0.05));
  const gPulse = own(new Tone.Gain(0.3));
  const gSaw = own(new Tone.Gain(0.3));
  const gTri = own(new Tone.Gain(0.4));
  const mix = own(new Tone.Gain(0.8));
  const waves = [[square, gSquare], [pulse, gPulse], [saw, gSaw], [tri, gTri]] as const;
  for (const [osc, gain] of waves) {
    freq.connect(osc.frequency);
    bend.connect(osc.detune);
    osc.connect(gain);
    gain.connect(mix);
    osc.start();
  }

  // --- the horn: pushed a little (it hardens when blown), its brightness, its three resonances
  const drive = own(new Tone.WaveShaper((x) => Math.tanh(1.7 * x) / Math.tanh(1.7), 2048));
  const bright = own(new Tone.Filter({ type: "lowpass", frequency: 2000, Q: 0.9, rolloff: -12 }));
  const f1 = own(new Tone.Filter({ type: "peaking", frequency: 800, Q: 1.6, gain: 8 }));
  const f2 = own(new Tone.Filter({ type: "peaking", frequency: 1800, Q: 2.8, gain: 8 }));
  const f3 = own(new Tone.Filter({ type: "peaking", frequency: 3000, Q: 3, gain: 5 }));
  // A saxophone's second to fifth harmonics are nearly as strong as its fundamental. That is also
  // where a phone's speaker can be heard, which it cannot be at the fundamental of most of these notes.
  const presence = own(new Tone.Filter({ type: "highshelf", frequency: 700, gain: 5 }));
  const floor = own(new Tone.Filter({ type: "highpass", frequency: 160, Q: 0.5 }));
  const top = own(new Tone.Filter({ type: "lowpass", frequency: 5600, Q: 0.5 }));
  const amp = own(new Tone.Gain(0));
  const level = own(new Tone.Volume(LEVEL_DB));
  mix.chain(drive, bright, presence, f1, f2, f3, floor, top, amp, level);
  level.connect(out);

  // --- the room it stands in
  const room = own(new Tone.Reverb({ decay: 1.3, preDelay: 0.012, wet: 1 }));
  const toRoom = own(new Tone.Gain(ROOM));
  level.chain(toRoom, room);
  room.connect(out);

  // --- breath: noise through the mouth of the horn, on its own gate
  const air = own(new Tone.Player(chipNoise()));
  air.loop = true;
  const airTone = own(new Tone.Filter({ type: "bandpass", frequency: 2600, Q: 0.7 }));
  const breath = own(new Tone.Gain(0));
  air.chain(airTone, breath, level);
  air.start();
  // --- rasp: the same noise let through only while the reed is open, once a cycle, into the horn
  const rasp = own(new Tone.Gain(0));
  const reed = own(new Tone.Gain(0));
  air.connect(rasp);
  pulse.connect(reed);
  reed.connect(rasp.gain);
  rasp.connect(mix);

  // --- vibrato: the jaw moves the pitch, and the loudness and brightness go with it
  const vibLfo = own(new Tone.Oscillator({ frequency: 5.8, type: "sine" })).start();
  const vib = own(new Tone.Gain(0));
  vibLfo.connect(vib);
  const vibPitch = own(new Tone.Gain(VIBRATO_CENTS));
  const vibLoud = own(new Tone.Gain(0.045));
  const vibBright = own(new Tone.Gain(240));
  vib.fan(vibPitch, vibLoud, vibBright);
  vibPitch.connect(bend);
  vibLoud.connect(amp.gain);
  vibBright.connect(bright.frequency);
  // --- and nothing about a held tone is quite still: the brightness wanders a little
  for (const [rate, depth] of [[0.43, 55], [1.13, 35]] as const) {
    const wander = own(new Tone.Oscillator({ frequency: rate, type: "sine" })).start();
    const amount = own(new Tone.Gain(depth));
    wander.connect(amount);
    amount.connect(bright.frequency);
  }

  /** When the note sounding now will have died away, and what it is: for telling a slur from a fresh start. */
  let soundingUntil = -1;
  let soundingMidi = 60;
  /** Keys held down, in the order they went down. */
  let held: number[] = [];

  type Tone_ = ReturnType<typeof timbre>;
  const setWaves = (T: Tone_, t: number, over: number) => {
    for (const [gain, to] of [[gSaw, T.saw], [gTri, T.tri]] as const) {
      gain.gain.cancelAndHoldAtTime(t);
      gain.gain.setTargetAtTime(to, t, over);
    }
    for (const [param, to] of [[rasp.gain, T.rasp / 2], [reed.gain, T.rasp / 2], [f1.frequency, T.f1], [f2.frequency, T.f2], [f3.frequency, T.f3]] as const) {
      param.cancelAndHoldAtTime(t);
      param.setTargetAtTime(to, t, Math.max(over, 0.01));
    }
  };

  /** Let the note go at `at`: the air stops; the pitch sinks or falls away if asked; a phrase ends on the breath. */
  const letGo = (at: number, g: HornGesture, T: Tone_, carried: boolean) => {
    const falling = !carried && g.fall > 0;
    amp.gain.setTargetAtTime(0, at, falling ? 0.032 : !carried && g.seconds < 0.14 ? 0.011 : 0.02);
    bright.frequency.setTargetAtTime(600, at, 0.05);
    rasp.gain.setTargetAtTime(0, at, 0.02);
    reed.gain.setTargetAtTime(0, at, 0.02);
    if (!carried && g.ends && !g.ghost) {
      // The air goes on a moment after the note.
      breath.gain.setTargetAtTime(T.breath * 2.5 + 0.02, at, 0.012);
      breath.gain.setTargetAtTime(0, at + 0.035, 0.04);
    } else breath.gain.setTargetAtTime(0, at, 0.02);
    if (falling) bend.setTargetAtTime(g.drift - g.fall, at - 0.015, 0.05);
    else if (!carried && g.sag > 0) bend.setTargetAtTime(g.drift - g.sag, at - 0.03, 0.07);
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
    const T = timbre(g.midi, g.level, g.ghost, g.accent);
    const f = hz(g.midi);
    // A slur or a light tongue needs a note to carry on from. (None, if the tune was started in mid-phrase
    // or the last note was muted: then the note simply starts.)
    const sounding = t <= soundingUntil + 0.03;
    const slurred = !g.tongued && sounding;
    const light = g.tongued && g.soft && sounding;
    const sustain = T.gain * 0.84;
    const peak = T.gain * (g.accent ? 1.12 : 1);
    // Where the note proper arrives: straight away, or after the flick up into it.
    const arrive = g.grace > 0 ? t + g.graceTime : t;

    if (slurred) {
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
        amp.gain.setTargetAtTime(peak, t, 0.012);
        amp.gain.setTargetAtTime(sustain, t + 0.05, 0.07);
      } else amp.gain.setTargetAtTime(sustain, t, 0.022);
      bright.frequency.cancelAndHoldAtTime(t);
      bright.frequency.setTargetAtTime(T.cutoff, t, 0.025);
      for (const [gain, to] of [[gSquare, T.square], [gPulse, T.pulse]] as const) {
        gain.gain.cancelAndHoldAtTime(t);
        gain.gain.setTargetAtTime(to, t, 0.02);
      }
      setWaves(T, t, 0.02);
      breath.gain.cancelAndHoldAtTime(t);
      breath.gain.setTargetAtTime(T.breath, t, 0.02);
    } else if (light) {
      // The light tongue ("du"): the reed is touched and let go. The sound dents and comes back; it never stops.
      freq.cancelAndHoldAtTime(t);
      freq.exponentialRampToValueAtTime(f, t + 0.006);
      bend.cancelAndHoldAtTime(t);
      if (g.grace > 0) {
        bend.setTargetAtTime(g.drift - g.grace, t, 0.002);
        bend.setValueAtTime(g.drift - g.grace, arrive - 0.012);
        bend.linearRampToValueAtTime(g.drift, arrive);
      } else {
        bend.setTargetAtTime(g.drift - g.scoop, t, 0.002);
        bend.setTargetAtTime(g.drift, t + 0.006, Math.max(0.004, g.scoopTime / 3));
      }
      amp.gain.cancelAndHoldAtTime(t);
      amp.gain.setTargetAtTime(T.gain * 0.5, t, 0.004);
      amp.gain.setTargetAtTime(g.grace > 0 ? T.gain * 0.8 : peak, t + 0.008, 0.006);
      if (g.grace > 0) amp.gain.setTargetAtTime(peak, arrive, 0.008);
      amp.gain.setTargetAtTime(sustain, arrive + 0.04, 0.07);
      bright.frequency.cancelAndHoldAtTime(t);
      bright.frequency.setTargetAtTime(T.cutoff * 0.65, t, 0.004);
      bright.frequency.setTargetAtTime(T.cutoff * (g.accent ? 1.3 : 1.08), t + 0.008, 0.01);
      bright.frequency.setTargetAtTime(T.cutoff, arrive + 0.045, 0.08);
      // The reed closes for an instant: a flash of the hollow wave, then the edge again.
      gSquare.gain.cancelAndHoldAtTime(t);
      gSquare.gain.setTargetAtTime(T.pulse * 0.6, t, 0.003);
      gSquare.gain.setTargetAtTime(T.square, t + 0.012, 0.02);
      gPulse.gain.cancelAndHoldAtTime(t);
      gPulse.gain.setTargetAtTime(T.pulse * 0.45, t, 0.003);
      gPulse.gain.setTargetAtTime(T.pulse, t + 0.012, 0.02);
      setWaves(T, t, 0.01);
      breath.gain.cancelAndHoldAtTime(t);
      breath.gain.setTargetAtTime((0.025 + 0.045 * g.level) * (g.accent ? 1.3 : 1), t, 0.003);
      breath.gain.setTargetAtTime(T.breath, t + 0.012, 0.02);
    } else {
      // The hard tongue: whatever was sounding is stopped for an instant, and the note starts from nothing.
      const start = t + 0.005;
      const attack = g.ghost ? 0.03 : g.accent ? 0.008 : 0.013;
      amp.gain.cancelAndHoldAtTime(t);
      amp.gain.linearRampToValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(g.grace > 0 ? T.gain * 0.8 : peak, start + attack);
      if (g.grace > 0) amp.gain.setTargetAtTime(peak, arrive, 0.008);
      amp.gain.setTargetAtTime(sustain, Math.max(start + attack, arrive + 0.03), 0.07);

      freq.cancelScheduledValues(t);
      freq.setValueAtTime(f, t);
      bend.cancelScheduledValues(t);
      if (g.grace > 0) {
        // Flicked up from the half step below.
        bend.setValueAtTime(g.drift - g.grace, t);
        bend.setValueAtTime(g.drift - g.grace, arrive - 0.012);
        bend.linearRampToValueAtTime(g.drift, arrive);
      } else {
        // Up into the note from underneath, quickly at first.
        bend.setValueAtTime(g.drift - g.scoop, t);
        bend.setTargetAtTime(g.drift, t, Math.max(0.004, g.scoopTime / 3));
      }

      // The tone opens as the reed speaks: dull to bright, the hollow wave giving way to the edge.
      bright.frequency.cancelScheduledValues(t);
      bright.frequency.setValueAtTime(T.cutoff * 0.45, t);
      bright.frequency.linearRampToValueAtTime(T.cutoff * (g.accent ? 1.3 : 1.1), start + 0.03);
      bright.frequency.setTargetAtTime(T.cutoff, Math.max(start + 0.03, arrive + 0.02), 0.09);
      gSquare.gain.cancelScheduledValues(t);
      gSquare.gain.setValueAtTime(g.ghost ? T.square : T.pulse * 0.9, t);
      gSquare.gain.setTargetAtTime(T.square, start, 0.018);
      gPulse.gain.cancelScheduledValues(t);
      gPulse.gain.setValueAtTime(g.ghost ? T.pulse : 0.02, t);
      gPulse.gain.setTargetAtTime(T.pulse, start, 0.018);
      setWaves(T, t, 0.004);

      // A puff of air on the attack, then only as much as the note has in it.
      const puff = g.ghost ? 0.03 : (0.07 + 0.12 * g.level) * (g.accent ? 1.3 : 1);
      breath.gain.cancelScheduledValues(t);
      breath.gain.setValueAtTime(0, t);
      breath.gain.linearRampToValueAtTime(puff, start + 0.004);
      breath.gain.setTargetAtTime(T.breath, start + 0.004, 0.02);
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
      // Held into the next note when that one carries on from this: it takes over when it comes. Should it
      // never come (the tune was stopped, or its turn came late), the note lets go by itself just after.
      letGo(g.slurNext ? end + 0.09 : end, g, T, g.slurNext);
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
    soft: false,
    slurNext: false,
    ends: true,
    accent: false,
    ghost: false,
    scoop: tongued ? 30 : 0,
    scoopTime: 0.04,
    grace: 0,
    graceTime: 0,
    sag: 0,
    fall: 0,
    drift: 0,
    // Under a held key the vibrato comes in after a moment, as it would at the end of a phrase.
    vibrato: Number.isFinite(seconds) ? null : { onset: 0.4, bloom: 0.5, depth: 0.75, rate: 5.8 },
  });
  const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);
  const quiet = [amp.gain, breath.gain, vib.gain, rasp.gain, reed.gain];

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
        for (const p of quiet) p.cancelAndHoldAtTime(at);
        vib.gain.linearRampToValueAtTime(0, at + 0.03);
        const g = plain(midi, at, 0, 0.75, true);
        letGo(at, g, timbre(midi, 0.75, false, false), false);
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
