import { distribute } from "./chart";
import { isNoChord, parseChord } from "./chord";
import { tidyChordSymbol, type LeadSheetReadResult } from "./leadSheet";
import { snapBeats } from "./melody";
import { noteNameToPc } from "./notes";
import type { Bar, MelodyNote, Section } from "./types";

/**
 * Reading a lead sheet line by line from colour-coded close-ups.
 *
 * The app finds each staff on the page, enlarges it and tints the five staff
 * lines (red, orange, green, blue, purple from the bottom). The model then only
 * reports what it sees ("on blue", "green-blue", a flat sign, 1.5 beats) and this
 * module does the music theory: positions to pitches, key signature, accidentals
 * that last for the bar, ties, chords carried over empty bars, pickups, repeats.
 */

const POSITIONS = [
  // [what the model writes, diatonic steps above E4 (the red line)]
  ["ledger below 2", -4], // A3
  ["below ledger 1", -3], // B3
  ["ledger below 1", -2], // C4, middle C
  ["below red", -1], // D4
  ["on red", 0], // E4
  ["red-orange", 1], // F4
  ["on orange", 2], // G4
  ["orange-green", 3], // A4
  ["on green", 4], // B4
  ["green-blue", 5], // C5
  ["on blue", 6], // D5
  ["blue-purple", 7], // E5
  ["on purple", 8], // F5
  ["above purple", 9], // G5
  ["ledger above 1", 10], // A5
  ["above ledger 1", 11], // B5
  ["ledger above 2", 12], // C6
  ["above ledger 2", 13], // D6
] as const;

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];

/** Letter and octave for a staff position, e.g. step 5 -> C5. */
function stepToNatural(step: number): { letter: string; octave: number } {
  const fromC4 = step + 2; // E4 is two diatonic steps above C4
  const octave = 4 + Math.floor(fromC4 / 7);
  return { letter: LETTERS[((fromC4 % 7) + 7) % 7]!, octave };
}

/** Understand a position as the model wrote it; null for a rest or anything unreadable. */
export function parsePosition(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const p = raw.toLowerCase().replace(/[_/]/g, "-").replace(/\s+/g, " ").replace(/\s*-\s*/g, "-").trim();
  if (!p || p === "rest") return null;
  for (const [name, step] of POSITIONS) if (p === name || p === name.replace(/ /g, "-")) return step;
  // Common variations: "between green and blue", "space green-blue", "blue line".
  const between = /(red|orange|green|blue|purple)\W+(?:and\W+)?(red|orange|green|blue|purple)/.exec(p);
  const order = ["red", "orange", "green", "blue", "purple"];
  if (between) {
    const a = order.indexOf(between[1]!);
    const b = order.indexOf(between[2]!);
    if (Math.abs(a - b) === 1) return Math.min(a, b) * 2 + 1;
  }
  const on = /^(?:on\W+)?(?:the\W+)?(red|orange|green|blue|purple)(?:\W+line)?$/.exec(p);
  if (on) return order.indexOf(on[1]!) * 2;
  return null;
}

const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];
const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const MAJOR_BY_FLATS = ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"];
const MAJOR_BY_SHARPS = ["C", "G", "D", "A", "E", "B", "F#", "C#"];
const MINOR_BY_FLATS = ["A", "D", "G", "C", "F", "Bb", "Eb", "Ab"];
const MINOR_BY_SHARPS = ["A", "E", "B", "F#", "C#", "G#", "D#", "A#"];

export interface KeySignature {
  type: "flats" | "sharps" | "none";
  count: number;
}

function keySignatureAccidentals(sig: KeySignature): Map<string, string> {
  const m = new Map<string, string>();
  const n = Math.max(0, Math.min(7, Math.round(sig.count)));
  if (sig.type === "flats") FLAT_ORDER.slice(0, n).forEach((l) => m.set(l, "b"));
  if (sig.type === "sharps") SHARP_ORDER.slice(0, n).forEach((l) => m.set(l, "#"));
  return m;
}

/** Name the key from its signature, choosing the relative minor if the tune ends on it. */
export function keyNameFor(sig: KeySignature, finalChord: string | undefined): string {
  const n = Math.max(0, Math.min(7, Math.round(sig.count)));
  const major = (sig.type === "sharps" ? MAJOR_BY_SHARPS : MAJOR_BY_FLATS)[sig.type === "none" ? 0 : n]!;
  const minor = (sig.type === "sharps" ? MINOR_BY_SHARPS : MINOR_BY_FLATS)[sig.type === "none" ? 0 : n]!;
  const last = finalChord ? parseChord(finalChord) : null;
  if (last && (last.family === "minor" || last.family === "minor-major") && last.root === noteNameToPc(minor)) return `${minor} minor`;
  return major;
}

/** The prompt for one request. `lineCount` close-ups follow, optionally after a header image. */
export function systemReadPrompt(lineCount: number, opts: { hasHeader: boolean; firstLine: number }): string {
  return `You are transcribing a jazz lead sheet, one line of music at a time.

${opts.hasHeader ? "The first image is the top of the page (title, composer): take the title and composer from it; it has no music to transcribe. " : ""}The ${opts.hasHeader ? "other " : ""}${lineCount} image${lineCount === 1 ? " is" : "s are"} close-up${lineCount === 1 ? "" : "s"} of ${lineCount === 1 ? "one line" : "consecutive lines"} of the sheet, in reading order${opts.firstLine > 1 ? ` (lines ${opts.firstLine} to ${opts.firstLine + lineCount - 1} of the page)` : ""}. A long line has been cut in two at a bar line and the halves stacked: read the TOP half first, then the BOTTOM half, which continues it. Chord symbols belong to the staff BELOW them. Writing cut off at the very top or bottom edge of a picture belongs to a neighbouring line: ignore it.

The five staff lines have been coloured, from the bottom: RED, ORANGE, GREEN, BLUE, PURPLE (top).

For every bar, in order, report:

1. "chords": the chord symbols written above that bar, in order, each with the beats it lasts (one chord: the whole bar; two chords in 4/4: usually 2 and 2). Leave it empty if nothing is written above the bar. Copy each symbol carefully, character by character (root, accidental, quality, every alteration); a minus sign means minor (C-7), a triangle means maj7, a circle with a slash means m7b5. Do not guess from what progression would be usual.

2. "notes": every note and rest in the bar, left to right. For each one:
   - "pos": where the notehead is, judged from the coloured lines. Use exactly one of these:
       a line runs through the middle of the notehead: "on red", "on orange", "on green", "on blue", "on purple"
       the notehead sits in a space between two lines: "red-orange", "orange-green", "green-blue", "blue-purple"
       just above the staff, touching the purple line from above: "above purple"
       on the first short ledger line above the staff: "ledger above 1"; sitting above that ledger line: "above ledger 1"; on a second ledger line: "ledger above 2"
       just below the staff, hanging under the red line: "below red"
       on the first short ledger line below the staff: "ledger below 1"; hanging under it: "below ledger 1"; second ledger line: "ledger below 2"
       a rest: "rest"
     Look at the notehead only (the oval), not the stem. Check which colour touches or crosses the oval before you answer.
   - "acc": an accidental sign drawn immediately to the left of this notehead: "flat", "sharp", "natural", or "none". These signs are small and easy to miss: before listing a bar's notes, scan the bar for every flat, sharp and natural sign and put how many you found in "acc_count"; each one belongs to the note just to its right. Report only signs written next to notes; do NOT apply the key signature yourself.
   - "beats": its length in beats: whole 4, dotted half 3, half 2, dotted quarter 1.5, quarter 1, eighth 0.5, sixteenth 0.25. Notes under a bracket or beam marked "3" are triplets: 0.333 each for eighth-note triplets, 0.667 each for quarter-note triplets.
   - "tie": true if a tie (a curved line) starts at this note and joins it to the next note at the same position, including across a bar line or onto the next line.
   The lengths in a bar add up to the time signature (4 beats in 4/4), except a pickup bar at the very start of the tune, which is shorter.

3. "bar_end": the bar line that ends the bar: "single", "double", "repeat_end" (two dots before a thick line), or "final".
4. "repeat_start": true if the bar begins with a repeat-start sign (thick line followed by two dots).
5. "ending": 1 or 2 if the bar is under a numbered ending bracket, otherwise null.
6. "section": a rehearsal letter or name boxed above this bar (A, B, C, Bridge...), otherwise null.

Also report, when visible (usually only at the start of the first line): "key_signature" (the flats or sharps drawn right after the clef) and "time_signature".

Reply with only a JSON object:
{
  "title": string | null,
  "composer": string | null,
  "key_signature": { "type": "flats" | "sharps" | "none", "count": number } | null,
  "time_signature": { "beats": number, "unit": number } | null,
  "lines": [   // one entry per close-up, in order
    { "bars": [ { "repeat_start": boolean, "ending": number | null, "section": string | null,
                  "chords": [ { "symbol": string, "beats": number } ],
                  "acc_count": number,
                  "notes": [ { "pos": string, "acc": string, "beats": number, "tie": boolean } ],
                  "bar_end": string } ] }
  ],
  "uncertain": string[]   // short notes about anything you could not read confidently, naming the line and bar
}`;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

interface RawBar {
  repeatStart: boolean;
  repeatEnd: boolean;
  ending: number | null;
  section?: string;
  chords: { symbol: string; beats: number }[];
  notes: { step: number | null; acc: string; beats: number; tie: boolean }[];
}

/**
 * Combine the replies of all requests (in page order) into a playable chart.
 * Each reply covers some consecutive lines of the page.
 */
export function buildChartFromLines(replies: unknown[]): LeadSheetReadResult & { barsWithMelody: number } {
  const uncertainties: string[] = [];
  let title: string | undefined;
  let composer: string | undefined;
  let sig: KeySignature | null = null;
  let time: { beats: number; unit: number } | null = null;
  const raw: RawBar[] = [];
  let lineNo = 0;

  for (const reply of replies) {
    const r = obj(reply);
    title ??= str(r.title);
    composer ??= str(r.composer);
    const ks = obj(r.key_signature);
    if (!sig && (ks.type === "flats" || ks.type === "sharps" || ks.type === "none")) {
      sig = { type: ks.type, count: ks.type === "none" ? 0 : Number(ks.count) || 0 };
    }
    const ts = obj(r.time_signature);
    if (!time && Number(ts.beats) > 0) time = { beats: Math.round(Number(ts.beats)), unit: [2, 4, 8].includes(Number(ts.unit)) ? Number(ts.unit) : 4 };
    for (const u of arr(r.uncertain)) if (typeof u === "string" && u.trim()) uncertainties.push(u.trim());

    for (const line of arr(r.lines)) {
      lineNo++;
      arr(obj(line).bars).forEach((b, barInLine) => {
        const bo = obj(b);
        const notes = arr(bo.notes)
          .map((n) => {
            const no = obj(n);
            const beats = snapBeats(Number(no.beats));
            if (!(beats > 0)) return null;
            const step = parsePosition(no.pos);
            if (step === null && typeof no.pos === "string" && no.pos.toLowerCase().trim() !== "rest") {
              uncertainties.push(`Line ${lineNo}, bar ${barInLine + 1}: couldn't place a note ("${no.pos}"); it became a rest.`);
            }
            return { step, acc: String(no.acc ?? "none").toLowerCase(), beats, tie: no.tie === true };
          })
          .filter((n): n is RawBar["notes"][number] => n !== null);
        const chords = arr(bo.chords)
          .map((c) => ({ symbol: tidyChordSymbol(str(obj(c).symbol) ?? ""), beats: Number(obj(c).beats) || 0 }))
          .filter((c) => c.symbol);
        if (notes.length === 0 && chords.length === 0) return; // an empty slot (e.g. the clef area)
        const signs = Number(bo.acc_count) || 0;
        const assigned = notes.filter((n) => n.acc === "flat" || n.acc === "sharp" || n.acc === "natural").length;
        if (signs > assigned) {
          uncertainties.push(`Line ${lineNo}, bar ${barInLine + 1}: an accidental sign may not have been attached to its note; check that bar.`);
        }
        const end = String(bo.bar_end ?? "single").toLowerCase();
        const ending = Number(bo.ending);
        raw.push({
          repeatStart: bo.repeat_start === true,
          repeatEnd: end.includes("repeat"),
          ending: ending === 1 || ending === 2 ? ending : null,
          section: str(bo.section),
          chords,
          notes,
        });
      });
    }
  }

  const beats = time?.beats && time.beats <= 12 ? time.beats : 4;
  const unit = time?.unit ?? 4;
  const keyAcc = keySignatureAccidentals(sig ?? { type: "none", count: 0 });

  // --- pitches: key signature, accidentals lasting the bar, ties ---
  const unknown = new Set<string>();
  const adjusted: number[] = [];
  let lastChord = "N.C.";
  let tiedPitch: string | null = null;
  let hasPickup = false;

  const built: (Bar & { _raw: RawBar })[] = raw.map((rb, index) => {
    const total = rb.notes.reduce((a, n) => a + n.beats, 0);
    const isPickup = index === 0 && rb.notes.length > 0 && total < beats - 0.02 && raw.length > 1;
    if (isPickup) hasPickup = true;
    const barBeats = isPickup ? snapBeats(total) : beats;

    const inBar = new Map<string, string>(); // "B4" -> accidental set earlier in this bar
    let melody: MelodyNote[] = rb.notes.map((n, k) => {
      if (n.step === null) {
        tiedPitch = null;
        return { pitch: null, beats: n.beats };
      }
      const { letter, octave } = stepToNatural(n.step);
      const slot = `${letter}${octave}`;
      let pitch: string;
      if (k === 0 && tiedPitch && tiedPitch.replace(/[#b]/g, "") === slot && n.acc === "none") {
        pitch = tiedPitch; // the end of a tie keeps the pitch it started with
      } else {
        if (n.acc === "flat") inBar.set(slot, "b");
        else if (n.acc === "sharp") inBar.set(slot, "#");
        else if (n.acc === "natural") inBar.set(slot, "");
        const acc = inBar.has(slot) ? inBar.get(slot)! : (keyAcc.get(letter) ?? "");
        pitch = `${letter}${acc}${octave}`;
      }
      tiedPitch = n.tie ? pitch : null;
      const note: MelodyNote = { pitch, beats: n.beats };
      if (n.tie) note.tie = true;
      return note;
    });

    // Make the bar add up.
    if (melody.length && !isPickup) {
      let sum = melody.reduce((a, n) => a + n.beats, 0);
      if (Math.abs(sum - barBeats) > 0.02) {
        adjusted.push(index);
        while (sum > barBeats + 0.02 && melody.length) {
          const last = melody[melody.length - 1]!;
          const over = sum - barBeats;
          if (last.beats > over + 0.02) {
            last.beats = snapBeats(last.beats - over);
            sum = barBeats;
          } else {
            sum -= last.beats;
            melody.pop();
          }
        }
        if (sum < barBeats - 0.02) melody.push({ pitch: null, beats: snapBeats(barBeats - sum) });
      }
    }
    if (!melody.some((n) => n.pitch)) melody = [];

    // Chords: nothing written means the previous chord carries on.
    let chords = rb.chords.length ? rb.chords : isPickup ? [{ symbol: "N.C.", beats: barBeats }] : [{ symbol: lastChord, beats: barBeats }];
    chords = chords.map((c) => ({ symbol: isNoChord(c.symbol) ? "N.C." : c.symbol, beats: Math.max(1, Math.round(c.beats)) }));
    for (const c of chords) if (!isNoChord(c.symbol) && !parseChord(c.symbol)) unknown.add(c.symbol);
    if (!isPickup && chords.reduce((a, c) => a + c.beats, 0) !== barBeats) chords = distribute(chords.map((c) => c.symbol), barBeats);
    if (isPickup) chords = [{ symbol: chords[0]!.symbol, beats: barBeats }];
    lastChord = chords[chords.length - 1]!.symbol;

    const bar: Bar & { _raw: RawBar } = { chords, _raw: rb };
    if (melody.length) bar.melody = melody;
    if (isPickup) bar.pickup = true;
    return bar;
  });

  // --- form: expand repeats and endings ---
  const order = expandRepeats(built.map((b) => b._raw));
  const sections: Section[] = [];
  let current: Section | null = null;
  order.forEach((idx, k) => {
    const src = built[idx]!;
    const label = src._raw.section;
    const onlyPickupSoFar = current !== null && current.bars.length === 1 && current.bars[0]!.pickup === true;
    if (!current) {
      current = { label, bars: [] };
      sections.push(current);
    } else if (label && onlyPickupSoFar && !current.label) {
      current.label = label; // the pickup belongs with the section it leads into
    } else if (label) {
      current = { label, bars: [] };
      sections.push(current);
    }
    const bar: Bar = { chords: src.chords.map((c) => ({ ...c })) };
    if (src.melody) bar.melody = src.melody.map((n) => ({ ...n }));
    if (src.pickup && k === 0) bar.pickup = true;
    current.bars.push(bar);
  });

  if (adjusted.length) {
    const nums = adjusted.map((i) => i + (hasPickup ? 0 : 1));
    uncertainties.push(
      `Rhythm didn't add up in bar${nums.length > 1 ? "s" : ""} ${nums.join(", ")} (as written on the page); lengths were adjusted, so check ${nums.length > 1 ? "them" : "it"}.`,
    );
  }

  const allBars = sections.flatMap((s) => s.bars);
  const finalChord = allBars[allBars.length - 1]?.chords.slice(-1)[0]?.symbol;
  return {
    chart: {
      title,
      composer,
      key: sig ? keyNameFor(sig, finalChord) : undefined,
      timeSignature: { beats, unit },
      sections: sections.filter((s) => s.bars.length > 0),
    },
    uncertainties,
    unknownSymbols: [...unknown],
    barsWithMelody: allBars.filter((b) => b.melody?.length).length,
  };
}

/**
 * Play order for bars written with repeat signs and 1st/2nd endings.
 * Handles the usual lead-sheet cases; anything else plays straight through.
 */
export function expandRepeats(bars: { repeatStart: boolean; repeatEnd: boolean; ending: number | null }[]): number[] {
  const out: number[] = [];
  let start = 0; // where the current repeat goes back to
  let i = 0;
  let pass = 1;
  let guard = 0;
  while (i < bars.length && guard++ < bars.length * 4) {
    const b = bars[i]!;
    if (b.repeatStart && pass === 1) start = i;
    if (pass === 2 && b.ending === 1) {
      // Second time through: skip the first ending.
      while (i < bars.length && bars[i]!.ending === 1) i++;
      pass = 1;
      start = i;
      continue;
    }
    out.push(i);
    if (b.repeatEnd && pass === 1) {
      pass = 2;
      i = start;
      continue;
    }
    if (b.repeatEnd && pass === 2) {
      pass = 1;
      start = i + 1;
    }
    i++;
  }
  return out;
}
