import * as Tone from "tone";
import { heldVibrato, hornLayBack, hornPhrasing, vibratoDepthFor, vibratoShape, type Arrangement, type HornNote, type DrumVoice, type MelodyEvent, type PerformanceEvent, type Track, type VibratoShape } from "@jcp/core";
import { createKit, type Kit } from "./kits";
import { claimPlayback, releasePlayback } from "./session";
import { createVoice, VIBRATO_DELAY, type SoundId, type Vibe, type Voice } from "./sounds";

/** The melody note sounding right now (for the sheet highlight and keyboard). */
/** How long a chord of the comping stays marked on the keyboard, however short it sounds (seconds). */
const SHOWN_AT_LEAST = 0.32;

export interface MelodyNow {
  ids: string[];
  midi: number;
}

/**
 * Plays an Arrangement with Tone.js and hosts the improv "lead" instrument.
 *
 * Times in the arrangement are in beats; we schedule them in Transport ticks so
 * tempo changes apply live. The count-in plays once, then the chorus loops.
 *
 * The backing band comes from a "kit" (see kits.ts), chosen by the vibe. The
 * default kit plays the recorded piano and double bass once they have loaded,
 * and synths until then, so it also works offline.
 */
export class Engine {
  private rig: Rig | null = null;
  private scheduled: number[] = [];
  private positionListeners = new Set<(beat: number) => void>();
  private endedListeners = new Set<() => void>();
  private arrangement: Arrangement | null = null;
  private melodyListeners = new Set<(now: MelodyNow | null) => void>();
  private melodyNow: MelodyNow | null = null;
  private bassListeners = new Set<(now: MelodyNow | null) => void>();
  private bassNow: MelodyNow | null = null;
  private pianoListeners = new Set<(notes: number[] | null) => void>();
  private pianoNow: number[] | null = null;
  private sounds: { lead: SoundId; melody: SoundId } = { lead: "soft", melody: "sax" };
  private sampled: Sampled | null = null;
  private samplesLoading = false;
  private backingListeners = new Set<(state: BackingState) => void>();
  /** "real": recorded piano and double bass (once loaded). "synth": the built-in synths. */
  backing: "real" | "synth" = "real";
  /** The band's overall instrumentation. */
  vibe: Vibe = "default";
  /** Lo-fi only: how far the tape drifts in pitch, 0 (steady) to 100. */
  private warble = 30;
  /** Lo-fi only: how loud the record's surface noise is, 0 (none) to 100. */
  private vinyl = 50;
  /** Beats between the transport's zero and the chart's first beat (pickup included). */
  private chartOffset = 0;
  readonly mute: Record<Track, boolean> = { bass: false, piano: false, drums: false, melody: false };

  /** Must be called from a user gesture (tap) to unlock audio on phones. */
  async init(): Promise<void> {
    // On an iPhone, say that this is music, not a notification sound: else the silent switch mutes it.
    claimPlayback();
    if (this.rig) {
      // The instruments exist, but the audio clock may have been stopped (the page was put out of sight).
      this.unhush();
      if (Tone.getContext().state !== "running") await started();
      return;
    }
    await started();
    // Backing-track events are scheduled ahead of time, so a short look-ahead is plenty.
    // (Tone's default is 100 ms, which you'd hear as lag if it applied to live notes.)
    Tone.getContext().lookAhead = 0.05;
    this.rig = createRig(this.sounds, this.vibe);
    this.rig.wow.depth.value = this.warble / 100;
    this.rig.kit.texture?.(this.vinyl);
    (Object.keys(this.levels) as Part[]).forEach((p) => (this.rig!.volumes[p].volume.value = levelToDb(p, this.levels[p])));
    this.loadSamples();
  }

  /** Switch the piano and bass between recorded samples and synths. */
  setBacking(mode: "real" | "synth"): void {
    this.backing = mode;
    this.loadSamples();
    this.emitBacking();
  }

  /** Lo-fi tape drift: 0 is steady, 100 is about an eighth of a semitone either way. */
  setWarble(level: number): void {
    this.warble = Math.max(0, Math.min(100, level));
    this.rig?.wow.depth.rampTo(this.warble / 100, 0.1);
  }

  /** Lo-fi record noise (crackle and hiss): 0 is none, 50 is as it was made, 100 is 12 dB more. */
  setVinyl(level: number): void {
    this.vinyl = Math.max(0, Math.min(100, level));
    this.rig?.kit.texture?.(this.vinyl);
  }

  /** Change the whole band: default jazz group, chiptune, or lo-fi. Safe while playing. */
  setVibe(vibe: Vibe): void {
    if (this.vibe === vibe) return;
    this.vibe = vibe;
    const rig = this.rig;
    if (!rig) return;
    const old = rig.kit;
    old.releaseAll();
    old.running?.(false);
    this.sampled?.piano.releaseAll();
    this.sampled?.bass.releaseAll();
    rig.kit = createKit(vibe, rig.out);
    rig.kit.texture?.(this.vinyl);
    applyVibe(rig, vibe);
    this.plugSampled();
    if (this.isPlaying) rig.kit.running?.(true);
    setTimeout(() => old.dispose(), 1500); // let release tails finish
    this.loadSamples();
  }

  get backingState(): BackingState {
    if (this.backing === "synth") return "synth";
    return this.sampled ? "real" : this.samplesLoading ? "loading" : "synth";
  }

  onBacking(fn: (state: BackingState) => void): () => void {
    this.backingListeners.add(fn);
    return () => this.backingListeners.delete(fn);
  }

  private emitBacking(): void {
    this.backingListeners.forEach((fn) => fn(this.backingState));
  }

  /** Fetch the recorded instruments in the background; synths play until they're ready. */
  private loadSamples(): void {
    if (this.sampled || this.samplesLoading || !this.rig) return;
    // Only when they are wanted: chiptune never uses them.
    if (this.backing !== "real" || !this.rig.kit.sampledIn) return;
    this.samplesLoading = true;
    this.emitBacking();
    loadSampled().then(
      (s) => {
        this.sampled = s;
        this.samplesLoading = false;
        this.plugSampled();
        this.emitBacking();
      },
      () => {
        // Offline or blocked: stay on the synths.
        this.samplesLoading = false;
        this.backing = "synth";
        this.emitBacking();
      },
    );
  }

  /** Route the recorded instruments into the current kit (through its effects, if it has any). */
  private plugSampled(): void {
    const sampled = this.sampled;
    const rig = this.rig;
    if (!sampled || !rig) return;
    sampled.out.piano.disconnect();
    sampled.out.bass.disconnect();
    const into = rig.kit.sampledIn;
    if (!into) return;
    sampled.out.piano.connect(into.piano);
    sampled.out.bass.connect(into.bass);
  }

  /** Choose the instrument sound for your keyboard ("lead") or the chart's melody. */
  setSound(part: "lead" | "melody", id: SoundId): void {
    if (this.sounds[part] === id && this.rig) return;
    this.sounds[part] = id;
    if (!this.rig) return;
    const old = this.rig[part];
    old.synth.releaseAll();
    this.rig[part] = createVoice(id, this.rig.volumes[part], part === "melody");
    setTimeout(() => old.dispose(), 1500); // let release tails finish
  }

  onMelody(fn: (now: MelodyNow | null) => void): () => void {
    this.melodyListeners.add(fn);
    return () => this.melodyListeners.delete(fn);
  }

  /** The note of a written bass line sounding now (none while the bass plays a line of its own). */
  onBass(fn: (now: MelodyNow | null) => void): () => void {
    this.bassListeners.add(fn);
    return () => this.bassListeners.delete(fn);
  }

  /** The chord the piano is playing now (its notes), for a keyboard that shows the comping. */
  onPiano(fn: (notes: number[] | null) => void): () => void {
    this.pianoListeners.add(fn);
    return () => this.pianoListeners.delete(fn);
  }

  private emitPiano(notes: number[] | null): void {
    if (this.pianoNow === notes) return;
    this.pianoNow = notes;
    this.pianoListeners.forEach((fn) => fn(notes));
  }

  private emitBass(now: MelodyNow | null): void {
    if (this.bassNow === now) return;
    this.bassNow = now;
    this.bassListeners.forEach((fn) => fn(now));
  }

  private emitMelody(now: MelodyNow | null): void {
    this.melodyNow = now;
    this.melodyListeners.forEach((fn) => fn(now));
  }

  /** Whether a note played now would sound at once: the instruments exist and the audio clock is running. */
  get ready(): boolean {
    return this.rig !== null && !this.hushed && Tone.getContext().state === "running";
  }

  private hushed = false;

  /**
   * The page is being closed or put out of sight: stop, and make sure nothing more can be
   * heard. A page torn down while its audio is still running can leave the device repeating
   * the last sliver of sound, which comes out as a buzz; silence has nothing to repeat.
   * Sound comes back with the next thing played (see `init`).
   */
  hush(): void {
    if (!this.rig || this.hushed) return;
    this.stop();
    this.rig.lead.synth.releaseAll();
    this.heldKeys.clear();
    this.hushed = true;
    releasePlayback();
    try {
      this.gate(false);
      // Once the silence has reached the output, stop the audio clock altogether.
      setTimeout(() => this.hushed && void this.suspend(), 30);
    } catch {
      /* nothing to silence */
    }
  }

  private unhush(): void {
    if (!this.hushed) return;
    this.hushed = false;
    this.gate(true);
  }

  /**
   * The last gate before the loudspeaker. Shut, it closes in a few thousandths of a second
   * from this very moment: not "soon", as everything else here is scheduled, because a page
   * that is being closed has no "soon".
   */
  private gate(open: boolean): void {
    const gain = (Tone.getDestination() as unknown as { output: Tone.Gain }).output.gain;
    const now = Tone.immediate();
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(open ? 0 : 1, now);
    gain.linearRampToValueAtTime(open ? 1 : 0, now + 0.004);
  }

  private suspend(): Promise<void> | undefined {
    const raw = Tone.getContext().rawContext as unknown as { suspend?: () => Promise<void> };
    return raw.suspend?.().catch(() => undefined);
  }


  get isPlaying(): boolean {
    return Tone.getTransport().state === "started";
  }

  setTempo(bpm: number): void {
    Tone.getTransport().bpm.value = bpm;
  }

  private levels: Record<Part, number> = { piano: 75, bass: 75, drums: 75, melody: 75, lead: 75 };

  /** Volume of one part, 0 (silent) to 100. 75 is the balanced default. */
  setLevel(part: Part, level: number): void {
    this.levels[part] = level;
    this.rig?.volumes[part].volume.rampTo(levelToDb(part, level), 0.05);
  }

  /** (Re)schedule an arrangement. Safe to call while playing: position is kept. */
  load(arrangement: Arrangement, loop = true): void {
    const transport = Tone.getTransport();
    this.arrangement = arrangement;
    this.clearScheduled();
    const ppq = transport.PPQ;
    const ticks = (beats: number) => `${Math.round(beats * ppq)}i`;
    // A pickup is played over the end of the count-in ("1, 2, 3, pick-up"), or on
    // its own when the count-in is shorter. The loop then repeats the form only.
    const lead = Math.max(arrangement.countInBeats, arrangement.pickupBeats);
    const offset = lead - arrangement.pickupBeats;
    const clickShift = lead - arrangement.countInBeats;
    this.chartOffset = offset;

    for (const e of arrangement.countIn) {
      this.scheduled.push(transport.schedule((time) => this.sound(e, time, ticks), ticks(e.time + clickShift)));
    }
    for (const e of arrangement.events) {
      this.scheduled.push(transport.schedule((time) => this.sound(e, time, ticks), ticks(e.time + offset)));
    }
    // How much air follows each melody note (in beats), which decides how it is sung: see `vibrato`.
    this.restAfter = new Map();
    const tune = arrangement.events.filter((e): e is MelodyEvent => e.track === "melody").sort((a, b) => a.time - b.time);
    this.line = { notes: tune, pickupBeats: arrangement.pickupBeats, loopBeats: loop ? arrangement.totalBeats - arrangement.pickupBeats : undefined };
    this.horn = null;
    tune.forEach((e, i) => {
      const next = tune[i + 1] ?? (loop && tune.length > 1 ? tune.find((n) => n.time >= arrangement.pickupBeats) : undefined);
      const nextAt = !next ? Infinity : tune[i + 1] ? next.time : next.time + arrangement.totalBeats - arrangement.pickupBeats;
      this.restAfter.set(e, Math.max(0, nextAt - (e.time + e.duration)));
    });

    // Beat clock for the UI (bar highlight, improv keyboard), in chart beats.
    this.scheduled.push(
      transport.scheduleRepeat(
        (time) => {
          const beat = Math.round(transport.getTicksAtTime(time) / ppq) - offset;
          Tone.getDraw().schedule(() => this.positionListeners.forEach((fn) => fn(beat)), time);
        },
        "4n",
        0,
      ),
    );

    // Played once: say when it is over, a bar after the last one so the final chord can ring.
    if (!loop) {
      this.scheduled.push(
        transport.schedule(
          (time) => Tone.getDraw().schedule(() => this.endedListeners.forEach((fn) => fn()), time),
          ticks(offset + arrangement.totalBeats + arrangement.beatsPerBar),
        ),
      );
    }

    transport.loop = loop;
    transport.loopStart = ticks(lead);
    transport.loopEnd = ticks(offset + arrangement.totalBeats);
    transport.timeSignature = arrangement.beatsPerBar;
  }

  private oneShots: number[] = [];

  /** Call `fn` the next time playback reaches this beat of the chart, at the moment it is heard. */
  atBeat(beat: number, fn: () => void): void {
    const transport = Tone.getTransport();
    const id = transport.scheduleOnce(
      (time) => Tone.getDraw().schedule(fn, time),
      `${Math.round((this.chartOffset + beat) * transport.PPQ)}i`,
    );
    this.oneShots.push(id);
  }

  private tap: MediaStreamAudioDestinationNode | null = null;
  private tapKeepAlive: Tone.Oscillator | null = null;

  /** Everything the engine plays, as a stream that can be recorded. Call after init(). */
  captureAudio(): MediaStream {
    this.tap ??= Tone.getContext().createMediaStreamDestination();
    Tone.getDestination().connect(this.tap);
    // A recorder only starts its sound track when sound first arrives, which would put the
    // music ahead of the picture by however long the opening silence lasts. A tone far below
    // hearing (-100 dB, 20 Hz), fed to the recording only, makes the track run from the start.
    if (!this.tapKeepAlive) {
      this.tapKeepAlive = new Tone.Oscillator(20, "sine");
      this.tapKeepAlive.volume.value = -100;
      this.tapKeepAlive.connect(this.tap);
    }
    if (this.tapKeepAlive.state !== "started") this.tapKeepAlive.start();
    return this.tap.stream;
  }

  releaseAudio(): void {
    if (!this.tap) return;
    if (this.tapKeepAlive?.state === "started") this.tapKeepAlive.stop();
    try {
      Tone.getDestination().disconnect(this.tap);
    } catch {
      /* not connected */
    }
  }

  /** Called when an arrangement loaded without looping has played through. */
  onEnded(fn: () => void): () => void {
    this.endedListeners.add(fn);
    return () => this.endedListeners.delete(fn);
  }

  play(fromBeat = 0): void {
    if (!this.arrangement) return;
    const transport = Tone.getTransport();
    const start = fromBeat > 0 ? this.chartOffset + fromBeat : 0;
    transport.ticks = Math.round(start * transport.PPQ);
    transport.start("+0.05");
    this.rig?.kit.running?.(true);
  }

  stop(): void {
    const transport = Tone.getTransport();
    transport.stop();
    transport.ticks = 0;
    for (const id of this.oneShots) transport.clear(id);
    this.oneShots = [];
    this.rig?.kit.releaseAll();
    this.rig?.kit.running?.(false);
    this.sampled?.piano.releaseAll();
    this.sampled?.bass.releaseAll();
    this.rig?.melody.synth.releaseAll();
    this.positionListeners.forEach((fn) => fn(-1));
    this.emitMelody(null);
    this.emitBass(null);
    this.emitPiano(null);
  }

  onPosition(fn: (beat: number) => void): () => void {
    this.positionListeners.add(fn);
    return () => this.positionListeners.delete(fn);
  }

  /** The audio clock now, in seconds: what the game times touches and clicks by. */
  clock(): number {
    return Tone.immediate();
  }

  /**
   * Where the music is at a moment of the audio clock, as it is heard there: in chart beats
   * from the top of the chorus (a pickup included; negative during the count-in). NaN when stopped.
   */
  position(at: number = Tone.immediate()): number {
    const transport = Tone.getTransport();
    if (transport.state !== "started") return NaN;
    // What leaves the page now is heard a little later: by then the transport has moved on.
    return transport.getTicksAtTime(Math.max(0, at - this.outputLatency())) / transport.PPQ - this.chartOffset;
  }

  /** How long after the page hands sound over it is heard, in seconds, as far as the browser says. */
  outputLatency(): number {
    const context = Tone.getContext().rawContext as AudioContext;
    return context.outputLatency || context.baseLatency || 0;
  }

  /** A stick click at a moment of the audio clock (for the game's tap test). */
  click(at: number, accent = false): void {
    this.rig?.kit.drum("stick", at, accent ? 0.9 : 0.7);
  }

  /** Improv keyboard: start a note right away. Uses `immediate()` (no look-ahead),
   *  not `now()`, so the sound follows your finger with no added delay. */
  leadOn(midi: number, velocity = 0.8): void {
    const now = Tone.immediate();
    this.rig?.lead.synth.triggerAttack(Tone.Frequency(midi, "midi").toFrequency(), now, velocity);
    // Each new key starts straight; hold it, and the vibrato comes in under the finger.
    this.heldKeys.add(midi);
    if (this.rig) vibrate(this.rig.lead, now, null, heldVibrato(Tone.getTransport().bpm.value));
  }

  leadOff(midi: number): void {
    const now = Tone.immediate();
    this.rig?.lead.synth.triggerRelease(Tone.Frequency(midi, "midi").toFrequency(), now);
    this.heldKeys.delete(midi);
    if (this.rig && this.heldKeys.size === 0) vibrate(this.rig.lead, now, 0, null);
  }

  private heldKeys = new Set<number>();
  private restAfter = new Map<MelodyEvent, number>();

  /** The melody as one line, and how a horn would play it at the tempo it was last worked out for. */
  private line: { notes: MelodyEvent[]; pickupBeats: number; loopBeats: number | undefined } = { notes: [], pickupBeats: 0, loopBeats: undefined };
  private horn: { tempo: number; notes: Map<MelodyEvent, HornNote> } | null = null;

  private hornNote(e: MelodyEvent, tempo: number): HornNote | undefined {
    // How a line is tongued depends on how fast it goes: worked out again if the tempo has moved much.
    if (!this.horn || Math.abs(this.horn.tempo - tempo) > this.horn.tempo * 0.06) {
      const played = hornPhrasing(this.line.notes, { tempo, pickupBeats: this.line.pickupBeats, loopBeats: this.line.loopBeats });
      this.horn = { tempo, notes: new Map(this.line.notes.map((n, i) => [n, played[i]!])) };
    }
    return this.horn.notes.get(e);
  }

  private clearScheduled(): void {
    const transport = Tone.getTransport();
    for (const id of this.scheduled) transport.clear(id);
    this.scheduled = [];
  }

  /**
   * One event of the arrangement, played. When the page has been held up (a heavy redraw, the
   * phone busy), notes that fell due meanwhile all come at once, and a single-voiced synth refuses
   * a second start at the very instant of its first. That one note is let go: it must not take
   * the rest of the beat's notes with it.
   */
  private sound(e: PerformanceEvent, time: number, ticks: (b: number) => string): void {
    try {
      this.trigger(e, time, ticks);
    } catch {
      // (Nothing to do: the note is skipped.)
    }
  }

  private trigger(e: PerformanceEvent, time: number, ticks: (b: number) => string): void {
    const rig = this.rig;
    if (!rig) return;
    if (e.track === "melody") {
      // The highlight runs even when the melody is muted, so you can follow along silently.
      const now: MelodyNow = { ids: e.ids, midi: e.midi };
      const draw = Tone.getDraw();
      draw.schedule(() => this.emitMelody(now), time);
      const end = time + Tone.Time(ticks(e.duration)).toSeconds();
      draw.schedule(() => {
        if (this.melodyNow === now) this.emitMelody(null);
      }, end);
      if (!this.mute.melody && rig.melody.phrase) {
        // An instrument that is played like a horn: each note as the line asks for it.
        const tempo = Tone.getTransport().bpm.value;
        const n = this.hornNote(e, tempo);
        if (n) {
          const seconds = (n.beats * 60) / tempo;
          const rest = n.slurNext ? 0 : (n.restAfter * 60) / tempo;
          rig.melody.phrase({
            midi: e.midi,
            time: time + hornLayBack(tempo),
            seconds,
            level: n.level,
            tongued: n.tongued,
            soft: n.soft,
            slurNext: n.slurNext,
            scoop: n.scoop,
            scoopTime: n.scoopTime,
            // The same rule as every other sound: only late in a properly long note.
            vibrato: vibratoShape({ seconds, restAfter: rest, tempo, midi: e.midi }),
          });
          return;
        }
      }
      if (!this.mute.melody) {
        const seconds = end - time;
        rig.melody.synth.triggerAttackRelease(Tone.Frequency(e.midi, "midi").toFrequency(), ticks(e.duration), time, e.velocity);
        const tempo = Tone.getTransport().bpm.value;
        const rest = ((this.restAfter.get(e) ?? Infinity) * 60) / tempo;
        vibrate(rig.melody, time, seconds, vibratoShape({ seconds, restAfter: rest, tempo, midi: e.midi }));
      }
      return;
    }
    if (e.track === "bass" && this.bassListeners.size) {
      // Shown as it sounds, muted or not: a written note on the sheet (by its ids), any note on a keyboard that shows the bass.
      const now: MelodyNow = { ids: e.ids ?? [], midi: e.midi[0]! };
      const draw = Tone.getDraw();
      draw.schedule(() => this.emitBass(now), time);
      draw.schedule(() => {
        if (this.bassNow === now) this.emitBass(null);
      }, time + Tone.Time(ticks(e.duration)).toSeconds());
    }
    if (e.track === "piano" && this.pianoListeners.size) {
      // The comping, for a keyboard that shows it. A stab is over before the eye has it: it stays
      // up a moment longer (until the next chord, if that comes first).
      const notes = e.midi;
      const draw = Tone.getDraw();
      draw.schedule(() => this.emitPiano(notes), time);
      draw.schedule(() => {
        if (this.pianoNow === notes) this.emitPiano(null);
      }, time + Math.max(SHOWN_AT_LEAST, Tone.Time(ticks(e.duration)).toSeconds()));
    }
    if (this.mute[e.track]) return;
    const kit = rig.kit;
    if (e.track === "drums") {
      kit.drum(e.voice, time, e.velocity, e.fill);
      return;
    }
    const freqs = e.midi.map((m) => Tone.Frequency(m, "midi").toFrequency());
    const seconds = Tone.Time(ticks(e.duration)).toSeconds();
    const real = this.backing === "real" && kit.sampledIn ? this.sampled : null;
    if (e.track === "bass") {
      if (real) real.bass.triggerAttackRelease(freqs[0]!, seconds, time, e.velocity);
      else kit.bass(freqs[0]!, seconds, time, e.velocity);
    } else if (real) real.piano.triggerAttackRelease(freqs, seconds, time, e.velocity);
    else kit.chord(freqs, seconds, time, e.velocity);
  }
}

export type Part = Track | "lead";

/** Mix level of each part at the default slider position. */
const BASE_DB: Record<Part, number> = { piano: -12, bass: -6, drums: -14, lead: -8, melody: -9 };

/** Slider position (0..100) to decibels: 75 is the base mix, 100 about +5 dB, 0 silent. */
function levelToDb(part: Part, level: number): number {
  if (level <= 0) return -Infinity;
  return BASE_DB[part] + 40 * Math.log10(level / 75);
}

export type BackingState = "real" | "loading" | "synth";

interface Sampled {
  piano: Tone.Sampler;
  bass: Tone.Sampler;
  /** Each sampler's output, to be plugged into whichever kit is playing. */
  out: { piano: Tone.Volume; bass: Tone.Volume };
}

/** MIDI numbers of the recorded notes (files are named by MIDI number); the sampler
 *  re-pitches the nearest recording for the notes in between. */
const PIANO_NOTES = [21, 25, 29, 33, 37, 41, 45, 49, 53, 57, 61, 65, 69, 73, 77, 81, 85, 89, 93, 97, 101, 105];
const BASS_NOTES = [28, 30, 31, 34, 36, 38, 40, 42, 44, 45, 49, 52, 56, 59];

/**
 * Recorded instruments from VSCO-2 Community Edition (CC0): upright piano
 * (sampled by Simon Dalzell, Ivy Audio) and solo double bass, pizzicato.
 * See public/samples/README.md.
 */
function loadSampled(): Promise<Sampled> {
  const urls = (notes: number[]) => Object.fromEntries(notes.map((n) => [Tone.Frequency(n, "midi").toNote(), `${n}.wav`]));
  const load = (dir: string, notes: number[], release: number, gainDb: number) =>
    new Promise<{ sampler: Tone.Sampler; out: Tone.Volume }>((resolve, reject) => {
      const out = new Tone.Volume(gainDb);
      const sampler: Tone.Sampler = new Tone.Sampler({
        urls: urls(notes),
        baseUrl: `./samples/${dir}/`,
        release,
        onload: () => resolve({ sampler, out }),
        onerror: (e) => reject(e),
      }).connect(out);
    });
  return Promise.all([load("piano", PIANO_NOTES, 0.5, 6), load("bass", BASS_NOTES, 0.12, 4)]).then(([piano, bass]) => ({
    piano: piano.sampler,
    bass: bass.sampler,
    out: { piano: piano.out, bass: bass.out },
  }));
}

/**
 * Start the audio clock, without waiting on it for ever. After a phone call, or another app taking
 * the sound, a phone can leave the clock "interrupted" and slow to answer; the tune should start
 * anyway, and is heard from the moment the clock comes back.
 */
function started(): Promise<void> {
  return Promise.race([Tone.start().catch(() => undefined), new Promise<void>((done) => setTimeout(done, 1200))]);
}

/**
 * Give a note its vibrato: straight until `shape.onset`, opening out over `shape.bloom`, then
 * widening a little more to the end of the note (`seconds`; null for a key held for as long
 * as it is held) and closing as the note dies. No shape: back to a straight tone.
 */
function vibrate(voice: Voice, time: number, seconds: number | null, shape: VibratoShape | null): void {
  const v = voice.vibrato;
  if (!v) return;
  const depth = v.node.depth;
  // Whatever the last note left going closes quickly, without a jump in pitch.
  depth.cancelAndHoldAtTime(time);
  depth.linearRampToValueAtTime(0, time + 0.03);
  if (!shape) return;
  const rate = shape.rate * v.rate;
  const peak = vibratoDepthFor(v.cents * shape.depth, rate, VIBRATO_DELAY);
  v.node.frequency.setValueAtTime(rate, time);
  depth.setValueAtTime(0, time + shape.onset);
  if (seconds === null) {
    depth.linearRampToValueAtTime(peak, time + shape.onset + shape.bloom);
    return;
  }
  depth.linearRampToValueAtTime(peak * 0.8, time + shape.onset + shape.bloom);
  depth.linearRampToValueAtTime(peak, time + seconds);
  depth.linearRampToValueAtTime(0, time + seconds + 0.15);
}

interface Rig {
  /** The mixer: one channel per part. */
  volumes: Record<Part, Tone.Volume>;
  /** Everything passes through here on its way out, so a vibe can colour the whole band. */
  master: Tone.Gain;
  reverbSend: Tone.Gain;
  /** Lo-fi only: the whole band drifts in pitch together, like one tape, then loses its top end. */
  wow: Tone.Vibrato;
  tape: Tone.Filter;
  out: { piano: Tone.Volume; bass: Tone.Volume; drums: Tone.Volume; master: Tone.Gain };
  /** The backing band for the current vibe. */
  kit: Kit;
  /** Your keyboard and the chart melody each get a selectable sound (see sounds.ts). */
  lead: Voice;
  melody: Voice;
}

function createRig(sounds: { lead: SoundId; melody: SoundId }, vibe: Vibe): Rig {
  const master = new Tone.Gain(1);
  const tape = new Tone.Filter({ type: "lowpass", frequency: 7000, Q: 0.5 }).toDestination();
  // One slow drift for everything, so the instruments stay in tune with each other.
  const wow = new Tone.Vibrato({ frequency: 0.5, depth: 0.3, maxDelay: 0.005 }).connect(tape);
  const reverb = new Tone.Reverb({ decay: 2.2, wet: 1 }).connect(master);
  const reverbSend = new Tone.Gain(0.22).connect(reverb);
  const vol = (db: number, toReverb = false) => {
    const v = new Tone.Volume(db).connect(master);
    if (toReverb) v.connect(reverbSend);
    return v;
  };
  const volumes = {
    piano: vol(-12, true),
    bass: vol(-6),
    drums: vol(-14),
    lead: vol(-8, true),
    melody: vol(-9, true),
  };
  const out = { piano: volumes.piano, bass: volumes.bass, drums: volumes.drums, master };
  const rig: Rig = {
    volumes,
    master,
    reverbSend,
    wow,
    tape,
    out,
    kit: createKit(vibe, out),
    lead: createVoice(sounds.lead, volumes.lead),
    melody: createVoice(sounds.melody, volumes.melody, true),
  };
  applyVibe(rig, vibe);
  return rig;
}

/** The part of a vibe that isn't an instrument: how much room, and how much top end. */
function applyVibe(rig: Rig, vibe: Vibe): void {
  rig.reverbSend.gain.value = vibe === "chiptune" ? 0 : vibe === "lofi" ? 0.3 : 0.22;
  rig.master.disconnect();
  if (vibe === "lofi") rig.master.connect(rig.wow);
  else rig.master.toDestination();
}

export const engine = new Engine();
