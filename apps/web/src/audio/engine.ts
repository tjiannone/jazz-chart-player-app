import * as Tone from "tone";
import type { Arrangement, DrumVoice, PerformanceEvent, Track } from "@jcp/core";
import { createVoice, type SoundId, type Voice } from "./sounds";

/** The melody note sounding right now (for the sheet highlight and keyboard). */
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
 * Instruments are synthesized (no downloads) so it works offline. Swapping the
 * piano/bass for sampled instruments is a contained change in `createRig()`.
 */
export class Engine {
  private rig: Rig | null = null;
  private scheduled: number[] = [];
  private positionListeners = new Set<(beat: number) => void>();
  private arrangement: Arrangement | null = null;
  private melodyListeners = new Set<(now: MelodyNow | null) => void>();
  private melodyNow: MelodyNow | null = null;
  private sounds: { lead: SoundId; melody: SoundId } = { lead: "soft", melody: "sax" };
  private sampled: Sampled | null = null;
  private samplesLoading = false;
  private backingListeners = new Set<(state: BackingState) => void>();
  /** "real": recorded piano and double bass (once loaded). "synth": the built-in synths. */
  backing: "real" | "synth" = "real";
  /** Beats between the transport's zero and the chart's first beat (pickup included). */
  private chartOffset = 0;
  readonly mute: Record<Track, boolean> = { bass: false, piano: false, drums: false, melody: false };

  /** Must be called from a user gesture (tap) to unlock audio on phones. */
  async init(): Promise<void> {
    if (this.rig) return;
    await Tone.start();
    // Backing-track events are scheduled ahead of time, so a short look-ahead is plenty.
    // (Tone's default is 100 ms, which you'd hear as lag if it applied to live notes.)
    Tone.getContext().lookAhead = 0.05;
    this.rig = createRig(this.sounds);
    (Object.keys(this.levels) as Part[]).forEach((p) => (this.rig!.volumes[p].volume.value = levelToDb(p, this.levels[p])));
    if (this.backing === "real") this.loadSamples();
  }

  /** Switch the piano and bass between recorded samples and synths. */
  setBacking(mode: "real" | "synth"): void {
    this.backing = mode;
    if (mode === "real" && this.rig) this.loadSamples();
    this.emitBacking();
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
    this.samplesLoading = true;
    this.emitBacking();
    loadSampled(this.rig.volumes).then(
      (s) => {
        this.sampled = s;
        this.samplesLoading = false;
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

  /** Choose the instrument sound for your keyboard ("lead") or the chart's melody. */
  setSound(part: "lead" | "melody", id: SoundId): void {
    if (this.sounds[part] === id && this.rig) return;
    this.sounds[part] = id;
    if (!this.rig) return;
    const old = this.rig[part];
    old.synth.releaseAll();
    this.rig[part] = createVoice(id, this.rig.volumes[part]);
    setTimeout(() => old.dispose(), 1500); // let release tails finish
  }

  onMelody(fn: (now: MelodyNow | null) => void): () => void {
    this.melodyListeners.add(fn);
    return () => this.melodyListeners.delete(fn);
  }

  private emitMelody(now: MelodyNow | null): void {
    this.melodyNow = now;
    this.melodyListeners.forEach((fn) => fn(now));
  }

  get ready(): boolean {
    return this.rig !== null;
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
      this.scheduled.push(transport.schedule((time) => this.trigger(e, time, ticks), ticks(e.time + clickShift)));
    }
    for (const e of arrangement.events) {
      this.scheduled.push(transport.schedule((time) => this.trigger(e, time, ticks), ticks(e.time + offset)));
    }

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

    transport.loop = loop;
    transport.loopStart = ticks(lead);
    transport.loopEnd = ticks(offset + arrangement.totalBeats);
    transport.timeSignature = arrangement.beatsPerBar;
  }

  play(fromBeat = 0): void {
    if (!this.arrangement) return;
    const transport = Tone.getTransport();
    const start = fromBeat > 0 ? this.chartOffset + fromBeat : 0;
    transport.ticks = Math.round(start * transport.PPQ);
    transport.start("+0.05");
  }

  stop(): void {
    const transport = Tone.getTransport();
    transport.stop();
    transport.ticks = 0;
    this.rig?.piano.releaseAll();
    this.sampled?.piano.releaseAll();
    this.sampled?.bass.releaseAll();
    this.rig?.melody.synth.releaseAll();
    this.positionListeners.forEach((fn) => fn(-1));
    this.emitMelody(null);
  }

  onPosition(fn: (beat: number) => void): () => void {
    this.positionListeners.add(fn);
    return () => this.positionListeners.delete(fn);
  }

  /** Improv keyboard: start a note right away. Uses `immediate()` (no look-ahead),
   *  not `now()`, so the sound follows your finger with no added delay. */
  leadOn(midi: number, velocity = 0.8): void {
    this.rig?.lead.synth.triggerAttack(Tone.Frequency(midi, "midi").toFrequency(), Tone.immediate(), velocity);
  }

  leadOff(midi: number): void {
    this.rig?.lead.synth.triggerRelease(Tone.Frequency(midi, "midi").toFrequency(), Tone.immediate());
  }

  private clearScheduled(): void {
    const transport = Tone.getTransport();
    for (const id of this.scheduled) transport.clear(id);
    this.scheduled = [];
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
      if (!this.mute.melody) {
        rig.melody.synth.triggerAttackRelease(Tone.Frequency(e.midi, "midi").toFrequency(), ticks(e.duration), time, e.velocity);
      }
      return;
    }
    if (this.mute[e.track]) return;
    if (e.track === "drums") {
      rig.drum(e.voice, time, e.velocity);
      return;
    }
    const freqs = e.midi.map((m) => Tone.Frequency(m, "midi").toFrequency());
    const real = this.backing === "real" ? this.sampled : null;
    if (e.track === "bass") {
      if (real) real.bass.triggerAttackRelease(freqs[0]!, ticks(e.duration), time, e.velocity);
      else rig.bass.triggerAttackRelease(freqs[0]!, ticks(e.duration), time, e.velocity);
    } else if (real) real.piano.triggerAttackRelease(freqs, ticks(e.duration), time, e.velocity);
    else rig.piano.triggerAttackRelease(freqs, ticks(e.duration), time, e.velocity);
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
function loadSampled(volumes: Rig["volumes"]): Promise<Sampled> {
  const urls = (notes: number[]) => Object.fromEntries(notes.map((n) => [Tone.Frequency(n, "midi").toNote(), `${n}.wav`]));
  const load = (dir: string, notes: number[], release: number, out: Tone.Volume, gainDb: number) =>
    new Promise<Tone.Sampler>((resolve, reject) => {
      const trim = new Tone.Volume(gainDb).connect(out);
      const sampler: Tone.Sampler = new Tone.Sampler({
        urls: urls(notes),
        baseUrl: `./samples/${dir}/`,
        release,
        onload: () => resolve(sampler),
        onerror: (e) => reject(e),
      }).connect(trim);
    });
  return Promise.all([
    load("piano", PIANO_NOTES, 0.5, volumes.piano, 6),
    load("bass", BASS_NOTES, 0.12, volumes.bass, 4),
  ]).then(([piano, bass]) => ({ piano, bass }));
}

interface Rig {
  piano: Tone.PolySynth;
  bass: Tone.MonoSynth;
  lead: Voice;
  melody: Voice;
  drum: (voice: DrumVoice, time: number, velocity: number) => void;
  volumes: Record<Track | "lead", Tone.Volume>;
}

function createRig(sounds: { lead: SoundId; melody: SoundId }): Rig {
  const reverb = new Tone.Reverb({ decay: 2.2, wet: 1 }).toDestination();
  const reverbSend = new Tone.Gain(0.22).connect(reverb);
  const vol = (db: number, toReverb = false) => {
    const v = new Tone.Volume(db).toDestination();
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

  // Soft electric-piano-ish comping voice.
  const piano = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3,
    modulationIndex: 2.5,
    oscillator: { type: "sine" },
    modulation: { type: "sine" },
    envelope: { attack: 0.004, decay: 1.4, sustain: 0.25, release: 0.9 },
    modulationEnvelope: { attack: 0.002, decay: 0.4, sustain: 0.1, release: 0.5 },
  }).connect(volumes.piano);
  piano.maxPolyphony = 24;

  // Round, plucky upright-ish bass.
  const bass = new Tone.MonoSynth({
    oscillator: { type: "triangle" },
    filter: { type: "lowpass", Q: 1, rolloff: -24 },
    envelope: { attack: 0.005, decay: 0.35, sustain: 0.45, release: 0.15 },
    filterEnvelope: { attack: 0.002, decay: 0.2, sustain: 0.3, release: 0.2, baseFrequency: 180, octaves: 2.6 },
  }).connect(volumes.bass);

  // Your keyboard and the chart melody each get a selectable sound (see sounds.ts).
  const lead = createVoice(sounds.lead, volumes.lead);
  const melody = createVoice(sounds.melody, volumes.melody);

  // --- drums ---
  const ride = new Tone.MetalSynth({
    envelope: { attack: 0.001, decay: 0.9, release: 0.3 },
    harmonicity: 5.1,
    modulationIndex: 24,
    resonance: 5200,
    octaves: 1.2,
  }).connect(volumes.drums);
  ride.frequency.value = 340;
  const hat = new Tone.MetalSynth({
    envelope: { attack: 0.001, decay: 0.06, release: 0.02 },
    harmonicity: 5.1,
    modulationIndex: 32,
    resonance: 7000,
    octaves: 1,
  }).connect(volumes.drums);
  hat.frequency.value = 250;
  const kick = new Tone.MembraneSynth({ pitchDecay: 0.03, octaves: 5, envelope: { attack: 0.001, decay: 0.35, sustain: 0 } }).connect(volumes.drums);
  const snare = new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.001, decay: 0.14, sustain: 0 } }).connect(volumes.drums);
  const brushFilter = new Tone.Filter(2500, "bandpass").connect(volumes.drums);
  const brush = new Tone.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.03, decay: 0.3, sustain: 0 } }).connect(brushFilter);
  const rim = new Tone.MembraneSynth({ pitchDecay: 0.005, octaves: 1.5, envelope: { attack: 0.001, decay: 0.05, sustain: 0 } }).connect(volumes.drums);
  const stick = new Tone.MembraneSynth({ pitchDecay: 0.004, octaves: 1, envelope: { attack: 0.001, decay: 0.04, sustain: 0 } }).connect(volumes.drums);

  const drum = (voice: DrumVoice, time: number, v: number) => {
    switch (voice) {
      case "ride": ride.triggerAttackRelease("32n", time, v * 0.5); break;
      case "hihat": hat.triggerAttackRelease("32n", time, v * 0.6); break;
      case "kick": kick.triggerAttackRelease("C1", "8n", time, v); break;
      case "snare": snare.triggerAttackRelease("16n", time, v * 0.6); break;
      case "brush": brush.triggerAttackRelease("8n", time, v * 0.7); break;
      case "rim": rim.triggerAttackRelease("E5", "32n", time, v); break;
      case "stick": stick.triggerAttackRelease("G5", "32n", time, v); break;
    }
  };

  return { piano, bass, lead, melody, drum, volumes };
}

export const engine = new Engine();
