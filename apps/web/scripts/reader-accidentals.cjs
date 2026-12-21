// How well does the app spot accidental signs in front of notes? Usage: node acc.cjs <port> <vw> <dsf> <seeds>
const { chromium } = require('playwright'); const fs = require('fs');
const src = fs.readFileSync(__dirname + '/reader-e2e.cjs', 'utf8');
const makeChart = new Function('noise', src.slice(src.indexOf('const LETTERS'), src.indexOf('(async () =>')) + '; return makeChart;')(2);
const [port, vw, dsf, seeds] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5])];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: vw, height: 1400 }, deviceScaleFactor: dsf });
  const p = await ctx.newPage();
  let tp = 0, fn = 0, fp = 0, tn = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const { text, expected, sigCount } = makeChart(seed);
    await p.goto(`http://localhost:${port}`);
    await p.evaluate((t) => { localStorage.clear(); localStorage.setItem('jcp:chartText', JSON.stringify(t)); localStorage.setItem('jcp:mode','"spectate"'); localStorage.setItem('jcp:sheetLayout','"page"'); localStorage.setItem('jcp:showDegrees','false'); }, text);
    await p.reload(); await p.waitForSelector('.notation svg');
    await p.addStyleTag({ content: '.notation{padding:50px 4px 90px !important} .notation .vf-stave path{stroke:#000 !important}' }); await p.waitForTimeout(350);
    const shot = await (await p.$('.notation')).screenshot({ type: 'png' });
    const measured = await p.evaluate(async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i); const img = await window.jcpDebug.prepareImage(new Blob([u], {type:'image/png'}), 6); return img.measured; }, shot.toString('base64'));
    if (!measured || measured.length !== 4) continue;
    measured.forEach((line, li) => {
      const prefix = line.hasClef ? 4 + sigCount + (li === 0 ? 2.6 : 0) + 0.8 : 0;
      const got = line.notes.filter(n => n.x >= prefix); const exp = expected[li] || [];
      if (got.length !== exp.length) return; // only score lines where every head was found, so pairing is certain
      exp.forEach((e, k) => { const g = !!got[k].sign; if (e.sign && g) tp++; else if (e.sign && !g) { fn++; } else if (!e.sign && g) { fp++; if (process.env.V) console.log(`  seed ${seed} line ${li+1} note ${k+1} @${got[k].x}: false sign`); } else tn++; });
    });
  }
  console.log(`viewport ${vw} @${dsf}x: notes with a printed sign: ${tp + fn} (spotted ${tp}, missed ${fn}); notes without: ${tn + fp} (false alarms ${fp})`);
  await b.close();
})();
