#!/usr/bin/env node
// Checks every built recipe page: prints on exactly one A4 page, Bring data present, no console errors.
// Needs Playwright (npm i -D playwright, or a global install). Run after tools/build.mjs:
//   node tools/check.mjs            -> report
//   node tools/check.mjs --shots    -> also writes phone/print screenshots to .shots/
import { createRequire } from 'node:module';
import { readdirSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv.includes('--shots');
const slugs = readdirSync(join(ROOT, 'recipes')).filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
const b = await chromium.launch();
let bad = 0;
// Symbols: same grid and line, inside the drawing area, similar size and weight.
{
  const src = readFileSync(join(ROOT, 'assets/icons.svg'), 'utf8'), p = await b.newPage();
  const list = [...src.matchAll(/<symbol id="(\w+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)].map(m => m.slice(1));
  const wrong = await p.evaluate(async list => {
    const N = 240, out = [];
    for (const [id, box, s] of list) {
      const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), g = c.getContext('2d'), i = new Image();
      // drawn with a 6 unit margin so that anything outside the grid shows up
      i.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 60 60" width="${N}" height="${N}">${s}</svg>`);
      await i.decode(); g.drawImage(i, 0, 0);
      const d = g.getImageData(0, 0, N, N).data; let x0 = N, x1 = 0, y0 = N, y1 = 0, ink = 0;
      for (let k = 0; k < N * N; k++) if (d[k * 4 + 3] > 127) { const x = k % N, y = k / N | 0; ink++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const u = N / 60, w = (x1 - x0) / u, h = (y1 - y0) / u, part = ink / u / u / 2304 * 100;
      const say = t => out.push(`${id}: ${t}`);
      if (box !== '0 0 48 48' || (s.match(/stroke-width="[^"]+"/g) || []).join() !== 'stroke-width="3"') say('anderes Raster oder andere Linie');
      if (Math.min(x0, y0) / u - 6 < .4 || Math.max(x1, y1) / u - 6 > 47.6) say('ragt aus dem Feld');
      if (Math.max(w, h) < 38 || Math.min(w, h) < 30) say(`zu klein (${w.toFixed()}×${h.toFixed()})`);
      if (part < 15 || part > 37) say(`zu ${part < 15 ? 'leicht' : 'schwer'} (${part.toFixed()} %)`);
    }
    return out;
  }, list);
  if (wrong.length || !list.length) bad++;
  console.log(`${wrong.length || !list.length ? 'FAIL' : 'ok  '} ${list.length} Symbole${wrong.map(w => '\n       ' + w).join('')}`);
  await p.close();
}
if (shots) mkdirSync(join(ROOT, '.shots'), { recursive: true });
for (const slug of ['', ...slugs]) {
  const url = pathToFileURL(join(ROOT, slug, 'index.html')).href;
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(url); await p.evaluate(() => document.fonts.ready);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  if (shots) await p.screenshot({ path: join(ROOT, '.shots', (slug || 'home') + '-phone.png'), fullPage: true });
  let pages = '-', ld = '-';
  if (slug) {
    const pdf = await p.pdf({ format: 'A4', printBackground: true });
    pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    if (shots) { await p.emulateMedia({ media: 'print' }); await p.setViewportSize({ width: 794, height: 1123 }); await p.screenshot({ path: join(ROOT, '.shots', slug + '-print.png'), fullPage: true }); }
    ld = await p.evaluate(() => { const d = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent); return d['@type'] === 'Recipe' && d.recipeIngredient.length ? d.recipeIngredient.length + ' Zutaten' : 'FEHLT'; });
  }
  const maxPages = slug ? (JSON.parse(readFileSync(join(ROOT, 'recipes', slug + '.json'), 'utf8')).printPages || 1) : 1;
  const ok = !errs.length && !overflow && (pages === '-' || pages <= maxPages) && ld !== 'FEHLT';
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${slug || '(Startseite)'}  A4-Seiten: ${pages}  Bring: ${ld}${overflow ? '  zu breit fürs Handy' : ''}${errs.length ? '  JS-Fehler: ' + errs.join('; ') : ''}`);
  await p.close();
}
await b.close();
process.exit(bad ? 1 : 0);
