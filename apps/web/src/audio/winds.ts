import * as Tone from "tone";
import type { Playable } from "./sounds";

/**
 * Recorded woodwinds: clarinet and oboe, from VSCO-2 Community Edition (CC0).
 * See public/samples/README.md for how the recordings were prepared.
 *
 * Each recording is a held note with a loop marked in it: a note sounds for as long as it is
 * wanted by going round the loop. Notes in between the recordings are the nearest one re-pitched.
 * The recordings are fetched the first time the instrument is chosen; until they arrive a plain
 * synth of the same family stands in, so nothing is ever silent.
 */
export type WindId = "clarinet" | "oboe";

interface WindSpec {
  /** Each recording: the note it is of (MIDI), and where its loop starts and ends, in seconds. */
  recordings: [note: number, loopStart: number, loopEnd: number][];
  /** How long a tongued note takes to speak, in seconds. */
  tongue: number;
  /** Level against the other melody sounds, in dB. */
  db: number;
  /** The synth that stands in while the recordings load: its harmonics, and its level in dB. */
  standIn: { partials: number[]; db: number };
}

const WINDS: Record<WindId, WindSpec> = {
  clarinet: {
    recordings: [
      [50, 0.75, 2.09847], [53, 0.85, 2.29319], [58, 0.85, 2.13709], [62, 0.85, 2.56966], [65, 0.55, 1.89009],
      [70, 0.85, 2.59831], [74, 0.85, 2.10653], [77, 0.85, 2.10562], [82, 0.65, 2.03794], [86, 0.75, 2.21341],
      [89, 0.85, 2.17225],
    ],
    tongue: 0.022,
    db: 4.5,
    // A clarinet's sound is its odd harmonics.
    standIn: { partials: [1, 0.04, 0.45, 0.03, 0.22, 0.02, 0.1], db: -13 },
  },
  oboe: {
    recordings: [
      [58, 0.85, 2.14997], [62, 0.55, 1.83719], [65, 0.65, 1.91278], [70, 0.75, 2.00278], [74, 0.85, 2.12184],
      [77, 0.75, 2.00563], [82, 0.65, 1.95747], [86, 0.55, 1.80569], [89, 0.85, 2.10562],
    ],
    tongue: 0.014,
    db: 4,
    // An oboe's is a crowd of strong harmonics over a weak fundamental.
    standIn: { partials: [0.6, 1, 0.9, 0.7, 0.5, 0.3, 0.18, 0.1], db: -10 },
  },
};

/** How long a note takes to die away when it is let go, and when everything is stopped. */
const RELEASE = 0.07;
const HUSH = 0.03;
/** A slurred note takes over from the one before across this long, and starts this far into its recording (past the start of the note). */
const SLUR = 0.035;
const SLUR_FROM = 0.06;
/** Two notes of a line are joined (slurred) if the second starts within this long of the first one's end. */
const JOINED = 0.04;

/** The recordings, once fetched, are kept for the life of the page. */
const fetched = new Map<WindId, Tone.ToneAudioBuffers>();
const fetching = new Map<WindId, Promise<Tone.ToneAudioBuffers>>();

function fetchRecordings(id: WindId): Promise<Tone.ToneAudioBuffers> {
  let going = fetching.get(id);
  if (!going) {
    going = new Promise<Tone.ToneAudioBuffers>((resolve, reject) => {
      const buffers: Tone.ToneAudioBuffers = new Tone.ToneAudioBuffers({
        urls: Object.fromEntries(WINDS[id].recordings.map(([note]) => [String(note), `${note}.wav`])),
        baseUrl: `./samples/${id}/`,
        onload: () => {
          fetched.set(id, buffers);
          resolve(buffers);
        },
        onerror: (e) => {
          fetching.delete(id); // so that choosing the instrument again tries again
          reject(e);
        },
      });
    });
    fetching.set(id, going);
  }
  return going;
}

interface Sounding {
  source: Tone.ToneBufferSource;
  /** The key it answers to (the nearest MIDI note). */
  key: number;
  start: number;
  /** When it is due to be let go (Infinity while a key is held). */
  end: number;
}

/**
 * A recorded woodwind, into `out`.
 *
 * `line`: the instrument is playing a single line (the melody), where a note that follows straight
 * on from another is slurred into: it takes over from the note before it without a fresh start.
 * Under the fingers (several keys at once, chords) every note is started afresh.
 */
export function createWind(id: WindId, out: Tone.InputNode, line: boolean): Playable & { dispose: () => void } {
  const spec = WINDS[id];
  const level = new Tone.Gain(Tone.dbToGain(spec.db)).connect(out);
  const sounding = new Set<Sounding>();
  let last: Sounding | null = null;
  let disposed = false;

  let buffers = fetched.get(id) ?? null;
  let standIn: Tone.PolySynth | null = null;
  if (!buffers) {
    standIn = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "custom", partials: spec.standIn.partials },
      envelope: { attack: 0.03, decay: 0.1, sustain: 0.85, release: 0.09 },
      volume: spec.standIn.db,
    }).connect(level);
    standIn.maxPolyphony = 12;
    fetchRecordings(id).then(
      (b) => {
        if (!disposed) buffers = b;
      },
      () => undefined, // no recordings (offline, say): the stand-in carries on
    );
  }

  const nearest = (midi: number) => spec.recordings.reduce((best, r) => (Math.abs(r[0] - midi) < Math.abs(best[0] - midi) ? r : best));
  const midiOf = (freq: number) => 69 + 12 * Math.log2(freq / 440);

  const begin = (freq: number, time: number, velocity: number, end: number): Sounding | null => {
    if (!buffers || disposed) return null;
    const midi = midiOf(freq);
    const key = Math.round(midi);
    const [note, loopStart, loopEnd] = nearest(midi);
    const buffer = buffers.get(String(note));
    if (!buffer.loaded) return null;
    // Joined to the note before it, and a different note: slurred. (The same note again is tongued again.)
    const before = line && last && sounding.has(last) && last.key !== key && time >= last.start && time <= last.end + JOINED ? last : null;
    const source = new Tone.ToneBufferSource({
      url: buffer,
      loop: true,
      loopStart,
      loopEnd,
      playbackRate: 2 ** ((midi - note) / 12),
      fadeIn: before ? SLUR : spec.tongue,
      fadeOut: RELEASE,
      curve: "linear",
    }).connect(level);
    if (before) {
      before.source.fadeOut = SLUR;
      before.source.stop(time);
      before.end = time;
    }
    const playing: Sounding = { source, key, start: time, end };
    source.onended = () => {
      sounding.delete(playing);
      source.dispose();
    };
    // (A looped source starts from its loop unless told where: 0 is the start of the note.)
    source.start(time, before ? SLUR_FROM : 0, undefined, Math.max(0, Math.min(1, velocity)));
    if (end !== Infinity) source.stop(end);
    sounding.add(playing);
    if (line) last = playing;
    return playing;
  };

  return {
    triggerAttackRelease(freq, duration, time, velocity = 1) {
      const at = time ?? Tone.now();
      const seconds = Tone.Time(duration).toSeconds();
      if (!begin(freq, at, velocity, at + seconds)) standIn?.triggerAttackRelease(freq, seconds, at, velocity);
    },
    triggerAttack(freq, time, velocity = 1) {
      const at = time ?? Tone.now();
      if (!begin(freq, at, velocity, Infinity)) standIn?.triggerAttack(freq, at, velocity);
    },
    triggerRelease(freq, time) {
      const at = time ?? Tone.now();
      const key = Math.round(midiOf(freq));
      for (const n of sounding) {
        if (n.key !== key || n.end !== Infinity) continue;
        n.end = at;
        n.source.stop(at);
      }
      standIn?.triggerRelease(freq, at);
    },
    releaseAll() {
      const at = Tone.now();
      for (const n of sounding) {
        n.source.fadeOut = HUSH;
        n.source.stop(at);
        n.end = Math.min(n.end, at);
      }
      standIn?.releaseAll();
    },
    dispose() {
      disposed = true;
      for (const n of sounding) n.source.dispose();
      sounding.clear();
      standIn?.dispose();
      level.dispose();
    },
  };
}
