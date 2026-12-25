// The on-device reader against sheets it has the answers to: tunes made up at random, drawn by the
// app itself (engraved or in a handwritten music font, the chord symbols in a typeface of your
// choosing), read back from the picture, and compared bar by bar.
//
// Build the app and serve it (npm run build, then npm run preview -- --port 4181), then:
//   node tools/reader/bench.cjs <bravura|petaluma> <tunes> [first seed] [options]
//     --level 0|1|2        rhythms: 0 quarters and halves; 1 adds eighths and dots (default); 2 adds triplets and sixteenths
//     --chordfont <name>   the chord symbols' typeface: an installed family, or the start of a file's name in --fonts
//     --chordstyle <how>   how chords are written: pretty (B♭Δ7, the default), plain (Bbmaj7), jazz (B♭MA7), minus (B♭Δ7, C-7)
//     --chordsize <n>      the chord symbols' size, against the app's own (handwriting faces run small: try 1.5)
//     --fonts <folder>     where font files are (.otf, .ttf, .woff2)
//     --width <px>         the width of the page that is drawn (default 640, at two device pixels each)
//     --url <address>      where the app is served (default http://localhost:4181)
//     --list               list the bars that came out wrong; --chordsonly: only wrong chords
//     --show <seed>        save that tune's page and the page as the reader saw it, beside this file
// Needs Playwright (npx playwright install chromium).
const { chromium } = require('playwright'); const fs = require('fs');
const args = process.argv.slice(2);
const style = args[0] || 'bravura'; const seeds = Number(args[1] || 6); const first = Number(args[2] || 1);
const show = args.includes('--show') ? Number(args[args.indexOf('--show') + 1]) : null;
const width = args.includes('--width') ? Number(args[args.indexOf('--width') + 1]) : 640;
const level = args.includes('--level') ? Number(args[args.indexOf('--level') + 1]) : 1;
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const chordFont = opt('--chordfont', null); const chordStyle = opt('--chordstyle', 'pretty'); const chordSize = Number(opt('--chordsize', 0));
const FONTS = opt('--fonts', process.env.FONTS || '');
const URL_ = opt('--url', 'http://localhost:4181');
const MIME = { '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const LETTERS = ['C','D','E','F','G','A','B'];
function rng(seed){ let a = seed>>>0; return () => { a = (a + 0x6d2b79f5)>>>0; let t=a; t=Math.imul(t^(t>>>15), t|1); t^= t+Math.imul(t^(t>>>7), t|61); return ((t^(t>>>14))>>>0)/4294967296; }; }
const KEYS = [['C',{}],['F',{B:'b'}],['Bb',{B:'b',E:'b'}],['Eb',{B:'b',E:'b',A:'b'}],['G',{F:'#'}],['D',{F:'#',C:'#'}],['A',{F:'#',C:'#',G:'#'}]];
const RHYTHMS = [
  [[4],[2,2],[3,1],[1,1,1,1],[2,1,1],[1,1,2],[1,2,1]],                                                              // level 0: halves, quarters, wholes
  [[1.5,0.5,2],[1,1,0.5,0.5,1],[0.5,0.5,0.5,0.5,2],[1.5,0.5,1,1],[0.5,0.5,1,0.5,0.5,1],[0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5],[1,0.5,0.5,1.5,0.5],[0.5,1,0.5,2],[2,1.5,0.5]],   // level 1: eighths and dots
  [['t','t','t',1,2],[1,'t','t','t',1,1],[0.25,0.25,0.5,1,2],[1,0.5,0.25,0.25,2]],                               // level 2: triplets, sixteenths
];
const CHORDS = ['Cmaj7','Dm7','G7','Am7','F6','Bb7','Em7b5','A7b9','Ebmaj7','F#m7','Bdim7','C7sus','Gm','D','Ab7','C#m7b5','E7#9','Fm6','Bbmaj7','G13'];
function makeChart(seed) {
  const r = rng(seed * 7919); const [key, acc] = KEYS[Math.floor(r()*KEYS.length)];
  const [lowStep, highStep] = [[-3,11],[-1,9],[-4,6],[2,12]][seed % 4];
  const pool = RHYTHMS.slice(0, level + 1).flat();
  const lines = [`title: Test ${seed}`, `key: ${key}`, 'time: 4/4'];
  let step = Math.round((lowStep+highStep)/2);
  for (let row = 0; row < 4; row++) {
    const chords = [], mel = [];
    for (let b = 0; b < 4; b++) {
      chords.push(r() < 0.25 ? `${CHORDS[Math.floor(r()*CHORDS.length)]} ${CHORDS[Math.floor(r()*CHORDS.length)]}` : CHORDS[Math.floor(r()*CHORDS.length)]);
      if (r() < 0.05) { mel.push('r:4'); continue; }
      const rh = pool[Math.floor(r()*pool.length)]; const notes = [];
      for (const v of rh) {
        const beats = v === 't' ? '1/3' : String(v);
        if (v !== 't' && v >= 0.5 && v <= 2 && rh.length > 1 && r() < 0.12) { notes.push(`r:${beats}`); continue; }
        step += Math.round((r()-0.5)*6); step = Math.max(lowStep, Math.min(highStep, step));
        const n = step + 2; const letter = LETTERS[((n%7)+7)%7]; const octave = 4 + Math.floor(n/7);
        let a = acc[letter] || '';
        if (r() < 0.12) a = a === '' ? (r()<0.5?'b':'#') : '';
        if ((letter==='C'||letter==='F') && a==='b') a=''; if ((letter==='B'||letter==='E') && a==='#') a='';
        notes.push(`${letter}${a}${octave}:${beats}`);
      }
      if (!notes.some(n => !n.startsWith('r'))) notes[0] = `B4:${notes[0].split(':')[1]}`;
      mel.push(notes.join(' '));
    }
    lines.push(`| ${chords.join(' | ')} |`, `m| ${mel.join(' | ')} |`);
  }
  return lines.join('\n') + '\n';
}
const STYLES = {
  bravura: { musicFont: null },
  petaluma: { musicFont: 'Petaluma' },
};
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width, height: 1500 }, deviceScaleFactor: 2 });
  const fontFile = chordFont && FONTS && fs.existsSync(FONTS) ? fs.readdirSync(FONTS).find((f) => f.startsWith(chordFont)) : null;
  const fontSrc = fontFile ? `data:${MIME[require('path').extname(fontFile)]};base64,${fs.readFileSync(`${FONTS}/${fontFile}`).toString('base64')}` : null;
  await ctx.addInitScript(([st, chordFont, chordStyle, fontSrc, chordSize]) => {
    const texts = {
      plain: (s) => s,
      jazz: (s) => s.replace(/maj/, 'MA').replace(/^([A-G][b#]?)m(?!a)/, '$1MI').replace(/dim/, '\u00b0').replace(/b/g, '\u266d').replace(/#/g, '\u266f'),
      minus: (s) => s.replace(/maj7/, '\u03947').replace(/^([A-G][b#]?)m7b5/, '$1\u00f87').replace(/^([A-G][b#]?)m(?!a)/, '$1-').replace(/dim/, 'o'),
    };
    window.__sheetStyle = { ...st, ...(chordSize ? { chordSize } : {}), ...(chordFont ? { chordFont: fontSrc ? `"bench-font"` : `"${chordFont}"` } : {}), ...(texts[chordStyle] ? { chordText: texts[chordStyle] } : {}) };
    if (fontSrc) { const face = new FontFace('bench-font', `url(${fontSrc})`); window.__fontReady = face.load().then(() => document.fonts.add(face)); }
  }, [STYLES[style], chordFont, chordStyle, fontSrc, chordSize]);
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  const tot = { bars: 0, rhythm: 0, pitch: 0, notes: 0, notesRight: 0, exact: 0, key: 0, tunes: 0, lines: 0, ms: 0, chords: 0, chordsRight: 0, chordBars: 0, chordsExtra: 0 };
  for (let seed = first; seed < first + seeds; seed++) {
    const text = makeChart(seed);
    await p.goto(`${URL_}/?bench`);
    await p.evaluate((t) => { localStorage.clear(); const set = (k, v) => localStorage.setItem('jcp:' + k, JSON.stringify(v)); set('chartText', t); set('mode', 'spectate'); set('sheetLayout', 'page'); set('showDegrees', false); set('functionMarks', false); }, text);
    await p.reload(); await p.evaluate(() => window.__fontReady); await p.waitForSelector('.notation svg');
    await p.addStyleTag({ content: '.notation{padding:50px 4px 90px !important} .notation .vf-stave path{stroke:#000 !important} .sheet-barnum,.sheet-section{display:none}' }); await p.waitForTimeout(350);
    const shot = await (await p.$('.notation')).screenshot({ type: 'png' });
    if (show === seed) fs.writeFileSync(`${__dirname}/sheet-${style}-${seed}.png`, shot);
    const t0 = Date.now();
    const res = await p.evaluate(async ([b64, truthText]) => {
      const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i);
      const got = await window.jcpDebug.readLocal(new Blob([u], {type:'image/png'}));
      if (!got) return null;
      const same = (c) => { const q = window.jcpDebug.parseChord(c.symbol); return q ? `${q.root}/${q.bass}/${q.intervals.join(',')}@${c.beats}` : `?${c.symbol}`; };
      const bars = (t) => window.jcpDebug.parseChartText(t).chart.sections.flatMap(s => s.bars).map(b => ({ chords: b.chords.map(c => c.symbol), same: b.chords.map(same), mel: (b.melody || []).map(n => [n.pitch, Math.round(n.beats * 12)]) }));
      return { got: bars(got.text), want: bars(truthText), key: window.jcpDebug.parseChartText(got.text).chart.key, wantKey: window.jcpDebug.parseChartText(truthText).chart.key, notes: got.notes, text: got.text, lines: got.reading.measured.length };
    }, [shot.toString('base64'), text]);
    tot.ms += Date.now() - t0; tot.tunes++;
    if (!res) { console.log(`seed ${seed}: staves not found`); continue; }
    tot.lines += res.lines;
    if ((res.key || '').replace(/ major$/, '') === res.wantKey) tot.key++;
    const wrong = [];
    res.want.forEach((w, i) => {
      const g = res.got[i] || { chords: [], same: [], mel: [] };
      tot.chords += w.same.length; const hit = w.same.filter((c, k) => g.same[k] === c).length; tot.chordsRight += hit;
      if (hit === w.same.length && g.same.length === w.same.length) tot.chordBars++; else wrong.push(`bar ${i + 1} chords: want ${w.chords.join(' ')} | got ${g.chords.join(' ')}`);
      const rest = (m) => m.length === 0 ? [[null, 48]] : m;
      const wm = rest(w.mel), gm = rest(g.mel);
      tot.bars++;
      const rhythmOk = wm.length === gm.length && wm.every((n, k) => n[1] === gm[k][1] && (n[0] === null) === (gm[k][0] === null));
      const pitches = wm.filter(n => n[0]).length; tot.notes += pitches;
      const right = rhythmOk ? wm.filter((n, k) => n[0] && n[0] === gm[k][0]).length : 0; tot.notesRight += right;
      if (rhythmOk) tot.rhythm++;
      if (rhythmOk && right === pitches) tot.exact++;
      else if (!args.includes('--chordsonly')) wrong.push(`bar ${i + 1}: want ${wm.map(n => `${n[0] || 'r'}:${n[1] / 12}`).join(' ')} | got ${gm.map(n => `${n[0] || 'r'}:${Math.round(n[1] / 12 * 100) / 100}`).join(' ')}`);
    });
    if (show === seed) {
      console.log(wrong.join('\n')); console.log('key', res.key, 'want', res.wantKey, '| lines', res.lines, '|', res.notes.slice(0, 6).join(' | '));
      const png = await p.evaluate(() => window.jcpDebug.annotated());
      if (png) fs.writeFileSync(`${__dirname}/seen-${style}-${seed}.png`, Buffer.from(png.split(',')[1], 'base64'));
    } else if (wrong.length && args.includes('--list')) console.log(`seed ${seed}:`, wrong.slice(0, 3).join(' ; '));
  }
  console.log(`${style}${chordFont ? ' / ' + chordFont : ''}${chordStyle !== 'pretty' ? ' / ' + chordStyle : ''} (level ${level}, ${width}px): ${tot.tunes} tunes, ${tot.bars} bars | rhythm right ${(100 * tot.rhythm / tot.bars).toFixed(1)}% | bars wholly right ${(100 * tot.exact / tot.bars).toFixed(1)}% | notes right ${(100 * tot.notesRight / tot.notes).toFixed(1)}% | key right ${tot.key}/${tot.tunes} | chords right ${(100 * tot.chordsRight / tot.chords).toFixed(1)}% (bars ${(100 * tot.chordBars / tot.bars).toFixed(1)}%) | ${Math.round(tot.ms / tot.tunes)} ms a page`);
  await b.close();
})();
