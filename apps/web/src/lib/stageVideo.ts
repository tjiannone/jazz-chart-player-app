import { pcToName, type GuideNote, type NoteGuide, type NoteRole } from "@jcp/core";
import { prettySymbol } from "../components/ChartView";
import { SHEET_ROW } from "../components/Sheet";
import { SAFE } from "./shortsLayout";

/**
 * Drawing the Shorts stage on a canvas, so it can be recorded straight to a
 * video file. The picture is laid out like the on-screen stage: title, sheet,
 * chord line and keyboard, clear of YouTube's own overlays.
 */

/** The shape YouTube Shorts is built around. On taller phones it is enlarged a little and its sides are cut. */
export const VIDEO = { width: 1080, height: 1920, fps: 30 };

/** The frame in the same units the app lays out in ("CSS pixels" of a 440-wide phone). */
const UNIT = VIDEO.width / 440;
const FRAME = { width: 440, height: VIDEO.height / UNIT };
/** Kept clear at both edges: on phones taller than 9:16, YouTube cuts the sides. */
const SIDE = Math.round(SAFE.side * FRAME.width);
const TITLE_HEIGHT = 26;
const PAPER = "#fbfaf6";
const INK = "#1b1b1b";
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Where the hidden sheet that feeds the video has to be drawn, in app units. */
export const SHEET_BOX = {
  width: FRAME.width - 2 * SIDE,
  height: Math.round(SAFE.buttonsFrom * FRAME.height) - (Math.round(SAFE.top * FRAME.height) + TITLE_HEIGHT),
};

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One line of the sheet as a picture, with where its bars and notes are (in the picture's pixels). */
export interface RowAsset {
  bitmap: HTMLCanvasElement;
  bars: Map<number, Box>;
  /** Note id ("bar-note") to the boxes of its heads and stems. */
  notes: Map<string, Box[]>;
  /** Note id to the box of its degree, written under the staff. */
  labels: Map<string, Box>;
  /** Left edge of the first note, where the "already played" wash starts. */
  firstNoteX: number;
  /** Top of the staff-and-notes band: the chord symbols above it are never washed out. */
  bandTop: number;
}

export interface SheetAssets {
  rows: RowAsset[];
  /** Height of one line in video pixels. */
  rowHeight: number;
  /** Which line each bar is on. */
  rowOfBar: Map<number, number>;
  /** How many whole lines the sheet area shows. */
  lines: number;
}

/** Kept below each line, in the sheet's own units: degree labels under low notes hang into the next line's margin. */
const OVERHANG = 28;
const ROW_CSS = `.sheet-chord{font:700 15px/1 ${FONT};fill:${INK};stroke:none}.sheet-section{font:800 11px/1 system-ui,sans-serif;fill:#a87700;stroke:none}.sheet-barnum{font:600 11px/1 ${FONT};fill:#7b818d;stroke:none}.sheet-bar{fill:none;stroke:none}`;

/**
 * Turn the lines of a drawn sheet (the hidden one, in "stage" layout) into
 * pictures. Each line's SVG is rasterised once; the highlights are painted over
 * it while recording.
 */
export async function captureSheet(host: HTMLElement): Promise<SheetAssets> {
  const rowEls = [...host.querySelectorAll<HTMLElement>(".sheet-row")];
  const first = rowEls[0]?.querySelector("svg");
  if (!first) throw new Error("The sheet has nothing to draw.");
  // The sheet draws itself at a width of its own and is scaled to the box: find that scale.
  const drawnWidth = Number(first.getAttribute("width")) || first.getBoundingClientRect().width;
  const scale = ((SHEET_BOX.width - 8) / drawnWidth) * UNIT; // sheet units -> video pixels
  const rows: RowAsset[] = [];
  const rowOfBar = new Map<number, number>();
  let rowHeight = 0;

  for (const [index, rowEl] of rowEls.entries()) {
    const svg = rowEl.querySelector("svg")!;
    const w = Number(svg.getAttribute("width"));
    const h = Number(svg.getAttribute("height"));
    const pxW = Math.round(w * scale);
    const pxH = Math.round((h + OVERHANG) * scale);
    rowHeight = Math.round(h * scale);

    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("viewBox", `0 0 ${w} ${h + OVERHANG}`);
    clone.setAttribute("width", String(pxW));
    clone.setAttribute("height", String(pxH));
    clone.removeAttribute("style");
    clone.querySelectorAll(".now, .past, .selected, .playing").forEach((e) => e.classList.remove("now", "past", "selected", "playing"));
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = ROW_CSS;
    clone.insertBefore(style, clone.firstChild);

    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
    await img.decode();
    const bitmap = document.createElement("canvas");
    bitmap.width = pxW;
    bitmap.height = pxH;
    // No paper behind it: the lines are laid over one sheet of paper, each free to hang into the next.
    bitmap.getContext("2d")!.drawImage(img, 0, 0, pxW, pxH);

    const bars = new Map<number, Box>();
    for (const r of svg.querySelectorAll<SVGRectElement>("rect.sheet-bar")) {
      const bar = Number(r.id.replace("sheet-bar-", ""));
      bars.set(bar, { x: Number(r.getAttribute("x")) * scale, y: Number(r.getAttribute("y")) * scale, w: Number(r.getAttribute("width")) * scale, h: Number(r.getAttribute("height")) * scale });
      rowOfBar.set(bar, index);
    }
    const notes = new Map<string, Box[]>();
    const labels = new Map<string, Box>();
    let firstNoteX = Infinity;
    let bandTop = Infinity;
    for (const g of svg.querySelectorAll<SVGGElement>('g.vf-stavenote[id^="vf-n"]')) {
      const m = /^vf-n(b?\d+-\d+)-/.exec(g.id);
      if (!m) continue;
      // Heads, stems, flags and accidentals; not the degree written underneath.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const part of g.querySelectorAll<SVGGraphicsElement>("path, rect")) {
        const b = part.getBBox();
        if (!b.width && !b.height) continue;
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
      }
      if (x0 === Infinity) continue;
      const box = { x: x0 * scale, y: y0 * scale, w: (x1 - x0) * scale, h: (y1 - y0) * scale };
      notes.set(m[1]!, [...(notes.get(m[1]!) ?? []), box]);
      const degree = g.querySelector<SVGTextElement>("text.sheet-degree")?.getBBox();
      if (degree?.width) labels.set(m[1]!, { x: degree.x * scale, y: degree.y * scale, w: degree.width * scale, h: degree.height * scale });
      firstNoteX = Math.min(firstNoteX, box.x);
      bandTop = Math.min(bandTop, box.y);
    }
    // The band of notes starts just under the chord symbols.
    const under = (SHEET_ROW.chordBaseline + 6) * scale;
    rows.push({ bitmap, bars, notes, labels, firstNoteX: firstNoteX === Infinity ? 0 : firstNoteX, bandTop: Math.max(under, Math.min(bandTop, (SHEET_ROW.staffTop - 4) * scale) - 4) });
  }
  const lines = Math.max(1, Math.round((SHEET_BOX.height * UNIT) / rowHeight));
  return { rows, rowHeight, rowOfBar, lines };
}

/** Everything that changes from frame to frame. */
export interface StageState {
  title: string;
  subtitle: string;
  guide: NoteGuide | null;
  melody: { name: string; midi: number; degree: string; role: NoteRole; roleWord: string } | null;
  /** Bar being played (-1 before the start), and the ids of the melody note sounding. */
  bar: number;
  nowIds: string[];
  /** The keyboards, top to bottom: each a part of the band's notes as they sound, in its own register. */
  rows: { guide: NoteGuide | null; low: number; octaves: number; now: number[]; labelNow: boolean }[];
  lock: boolean;
}

const ROLE = { root: "#f2c14e", chord: "#6fd3c7", tension: "#b48cff", scale: "#7f93ad", avoid: "#d97a7a", outside: "#8d93a3" } as const;
const WHITE_LIT = { root: "#f2c14e", chord: "#6fd3c7", tension: "#b48cff", scale: "#c9d6e8", avoid: "#ecc4c4", outside: "#f4f5f8" } as const;
const BLACK_LIT = { root: "#a87a0c", chord: "#14786e", tension: "#6238c9", scale: "#4a5f7c", avoid: "#7a3434", outside: "#3a3f4c" } as const;
const WHITE_TEXT = { root: "#1b1b1b", chord: "#10302c", tension: "#1f1236", scale: "#333", avoid: "#5a1d1d", outside: "#333" } as const;
const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);
/**
 * A sounding key is filled with the colour of the sounding note. After the note the colour fades
 * away as a struck note rings on (see .key::after, which this matches): gone after KEY_FADE_MS,
 * falling by e for every KEY_FADE_RATE of them.
 */
const KEY_FADE_MS = 1500;
const KEY_FADE_RATE = 420;
const KEY_FADE_FLOOR = Math.exp(-KEY_FADE_MS / KEY_FADE_RATE);
/**
 * A key that is played goes down, as on the keyboards of the page (see .key.melody-now there):
 * this far, in this long, and back up in that long when its note ends; and as it goes down a
 * ring spreads from it for a moment.
 */
const KEY_DROP = 2;
const KEY_DOWN_MS = 50;
const KEY_UP_MS = 180;
const KEY_RING_MS = 500;

/** Paints the stage. Keeps the line that scrolls in step with the music. */
export class StageRenderer {
  private ctx: CanvasRenderingContext2D;
  private scroll = 0; // in lines
  private scrollFrom = 0;
  private scrollTo = 0;
  private scrollStart = 0;
  /** How far along which line the tune has got: the "already played" wash only ever moves forward. */
  private played = { row: -1, bar: -1, until: -Infinity, lastEnd: -Infinity };
  /** When each key last sounded (by keyboard and note), for the colour that fades from it afterwards. */
  private lastLit = new Map<string, number>();
  /** When the note a key is sounding (or last sounded) began: when the key went down. */
  private wentDown = new Map<string, number>();

  constructor(
    private canvas: HTMLCanvasElement,
    private sheet: SheetAssets,
  ) {
    canvas.width = VIDEO.width;
    canvas.height = VIDEO.height;
    this.ctx = canvas.getContext("2d")!;
  }

  draw(s: StageState, now: number): void {
    const { ctx } = this;
    const u = UNIT;
    const top = Math.round(SAFE.top * FRAME.height);
    const split = Math.round(SAFE.buttonsFrom * FRAME.height);
    const bottom = Math.round(SAFE.bottom * FRAME.height);
    const right = Math.round((1 - SAFE.buttonsLeft) * FRAME.width);

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#0d0f14";
    ctx.fillRect(0, 0, VIDEO.width, VIDEO.height);

    // --- title
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = "#e9ecf2";
    ctx.font = `700 ${16.5 * u}px ${FONT}`;
    const titleY = (top + 19) * u;
    const title = fitText(ctx, s.title, (FRAME.width - 2 * SIDE) * u * 0.62);
    ctx.fillText(title, SIDE * u, titleY);
    const titleWidth = ctx.measureText(title).width;
    ctx.fillStyle = "#8d93a3";
    ctx.font = `400 ${12.8 * u}px ${FONT}`;
    ctx.fillText(s.subtitle, SIDE * u + titleWidth + 10 * u, titleY);

    // --- sheet
    const sx = SIDE * u;
    const sy = (top + TITLE_HEIGHT) * u;
    const sw = SHEET_BOX.width * u;
    const sh = (split - top - TITLE_HEIGHT) * u;
    this.drawSheet(s, now, sx, sy, sw, sh);

    // --- chord line
    const lx = SIDE * u;
    const lw = (FRAME.width - right - SIDE) * u;
    const lineY = (split + 8 + 26) * u;
    const g = s.guide;
    ctx.textAlign = "left";
    ctx.fillStyle = ROLE.chord;
    ctx.font = `700 ${24.8 * u}px ${FONT}`;
    const symbol = g ? prettySymbol(g.chordSymbol) : "–";
    ctx.fillText(symbol, lx, lineY);
    let used = ctx.measureText(symbol).width + 10 * u;
    const chip = s.melody ? `♪ ${s.melody.name.replace(/b(?=\d)/, "♭").replace(/#/, "♯")} · ` : "";
    ctx.font = `600 ${14.4 * u}px ${FONT}`;
    const chipWidth = s.melody ? ctx.measureText(chip).width + ctx.measureText(`${s.melody.degree} ${s.melody.roleWord}`).width + 22 * u : 0;
    if (g) {
      ctx.fillStyle = "#e9ecf2";
      ctx.font = `600 ${14.7 * u}px ${FONT}`;
      ctx.fillText(fitText(ctx, `${pcToName(g.scaleRoot)} ${g.scale.name}`, lw - used - chipWidth - 8 * u), lx + used, lineY);
    }
    if (s.melody) {
      const cx = lx + lw - chipWidth;
      roundRect(ctx, cx, lineY - 19 * u, chipWidth, 26 * u, 13 * u);
      ctx.fillStyle = "#262a35";
      ctx.fill();
      ctx.font = `600 ${14.4 * u}px ${FONT}`;
      ctx.fillStyle = "#e9ecf2";
      ctx.fillText(chip, cx + 9 * u, lineY - 1 * u);
      used = ctx.measureText(chip).width;
      ctx.fillStyle = s.melody.role === "outside" || s.melody.role === "avoid" ? ROLE.avoid : ROLE[s.melody.role];
      ctx.font = `700 ${15.5 * u}px ${FONT}`;
      ctx.fillText(s.melody.degree, cx + 9 * u + used, lineY - 1 * u);
      used += ctx.measureText(s.melody.degree).width;
      ctx.fillStyle = "#8d93a3";
      ctx.font = `400 ${12 * u}px ${FONT}`;
      ctx.fillText(` ${s.melody.roleWord}`, cx + 9 * u + used, lineY - 1 * u);
    }

    // --- keyboard
    const ky = (split + 8 + 34 + 6) * u;
    // The keyboards, one under another: a part of the band to each. (Two share the height a little in the upper one's favour.)
    const kh = bottom * u - ky;
    const gap = 5 * u;
    const rows = s.rows;
    const shares = rows.length === 2 ? [0.55, 0.45] : rows.map(() => 1 / rows.length);
    const usable = kh - gap * (rows.length - 1);
    let y = ky;
    rows.forEach((row, n) => {
      const h = n === rows.length - 1 ? ky + kh - y : Math.round(usable * shares[n]!);
      // The note sign goes on a sounding key only where the key has room for it and says nothing else.
      this.drawKeys(s, lx, y, lw, h, { guide: row.guide, low: row.low, octaves: row.octaves, now: row.now, labelNow: row.labelNow, sign: rows.length === 1 && !row.labelNow }, n, now);
      y += h + gap;
    });
  }

  private drawSheet(s: StageState, now: number, x: number, y: number, w: number, h: number): void {
    const { ctx, sheet } = this;
    const row = s.bar >= 0 ? (sheet.rowOfBar.get(s.bar) ?? 0) : 0;
    const last = Math.max(0, sheet.rows.length - sheet.lines);
    // A page of several lines keeps the line before the playing one in view; two big lines don't.
    const above = sheet.lines >= 3 ? 1 : 0;
    // Between bars (before the start, after the end) the sheet stays where it is.
    const target = s.bar >= 0 ? Math.min(Math.max(0, row - above), last) : this.scrollTo;
    if (target !== this.scrollTo) {
      this.scrollFrom = this.scroll;
      this.scrollTo = target;
      this.scrollStart = now;
    }
    const t = Math.min(1, (now - this.scrollStart) / 380);
    this.scroll = this.scrollFrom + (this.scrollTo - this.scrollFrom) * (1 - Math.pow(1 - t, 3));

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = PAPER;
    ctx.fillRect(x, y, w, h);
    const left = x + 4 * UNIT;
    for (let i = Math.max(0, Math.floor(this.scroll)); i < sheet.rows.length; i++) {
      const top = y + (i - this.scroll) * sheet.rowHeight;
      if (top >= y + h) break;
      const r = sheet.rows[i]!;
      ctx.drawImage(r.bitmap, left, top);
      if (s.bar < 0) this.played = { row: -1, bar: -1, until: -Infinity, lastEnd: -Infinity };
      if (i !== row || s.bar < 0) continue;

      const boxes = s.nowIds.flatMap((id) => r.notes.get(id) ?? []);
      const playing = r.bars.get(s.bar);
      // Karaoke: wash out what has been played on this line. The wash is kept from frame to
      // frame and only moves forward, so it holds through rests and the gaps between notes
      // (when no note is sounding) instead of blinking off: every bar before the one being
      // played, then up to the note sounding now, or just past the one that has ended.
      if (this.played.row !== row || s.bar < this.played.bar) this.played = { row, bar: s.bar, until: -Infinity, lastEnd: -Infinity };
      this.played.bar = s.bar;
      let until = this.played.until;
      if (playing) until = Math.max(until, playing.x - 1 * UNIT);
      if (boxes.length) {
        until = Math.min(...boxes.map((b) => b.x)) - 3 * UNIT; // up to the note that is sounding, never over it
        this.played.lastEnd = Math.max(...boxes.map((b) => b.x + b.w));
      } else if (this.played.lastEnd > -Infinity) until = Math.max(until, this.played.lastEnd + 2 * UNIT);
      this.played.until = until;
      if (until > r.firstNoteX) {
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = PAPER;
        ctx.fillRect(left + r.firstNoteX - 2 * UNIT, top + r.bandTop, until - r.firstNoteX + 2 * UNIT, r.bitmap.height - r.bandTop);
        ctx.globalAlpha = 1;
      }
      // The note sounding now, in orange: "screen" turns the black ink orange and leaves the paper alone.
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = "#e8590c";
      for (const b of boxes) ctx.fillRect(left + b.x - 1.5 * UNIT, top + b.y - 1.5 * UNIT, b.w + 3 * UNIT, b.h + 3 * UNIT);
      // Its degree, written under the staff, gets a marker-pen stripe behind it.
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = "#ffcf70";
      for (const id of s.nowIds) {
        const b = r.labels.get(id);
        if (!b) continue;
        roundRect(ctx, left + b.x - 2.5 * UNIT, top + b.y - 0.5 * UNIT, b.w + 5 * UNIT, b.h + 1 * UNIT, 3 * UNIT);
        ctx.fill();
      }
      // The bar being played: a warm tint over everything, which leaves the ink as it is.
      const bar = r.bars.get(s.bar);
      if (bar) {
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = "#fbeecb";
        roundRect(ctx, left + bar.x, top + bar.y, bar.w, bar.h, 6 * UNIT);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
  }

  private drawKeys(
    s: StageState, x: number, y: number, w: number, h: number,
    keys: { guide: NoteGuide | null; low: number; octaves: number; now: number[]; labelNow: boolean; sign: boolean },
    /** Which keyboard this is, top to bottom, and the time of the frame. */
    row: number,
    now: number,
  ): void {
    const { ctx } = this;
    const u = UNIT;
    const { guide, low } = keys;
    const sounding = (m: number) => keys.now.includes(m);
    /**
     * How a key stands in this frame: how much of the sounding colour it has (all of it while its
     * note sounds, then fading, fastest at first); how far down it is (0 up, 1 down); and how far
     * the ring that spread from it as it went down has got (0 to 1; null when it is gone).
     */
    const stand = (m: number): { glow: number; down: number; ring: number | null } => {
      const id = `${row}:${m}`;
      const last = this.lastLit.get(id);
      if (sounding(m)) {
        // (A note that follows the last of its pitch with no gap between them is the key struck again.)
        if (last === undefined || now - last > 60 || !this.wentDown.has(id)) this.wentDown.set(id, now);
        this.lastLit.set(id, now);
      }
      const began = this.wentDown.get(id);
      const age = began === undefined ? Infinity : now - began;
      const ring = age >= 0 && age < KEY_RING_MS ? age / KEY_RING_MS : null;
      if (sounding(m)) return { glow: 1, down: Math.min(1, Math.max(0, age) / KEY_DOWN_MS), ring };
      if (last === undefined) return { glow: 0, down: 0, ring: null };
      const since = now - last;
      if (since >= KEY_FADE_MS || since < 0) {
        this.lastLit.delete(id);
        this.wentDown.delete(id);
        return { glow: 0, down: 0, ring: null };
      }
      const up = Math.max(0, 1 - since / KEY_UP_MS);
      return { glow: (Math.exp(-since / KEY_FADE_RATE) - KEY_FADE_FLOOR) / (1 - KEY_FADE_FLOOR), down: up * up, ring };
    };
    /** The colour over a key: let through a little, and deeper toward the key's end. */
    const colour = (x0: number, y0: number, wide: number, tall: number, bottom: number, from: number, to: number, strength: number) => {
      const fill = ctx.createLinearGradient(0, y0, 0, y0 + tall);
      fill.addColorStop(0, `rgba(232,89,12,${from})`);
      fill.addColorStop(1, `rgba(232,89,12,${to})`);
      roundRect(ctx, x0, y0, wide, tall, 0, bottom);
      ctx.globalAlpha = strength;
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    /** A key's front edge: a band along its near end (dark on a white key, catching the light on a black one), which all but goes under as the key goes down. */
    const edge = (x0: number, y0: number, wide: number, tall: number, bottom: number, ink: string, deep: number, down: number) => {
      ctx.save();
      roundRect(ctx, x0, y0, wide, tall, 0, bottom);
      ctx.clip();
      ctx.fillStyle = ink;
      const band = (deep - (deep - 1.5) * down) * u;
      ctx.fillRect(x0, y0 + tall - band, wide, band);
      ctx.restore();
    };
    /** The shadow on a key that is down: from above, and from the keys either side of it, which stand higher now. */
    const shade = (x0: number, y0: number, wide: number, tall: number, bottom: number, down: number, dark: number) => {
      if (down <= 0) return;
      ctx.save();
      roundRect(ctx, x0, y0, wide, tall, 0, bottom);
      ctx.clip();
      const top = ctx.createLinearGradient(0, y0, 0, y0 + 9 * u);
      top.addColorStop(0, `rgba(0,0,0,${dark * down})`);
      top.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = top;
      ctx.fillRect(x0, y0, wide, 9 * u);
      for (const side of [0, 1]) {
        const from = side ? x0 + wide : x0;
        const to = side ? x0 + wide - 4 * u : x0 + 4 * u;
        const across = ctx.createLinearGradient(from, 0, to, 0);
        across.addColorStop(0, `rgba(0,0,0,${0.4 * down})`);
        across.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = across;
        ctx.fillRect(Math.min(from, to), y0, 4 * u, tall);
      }
      ctx.restore();
    };
    /** The ring that spreads from a key as it goes down. */
    const ring = (x0: number, y0: number, wide: number, tall: number, bottom: number, at: number | null) => {
      if (at === null) return;
      const out = (-1 + 7 * at) * u;
      roundRect(ctx, x0 - out, y0 - out, wide + 2 * out, tall + 2 * out, Math.max(0, out), bottom + Math.max(0, out));
      ctx.globalAlpha = 1 - at;
      ctx.lineWidth = 2 * u;
      ctx.strokeStyle = "#e8590c";
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    const high = low + keys.octaves * 12;
    const whites: number[] = [];
    for (let m = low; m <= high; m++) if (!BLACK_KEYS.has(m % 12)) whites.push(m);
    const ww = w / whites.length;
    const info = (m: number): GuideNote | undefined => guide?.notes[m % 12];
    const playable = (m: number) => !s.lock || !guide || info(m)?.enabled === true;
    const lit = (m: number) => !!guide && info(m)?.enabled === true;
    /** A key that carries its degree: a lit one, and (on the bass's keyboard) the one sounding. */
    const named = (m: number) => lit(m) || (keys.labelNow && sounding(m) && !!info(m));

    ctx.textAlign = "center";
    const rings: (() => void)[] = [];
    whites.forEach((m, i) => {
      const kx = x + i * ww;
      const role = info(m)?.role ?? "outside";
      const key = stand(m);
      // (A key that is played is drawn where it has gone down to.)
      const ky = y + KEY_DROP * u * key.down;
      roundRect(ctx, kx, ky, ww, h, 0, 6 * u);
      ctx.fillStyle = lit(m) ? WHITE_LIT[role] : playable(m) ? "#f4f5f8" : "#a4a9b4";
      ctx.fill();
      if (key.glow > 0) colour(kx, ky, ww, h, 6 * u, 0.6, 0.77, key.glow);
      edge(kx, ky, ww, h, 6 * u, "rgba(60,66,80,0.2)", 5, key.down);
      shade(kx, ky, ww, h, 6 * u, key.down, 0.5);
      roundRect(ctx, kx, ky, ww, h, 0, 6 * u);
      ctx.lineWidth = 1 * u;
      ctx.strokeStyle = "#4a505c";
      ctx.stroke();
      if (named(m)) {
        ctx.fillStyle = lit(m) ? WHITE_TEXT[role] : "#333";
        ctx.font = `700 ${13 * u}px ${FONT}`;
        ctx.fillText(info(m)!.degree, kx + ww / 2, ky + h - 8 * u);
      }
      if (m % 12 === 0 && !sounding(m)) {
        ctx.fillStyle = "#4a505c";
        ctx.font = `400 ${8.8 * u}px ${FONT}`;
        ctx.fillText(`C${Math.floor(m / 12) - 1}`, kx + ww / 2, ky + h - 24 * u);
      }
      if (sounding(m) && keys.sign) this.markMelody(kx, ky, ww, h, 0.66);
      if (key.ring !== null) rings.push(() => ring(kx, ky, ww, h, 6 * u, key.ring));
    });
    // (The rings of the white keys go under the black keys, as the keys themselves do.)
    for (const draw of rings) draw();
    rings.length = 0;
    for (let m = low; m <= high; m++) {
      if (!BLACK_KEYS.has(m % 12)) continue;
      const index = whites.findIndex((wm) => wm > m);
      const bw = ww * 0.64;
      const kx = x + index * ww - bw / 2;
      const bh = h * 0.6;
      const role = info(m)?.role ?? "outside";
      const key = stand(m);
      const ky = y + (KEY_DROP + 0.5) * u * key.down;
      roundRect(ctx, kx, ky, bw, bh, 0, 5 * u);
      ctx.fillStyle = lit(m) ? BLACK_LIT[role] : playable(m) ? "#2b2f3a" : "#0c0d11";
      ctx.fill();
      if (key.glow > 0) colour(kx, ky, bw, bh, 5 * u, 0.7, 0.85, key.glow);
      edge(kx, ky, bw, bh, 5 * u, "rgba(255,255,255,0.14)", 6, key.down);
      shade(kx, ky, bw, bh, 5 * u, key.down, 0.7);
      roundRect(ctx, kx, ky, bw, bh, 0, 5 * u);
      ctx.lineWidth = 2 * u;
      ctx.strokeStyle = "#05060a";
      ctx.stroke();
      if (named(m)) {
        ctx.fillStyle = "#fff";
        ctx.font = `700 ${11.2 * u}px ${FONT}`;
        ctx.fillText(info(m)!.degree, kx + bw / 2, ky + bh - 8 * u);
      }
      if (sounding(m) && keys.sign) this.markMelody(kx, ky, bw, bh, 0.5);
      if (key.ring !== null) rings.push(() => ring(kx, ky, bw, bh, 5 * u, key.ring));
    }
    for (const draw of rings) draw();
  }

  /**
   * The note sign on the key sounding now, over its colour. (Not on the short keys of a pair of
   * keyboards, where it would sit on the key's own label: there the colour says it alone.)
   */
  private markMelody(x: number, y: number, w: number, h: number, at: number): void {
    const { ctx } = this;
    const u = UNIT;
    ctx.fillStyle = "#fff";
    ctx.font = `400 ${15 * u}px ${FONT}`;
    ctx.fillText("♪", x + w / 2, y + h * at + 5 * u);
  }
}

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (max <= 0) return "";
  if (ctx.measureText(text).width <= max) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** A rectangle path with rounded corners (top radius, bottom radius). */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, top: number, bottom = top): void {
  ctx.beginPath();
  ctx.moveTo(x + top, y);
  ctx.lineTo(x + w - top, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + top);
  ctx.lineTo(x + w, y + h - bottom);
  ctx.quadraticCurveTo(x + w, y + h, x + w - bottom, y + h);
  ctx.lineTo(x + bottom, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bottom);
  ctx.lineTo(x, y + top);
  ctx.quadraticCurveTo(x, y, x + top, y);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// Recording and saving
// ---------------------------------------------------------------------------

export interface VideoFormat {
  mime: string;
  extension: "mp4" | "webm";
}

/**
 * The best format this browser can record. An MP4 with H.264 and AAC plays
 * everywhere (and is what an iPhone's Photos accepts), so that comes first;
 * then WebM. A browser without an H.264 encoder may still offer "MP4" and fill
 * it with VP9, which few things play, so a bare MP4 is only taken where it
 * cannot mean that.
 */
export function videoFormat(): VideoFormat | null {
  if (typeof MediaRecorder === "undefined" || !("captureStream" in HTMLCanvasElement.prototype)) return null;
  const can = (mime: string) => MediaRecorder.isTypeSupported(mime);
  for (const mime of ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=h264,aac"]) {
    if (can(mime)) return { mime, extension: "mp4" };
  }
  const mp4CouldBeVp9 = can("video/mp4;codecs=vp9,opus") || can("video/mp4;codecs=vp09.00.10.08,opus");
  if (can("video/mp4") && !mp4CouldBeVp9) return { mime: "video/mp4", extension: "mp4" };
  for (const mime of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
    if (can(mime)) return { mime, extension: "webm" };
  }
  return can("video/mp4") ? { mime: "video/mp4", extension: "mp4" } : null;
}

interface DownloadsCapability {
  save(request: { filename: string; data: Blob }): Promise<{ status: string }>;
}
type Runtime = { use(name: "downloads"): Promise<DownloadsCapability | null> };

/** Hand a finished file to the person: the host app's save sheet in an artifact, a plain download elsewhere. */
export async function saveFile(blob: Blob, filename: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const runtime = (window as unknown as { claude?: Runtime }).claude;
  if (runtime?.use) {
    const downloads = await runtime.use("downloads");
    if (!downloads) return { ok: false, message: "Saving files isn't available in this view. Open the app in claude.ai and try again." };
    try {
      await downloads.save({ filename, data: blob });
      return { ok: true };
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      if (code === "declined") return { ok: false, message: "Not saved. Tap Save again when you're ready." };
      if (code === "rate_limited") return { ok: false, message: "A save is already waiting for you to confirm it. Try again in a moment." };
      if (code === "too_large") return { ok: false, message: "The video is too large to save from here." };
      if (code === "host_unavailable") return { ok: false, message: "This app can't save files. Open the page in a browser or on a computer to save the video." };
      return { ok: false, message: "The video couldn't be saved from this view." };
    }
  }
  // On a phone the share sheet is the way into the photo library ("Save Video"); a download link is not.
  const file = new File([blob], filename, { type: blob.type || "video/mp4" });
  if (window.matchMedia?.("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return { ok: true };
    } catch (e) {
      if ((e as { name?: string } | null)?.name === "AbortError") return { ok: false, message: "Not saved. Tap Save again when you're ready." };
      // (Anything else: fall back to an ordinary download.)
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return { ok: true };
}
