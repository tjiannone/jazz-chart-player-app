// Teaches the on-device reader its letters: draws every character a chord symbol is written with,
// in a range of typefaces and jazz hands, and writes each one's shape (as the reader sees a glyph)
// to apps/web/src/lib/reader/glyphData.ts.
//
// Usage: build the app, serve it (npm run preview -w @jcp/web -- --port 4181), then
//   node tools/reader/glyphs.cjs <folder of font files> [--url http://localhost:4181/?bench] [--skip name,name]
// The typefaces: whatever is listed in SYSTEM below and is installed, plus every .otf/.ttf/.woff2
// file in the folder (open-licensed ones: Petaluma Script, MuseJazz Text, Edwin, and handwriting
// faces such as Patrick Hand, Kalam, Comic Neue). Only the shapes go into the app, as small
// grids; no font is shipped.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const args = process.argv.slice(2);
const dir = args[0];
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const url = opt('--url', 'http://localhost:4181/?bench');
const skip = opt('--skip', '').split(',').filter(Boolean);
const out = opt('--out', path.join(__dirname, '../../apps/web/src/lib/reader/glyphData.ts'));
const SYSTEM = [
  ['Liberation Sans', 400], ['Liberation Sans', 700], ['Liberation Serif', 400], ['Liberation Serif', 700],
  ['DejaVu Sans', 400], ['DejaVu Sans', 700], ['DejaVu Serif', 400], ['DejaVu Serif', 700],
  ['Inter', 400], ['Inter', 600], ['Carlito', 400], ['Carlito', 700], ['FreeSans', 400], ['FreeSerif', 400], ['FreeSerif', 700], ['Bitstream Charter', 400], ['Caladea', 400], ['Caladea', 700],
];
const CHARS = [...'ABCDEFGMINSUJLTO', ...'abdgijlmnostu', ...'0123456789', '#', '\u266f', '\u266d', '\u0394', '\u25b3', '\u00b0', '\u00f8', '+', '-', '\u2013', '/', '(', ')'];
const MIME = { '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
(async () => {
  const files = dir ? fs.readdirSync(dir).filter((f) => MIME[path.extname(f)]).filter((f) => !skip.some((s) => f.startsWith(s))) : [];
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto(url);
  await p.waitForFunction(() => window.jcpDebug);
  const faces = SYSTEM.filter(([family]) => !skip.includes(family)).map(([family, weight]) => ({ family, weight }));
  for (const f of files) {
    const family = 'file-' + path.basename(f, path.extname(f));
    const data = fs.readFileSync(path.join(dir, f)).toString('base64');
    await p.evaluate(async ([family, src]) => { const face = new FontFace(family, `url(${src})`); await face.load(); document.fonts.add(face); }, [family, `data:${MIME[path.extname(f)]};base64,${data}`]);
    faces.push({ family, weight: 400 });
  }
  const shapes = await p.evaluate(async ([faces, chars]) => {
    const out = [];
    for (const { family, weight } of faces) {
      await document.fonts.load(`${weight} 72px "${family}"`);
      // A face that is not there falls back to another: its letters would be that one's over again.
      if (!document.fonts.check(`${weight} 72px "${family}"`)) { out.push({ family, missing: true }); continue; }
      // Each character's height against a capital's of the same face.
      const cap = window.jcpDebug.glyphOf(`${weight} 72px "${family}"`, 'E');
      for (const ch of chars) {
        const g = window.jcpDebug.glyphOf(`${weight} 72px "${family}"`, ch);
        if (g && cap) out.push({ family, ch, aspect: g.aspect, tall: g.h / cap.h, grid: g.grid });
      }
    }
    return out;
  }, [faces, CHARS]);
  await b.close();
  for (const s of shapes.filter((s) => s.missing)) console.log('not installed, left out:', s.family);
  // Leave out a shape that an earlier drawing of the same character already covers.
  const kept = [];
  const unlike = (a, b) => a.grid.reduce((sum, v, i) => sum + (v - b.grid[i]) ** 2, 0) / a.grid.length + 0.12 * Math.min(1.5, Math.log(a.aspect / b.aspect) ** 2);
  for (const s of shapes.filter((s) => !s.missing)) {
    if (kept.some((k) => k.ch === s.ch && unlike(k, s) < 0.004)) continue;
    kept.push(s);
  }
  const hex = (grid) => grid.map((v) => Math.max(0, Math.min(15, Math.round(v * 15))).toString(16)).join('');
  const lines = kept.map((s) => `  [${JSON.stringify(s.ch)}, ${Math.round(s.aspect * 1000) / 1000}, ${Math.round(s.tall * 100) / 100}, "${hex(s.grid)}"],`);
  fs.writeFileSync(out, `/** Made by tools/reader/glyphs.cjs: do not edit by hand. Each entry: the character, its width over height, its height against a capital's, its grid (one hex digit a cell). */\nexport const GLYPHS: [ch: string, aspect: number, tall: number, grid: string][] = [\n${lines.join('\n')}\n];\n`);
  console.log(`${kept.length} shapes of ${CHARS.length} characters from ${new Set(shapes.filter((s) => !s.missing).map((s) => s.family)).size} typefaces (${shapes.filter((s) => !s.missing).length} drawn) -> ${out}`);
})();
