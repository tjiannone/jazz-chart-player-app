import { noteNameToPc } from "./notes";
import type { ChordFamily, ParsedChord } from "./types";

/**
 * Parse a jazz chord symbol into a root, bass, family and interval set.
 *
 * Handles the spellings that show up on real lead sheets and in fake books:
 *   C  Cmaj7  CM7  CΔ  C^7  Cmaj9  C6  C69  C6/9
 *   Cm  Cm7  C-7  Cmin7  Cm6  Cm9  Cm11  CmMaj7  Cm(maj7)  C-Δ
 *   C7  C9  C13  C7b9  C7#9  C7#11  C7b13  C7alt  C7(b9,#11)  C13sus
 *   Cm7b5  Cø  Cø7  Cdim  Cdim7  Co  Co7  C°7
 *   C+  Caug  C7#5  C+7  Csus  Csus4  Csus2  C7sus4  Cadd9  C5
 *   slash chords: C7/E  F/A  Bb/C
 *
 * Returns null when the symbol can't be understood.
 */
export function parseChord(input: string): ParsedChord | null {
  const symbol = input.trim();
  if (!symbol) return null;

  // Split off slash bass, but don't confuse "6/9" with a slash chord.
  let body = symbol;
  let bassName: string | undefined;
  const slash = /^(.*?)\/([A-Ga-g][#b♯♭]?)$/.exec(symbol);
  if (slash) {
    body = slash[1]!;
    bassName = slash[2];
  }

  const rootMatch = /^([A-G])([#b♯♭]?)(.*)$/.exec(body);
  if (!rootMatch) return null;
  const rootName = rootMatch[1]! + (rootMatch[2] ?? "");
  const root = noteNameToPc(rootName);
  if (root === null) return null;
  const bass = bassName ? noteNameToPc(bassName) : root;
  if (bass === null) return null;

  const quality = parseQuality(rootMatch[3] ?? "");
  if (!quality) return null;

  return {
    symbol,
    root,
    rootName,
    bass,
    family: quality.family,
    intervals: quality.intervals,
  };
}

interface Quality {
  family: ChordFamily;
  intervals: number[];
}

/** Normalize unicode and common typographic variants. */
function normalize(q: string): string {
  return q
    .replace(/♭/g, "b")
    .replace(/♯/g, "#")
    .replace(/[–−]/g, "-")
    // The maj7 triangle comes in several look-alike characters; so do the dim and half-dim circles.
    .replace(/[∆△▵▲]/g, "Δ")
    .replace(/[º˚○]/g, "°")
    .replace(/[∅⌀]/g, "ø")
    .replace(/[\s]/g, "")
    .replace(/[\[\]]/g, (c) => (c === "[" ? "(" : ")"));
}

function parseQuality(raw: string): Quality | null {
  let q = normalize(raw);

  let third: number | null = 4; // 4 major, 3 minor, null for sus/power
  let fifth: number | null = 7;
  let seventh: number | null = null; // 10 b7, 11 maj7, 9 dim7 (bb7)
  let sixth = false;
  let family: ChordFamily = "major";
  let susTone: number | null = null;
  const tensions = new Set<number>();
  let highest = 0; // highest natural extension written (7, 9, 11, 13)

  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(q);
    if (m) q = q.slice(m[0].length);
    return m;
  };

  // --- base quality -------------------------------------------------------
  if (take(/^(m|mi|min|-)\(?(maj|Maj|MA|ma|M|Δ|\^)\)?/)) {
    // minor-major 7th (Cm(maj7), CmMaj7, C-Δ)
    family = "minor-major";
    third = 3;
    seventh = 11;
    const n = take(/^(7|9|11|13)\)?/);
    highest = n ? Number(n[1]) : 7;
  } else if (take(/^(ø|Ø|h)/)) {
    family = "half-diminished";
    third = 3;
    fifth = 6;
    seventh = 10;
    const n = take(/^(7|9|11)/);
    highest = n ? Number(n[1]) : 7;
  } else if (take(/^(dim|o|°)/)) {
    family = "diminished";
    third = 3;
    fifth = 6;
    // In jazz charts a bare "dim"/"o" almost always means a diminished 7th.
    seventh = 9;
    take(/^7/);
    highest = 7;
  } else if (take(/^(maj|Maj|MA|ma|M|Δ|\^)/)) {
    family = "major";
    seventh = 11;
    const n = take(/^(7|9|11|13)/);
    highest = n ? Number(n[1]) : 7;
  } else if (take(/^(min|mi|m|-)(?!aj)/)) {
    family = "minor";
    third = 3;
    if (take(/^(6\/9|69)/)) {
      sixth = true;
      tensions.add(14);
    } else if (take(/^6/)) {
      sixth = true;
    } else {
      const n = take(/^(7|9|11|13)/);
      if (n) {
        seventh = 10;
        highest = Number(n[1]);
      }
    }
  } else if (take(/^(aug|\+)/)) {
    family = "augmented";
    fifth = 8;
    const n = take(/^(7|9|13)/);
    if (n) {
      seventh = 10;
      highest = Number(n[1]);
      family = "dominant";
    }
  } else if (take(/^(6\/9|69)/)) {
    sixth = true;
    tensions.add(14);
  } else if (take(/^6/)) {
    sixth = true;
  } else if (take(/^5/)) {
    family = "power";
    third = null;
  } else {
    const n = take(/^(7|9|11|13)/);
    if (n) {
      family = "dominant";
      seventh = 10;
      highest = Number(n[1]);
    }
  }

  // --- sus ------------------------------------------------------------------
  const sus = take(/^\(?sus([24])?\)?/);
  if (sus) {
    susTone = sus[1] === "2" ? 2 : 5;
    third = null;
    if (family === "major" && seventh === null) family = "sus";
    else if (family === "dominant") family = "sus";
  }
  // "7sus4" may also be written with the number after sus: "sus7"
  if (sus && seventh === null) {
    const n = take(/^(7|9|13)/);
    if (n) {
      seventh = 10;
      highest = Number(n[1]);
    }
  }

  // --- alterations, additions --------------------------------------------
  // Remaining text: things like "b9", "#11", "(b9,#11)", "alt", "add9", "b5".
  let guard = 0;
  while (q.length > 0 && guard++ < 20) {
    if (take(/^[(),\/]/)) continue;
    if (take(/^alt/)) {
      if (seventh === null) seventh = 10;
      family = family === "major" ? "dominant" : family;
      fifth = null;
      tensions.add(13).add(15).add(20);
      continue;
    }
    const add = take(/^add(b|#)?(2|4|9|11|13)/);
    if (add) {
      const base = { 2: 14, 4: 17, 9: 14, 11: 17, 13: 21 }[add[2] as "2" | "4" | "9" | "11" | "13"];
      tensions.add(base + (add[1] === "b" ? -1 : add[1] === "#" ? 1 : 0));
      continue;
    }
    const alt = take(/^(b|#|\+|-)(5|9|11|13)/);
    if (alt) {
      const sharp = alt[1] === "#" || alt[1] === "+";
      const deg = alt[2];
      if (deg === "5") fifth = sharp ? 8 : 6;
      else {
        const base = { 9: 14, 11: 17, 13: 21 }[deg as "9" | "11" | "13"];
        tensions.add(base + (sharp ? 1 : -1));
      }
      if (seventh === null && family !== "diminished") {
        // e.g. "C#9" alone implies dominant
        seventh = 10;
        if (family === "major") family = "dominant";
      }
      continue;
    }
    const nat = take(/^(7|9|11|13)/);
    if (nat) {
      if (seventh === null) seventh = 10;
      highest = Math.max(highest, Number(nat[1]));
      continue;
    }
    // Unknown trailing text: give up rather than guess wrong.
    return null;
  }

  // --- natural extensions implied by the highest number -------------------
  if (highest >= 9 && !hasNinth(tensions)) tensions.add(14);
  if (highest >= 11) {
    // On major and dominant chords the natural 11 clashes; only minor-type
    // chords (and sus) get it automatically.
    if (third === 3 || third === null) tensions.add(17);
  }
  if (highest >= 13 && !hasThirteenth(tensions)) tensions.add(21);

  if (family === "minor" && fifth === 6 && seventh === 10) family = "half-diminished";

  const intervals = new Set<number>([0]);
  if (third !== null) intervals.add(third);
  if (susTone !== null) intervals.add(susTone);
  if (fifth !== null) intervals.add(fifth);
  if (seventh !== null) intervals.add(seventh);
  if (sixth) intervals.add(9);
  for (const t of tensions) intervals.add(t);

  return { family, intervals: [...intervals].sort((a, b) => a - b) };
}

function hasNinth(t: Set<number>) {
  return t.has(13) || t.has(14) || t.has(15);
}
function hasThirteenth(t: Set<number>) {
  return t.has(20) || t.has(21);
}

export function isNoChord(symbol: string): boolean {
  return /^(n\.?c\.?|-|x)$/i.test(symbol.trim());
}
