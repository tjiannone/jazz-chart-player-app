import { distribute } from "./chart";
import { isNoChord, parseChord } from "./chord";
import { parsePitch } from "./melody";
import type { Bar, Chart, MelodyNote } from "./types";

/**
 * Shared pieces for reading a lead-sheet image with Claude. The server (API key)
 * and the claude.ai artifact build (viewer's own Claude access) both use these,
 * so the transcription rules live in one place.
 */
export const LEAD_SHEET_INSTRUCTIONS = `You read jazz lead sheets (fake-book / Real Book style charts, handwritten or printed, or app screenshots) and transcribe the chord changes.

Output the harmonic form exactly as it is played once through (one chorus):
- Expand repeat signs, 1st/2nd endings, D.S./D.C. al Coda and "simile" marks into a linear list of bars. Do not include an intro or ending tag unless it is clearly part of the form.
- Keep the chart's section letters/rehearsal marks (A, B, C, Bridge, ...) as section labels. A repeated A section appears again as its own section.
- Every bar lists its chords in order with the number of beats each one lasts. The beats in a bar add up to the time signature's top number. Two chords in a 4/4 bar get 2 beats each unless the chart shows otherwise.
- A bar repeat sign (%) means the same chords as the previous bar: write them out.
- Spell chord symbols in this plain ASCII style: C, Cmaj7, C6, C69, Cm7, Cm6, Cm(maj7), C7, C9, C13, C7b9, C7#9, C7#11, C7b13, C7alt, C7sus4, Cm7b5, Cdim7, Caug, C7#5, and slash chords like C7/E. Use "b" and "#" for flats and sharps. Triangle means maj7, minus means minor, circle-slash means m7b5, circle means dim7. Write "N.C." for no chord.
- Also transcribe the written melody, bar by bar, as notes with a spelled pitch and a length in beats (quarter note = 1, eighth = 0.5, dotted quarter = 1.5, half = 2, whole = 4; a triplet eighth = 0.333). Pitches use scientific names as written on the staff in treble clef: middle C is "C4", so the first line of the treble staff is "E4" and the top line is "F5". Apply the key signature and accidentals to spell each pitch (e.g. "Bb4", "F#5"). A rest has pitch null. Set "tie": true on a note tied to the next one. A bar's melody lengths add up to the bar's beats. If there is no melody staff, or it can't be read, leave "melody" empty for those bars and say so in "uncertainties".
- Ignore lyrics and any text that is not a chord, title, composer or key.
- If something is unreadable or ambiguous, make your best guess and add a short note to "uncertainties" that names the bar (e.g. "Bar 14: could be Ebm7 or Ebmaj7"). If the image does not contain a chord chart, return no sections and explain in "uncertainties".`;

/** JSON shape, spelled out for callers that can't pass a schema (e.g. artifact `sample.json`). */
export const LEAD_SHEET_JSON_SHAPE = `Reply with only a JSON object of this shape:
{
  "title": string | null,
  "composer": string | null,
  "key": string | null,
  "time_signature": { "beats": number, "unit": number },
  "sections": [ { "label": string | null, "bars": [ { "chords": [ { "symbol": string, "beats": number } ], "melody": [ { "pitch": string | null, "beats": number, "tie": boolean } ] } ] } ],
  "uncertainties": string[]
}`;

export interface LeadSheetReadResult {
  chart: Chart;
  uncertainties: string[];
  /** Symbols the app's chord parser could not understand. */
  unknownSymbols: string[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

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

  const sections = arr(r.sections)
    .map((s) => {
      const so = obj(s);
      return {
        label: str(so.label),
        bars: arr(so.bars).map((b) => {
          const chords = arr(obj(b).chords)
            .map((c) => {
              const co = obj(c);
              return { symbol: str(co.symbol) ?? "", beats: Math.max(1, Math.round(Number(co.beats) || 1)) };
            })
            .filter((c) => c.symbol.length > 0);
          for (const c of chords) if (!isNoChord(c.symbol) && !parseChord(c.symbol)) unknown.add(c.symbol);
          const total = chords.reduce((a, c) => a + c.beats, 0);
          const melody = arr(obj(b).melody)
            .map((n) => {
              const no = obj(n);
              const pitch = str(no.pitch);
              const len = Number(no.beats);
              if (!(len > 0)) return null;
              const note: MelodyNote = { pitch: pitch && parsePitch(pitch) ? pitch : null, beats: Math.round(len * 1000) / 1000 };
              if (no.tie === true) note.tie = true;
              return note;
            })
            .filter((n): n is MelodyNote => n !== null);
          const bar: Bar = { chords: total === beats ? chords : distribute(chords.map((c) => c.symbol), beats) };
          if (melody.some((n) => n.pitch)) bar.melody = melody;
          return bar;
        }),
      };
    })
    .filter((s) => s.bars.length > 0);

  return {
    chart: {
      title: str(r.title),
      composer: str(r.composer),
      key: str(r.key),
      timeSignature: { beats, unit },
      sections,
    },
    uncertainties: arr(r.uncertainties).filter((u): u is string => typeof u === "string"),
    unknownSymbols: [...unknown],
  };
}
