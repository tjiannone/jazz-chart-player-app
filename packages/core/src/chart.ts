import { continueBass } from "./bassFigure";
import { isNoChord, parseChord } from "./chord";
import { parseKey } from "./key";
import { melodyBarToText, parseMelodyBar } from "./melody";
import type { Bar, BarTiming, Chart, ChordSlot, Section, TimeSignature } from "./types";

export interface ChartParseResult {
  chart: Chart;
  /** Optional settings found in the header (tempo, feel), passed through for the UI. */
  meta: Record<string, string>;
  warnings: string[];
}

/**
 * Parse the plain-text chord chart format.
 *
 *   title: Autumn Leaves
 *   time: 4/4
 *   tempo: 140
 *   feel: swing
 *
 *   [A]
 *   | Cm7 F7 | Bbmaj7 | Ebmaj7 | Am7b5 D7 |
 *   | Gm6 | % | Am7b5 D7 | Gm6 |
 *
 * Rules:
 *   - "key: value" lines set metadata (title, composer, key, time, plus anything else).
 *   - "[Label]" starts a new section (can share a line with bars).
 *   - "|" separates bars. Repeat signs and double bars (||, |:, :|) are treated as barlines.
 *   - Chords in a bar share its beats evenly; extra beats go to the earlier chords.
 *     Use "/" to hold the previous chord for one beat, e.g. "C7 / / F7".
 *   - "%" repeats the previous bar, "N.C." is no chord.
 *   - A line with no "|" at all is read as one chord per bar (quick to type on a phone).
 *   - A line starting with "b|" (or "bass:") holds a written bass line in the same way; the bass
 *     plays it in those bars instead of its own line. A bar of it may hold the word "simile"
 *     ("bass continues simile"): from that bar on the written figure carries on under the tune,
 *     following the chords, until a bar that holds "walk". "b| simile" marks the line's first bar.
 *   - A line starting with "m|" holds the melody for the chord line above it, bar for bar:
 *       | Cm7 F7      | Bbmaj7 |
 *       m| G4 A4 Bb4 C5 | D5:3 r |
 *     Notes are spelled pitches (C4 = middle C), ":beats" sets a length, "r" is a rest,
 *     "~" ties to the next note. Notes without lengths share the bar evenly.
 *   - "pickup: 1" in the header makes the first bar a pickup (anacrusis) of that many
 *     beats: a short bar before bar 1, usually "N.C." with a few melody notes.
 */
export function parseChartText(text: string): ChartParseResult {
  const meta: Record<string, string> = {};
  const warnings: string[] = [];
  const sections: Section[] = [];
  let timeSignature: TimeSignature = { beats: 4, unit: 4 };
  let current: Section | null = null;
  let lastBar: Bar | null = null;
  let lastLineBars: Bar[] = [];
  let pickupBeats = 0;
  let barCount = 0;

  const ensureSection = (label?: string): Section => {
    if (label !== undefined || !current) {
      current = { label, bars: [] };
      sections.push(current);
    }
    return current;
  };

  const lines = text.split(/\r?\n/);
  lines.forEach((rawLine, lineNo) => {
    let line = rawLine.trim();
    // Comment lines: "# note" or "// note" (a bare "#" inside a chord like F#7 is fine).
    if (!line || /^(#\s|#$|\/\/)/.test(line)) return;

    // A melody line ("m|" or "melody:") or a written bass line ("b|" or "bass:") for the chord line above.
    // (The short bass form is lower-case only: "B | E | A" is three chords.)
    const mel = /^(m|melody)\s*([|:])(.*)$/i.exec(line) ?? /^(b)(\|)(.*)$/.exec(line) ?? /^(bass)\s*([|:])(.*)$/i.exec(line);
    if (mel) {
      const voice = /^b/i.test(mel[1]!) ? "bass" : "melody";
      // "m| a | b |" already used its first bar line; "melody: | a | b |" has its own.
      let body = mel[3]!.trim();
      if (mel[2] === ":") body = body.replace(/^\|/, "");
      body = body.replace(/\|\s*$/, "");
      const parts = body.split("|").map((p) => p.trim());
      if (parts.length > lastLineBars.length) {
        warnings.push(`Line ${lineNo + 1}: ${voice} has ${parts.length} bars but the chord line above has ${lastLineBars.length}`);
      }
      parts.slice(0, lastLineBars.length).forEach((part, i) => {
        if (!part) return;
        const bar = lastLineBars[i]!;
        const beats = bar.chords.reduce((a, c) => a + c.beats, 0) || timeSignature.beats;
        // A direction for the bass rather than notes: "simile" (carry the figure on) or "walk" (end it).
        const cue = voice === "bass" ? /^(simile|sim\.?|continue[sd]?|cont\.?|walk(?:s|ing)?)(?=\s|$)\s*(.*)$/i.exec(part) : null;
        if (cue) {
          bar.bassCue = /^w/i.test(cue[1]!) ? "walk" : "simile";
          part = cue[2]!;
          if (!part) return;
        }
        bar[voice] = parseMelodyBar(part, beats, (msg) => warnings.push(`Line ${lineNo + 1}: ${msg}`));
      });
      return;
    }

    const kv = /^([a-zA-Z][\w ]*?)\s*:\s*(.+)$/.exec(line);
    if (kv && !line.includes("|")) {
      const key = kv[1]!.toLowerCase();
      const value = kv[2]!.trim();
      meta[key] = value;
      if (key === "time") {
        const ts = /^(\d+)\s*\/\s*(\d+)$/.exec(value);
        if (ts) timeSignature = { beats: Number(ts[1]), unit: Number(ts[2]) };
        else warnings.push(`Line ${lineNo + 1}: couldn't read time signature "${value}"`);
      }
      if (key === "pickup") {
        const [a, b] = value.split("/");
        const n = b ? Number(a) / Number(b) : Number(a);
        if (n > 0 && barCount === 0) pickupBeats = Math.round(n * 1000) / 1000;
        else if (!(n >= 0)) warnings.push(`Line ${lineNo + 1}: couldn't read pickup length "${value}" (use beats, e.g. 1 or 1.5)`);
      }
      return;
    }

    // Section labels, possibly several on a line: "[A] | C | F |"
    line = line.replace(/\[([^\]]+)\]/g, (_, label: string) => {
      ensureSection(label.trim());
      return " ";
    });
    line = line.trim();
    if (!line) return;

    const section = ensureSection();
    const hasBarlines = line.includes("|");
    const barTexts = hasBarlines
      ? line
          .replace(/:?\|\|?:?/g, "|")
          .split("|")
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      : line.split(/\s+/);

    lastLineBars = [];
    for (const barText of barTexts) {
      if (barText === "%") {
        if (!lastBar) {
          warnings.push(`Line ${lineNo + 1}: "%" with no previous bar`);
          continue;
        }
        const copy: Bar = { chords: lastBar.chords.map((c) => ({ ...c })) };
        section.bars.push(copy);
        lastLineBars.push(copy);
        lastBar = copy;
        barCount++;
        continue;
      }
      if (barCount === 0 && pickupBeats > 0) {
        barCount++;
        if (pickupBeats >= timeSignature.beats) {
          warnings.push(`Line ${lineNo + 1}: a pickup must be shorter than a full bar (${timeSignature.beats} beats)`);
        } else {
          const symbol = barText.split(/\s+/).find((t) => t !== "/" && t !== ".") ?? "N.C.";
          if (!isNoChord(symbol) && !parseChord(symbol)) warnings.push(`Line ${lineNo + 1}: didn't recognise chord "${symbol}"`);
          const pickup: Bar = { chords: [{ symbol: isNoChord(symbol) ? "N.C." : symbol, beats: pickupBeats }], pickup: true };
          section.bars.push(pickup);
          lastLineBars.push(pickup);
          continue; // "%" and "/" never refer back to a pickup
        }
      }
      barCount++;
      const bar = parseBar(barText, timeSignature.beats, lastBar, (msg) =>
        warnings.push(`Line ${lineNo + 1}: ${msg}`),
      );
      section.bars.push(bar);
      lastLineBars.push(bar);
      lastBar = bar;
    }
  });

  const chart: Chart = {
    title: meta.title,
    composer: meta.composer,
    key: meta.key,
    timeSignature,
    sections: sections.filter((s) => s.bars.length > 0),
  };
  return { chart, meta, warnings };
}

function parseBar(
  text: string,
  beatsPerBar: number,
  previousBar: Bar | null,
  warn: (msg: string) => void,
): Bar {
  const tokens = text.split(/\s+/).filter(Boolean);
  const usesSlashBeats = tokens.includes("/") || tokens.includes(".");

  for (const t of tokens) {
    if (t === "/" || t === "." || isNoChord(t)) continue;
    if (!parseChord(t)) warn(`didn't recognise chord "${t}"`);
  }

  if (usesSlashBeats) {
    const chords: ChordSlot[] = [];
    for (const t of tokens) {
      if (t === "/" || t === ".") {
        const last = chords[chords.length - 1];
        if (last) last.beats += 1;
        else {
          // Bar starts with "/": continue the chord from the previous bar.
          const carried = previousBar?.chords[previousBar.chords.length - 1]?.symbol ?? "N.C.";
          chords.push({ symbol: carried, beats: 1 });
        }
      } else chords.push({ symbol: normalizeNoChord(t), beats: 1 });
    }
    const used = chords.reduce((a, c) => a + c.beats, 0);
    if (used < beatsPerBar && chords.length) chords[chords.length - 1]!.beats += beatsPerBar - used;
    if (used > beatsPerBar) warn(`bar "${text}" has ${used} beats, expected ${beatsPerBar}`);
    return { chords };
  }

  return { chords: distribute(tokens.map(normalizeNoChord), beatsPerBar) };
}

function normalizeNoChord(t: string): string {
  return isNoChord(t) ? "N.C." : t;
}

/** Split `beats` across chords as evenly as possible, extra beats to the earlier chords. */
export function distribute(symbols: string[], beats: number): ChordSlot[] {
  if (symbols.length === 0) return [{ symbol: "N.C.", beats }];
  const n = Math.min(symbols.length, beats);
  const base = Math.floor(beats / n);
  let extra = beats - base * n;
  return symbols.slice(0, n).map((symbol) => {
    const b = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra--;
    return { symbol, beats: b };
  });
}

/** Serialize a chart back to the text format (used after reading a screenshot, so it can be edited). */
export function chartToText(chart: Chart, extraMeta: Record<string, string | number> = {}): string {
  const out: string[] = [];
  if (chart.title) out.push(`title: ${chart.title}`);
  if (chart.composer) out.push(`composer: ${chart.composer}`);
  if (chart.key) out.push(`key: ${chart.key}`);
  out.push(`time: ${chart.timeSignature.beats}/${chart.timeSignature.unit}`);
  const pickup = pickupBeatsOf(chart);
  if (pickup > 0) out.push(`pickup: ${Math.round(pickup * 1000) / 1000}`);
  for (const [k, v] of Object.entries(extraMeta)) out.push(`${k}: ${v}`);
  const beats = chart.timeSignature.beats;

  for (const section of chart.sections) {
    out.push("");
    if (section.label) out.push(`[${section.label}]`);
    // A pickup gets a line of its own so the form still reads four bars to a line.
    const lead = section.bars[0]?.pickup ? 1 : 0;
    for (let i = 0; i < section.bars.length; i += i < lead ? lead : 4) {
      const rowBars = section.bars.slice(i, i < lead ? lead : i + 4);
      out.push(`| ${rowBars.map((bar) => barToText(bar, beats)).join(" | ")} |`);
      for (const [mark, voice] of [["m", "melody"], ["b", "bass"]] as const) {
        // (A figure carried on from a "simile" is not on the page: only the direction is written back.)
        const notes = (b: Bar) => (voice === "bass" && b.bassDerived ? [] : (b[voice] ?? []));
        const cue = (b: Bar) => (voice === "bass" ? (b.bassCue ?? "") : "");
        if (!rowBars.some((b) => notes(b).length || cue(b))) continue;
        const cells = rowBars.map((b) => [cue(b), melodyBarToText(notes(b), b.chords.reduce((a, c) => a + c.beats, 0) || beats)].filter(Boolean).join(" "));
        out.push(`${mark}| ${cells.join(" | ")} |`);
      }
    }
  }
  return out.join("\n") + "\n";
}

function barToText(bar: Bar, beatsPerBar: number): string {
  if (bar.pickup) return bar.chords[0]?.symbol ?? "N.C.";
  const symbols = bar.chords.map((c) => c.symbol);
  const even = distribute(symbols, beatsPerBar);
  const isEven = even.length === bar.chords.length && even.every((c, i) => c.beats === bar.chords[i]!.beats);
  if (isEven) return symbols.join(" ");
  return bar.chords.map((c) => [c.symbol, ...Array(Math.max(0, c.beats - 1)).fill("/")].join(" ")).join(" ");
}

/** Flatten sections into a list of bars with their start beats. */
/** Length in beats of the chart's pickup bar, or 0 if it has none. */
export function pickupBeatsOf(chart: Chart): number {
  const first = chart.sections[0]?.bars[0];
  return first?.pickup ? first.chords.reduce((a, c) => a + c.beats, 0) : 0;
}

export function barTimeline(chart: Chart): { bars: Bar[]; timing: BarTiming[]; totalBeats: number } {
  const bars: Bar[] = [];
  const timing: BarTiming[] = [];
  let beat = 0;
  const hasPickup = pickupBeatsOf(chart) > 0;
  for (const section of chart.sections) {
    section.bars.forEach((bar, i) => {
      const beats = bar.chords.reduce((a, c) => a + c.beats, 0) || chart.timeSignature.beats;
      timing.push({
        index: bars.length,
        sectionLabel: i === 0 ? section.label : undefined,
        startBeat: beat,
        beats,
        number: bars.length + (hasPickup ? 0 : 1),
        ...(bar.pickup ? { pickup: true } : {}),
      });
      bars.push(bar);
      beat += beats;
    });
  }
  // Where the chart says the bass carries a written figure on, the bars it covers have it written out.
  return { bars: continueBass(bars, parseKey(chart.key)), timing, totalBeats: beat };
}

export interface ChordSlotInfo {
  barIndex: number;
  slotIndex: number;
  symbol: string;
  startBeat: number;
  beats: number;
  /** Bar number as a musician counts it (0 for a pickup). */
  barNumber: number;
}

/** Every chord in the chart in order, with its absolute start beat. */
export function chordSlots(chart: Chart): ChordSlotInfo[] {
  const { bars, timing } = barTimeline(chart);
  const out: ChordSlotInfo[] = [];
  bars.forEach((bar, barIndex) => {
    let beat = timing[barIndex]!.startBeat;
    bar.chords.forEach((c, slotIndex) => {
      out.push({ barIndex, slotIndex, symbol: c.symbol, startBeat: beat, beats: c.beats, barNumber: timing[barIndex]!.number });
      beat += c.beats;
    });
  });
  return out;
}

/** The slot sounding at `beat` (binary search over `chordSlots` output). */
export function slotAtBeat(slots: ChordSlotInfo[], beat: number): ChordSlotInfo | undefined {
  let lo = 0;
  let hi = slots.length - 1;
  let found: ChordSlotInfo | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (slots[mid]!.startBeat <= beat) {
      found = slots[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}
