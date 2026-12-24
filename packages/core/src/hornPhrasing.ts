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
 *    so the accents fall off the beat and the line swings from its articulation; but the tongue
 *    there is a light one ("du", not "tu"): the air never stops, the line stays one long breath.
 *    Only the start of a phrase, a repeated note and a clipped last note get the hard tongue;
 *  - lean on the top of a line (often flicked into from the half step below), ghost the note
 *    at the bottom of it, and hold back a little on the note just before an accent;
 *  - a repeated note, a wide leap, or a note after a long one needs the tongue;
 *  - triplets and other quick figures go by under one slur;
 *  - a phrase that ends on a short note ends with it clipped and accented (the "bop" of bebop),
 *    often falling away in pitch; one that ends on a long note lets it ring, with vibrato coming
 *    in late, and sink a little as the air goes;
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
  /** Tongued lightly: the note is marked but the air does not stop. (Only meaningful when tongued.) */
  soft: boolean;
  /** Held right into the next note, which is slurred from it or only lightly tongued. */
  slurNext: boolean;
  /** The last note before a breath. */
  ends: boolean;
  /** Leaned on. */
  accent: boolean;
  /** Half swallowed: soft and dull, more felt than heard. */
  ghost: boolean;
  /** How loud, 0 to 1. */
  level: number;
  /** The attack starts this many cents under the note and bends up to it over `scoopTime` seconds. */
  scoop: number;
  scoopTime: number;
  /** Flicked into from below: the attack sits this many cents under the note for `graceTime` seconds, then snaps up. 0: none. */
  grace: number;
  graceTime: number;
  /** Cents the pitch sinks as the note is let go: the end of a phrase on a held note. */
  sag: number;
  /** Cents the pitch falls away through the release of a clipped last note. 0: none. */
  fall: number;
  /** Seconds later than written, on top of the lay-back: a breath before a phrase, a lazy off-beat. */
  delay: number;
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

/** How far behind the beat a horn sits, in seconds: enough to feel, and less the faster the tune. */
export function hornLayBack(tempo: number): number {
  return clamp((60 / tempo) * 0.06, 0.012, 0.03);
}

/**
 * A horn's vibrato: none on the moving notes, then quick and narrow at the end of a held one,
 * coming in after the note has stood straight for a moment. Sooner and more on the last note
 * of a phrase than on one that leads on.
 */
export function hornVibrato(seconds: number, ending: boolean, tempo: number): { onset: number; bloom: number; depth: number; rate: number } | null {
  if (!(seconds >= (ending ? 0.42 : 0.85))) return null;
  const rate = 5.5 + 0.7 * clamp((tempo - 80) / 160, 0, 1);
  const onset = clamp(0.16 + 0.22 * seconds, 0.24, 0.5);
  const room = seconds - onset;
  if (room * rate < 1.25) return null;
  const depth = clamp(0.45 + 0.55 * clamp((seconds - 0.42) / 0.9, 0, 1), 0, 1) * (ending ? 1 : 0.6);
  return { onset, bloom: clamp(0.35 * room, 0.12, 0.6), depth, rate };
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

    // Hard only where the air really starts or stops: the first note of a phrase, a repeated note.
    // (A clipped last note is hard too: decided below.) Everything else is the light tongue.
    let soft = tongued && !!prev && n.midi !== prev.midi;

    // --- ghosts: the bottom of a turn in a run, never two together, never where the tongue must strike
    const before = out[i - 1];
    const ghost = short && valley && prev!.duration <= SHORT && !(before?.ghost ?? false) && n.midi !== prev!.midi && leap < 9 && !quick;
    if (ghost) tongued = false;

    // --- how loud
    const bop = endsPhrase[i]! && short && !!prev; // the clipped last note of a phrase
    if (bop && tongued) soft = false;
    // The tongue on an off-beat is its own small accent (in the level, below); these are the notes really leaned on.
    const accent = !ghost && (peak || bop);
    // The note just before one that is leaned on is held back, to set it off.
    const nextPeak = !!next && next.midi > n.midi && (endsPhrase[i + 1] || !notes[i + 2] || next.midi > notes[i + 2]!.midi);
    let level = 0.64;
    if (tongued && at.off && short) level += 0.1;
    if (!tongued && at.on && short) level -= 0.04;
    if (peak) level += 0.17;
    if (bop) level += 0.12;
    if (startsPhrase[i]) level += 0.05;
    if (n.duration >= 1.5) level += 0.04;
    if (nextPeak && short && !peak) level -= 0.08;
    // Louder going up, softer coming down: the line has a shape.
    level += clamp((n.midi - centre[i]!) * 0.009, -0.09, 0.11);
    level += (chance(i, 1) - 0.5) * 0.06;
    if (ghost) level = 0.3 + chance(i, 2) * 0.06;
    level = clamp(level, 0.22, 1);

    // --- the bend into the note
    const quicker = clamp(200 / tempo, 0.6, 1);
    let scoop = 0;
    let scoopTime = 0;
    let grace = 0;
    let graceTime = 0;
    if (tongued) {
      const leaned = startsPhrase[i]! || peak || n.duration >= 1;
      // A note that is leaned on is often flicked into from the half step below; otherwise bent up into.
      if (leaned && !ghost && (peak || n.duration >= 1) && chance(i, 7) < (peak ? 0.6 : 0.35)) {
        grace = 100;
        graceTime = (0.038 + 0.016 * chance(i, 8)) * quicker;
      } else {
        scoop = leaned ? 45 + 30 * chance(i, 3) + (n.duration >= 2 ? 25 : 0) : 10 + 8 * chance(i, 3);
        scoopTime = (leaned ? 0.06 + 0.04 * chance(i, 4) : 0.02) * quicker;
        if (fast && !leaned) scoop *= 0.5;
      }
    }

    // --- how long it really lasts
    let beats = n.duration;
    if (endsPhrase[i]) beats = bop ? n.duration * 0.62 : n.duration;
    else if (next) {
      // Set by whether the next note is slurred from this one: decided when that note is reached (below).
      beats = n.duration;
    }
    const sag = endsPhrase[i]! && !bop && secondsOf(n.duration) >= 0.5 ? 16 + 14 * chance(i, 5) : 0;
    const fall = bop && chance(i, 9) < 0.6 ? 110 + 120 * chance(i, 10) : 0;
    // A breath before the phrase; an off-beat that takes its time.
    const delay = (startsPhrase[i] ? 0.006 : 0) + (tongued && at.off ? 0.005 * chance(i, 11) : 0);

    out.push({
      tongued,
      soft: tongued && soft,
      slurNext: false,
      ends: endsPhrase[i]!,
      accent,
      ghost,
      level,
      scoop,
      scoopTime,
      grace,
      graceTime,
      sag,
      fall,
      delay,
      beats,
      restAfter: gapAfter[i]!,
      drift: (chance(i, 6) - 0.5) * 7,
    });

    // Now that this note's start is known, the one before can be finished: held into a slur or a light
    // tongue, or lifted before a hard one.
    if (prev && before) {
      const span = n.time - notes[i - 1]!.time;
      if (!tongued || soft) {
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
