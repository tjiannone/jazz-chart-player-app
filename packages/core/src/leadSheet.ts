import type { Chart } from "./types";

/** A lead sheet as read from a picture of it: the chart, and what to double-check. */
export interface LeadSheetReadResult {
  chart: Chart;
  uncertainties: string[];
  /** Symbols the app's chord parser could not understand. */
  unknownSymbols: string[];
}

/** Chords are written many ways; fold the common variants into what the chord parser reads. */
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
