import type { CSSProperties } from "react";
import type { HarmonicFunction } from "@jcp/core";

/**
 * Chord symbols are all one ink. The two functions a tune turns on, tonic and
 * dominant, are set in a typeface of their own; every other chord keeps the plain one.
 *
 * Only typefaces that phones and computers already carry are used (with fall-backs
 * of the same kind), never a downloaded one: the lines of the sheet are copied as
 * pictures for a video, and a picture can only be set in the fonts of the system.
 */
export interface Face {
  /** A CSS font-family list. */
  family: string;
  /** A little heavier than the plain symbols' 700 where the family has such a weight; the same where it has not. */
  weight: number;
  italic: boolean;
  /** Size beside the plain symbols' 1, to look the same height as they do. */
  size: number;
}

export type MarkedFunction = "tonic" | "dominant";
export type FunctionFaces = Record<MarkedFunction, Face>;

const CHARTER = 'Charter, "Bitstream Charter", Cambria, "Times New Roman", "Liberation Serif", serif';
const TIMES = '"Times New Roman", "Liberation Serif", Times, serif';
const SLAB = 'Rockwell, "Rockwell Nova", "Roboto Slab", Charter, "Bitstream Charter", serif';
const TYPEWRITER = '"American Typewriter", "Courier New", "Courier 10 Pitch", monospace';

export type FaceSetId = "charter" | "slab" | "typewriter";

/** The pairs on offer: the tonic upright and solid, the dominant leaning forward. */
export const FACE_SETS: { id: FaceSetId; label: string; faces: FunctionFaces }[] = [
  {
    id: "charter",
    label: "Serif and its italic",
    faces: { tonic: { family: CHARTER, weight: 800, italic: false, size: 1.04 }, dominant: { family: CHARTER, weight: 700, italic: true, size: 1.06 } },
  },
  {
    id: "slab",
    label: "Slab and italic",
    faces: { tonic: { family: SLAB, weight: 700, italic: false, size: 1 }, dominant: { family: TIMES, weight: 700, italic: true, size: 1.12 } },
  },
  {
    id: "typewriter",
    label: "Typewriter and italic",
    faces: { tonic: { family: TYPEWRITER, weight: 700, italic: false, size: 1 }, dominant: { family: TIMES, weight: 700, italic: true, size: 1.12 } },
  },
];

export const DEFAULT_FACE_SET: FaceSetId = "charter";

export function facesOf(id: string | null | undefined): FunctionFaces {
  return (FACE_SETS.find((s) => s.id === id) ?? FACE_SETS[0]!).faces;
}

/** The functions that are marked, as such; anything else is null. */
export function marked(fn: HarmonicFunction | null | undefined): MarkedFunction | null {
  return fn === "tonic" || fn === "dominant" ? fn : null;
}

/** The face a chord with this function is set in, or null for the plain one. */
export function faceFor(faces: FunctionFaces | null | undefined, fn: HarmonicFunction | null | undefined): Face | null {
  const m = marked(fn);
  return faces && m ? faces[m] : null;
}

/** As inline style, on top of whatever size and weight the element already has. */
export function faceStyle(face: Face | null | undefined): CSSProperties | undefined {
  return face ? { fontFamily: face.family, fontWeight: face.weight, fontStyle: face.italic ? "italic" : "normal", fontSize: `${face.size}em` } : undefined;
}
