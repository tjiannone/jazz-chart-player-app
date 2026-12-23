import { barTimeline, distribute, pickupBeatsOf } from "./chart";
import { isNoChord, parseChord } from "./chord";
import { parsePitch, snapBeats } from "./melody";
import type { Bar, Chart, MelodyNote, Section, TimeSignature } from "./types";

/**
 * Shared pieces for reading a lead-sheet image with Claude. The server (API key)
 * and the claude.ai artifact build (viewer's own Claude access) both use these,
 * so the transcription rules live in one place.
 *
 * Reading is split in two passes because they fail differently: chord symbols
 * are text and read reliably; melody is dense notation and needs the chord/bar
 * grid from pass one as a scaffold. A bad melody pass never spoils the chords.
 */

const CHORD_RULES = `Rules for the chords:
- Give the harmonic form exactly as it is played once through (one chorus). Expand repeat signs, 1st/2nd endings, D.S./D.C. al Coda and "simile" marks into a linear list of bars. Do not include an intro or ending tag unless it is clearly part of the form.
- A bar with no chord symbol written above it continues the previous chord: repeat that chord for the whole bar. A bar repeat sign (%) means the same chords as the previous bar: write them out.
- Pickup: if the tune starts with an incomplete bar before the first full bar (a pickup / anacrusis, usually a few melody notes with no chord), do NOT put it in "sections". Report its length in "pickup_beats" (e.g. 1 for one quarter note in 4/4, 1.5 for three eighth notes); use 0 when there is none. Bar 1 is the first full bar.
- Key: give the key from the key signature together with the tune's final chord, as "Bb", "F", "G minor", "D minor" and so on.
- Keep the chart's section letters/rehearsal marks (A, B, C, Bridge, ...) as section labels. A repeated A section appears again as its own section. If there are no marks, use one section with a null label.
- Every bar lists its chords in order with the number of beats each one lasts. The beats in a bar add up to the time signature's top number. Two chords in a 4/4 bar get 2 beats each unless the chart shows otherwise.
- Spell chord symbols in this plain ASCII style: C, Cmaj7, C6, C69, Cm7, Cm6, Cm(maj7), C7, C9, C13, C7b9, C7#9, C7#11, C7b13, C7alt, C7sus4, Cm7b5, Cdim7, Caug, C7#5, and slash chords like C7/E. Use "b" and "#" for flats and sharps. A triangle means maj7, a minus sign means minor (C-7 is Cm7, E-7b5 is Em7b5), a circle with a slash means m7b5, a plain circle means dim7. Write "N.C." for no chord.
- Read each symbol carefully, character by character: the root letter, its accidental, the quality, and every alteration. Do not guess from what progression would be typical; write what is on the page.
- Ignore lyrics and any text that is not a chord, title, composer or key.
- If something is unreadable or ambiguous, make your best guess and add a short note to "uncertainties" that names the bar (e.g. "Bar 14: could be Ebm7 or Ebmaj7"). If the image does not contain a chord chart, return no sections and explain in "uncertainties".`;

const MELODY_RULES = `Rules for the melody:
- Each note has a spelled pitch and a length in beats (quarter note = 1, eighth = 0.5, dotted quarter = 1.5, half = 2, dotted half = 3, whole = 4, sixteenth = 0.25).
- Triplets (three notes under a bracket or beam marked "3"): each eighth-note triplet is 0.333 beats (three of them fill one beat); each quarter-note triplet is 0.667 beats (three fill two beats).
- Pitches use scientific names for treble clef: middle C (first ledger line below the staff) is "C4"; the staff lines from the bottom are E4 G4 B4 D5 F5 and the spaces are F4 A4 C5 E5. Work out each note from its line or space, then apply the key signature and any accidentals in the bar (e.g. "Bb4", "F#5").
- A rest has pitch null. Set "tie": true on a note that is tied to the next note.
- The lengths in each bar add up to that bar's beats.`;

function imagesNote(stripCount: number): string {
  if (stripCount <= 1) return "The image is a lead sheet (a fake-book / Real Book style chart, handwritten or printed, or an app screenshot).";
  return `The images show one lead sheet (a fake-book / Real Book style chart, handwritten or printed, or an app screenshot). The first image is the whole page, small: use it only for the overall layout, title and form. The other ${stripCount} images are the same page cut into strips from top to bottom at full resolution: read every symbol from the strips. Neighbouring strips overlap a little, so a staff line that is at the bottom of one strip and at the top of the next is the same line: transcribe it once.`;
}

/** What a later page of a tune needs to be told: it is read on its own, but it is not the start. */
export interface PageContext {
  /** This page's number and how many there are. */
  page: number;
  of: number;
  timeSignature: TimeSignature;
  key?: string;
}

/** A sentence or two for the reader of page 2 onward. Empty for the first page. */
export function continuationNote(context: PageContext | undefined): string {
  if (!context || context.page <= 1) return "";
  return `This is page ${context.page} of ${context.of} of one tune; the pages before it have already been read. The tune is in ${context.timeSignature.beats}/${context.timeSignature.unit} time${context.key ? `, key of ${context.key}` : ""}: the time signature is usually not written again on this page. Its first bar is an ordinary full bar, not a pickup (pickup_beats is 0). Ignore a title or page number at the top.`;
}

/** Pass 1: chords and form. `stripCount` is the number of full-resolution strips sent after the overview. */
export function leadSheetChordPrompt(stripCount: number, context?: PageContext): string {
  const note = continuationNote(context);
  return `${imagesNote(stripCount)}${note ? `\n\n${note}` : ""}

Transcribe its chord changes.

${CHORD_RULES}

Work in this order, and reply with only a JSON object with these fields in this order:
{
  "staff_lines": string[],   // first, read the page: one entry per staff line, top to bottom, bars separated by "|", each bar's chord symbols exactly as written (or "-" if none is written above that bar). Include repeat marks and endings as text, e.g. "|: Cm7 | F7 :|", "[1. Bbmaj7 | - ]".
  "title": string | null,
  "composer": string | null,
  "key": string | null,
  "time_signature": { "beats": number, "unit": number },
  "pickup_beats": number,
  "sections": [ { "label": string | null, "bars": [ { "chords": [ { "symbol": string, "beats": number } ] } ] } ],   // built from staff_lines using the rules above
  "uncertainties": string[]
}`;
}

/** The chart's bars as a numbered list, for the melody pass. */
export function barListForPrompt(chart: Chart): string {
  const lines: string[] = [];
  const { timing } = barTimeline(chart);
  let i = 0;
  for (const s of chart.sections) {
    if (s.label) lines.push(`[${s.label}]`);
    for (const bar of s.bars) {
      const t = timing[i++]!;
      const chords = bar.chords.map((c) => (c.beats === t.beats ? c.symbol : `${c.symbol} (${c.beats})`)).join("  ");
      lines.push(bar.pickup ? `0 (pickup, ${fmt(t.beats)} beat${t.beats === 1 ? "" : "s"} long): ${chords}` : `${t.number}: ${chords}`);
    }
  }
  return lines.join("\n");
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** Pass 2: the melody, bar by bar, against the chord grid found in pass 1. */
export function leadSheetMelodyPrompt(stripCount: number, chart: Chart): string {
  return `${imagesNote(stripCount)}

The chords have already been transcribed. This is the form as played once through (repeats and endings written out), ${chart.timeSignature.beats}/${chart.timeSignature.unit} time, one line per bar with its number:

${barListForPrompt(chart)}

${chart.key ? `The key is ${chart.key}.\n\n` : ""}Now transcribe the written melody for each of those bars. Where the form repeats a passage, give its melody again for those bar numbers.${pickupBeatsOf(chart) > 0 ? ' Bar 0 is the pickup: the notes before the first full bar; give them as "bar": 0.' : ""}

${MELODY_RULES}
- If a bar's melody can't be read, leave its "melody" empty and say so in "uncertainties".

Reply with only a JSON object with these fields in this order:
{
  "key_signature": string,   // first: what the key signature shows, e.g. "1 flat: Bb" or "none"
  "bars": [ { "bar": number, "melody": [ { "pitch": string | null, "beats": number, "tie": boolean } ] } ],
  "uncertainties": string[]
}`;
}

/**
 * One tune from the readings of its pages, in order. The title, key and time signature
 * are the first page's. A later page that opens without a section label of its own
 * carries on the section the page before it ended in; a pickup can only be the tune's
 * first bar, so one reported on a later page is an ordinary bar. Notes about a page are
 * marked with its number.
 */
export function joinPages(pages: LeadSheetReadResult[]): LeadSheetReadResult {
  const read = pages.filter((p) => p.chart.sections.some((s) => s.bars.length > 0) || p.uncertainties.length > 0);
  if (read.length <= 1) return read[0] ?? pages[0] ?? { chart: { timeSignature: { beats: 4, unit: 4 }, sections: [] }, uncertainties: [], unknownSymbols: [] };
  const first = read[0]!.chart;
  const sections: Section[] = [];
  const uncertainties: string[] = [];
  const unknown = new Set<string>();
  read.forEach((page, index) => {
    page.chart.sections.forEach((section, k) => {
      const bars = index === 0 ? section.bars : section.bars.map((b) => (b.pickup ? { ...b, pickup: undefined } : b));
      if (bars.length === 0) return;
      const last = sections[sections.length - 1];
      if (index > 0 && k === 0 && !section.label && last) last.bars.push(...bars);
      else sections.push({ label: section.label, bars: [...bars] });
    });
    for (const u of page.uncertainties) uncertainties.push(`Page ${pages.indexOf(page) + 1}: ${u}`);
    for (const symbol of page.unknownSymbols) unknown.add(symbol);
  });
  return {
    chart: {
      title: first.title ?? read.find((p) => p.chart.title)?.chart.title,
      composer: first.composer ?? read.find((p) => p.chart.composer)?.chart.composer,
      key: first.key ?? read.find((p) => p.chart.key)?.chart.key,
      timeSignature: first.timeSignature,
      sections,
    },
    uncertainties,
    unknownSymbols: [...unknown],
  };
}

/** Single-pass instructions (chords + melody) for callers with a schema, e.g. the API server. */
export const LEAD_SHEET_INSTRUCTIONS = `You read jazz lead sheets (fake-book / Real Book style charts, handwritten or printed, or app screenshots) and transcribe them. When several images are given, the first is the whole page and the rest are the same page cut into overlapping strips from top to bottom at full resolution: read from the strips and transcribe each staff line once.

${CHORD_RULES}

Also transcribe the written melody into each bar's "melody", and the pickup's notes (if there is a pickup) into "pickup_melody". If there is no melody staff, or a bar can't be read, leave that bar's "melody" empty and say so in "uncertainties".

${MELODY_RULES}`;

export interface LeadSheetReadResult {
  chart: Chart;
  uncertainties: string[];
  /** Symbols the app's chord parser could not understand. */
  unknownSymbols: string[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Models write chords many ways; fold the common variants into what our parser reads. */
export function tidyChordSymbol(raw: string): string {
  return raw
    .trim()
    .replace(/♭/g, "b")
    .replace(/♯/g, "#")
    .replace(/[–—−]/g, "-")
    // A reader copying the printed sign may use any of the triangle or circle look-alikes.
    .replace(/[∆△▵▲]/g, "Δ")
    .replace(/[º˚○]/g, "°")
    .replace(/[∅⌀]/g, "ø")
    .replace(/\s+/g, "")
    .replace(/^([A-G][#b]?)-/, "$1m")
    .replace(/^([A-G][#b]?)mi(?!n)/, "$1m")
    .replace(/^([A-G][#b]?)min/, "$1m")
    .replace(/^([A-G][#b]?)(?:M7|Maj7|MA7|ma7|Δ7?|\^7?)/, "$1maj7");
}

/** Clean one bar of raw melody notes: valid pitches, snapped lengths, exact bar total. */
function tidyMelody(raw: unknown, barBeats: number): { melody: MelodyNote[]; adjusted: boolean } {
  const notes = arr(raw)
    .map((n) => {
      const no = obj(n);
      const pitch = str(no.pitch);
      const len = snapBeats(Number(no.beats)); // exact sixteenths and triplets
      if (!(len > 0)) return null;
      const note: MelodyNote = { pitch: pitch && parsePitch(pitch) ? pitch : null, beats: len };
      if (no.tie === true && note.pitch) note.tie = true;
      return note;
    })
    .filter((n): n is MelodyNote => n !== null);
  if (!notes.some((n) => n.pitch)) return { melody: [], adjusted: false };

  let total = notes.reduce((a, n) => a + n.beats, 0);
  if (Math.abs(total - barBeats) < 0.02) return { melody: notes, adjusted: false };
  // Too long: trim from the end. Too short: pad with a rest.
  while (total > barBeats + 0.02 && notes.length) {
    const last = notes[notes.length - 1]!;
    const over = total - barBeats;
    if (last.beats > over + 0.02) {
      last.beats = snapBeats(last.beats - over);
      total = barBeats;
    } else {
      total -= last.beats;
      notes.pop();
    }
  }
  if (total < barBeats - 0.02) notes.push({ pitch: null, beats: snapBeats(barBeats - total) });
  return { melody: notes, adjusted: true };
}

/**
 * Turn whatever the model returned into a playable Chart: tolerate missing
 * fields, fix bar beat counts, and collect chord symbols we can't parse.
 */
export function normalizeLeadSheet(raw: unknown): LeadSheetReadResult {
  const r = obj(raw);
  const ts = obj(r.time_signature);
  const tb = Number(ts.beats);
  const tu = Number(ts.unit);
  const beats = tb > 0 && tb <= 12 ? Math.round(tb) : 4;
  const unit = [2, 4, 8].includes(tu) ? tu : 4;
  const unknown = new Set<string>();
  const adjustedBars: number[] = [];
  let barNo = 0;

  const sections = arr(r.sections)
    .map((s) => {
      const so = obj(s);
      return {
        label: str(so.label),
        bars: arr(so.bars).map((b) => {
          barNo++;
          const chords = arr(obj(b).chords)
            .map((c) => {
              const co = obj(c);
              const symbol = tidyChordSymbol(str(co.symbol) ?? "");
              return { symbol: isNoChord(symbol) ? "N.C." : symbol, beats: Math.max(1, Math.round(Number(co.beats) || 1)) };
            })
            .filter((c) => c.symbol.length > 0);
          for (const c of chords) if (!isNoChord(c.symbol) && !parseChord(c.symbol)) unknown.add(c.symbol);
          const total = chords.reduce((a, c) => a + c.beats, 0);
          const bar: Bar = { chords: total === beats ? chords : distribute(chords.map((c) => c.symbol), beats) };
          const { melody, adjusted } = tidyMelody(obj(b).melody, beats);
          if (melody.length) bar.melody = melody;
          if (adjusted) adjustedBars.push(barNo);
          return bar;
        }),
      };
    })
    .filter((s) => s.bars.length > 0);

  const uncertainties = arr(r.uncertainties).filter((u): u is string => typeof u === "string");
  if (adjustedBars.length) uncertainties.push(rhythmNote(adjustedBars));

  // The pickup becomes a short "bar 0" in front of the first section.
  const pickup = snapBeats(Number(r.pickup_beats));
  if (pickup > 0 && pickup < beats && sections[0]) {
    const bar: Bar = { chords: [{ symbol: "N.C.", beats: pickup }], pickup: true };
    const { melody } = tidyMelody(r.pickup_melody, pickup);
    if (melody.length) bar.melody = melody;
    sections[0].bars.unshift(bar);
  }

  return {
    chart: {
      title: str(r.title),
      composer: str(r.composer),
      key: str(r.key),
      timeSignature: { beats, unit },
      sections,
    },
    uncertainties,
    unknownSymbols: [...unknown],
  };
}

function rhythmNote(bars: number[]): string {
  const names = bars.map((b) => (b === 0 ? "the pickup" : String(b)));
  const plural = bars.length > 1;
  return `Melody rhythm didn't add up in ${names[0] === "the pickup" && !plural ? "" : plural ? "bars " : "bar "}${names.join(", ")}; lengths were adjusted, so check ${plural ? "them" : "it"}.`;
}

/** Merge a melody-pass reply into a chart (returns a new chart). */
export function applyMelodyReply(chart: Chart, raw: unknown): { chart: Chart; uncertainties: string[]; barsWithMelody: number } {
  const r = obj(raw);
  const byBar = new Map<number, unknown>();
  for (const b of arr(r.bars)) {
    const bo = obj(b);
    const n = Math.round(Number(bo.bar));
    if (n >= 0) byBar.set(n, bo.melody);
  }
  const { timing } = barTimeline(chart);
  const adjustedBars: number[] = [];
  let i = 0;
  let barsWithMelody = 0;
  const sections = chart.sections.map((s) => ({
    ...s,
    bars: s.bars.map((bar) => {
      const t = timing[i++]!;
      const n = t.number; // 0 for the pickup
      const next: Bar = { chords: bar.chords, ...(bar.pickup ? { pickup: true } : {}) };
      const { melody, adjusted } = tidyMelody(byBar.get(n), t.beats);
      if (melody.length) {
        next.melody = melody;
        barsWithMelody++;
      }
      if (adjusted) adjustedBars.push(n);
      return next;
    }),
  }));
  const uncertainties = arr(r.uncertainties).filter((u): u is string => typeof u === "string");
  if (adjustedBars.length) uncertainties.push(rhythmNote(adjustedBars));
  return { chart: { ...chart, sections }, uncertainties, barsWithMelody };
}
