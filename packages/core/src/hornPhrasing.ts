/**
 * How a bebop saxophonist plays a written line.
 *
 * The notes on the page say what to play, not how. What makes a line sound like a horn
 * is in the how: which notes are started with the tongue and which are slurred from the
 * note before, which are leaned on and which are half swallowed, where a note is bent up
 * into, how long it really lasts. This works that out for a whole melody, note by note,
 * from the line itself: where each note falls in the beat, which way the line is moving,
 * where its peaks and valleys are, where the player breathes.
 *
 * The conventions are the ones every bebop player is taught:
 *  - in a run of eighth notes, tongue the off-beat and slur into the beat ("doo-DAH-doo-DAH"),
 *    so the accents fall off the beat and the line swings from its articulation;
 *  - lean on the top of a line, ghost the note at the bottom of it;
 *  - a repeated note, a wide leap, or a note after a long one needs the tongue;
 *  - triplets and other quick figures go by under one slur;
 *  - a phrase that ends on a short note ends with it clipped and accented (the "bop" of bebop);
 *    one that ends on a long note lets it ring, and sink a little as the air goes;
 *  - at speed there is no time to tongue every other note: fewer are, and less is bent.
 */

export interface LineNote {
  /** When it starts, in beats from the start of the chorus, as sounded (swing applied). */
  time: number;
  /** How long it is written to last, in beats. */
  duration: number;
  midi: number;
}

export interface HornNote {
  /** Started with the tongue: a fresh attack. Otherwise slurred from the note before, the air unbroken. */
  tongued: boolean;
  /** The next note is slurred from this one, so this one is held right into it. */
  slurNext: boolean;
  /** Leaned on. */
  accent: boolean;
  /** Half swallowed: soft and dull, more felt than heard. */
  ghost: boolean;
  /** How loud, 0 to 1. */
  level: number;
  /** The attack starts this many cents under the note and bends up to it over `scoopTime` seconds. */
  scoop: number;
  scoopTime: number;
  /** Cents the pitch sinks as the note is let go: the end of a phrase on a held note. */
  sag: number;
  /** How long it really sounds, in beats. */
  beats: number;
  /** Silence after it before the next note, in beats (Infinity when nothing follows). */
  restAfter: number;
  /** A few cents sharp or flat for the whole note: no two notes land in quite the same place. */
  drift: number;
}

export interface HornOptions {
  /** Beats a minute. */
  tempo: number;
  /** Beats before the first full bar, so that the beat can be told from the off-beat. */
  pickupBeats?: number;
  /** The length of the form, when it is played round and round: the last note then leads back to the first. */
  loopBeats?: number;
}

/** Between two notes, this much silence (in beats) is a breath: one phrase ends and another begins. */
const BREATH = 0.34;
/** No longer than this (in beats), a note is one of a run: an eighth note, or quicker. */
const SHORT = 0.75;

/** The same "random" number every time for the same note, 0 to 1. */
const chance = (i: number, salt: number) => {
  const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** How far behind the beat a horn sits, in seconds: a little, and less the faster the tune. */
export function hornLayBack(tempo: number): number {
  return clamp((60 / tempo) * 0.035, 0.006, 0.02);
}

export function hornPhrasing(notes: LineNote[], options: HornOptions): HornNote[] {
  const { tempo } = options;
  const origin = options.pickupBeats ?? 0;
  const fast = tempo >= 230;
  const secondsOf = (beats: number) => (beats * 60) / tempo;

  /** Where in its beat a note starts: on it, on the off-beat, or somewhere inside (a triplet, a sixteenth). */
  const place = notes.map((n) => {
    const pos = n.time - origin;
    const frac = pos - Math.floor(pos + 1e-6);
    return { beat: Math.floor(pos + 1e-6), on: frac < 0.1 || frac > 0.95, inner: frac >= 0.15 && frac < 0.4, off: frac >= 0.4 && frac <= 0.8 };
  });
  const gapAfter = notes.map((n, i) => {
    const next = notes[i + 1];
    if (next) return Math.max(0, next.time - (n.time + n.duration));
    const first = notes[0];
    if (options.loopBeats && first && notes.length > 1) return Math.max(0, first.time + options.loopBeats - (n.time + n.duration));
    return Infinity;
  });
  const startsPhrase = notes.map((_, i) => i === 0 || gapAfter[i - 1]! > BREATH);
  const endsPhrase = notes.map((_, i) => i === notes.length - 1 || gapAfter[i]! > BREATH);

  // The middle of each phrase, to tell its high notes from its low ones.
  const centre: number[] = [];
  for (let i = 0; i < notes.length; ) {
    let j = i;
    while (!endsPhrase[j]) j++;
    const mean = notes.slice(i, j + 1).reduce((a, n) => a + n.midi, 0) / (j - i + 1);
    for (let k = i; k <= j; k++) centre[k] = mean;
    i = j + 1;
  }

  const out: HornNote[] = [];
  notes.forEach((n, i) => {
    const prev = startsPhrase[i] ? undefined : notes[i - 1];
    const next = endsPhrase[i] ? undefined : notes[i + 1];
    const at = place[i]!;
    const short = n.duration <= SHORT;
    const leap = prev ? Math.abs(n.midi - prev.midi) : 0;
    const peak = !!prev && n.midi > prev.midi && (!next || n.midi > next.midi);
    const valley = !!prev && !!next && n.midi < prev.midi && n.midi < next.midi;
    // A quick figure: this note or the one before sits inside the beat.
    const quick = at.inner || (!!prev && place[i - 1]!.inner && place[i - 1]!.beat === at.beat);

    // --- the tongue
    let tongued: boolean;
    if (!prev) tongued = true;
    else if (n.midi === prev.midi) tongued = true; // a repeated note cannot be slurred
    else if (prev.duration >= 1.5) tongued = true; // a fresh start after a held note
    else if (leap >= 9) tongued = true;
    else if (quick) tongued = false;
    else if (at.off && short) tongued = fast ? at.beat % 2 !== 0 || peak : true;
    else if (at.on && prev.duration <= SHORT) tongued = false; // slurred into the beat
    else tongued = true; // quarter notes and longer: each one placed, lightly

    // --- ghosts: the bottom of a turn in a run, never two together, never where the tongue must strike
    const before = out[i - 1];
    const ghost = short && valley && prev!.duration <= SHORT && !(before?.ghost ?? false) && n.midi !== prev!.midi && leap < 9 && !quick;
    if (ghost) tongued = false;

    // --- how loud
    const bop = endsPhrase[i]! && short && !!prev; // the clipped last note of a phrase
    // The tongue on an off-beat is its own small accent (in the level, below); these are the notes really leaned on.
    const accent = !ghost && (peak || bop);
    let level = 0.7;
    if (tongued && at.off && short) level += 0.07;
    if (peak) level += 0.12;
    if (bop) level += 0.08;
    if (startsPhrase[i]) level += 0.04;
    if (n.duration >= 1.5) level += 0.03;
    level += clamp((n.midi - centre[i]!) * 0.006, -0.06, 0.08);
    level += (chance(i, 1) - 0.5) * 0.05;
    if (ghost) level = 0.36 + chance(i, 2) * 0.06;
    level = clamp(level, 0.25, 1);

    // --- the bend into the note
    let scoop = 0;
    let scoopTime = 0;
    if (tongued) {
      const leaned = startsPhrase[i]! || peak || n.duration >= 1;
      scoop = leaned ? 38 + 22 * chance(i, 3) + (n.duration >= 2 ? 15 : 0) : 12 + 8 * chance(i, 3);
      scoopTime = (leaned ? 0.045 + 0.03 * chance(i, 4) : 0.02) * clamp(200 / tempo, 0.6, 1);
      if (fast && !leaned) scoop *= 0.5;
    }

    // --- how long it really lasts
    let beats = n.duration;
    if (endsPhrase[i]) beats = bop ? n.duration * 0.62 : n.duration;
    else if (next) {
      // Set by whether the next note is slurred from this one: decided when that note is reached (below).
      beats = n.duration;
    }
    const sag = endsPhrase[i]! && !bop && secondsOf(n.duration) >= 0.5 ? 16 + 14 * chance(i, 5) : 0;

    out.push({ tongued, slurNext: false, accent, ghost, level, scoop, scoopTime, sag, beats, restAfter: gapAfter[i]!, drift: (chance(i, 6) - 0.5) * 7 });

    // Now that this note's start is known, the one before can be finished: held into a slur, or lifted before the tongue.
    if (prev && before) {
      const span = n.time - notes[i - 1]!.time;
      if (!tongued) {
        before.slurNext = true;
        before.beats = span;
      } else {
        // The tongue needs a moment of silence, most of all between two notes of the same pitch.
        const lift = Math.max((n.midi === prev.midi ? 0.05 : 0.028) * (tempo / 60), 0.1 * Math.min(prev.duration, span));
        before.beats = Math.max(Math.min(prev.duration, span) - lift, span * 0.45);
      }
    }
  });
  return out;
}
