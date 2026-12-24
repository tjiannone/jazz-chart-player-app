/**
 * How a saxophonist plays a written line.
 *
 * The notes on the page say what to play, not how. This works out the how for a whole
 * melody, and keeps to what a good player does without thinking and a listener never
 * notices: a phrase is one breath, every note is in tune and lasts as long as it is
 * written, and the loudness follows the shape of the line. Nothing here is meant to be
 * heard as an effect.
 *
 *  - A phrase runs from one breath to the next. Its first note is started with the tongue.
 *  - Inside a phrase the notes are slurred: the sound goes on and the pitch moves. A note
 *    that repeats the one before has to be tongued; so, lightly, are a wide leap and the
 *    note after a held one.
 *  - At an easy tempo the off-beat eighths of a run get the lightest of tongues, which is
 *    where a jazz line's lilt comes from. At speed there is no time for it.
 *  - The line is a little louder as it climbs and softer as it falls, and the very top of
 *    a phrase is leaned on slightly. No more than that: no sudden accents, no swallowed notes.
 *  - Every note is held for its full written length, right into the next.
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
  /** The top of its phrase: leaned on, slightly. */
  accent: boolean;
  /** How loud, 0 to 1. Stays within a narrow range: the line has a shape, not jumps. */
  level: number;
  /** The first note after a breath starts this many cents under and settles within `scoopTime` seconds. Otherwise 0. */
  scoop: number;
  scoopTime: number;
  /** How long it sounds, in beats. */
  beats: number;
  /** Silence after it before the next note, in beats (Infinity when nothing follows). */
  restAfter: number;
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
/** From this tempo up, a run is slurred throughout. */
const TOO_FAST_TO_TONGUE = 190;
/** The loudness every note starts from, and the most the shape of the line moves it either way. */
export const HORN_LEVEL = 0.72;
const SHAPE = 0.05;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** How far behind the beat a horn sits, in seconds: a hair, the same for every note. */
export function hornLayBack(tempo: number): number {
  return clamp((60 / tempo) * 0.03, 0.006, 0.014);
}

export function hornPhrasing(notes: LineNote[], options: HornOptions): HornNote[] {
  const { tempo } = options;
  const origin = options.pickupBeats ?? 0;

  /** Where in its beat a note starts: on the off-beat, or somewhere inside (a triplet, a sixteenth). */
  const place = notes.map((n) => {
    const pos = n.time - origin;
    const frac = pos - Math.floor(pos + 1e-6);
    return { beat: Math.floor(pos + 1e-6), inner: frac >= 0.15 && frac < 0.4, off: frac >= 0.4 && frac <= 0.8 };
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

  // Each phrase's middle and its top note, to shape the loudness by.
  const centre: number[] = [];
  const top: number[] = [];
  for (let i = 0; i < notes.length; ) {
    let j = i;
    while (!endsPhrase[j]) j++;
    const phrase = notes.slice(i, j + 1);
    const mean = phrase.reduce((a, n) => a + n.midi, 0) / phrase.length;
    const highest = Math.max(...phrase.map((n) => n.midi));
    // The top counts only if the phrase goes somewhere: a few notes, rising to it and coming away.
    const peak = phrase.length >= 4 ? i + phrase.findIndex((n) => n.midi === highest) : -1;
    for (let k = i; k <= j; k++) {
      centre[k] = mean;
      top[k] = peak;
    }
    i = j + 1;
  }

  const out: HornNote[] = [];
  notes.forEach((n, i) => {
    const prev = startsPhrase[i] ? undefined : notes[i - 1];
    const at = place[i]!;
    const quick = at.inner || (!!prev && place[i - 1]!.inner && place[i - 1]!.beat === at.beat);

    // --- the tongue
    let tongued: boolean;
    let soft = true;
    if (!prev) {
      tongued = true;
      soft = false; // the start of the breath
    } else if (n.midi === prev.midi) {
      tongued = true;
      soft = false; // a repeated note cannot be slurred
    } else if (prev.duration >= 1.5 || Math.abs(n.midi - prev.midi) >= 9) tongued = true;
    else if (quick) tongued = false;
    else tongued = at.off && n.duration <= SHORT && prev.duration <= SHORT && tempo < TOO_FAST_TO_TONGUE;

    // --- how loud: the shape of the line, and a little more on its top note
    const accent = top[i] === i && !startsPhrase[i] && !endsPhrase[i];
    const level = clamp(HORN_LEVEL + clamp((n.midi - centre[i]!) * 0.005, -SHAPE, SHAPE) + (accent ? 0.03 : 0), 0, 1);

    out.push({
      tongued,
      soft: tongued && soft,
      slurNext: false,
      ends: endsPhrase[i]!,
      accent,
      level,
      // Only the first note of a breath is eased up into, and barely.
      scoop: startsPhrase[i] ? 12 : 0,
      scoopTime: startsPhrase[i] ? 0.03 : 0,
      beats: n.duration,
      restAfter: gapAfter[i]!,
    });

    // Now that this note's start is known, the one before can be finished: held into it, or, where
    // the tongue has to stop the air (a repeated note), lifted for an instant first.
    const before = out[i - 1];
    if (prev && before) {
      const span = n.time - notes[i - 1]!.time;
      if (!tongued || soft) {
        before.slurNext = true;
        before.beats = span;
      } else before.beats = Math.max(span - 0.025 * (tempo / 60), span * 0.7);
    }
  });
  return out;
}
