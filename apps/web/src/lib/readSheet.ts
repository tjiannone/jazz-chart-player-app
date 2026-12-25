import { buildChartFromLines, type LeadSheetReadResult } from "@jcp/core";
import type { PreparedImage } from "./image";

/**
 * From pictures of a lead sheet to a chart. Each page has been read where it was prepared
 * (see lib/image.ts and lib/reader); here the pages are put together as one tune, in the order
 * given, and the music theory is done: pitches from positions, the key, accidentals that last
 * the bar, chords carried over bars that have none written.
 */
export function readPages(pages: PreparedImage[]): (LeadSheetReadResult & { barsWithMelody: number }) | null {
  const read = pages.filter((p) => p.local);
  if (read.length === 0 || read.length < pages.length) return null;
  return buildChartFromLines(
    read.map((p) => p.local!.reply),
    {
      measured: read.flatMap((p) => p.local!.measured),
      linesPerReply: read.map((p) => p.local!.measured.length),
      linesPerPage: read.map((p) => p.local!.measured.length),
      prefixDone: true,
    },
  );
}
