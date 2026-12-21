// End-to-end check of everything except the model: render generated tunes, screenshot,
// run the app's image pipeline, feed it a simulated reading (right rhythms and accidentals,
// but pitch guesses knocked off by up to `noise` steps) and compare the final chart with the tune.
// Usage: node e2e.cjs <port> <viewportWidth> <dsf> <seeds> <noise>
const { chromium } = require('playwright');
const [port, vw, dsf, seeds, noise] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), Number(process.argv[6] ?? 2)];
const LETTERS = ['C','D','E','F','G','A','B'];
function rng(seed){ let a = seed>>>0; return () => { a = (a + 0x6d2b79f5)>>>0; let t=a; t=Math.imul(t^(t>>>15), t|1); t^= t+Math.imul(t^(t>>>7), t|61); return ((t^(t>>>14))>>>0)/4294967296; }; }
const KEYS = [['C',{},'none',0],['F',{B:'b'},'flats',1],['Bb',{B:'b',E:'b'},'flats',2],['Eb',{B:'b',E:'b',A:'b'},'flats',3],['G',{F:'#'},'sharps',1],['D',{F:'#',C:'#'},'sharps',2],['A',{F:'#',C:'#',G:'#'},'sharps',3],['Ab',{B:'b',E:'b',A:'b',D:'b'},'flats',4]];
const RHYTHMS = [[4],[2,2],[3,1],[1,1,1,1],[2,1,1],[1,1,2],[1.5,0.5,2],[1,1,0.5,0.5,1],[0.5,0.5,0.5,0.5,2],[1.5,0.5,1,1],[0.5,0.5,1,0.5,0.5,1],[1,2,1]];
const POS = ["ledger below 2","below ledger 1","ledger below 1","below red","on red","red-orange","on orange","orange-green","on green","green-blue","on blue","blue-purple","on purple","above purple","ledger above 1","above ledger 1","ledger above 2","above ledger 2"]; // index 0 = step -4
function makeChart(seed) {
  const r = rng(seed * 7919); const [key, acc, sigType, sigCount] = KEYS[Math.floor(r()*KEYS.length)];
  const [lowStep, highStep] = [[-3,11],[-1,9],[-4,6],[2,12]][seed % 4];
  const lines = [`title: Test ${seed}`, `key: ${key}`, 'time: 4/4']; const truth = []; const replyLines = []; const expected = [];
  let step = Math.round((lowStep+highStep)/2);
  for (let row = 0; row < 4; row++) {
    const chords = [], mel = [], bars = [];
    for (let b = 0; b < 4; b++) {
      const chord = ['Cmaj7','Dm7','G7','Am7','F6','Bb7','Em7b5','A7b9'][Math.floor(r()*8)]; chords.push(chord);
      const rh = RHYTHMS[Math.floor(r()*RHYTHMS.length)]; const notes = [], pitches = [], rnotes = []; const state = {};
      for (const beats of rh) {
        if (r() < 0.08 && beats <= 2 && rh.length > 1) { notes.push(`r:${beats}`); rnotes.push({ pos: 'rest', acc: 'none', beats, tie: false }); continue; }
        step += Math.round((r()-0.5)*6); step = Math.max(lowStep, Math.min(highStep, step));
        const n = step + 2; const letter = LETTERS[((n%7)+7)%7]; const octave = 4 + Math.floor(n/7);
        let a = acc[letter] || '';
        if (r() < 0.12) a = a === '' ? (r()<0.5?'b':'#') : '';
        if ((letter==='C'||letter==='F') && a==='b') a=''; if ((letter==='B'||letter==='E') && a==='#') a='';
        notes.push(`${letter}${a}${octave}:${beats}`); pitches.push(`${letter}${a}${octave}`);
        // What is printed: an accidental sign only where the note differs from what is in force in the bar.
        const slot = letter + octave; const inForce = slot in state ? state[slot] : (acc[letter] || '');
        const sign = a === inForce ? 'none' : a === 'b' ? 'flat' : a === '#' ? 'sharp' : 'natural'; state[slot] = a;
        const guess = Math.max(0, Math.min(POS.length-1, step + 4 + Math.round((r()-0.5) * 2 * noise)));
        rnotes.push({ pos: POS[guess], acc: sign, beats, tie: false }); (expected[row] ??= []).push({ step, hollow: beats >= 2, sign: sign !== 'none' });
      }
      mel.push(notes.join(' ')); truth.push(pitches.join(' '));
      bars.push({ repeat_start: false, ending: null, section: null, chords: [{ symbol: chord, beats: 4 }], acc_count: rnotes.filter(n => n.acc !== 'none').length, notes: rnotes, bar_end: 'single' });
    }
    lines.push(`| ${chords.join(' | ')} |`, `m| ${mel.join(' | ')} |`); replyLines.push({ bars });
  }
  const reply = (from, to) => ({ title: null, composer: null, key_signature: from === 0 ? { type: sigType, count: sigCount } : null, time_signature: from === 0 ? { beats: 4, unit: 4 } : null, lines: replyLines.slice(from, to), uncertain: [] });
  return { text: lines.join('\n') + '\n', truth, replies: [reply(0, 2), reply(2, 4)], key, expected, sigCount };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: vw, height: 1400 }, deviceScaleFactor: dsf });
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  let notes = 0, wrong = 0, flagged = 0, wrongUnflagged = 0, charts = 0, perfect = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const { text, truth, replies, key } = makeChart(seed);
    await p.goto(`http://localhost:${port}`);
    await p.evaluate((t) => { localStorage.clear(); localStorage.setItem('jcp:chartText', JSON.stringify(t)); localStorage.setItem('jcp:mode','"spectate"'); localStorage.setItem('jcp:sheetLayout','"page"'); localStorage.setItem('jcp:showDegrees','false'); }, text);
    await p.reload(); await p.waitForSelector('.notation svg');
    await p.addStyleTag({ content: '.notation{padding:50px 4px 90px !important} .notation .vf-stave path{stroke:#000 !important}' }); await p.waitForTimeout(350);
    const shot = await (await p.$('.notation')).screenshot({ type: 'png' });
    const res = await p.evaluate(async ([b64, replies]) => {
      const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i);
      const img = await window.jcpDebug.prepareImage(new Blob([u], {type:'image/png'}), 6);
      if (!img.measured) return null;
      const r = window.jcpDebug.buildChartFromLines(replies, { measured: img.measured, linesPerReply: [2, 2] });
      return { lines: img.measured.length, bars: r.chart.sections.flatMap(s => s.bars).map(b => (b.melody || []).filter(n => n.pitch).map(n => n.pitch).join(' ')), notes: r.uncertainties, key: r.chart.key };
    }, [shot.toString('base64'), replies]);
    charts++;
    if (!res || res.lines !== 4) { console.log(`  seed ${seed}: staves found: ${res ? res.lines : 0} (expected 4)`); continue; }
    let w = 0;
    truth.forEach((t, i) => {
      const want = t.split(' ').filter(Boolean), got = (res.bars[i] || '').split(' ').filter(Boolean);
      notes += want.length;
      const bad = want.filter((x, k) => got[k] !== x).length;
      if (bad) { const line = Math.floor(i/4)+1, bar = i%4+1; const isFlagged = res.notes.some(n => n.startsWith(`Line ${line}, bar ${bar}`) || n.startsWith(`Line ${line}:`)); w += bad; if (isFlagged) flagged += bad; else { wrongUnflagged += bad; console.log(`  seed ${seed} (${key}) line ${line} bar ${bar}: want [${t}] got [${res.bars[i]}]  NOT FLAGGED`); } }
    });
    wrong += w; if (!w) perfect++;
  }
  console.log(`viewport ${vw} @${dsf}x, guesses off by up to ${noise}: ${notes} notes in ${charts} tunes: ${wrong} wrong (${(100*wrong/notes).toFixed(2)}%), of which ${wrongUnflagged} not flagged for checking; ${perfect}/${charts} tunes perfect`);
  await b.close();
})();
