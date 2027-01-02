#!/usr/bin/env node
// Builds the whole site from recipes/*.json:
//   <slug>/index.html  one page per recipe (with schema.org Recipe data for Bring)
//   index.html         home page with search and tags
//   404.html, sitemap.xml
// Run: node tools/build.mjs   (no dependencies)
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://alfstable.github.io/rezepte/';
const SITE_NAME = 'Unsere Küche';

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hash = f => createHash('sha1').update(readFileSync(join(ROOT, f))).digest('hex').slice(0, 8);
const V = { css: hash('assets/style.css'), js: hash('assets/app.js'), home: hash('assets/home.js') };

function fmtMin(m) {
  if (m < 60) return `${m} Min.`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} Std. ${r} Min.` : `${h} Std.`;
}
const iso = m => 'PT' + (Math.floor(m / 60) ? Math.floor(m / 60) + 'H' : '') + (m % 60 ? (m % 60) + 'M' : '') || 'PT0M';

const icons = readFileSync(join(ROOT, 'assets/icons.svg'), 'utf8');
const symbols = Object.fromEntries([...icons.matchAll(/<symbol id="([\w-]+)"[\s\S]*?<\/symbol>/g)].map(m => [m[1], m[0]]));
const sprite = ids => `<svg class="sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${[...new Set(ids)].map(i => symbols[i]).join('')}</svg>`;
const ill = (id, cls = 'ill') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;

// What a step symbol says under it. A step can use its own word: "do": "Kneten".
const DO = { cut: 'Schneiden', grate: 'Reiben', dry: 'Trocknen', season: 'Würzen', marinate: 'Marinieren', rest: 'Ruhen', rise: 'Gehen', fridge: 'Kühlen',
  preheat: 'Vorheizen', oven: 'Backen', ovenpot: 'Schmoren', grill: 'Grillen', sear: 'Anbraten', roast: 'Rösten', toast: 'Rösten', sweat: 'Dünsten', melt: 'Schmelzen', panbread: 'Backen', flip: 'Wenden',
  simmer: 'Köcheln', reduce: 'Einkochen', poach: 'Garziehen', pot: 'Schmoren', stir: 'Rühren', pour: 'Ablöschen', ladle: 'Angießen', mix: 'Mischen', whisk: 'Verquirlen', knead: 'Kneten',
  sieve: 'Passieren', taste: 'Abschmecken', spread: 'Verteilen', top: 'Belegen', layer: 'Schichten', dip: 'Eintauchen', roll: 'Ausrollen', rollup: 'Aufrollen', serve: 'Servieren' };
const act = s => `<span class="act" aria-hidden="true">${ill(s.icon)}<span>${esc(s.do || DO[s.icon])}</span></span>`;

// Quantity "350 g", "ca. 1 l", "3–4 Zweige", "je 1 TL", "½ Bund" -> parts the page script can scale.
const FR = { '½': .5, '¼': .25, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3 };
function parseQ(q) {
  const m = /^((?:ca\.|je)\s+)?(\d+(?:[.,]\d+)?|[½¼¾⅓⅔])(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?(?:\s+(.*))?$/.exec(q.trim());
  if (!m) return null;
  const n = s => s == null ? null : (FR[s] ?? parseFloat(s.replace(',', '.')));
  return { pre: m[1] || '', a: n(m[2]), b: n(m[3]), unit: m[4] || '' };
}

// Step text: [10–15 Min.|Hack anbraten] marks a time and names its timer. Times up to 6 hours become tappable timers.
const MARK = /\[([^\]|]+)(?:\|([^\]]+))?\]/g;
function timerMinutes(label) {
  const m = /(\d+(?:,\d+)?)(?:\s*[–-]\s*\d+(?:,\d+)?)?\s*(Sek|Min|Std)/.exec(label);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.')) * { Sek: 1 / 60, Min: 1, Std: 60 }[m[2]];
  return v <= 6 * 60 ? v : null;
}

// Amounts in the steps come from the ingredient list, never typed twice:
//   {Passata|passierte Tomaten}  -> "600 g Passata"   word to show | ingredient (left out: the word itself is looked up)
//   {1/2 Butter|Soße/Butter}     -> "2 EL Butter"     a share of it; "Group/" when several groups have the ingredient
//   {|Gewürzpulver}              -> "je 1 TL"         only the amount
//   {=2–3 EL|Wasser}             -> "2–3 EL Wasser"   not in the ingredient list, but still follows the servings
// Amount and ingredient are bold together, so the name belongs inside the braces.
const REF = /\{(=)?(?:(\d+)\/(\d+) )?([^{}|]*)(?:\|([^{}]+))?\}/g;
const qtySpan = (q, p) => `<span class="qty"${p ? ` data-a="${p.a}"${p.b != null ? ` data-b="${p.b}"` : ''} data-pre="${esc(p.pre)}" data-unit="${esc(p.unit)}"` : ''}>${esc(q)}</span>`;
const low = s => s.toLowerCase().trim();
function findItem(r, ref) {
  const [group, name] = ref.includes('/') ? ref.split('/').map(low) : [null, low(ref)];
  const same = r.ingredients.filter(g => low(g.group || '') === group);
  const all = (same.length ? same : r.ingredients.filter(g => group == null || low(g.group || '').includes(group))).flatMap(g => g.items);
  const exact = all.filter(i => low(i.name) === name), part = all.filter(i => low(i.name).includes(name));
  const hit = exact.length ? exact : part;
  return { item: hit.length === 1 ? hit[0] : null, n: hit.length };
}
// shares read like the scaled amounts on the page: whole grams, quarters of a spoon
const nice = (v, unit) => {
  if (/^(g|ml)\b/.test(unit)) return String(v >= 100 ? Math.round(v / 10) * 10 : v >= 20 ? Math.round(v / 5) * 5 : Math.round(v));
   const w = Math.floor(v + 1e-9), f = Object.entries(FR).find(([, x]) => Math.abs(v - w - x) < .01); return f ? (w || '') + f[0] : String(Math.round(v * 100) / 100).replace('.', ','); };
// -> { q: text, p: parts to scale, word, item, share } or { error }
function amount(r, [all, literal, top, bottom, word, ref]) {
  if (literal) { const p = parseQ(word); return p ? { q: word.trim(), p, word: ref || '' } : { error: `${all}: Menge nicht lesbar` }; }
  const { item, n } = findItem(r, ref || word);
  if (!item) return { error: `${all}: ${n ? `${n} Zutaten passen, bitte "Gruppe/Zutat" angeben` : 'keine passende Zutat'}` };
  const p = item.q && parseQ(item.q), share = top ? top / bottom : 1;
  if (!p) return { error: `${all}: "${item.name}" hat keine Menge` };
  if (share === 1) return { q: item.q, p, word, item, share };
  const s = { ...p, a: +(p.a * share).toFixed(4), b: p.b == null ? null : +(p.b * share).toFixed(4) };
  return { q: `${s.pre}${nice(s.a, s.unit)}${s.b != null ? '–' + nice(s.b, s.unit) : ''}${s.unit ? ' ' + s.unit : ''}`, p: s, word, item, share };
}
const withAmounts = (r, t, show) => t.replace(REF, (...m) => { const x = amount(r, m.slice(0, 6)); return x.error ? '' : show(x, x.word ? ' ' + x.word : ''); });
const stepHtml = (r, t) => withAmounts(r, esc(t), (x, name) => `<b>${qtySpan(x.q, x.p)}${x.p.unit ? name : name.replace(' ', '\u00a0')}</b>`).replace(MARK, (_, l, name) => {
  const min = timerMinutes(l);
  return min ? `<button type="button" class="timer" data-min="${min}" data-name="${name}" aria-label="Timer ${name}, ${l}">${l}</button>` : `<span class="timer">${l}</span>`;
});
const stepPlain = (r, t) => withAmounts(r, t, (x, name) => x.q + name).replace(MARK, '$1');

function bringLines(it) {
  if (it.bring === false) return [];
  if (Array.isArray(it.bring)) return it.bring;
  if (typeof it.bring === 'string') return [it.bring];
  return [[(it.q || '').replace(/^ca\.\s*/, ''), it.name].filter(Boolean).join(' ')];
}
// The shopping list names each product once, with the total: 50 g + 75 g Butter -> 125 g Butter.
// Lines are added up when product and kind of unit match; optional extras stay apart from what the dish needs.
const UNIT = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], cl: ['ml', 10], l: ['ml', 1000], TL: ['TL', 1], EL: ['TL', 3] };
const PACK = 'Stück|Stange|Stangen|Scheibe|Scheiben|Zweig|Zweige|Bund|Becher|Päckchen|Beutel|Glas|Dose|Dosen|Flasche|Packung|Knolle|Prise|Prisen';
const LINE = new RegExp(`^(?:ca\\.\\s*)?(\\d+(?:[.,]\\d+)?|[½¼¾⅓⅔])(?:\\s*[–-]\\s*(\\d+(?:[.,]\\d+)?))?\\s+(?:(kg|g|ml|cl|l|TL|EL|${PACK})\\s+)?(.+)$`);
const SINGLE = { Zwiebel: 'Zwiebeln', Knoblauchzehe: 'Knoblauchzehen', Ei: 'Eier', Karotte: 'Karotten', Möhre: 'Möhren', Zitrone: 'Zitronen', Limette: 'Limetten', Schalotte: 'Schalotten', Tomate: 'Tomaten', Kartoffel: 'Kartoffeln', Lorbeerblatt: 'Lorbeerblätter' };
function readLine(text) {
  const m = LINE.exec(text), num = s => s == null ? null : (FR[s] ?? parseFloat(s.replace(',', '.')));
  const name = (m ? m[4] : text).replace(/^(?:kalte|lauwarme|warme|heiße|weiche|flüssige)[rsn]?\s+/i, '');
  const [unit, f] = m?.[3] ? UNIT[m[3]] || [m[3], 1] : ['', 1];
  return { text, name: SINGLE[name] || name, unit, a: m ? num(m[1]) * f : null, b: m ? (num(m[2]) ?? num(m[1])) * f : null };
}
function sumText({ name, unit, a, b }) {
  if (unit === 'TL' && a % 3 === 0 && b % 3 === 0) { unit = 'EL'; a /= 3; b /= 3; }
  const n = v => nice(v, '');
  return `${n(a)}${b !== a ? '–' + n(b) : ''} ${unit ? unit + ' ' : ''}${name}`;
}
function shoppingList(r) {
  const out = [];
  for (const g of r.ingredients) for (const it of g.items) for (const text of bringLines(it)) {
    const l = { ...readLine(text), optional: !!(g.optional || it.optional) };
    const same = out.filter(o => o.optional === l.optional && low(o.name) === low(l.name));
    const hit = same.find(o => o.a == null || l.a == null || o.unit === l.unit);
    if (!hit) { out.push(l); continue; }
    if (l.a == null) continue;  // "Butter" next to "50 g Butter" adds nothing
    if (hit.a == null) Object.assign(hit, l); else { hit.a += l.a; hit.b += l.b; hit.text = sumText(hit); }
  }
  return out;
}
const bringUrl = (url, n) => `https://api.getbring.com/rest/bringrecipes/deeplink?url=${encodeURIComponent(url)}&source=web&baseQuantity=${n}&requestedQuantity=${n}`;

function autoTags(r) {
  const t = [...(r.tags || [])];
  if (r.time.prep + r.time.cook <= 45 && !t.includes('Schnell')) t.unshift('Schnell');
  return t;
}

// ---------- checks ----------
const problems = [], hints = [];  // hints do not stop the build
function check(slug, r) {
  const need = ['name', 'short', 'lead', 'description', 'added', 'icon', 'servings', 'time', 'ingredients', 'steps', 'source'];
  for (const k of need) if (r[k] == null) problems.push(`${slug}: "${k}" fehlt`);
  if (!/^[a-z0-9-]+$/.test(slug)) problems.push(`${slug}: Dateiname nur a-z, 0-9 und Bindestriche`);
  for (const id of [r.icon, ...r.steps.map(s => s.icon)]) if (!symbols[id]) problems.push(`${slug}: Icon "${id}" gibt es nicht in assets/icons.svg`);
  r.steps.forEach((s, i) => { if ((s.do || DO[s.icon] || '').length > 12 || !(s.do || DO[s.icon])) problems.push(`${slug}: Schritt ${i + 1}, "do" fehlt oder ist länger als 12 Zeichen`); });
  const all = JSON.stringify(r).toLowerCase();
  if (/(^|[^z])kümmel/.test(all.replace(/kreuzkümmel/g, ''))) problems.push(`${slug}: enthält Kümmel`);
  for (const g of r.ingredients) for (const it of g.items) {
    if (it.q && !parseQ(it.q)) problems.push(`${slug}: Menge "${it.q}" nicht lesbar (Format: "350 g", "ca. 1 l", "3–4 Zweige")`);
  }
  r.steps.forEach((s, i) => { for (const [, l, name] of (s.title + s.text).matchAll(MARK)) {
    if (timerMinutes(l) && (!name || name.length > 22)) problems.push(`${slug}: Schritt ${i + 1}, [${l}] braucht einen Timer-Namen mit höchstens 22 Zeichen: [${l}|Hack anbraten]`);
  } });
  const buy = shoppingList(r).filter(l => !l.optional).map(l => low(l.name));
  for (const n of new Set(buy.filter((n, i) => buy.indexOf(n) !== i))) hints.push(`${slug}: "${n}" steht mehrmals auf der Bring-Liste, die Einheiten passen nicht zusammen`);
  const used = new Map();
  r.steps.forEach((s, i) => {
    if (/[{}]/.test(s.title)) problems.push(`${slug}: Schritt ${i + 1}, {…} geht nur im Text, nicht im Titel`);
    for (const m of s.text.matchAll(REF)) {
      const x = amount(r, m);
      if (x.error) problems.push(`${slug}: Schritt ${i + 1}, ${x.error}`);
      else if (x.item) used.set(x.item, (used.get(x.item) || 0) + x.share);
    }
    const typed = s.text.replace(REF, '').match(/(?:\d|[½¼¾])\s*(?:EL|TL|g|kg|ml|l|cl|Prisen?)(?![\wäöü])/g);
    if (typed) hints.push(`${slug}: Schritt ${i + 1}, Menge fest im Text: ${typed.join(', ')}`);
  });
  for (const g of r.ingredients) for (const it of g.items) {
    const n = used.get(it) || 0;
    if (n > 1.001) problems.push(`${slug}: "${it.name}" kommt in den Schritten auf ${Math.round(n * 100)} % der Menge`);
    else if (it.q && n < .999) hints.push(`${slug}: "${it.name}" (${it.q}) ${n ? `nur zu ${Math.round(n * 100)} %` : 'nicht'} mit Menge in den Schritten`);
  }
  if (!r.source.url && !r.source.own) problems.push(`${slug}: Quelle braucht eine url`);
}

// ---------- page chrome ----------
// image: link preview (WhatsApp, Signal, iMessage …); recipe photo if there is one, else the site card.
const head = ({ title, desc, url, depth, extra = '', image = { src: 'assets/share.png', w: 1200, h: 630, alt: SITE_NAME }, ogTitle = title }) => `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}${image.src}">
<meta property="og:image:secure_url" content="${SITE}${image.src}">
<meta property="og:image:type" content="${image.src.endsWith('.png') ? 'image/png' : 'image/jpeg'}">
<meta property="og:image:width" content="${image.w}">
<meta property="og:image:height" content="${image.h}">
<meta property="og:image:alt" content="${esc(image.alt)}">
<meta property="og:locale" content="de_DE">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${SITE}${image.src}">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#121a2b" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${depth}assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${depth}assets/icon-180.png">
<link rel="manifest" href="${depth}manifest.webmanifest">
<link rel="preload" href="${depth}assets/fonts/bitter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${depth}assets/style.css?v=${V.css}">
${extra}</head>`;

const masthead = depth => `<header class="mast"><a class="brand" href="${depth || './'}">${SITE_NAME}</a></header>`;

// ---------- recipe page ----------
// What the servings stepper counts: portions by default, or e.g. trays via "yield": { "one": "Blech", "many": "Bleche", "note": "ca. 60 Stück" }.
const unitOf = r => r.yield
  ? { one: r.yield.one, many: r.yield.many, less: `Ein ${r.yield.one} weniger`, more: `Ein ${r.yield.one} mehr` }
  : { one: 'Portion', many: 'Portionen', less: 'Eine Portion weniger', more: 'Eine Portion mehr' };
function recipePage(slug, r) {
  const y = unitOf(r);
  const url = `${SITE}${slug}/`;
  const total = r.time.prep + r.time.cook;
  const tags = autoTags(r);
  const ld = {
    '@context': 'https://schema.org', '@type': 'Recipe', url, name: r.name, description: r.description,
    author: { '@type': 'Organization', name: SITE_NAME }, datePublished: r.added,
    isBasedOn: r.source.url,
    recipeYield: r.yield ? `${r.servings} ${r.servings === 1 ? y.one : y.many}${r.yield.note ? ` (${r.yield.note})` : ''}` : String(r.servings), prepTime: iso(r.time.prep), cookTime: iso(r.time.cook), totalTime: iso(total),
    recipeCategory: r.category, recipeCuisine: r.cuisine, keywords: tags.join(', '),
    recipeIngredient: shoppingList(r).map(l => l.optional ? `${l.text} (optional)` : l.text),
    recipeInstructions: r.steps.map(s => ({ '@type': 'HowToStep', text: `${s.title} ${stepPlain(r, s.text)}` })),
  };
  if (r.nutrition) ld.nutrition = { '@type': 'NutritionInformation', calories: `${r.nutrition.calories} kcal`, ...(r.nutrition.protein && { proteinContent: `${r.nutrition.protein} g` }) };
  if (r.video) ld.video = { '@type': 'VideoObject', name: r.video.name, description: 'Video zum Originalrezept', contentUrl: `https://www.youtube.com/watch?v=${r.video.youtube}`, embedUrl: `https://www.youtube.com/embed/${r.video.youtube}`, thumbnailUrl: `https://i.ytimg.com/vi/${r.video.youtube}/hqdefault.jpg`, uploadDate: r.video.uploadDate };
  if (ld.video && !ld.video.uploadDate) delete ld.video.uploadDate;
  if (r.photo) ld.image = SITE + r.photo.src;

  const item = it => {
    const p = it.q && parseQ(it.q);
    const qty = it.q ? qtySpan(it.q, p) + ' ' : '';
    const note = it.note ? (it.note.startsWith('(') ? ' ' : ', ') + `<span class="note-i">${esc(it.note)}</span>` : '';
    return `<li><label><input type="checkbox"><span class="ing">${qty}${esc(it.name)}${note}</span></label></li>`;
  };
  const facts = [
    `<div class="fact"><span class="k">Gesamt</span><span class="v">${fmtMin(total)}</span></div>`,
    r.time.active ? `<div class="fact"><span class="k">Aktiv</span><span class="v">${fmtMin(r.time.active)}</span></div>` : '',
    r.time.extra ? `<div class="fact"><span class="k">Vorher</span><span class="v">${esc(r.time.extra.replace(/^\+\s*/, ''))}</span></div>` : '',
    r.nutrition ? `<div class="fact"><span class="k">Pro Portion</span><span class="v">${r.nutrition.calories} kcal${r.nutrition.protein ? `, ${r.nutrition.protein} g Eiweiß` : ''}</span></div>` : '',
  ].join('');
  const src = r.source;
  const credit = src.own ? `${esc(src.title)}${src.by ? ` von ${esc(src.by)}` : ''}${src.remark ? ` (${esc(src.remark)})` : ''}.` : `Angepasst nach <a href="${esc(src.url)}">${esc(src.title)}${src.by ? ` von ${esc(src.by)}` : ''}</a>${src.remark ? ` (${esc(src.remark)})` : ''}.`;
  const icn = [r.icon, ...r.steps.map(s => s.icon)];

  return `${head({ title: `${r.name} – ${SITE_NAME}`, ogTitle: r.name, desc: r.description, url, depth: '../', ...(r.photo && { image: { src: r.photo.src, w: 1200, h: r.photo.h || 675, alt: r.photo.alt || r.name } }), extra: `<script type="application/ld+json">\n${JSON.stringify(ld, null, 2)}\n</script>\n` })}
<body class="recipe" data-slug="${slug}">
${sprite(icn)}
${masthead('../')}
<main class="wrap">
<a class="back" href="../">Alle Rezepte</a>
${r.photo ? `<figure class="photo no-print"><img src="../${esc(r.photo.src)}" alt="${esc(r.photo.alt)}" width="1200" height="${r.photo.h || 675}" decoding="async"><figcaption>Foto: ${r.photo.href ? `<a href="${esc(r.photo.href)}">${esc(r.photo.credit)}</a>` : esc(r.photo.credit)}</figcaption></figure>\n` : ''}<header class="hero">
${ill(r.icon, 'hero-ill')}
<div>
<h1>${esc(r.name)}</h1>
<p class="lead">${esc(r.lead)}</p>
<ul class="tags">${tags.map(t => `<li><a href="../?tag=${encodeURIComponent(t)}">${esc(t)}</a></li>`).join('')}</ul>
</div>
</header>
<div class="facts">
<div class="fact servings"><span class="k">${esc(y.many)}</span><span class="stepper"><button type="button" class="dec" aria-label="${esc(y.less)}">−</button><output id="servings" data-base="${r.servings}">${r.servings}</output><button type="button" class="inc" aria-label="${esc(y.more)}">+</button></span></div>
${facts}
</div>
<div class="actions">
<a class="btn primary" id="bring" data-page="${url}" href="${esc(bringUrl(url, r.servings))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/><circle cx="10" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/></svg>Zutaten in Bring!</a>
<button class="btn" id="print" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><path d="M6 14h12v7H6z"/></svg>Drucken</button>
<button class="btn" id="wake" type="button" aria-pressed="false" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>Bildschirm bleibt an</button>
</div>
${r.early ? `<p class="early"><strong>Früh anfangen.</strong> ${esc(r.early)}</p>\n` : ''}<div class="grid">
<section class="ingredients" aria-labelledby="h-ing">
<h2 id="h-ing">Zutaten</h2>
<p class="scaled-note" hidden>Mengen für <span class="sn"></span> ${esc(y.many)} umgerechnet, auch in den Schritten. Zeiten und Formgrößen bleiben gleich.</p>
${r.ingredients.map(g => `${g.group ? `<h3>${esc(g.group)}</h3>\n` : ''}<ul class="check">\n${g.items.map(item).join('\n')}\n</ul>`).join('\n')}
</section>
<section class="method" aria-labelledby="h-steps">
<h2 id="h-steps">Zubereitung <button id="reset" class="reset no-print" type="button">Häkchen zurücksetzen</button></h2>
<p class="hint">Schritt antippen, wenn erledigt. Zeit antippen startet einen Timer, gedrückt halten stoppt ihn.</p>
<ol class="steps">
${r.steps.map(s => `<li>${act(s)}<strong>${esc(s.title)}</strong> ${stepHtml(r, s.text)}</li>`).join('\n')}
</ol>
</section>
</div>
${r.side || r.drink ? `<section class="pairing">
<h2>Dazu</h2>
${r.side ? `<p><strong>Beilage:</strong> ${esc(r.side)}${r.sideRecipe ? ` <a class="side-link" href="../${r.sideRecipe}/">Rezept: ${esc(NAMES[r.sideRecipe])}</a>` : ''}</p>` : ''}
${r.drink ? `<p><strong>Getränk:</strong> ${esc(r.drink)}</p>` : ''}
</section>` : ''}
${(r.notes || []).map(n => `<p class="aside">${esc(n)}</p>`).join('\n')}
${r.video ? `<details class="video-wrap no-print">
<summary>Video zum Originalrezept</summary>
<div class="video"><iframe data-src="https://www.youtube-nocookie.com/embed/${r.video.youtube}" title="${esc(r.video.name)}" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>
</details>` : ''}
<p class="source">${credit}</p>
</main>
<div class="timerbar" id="timerbar" hidden role="region" aria-label="Laufende Timer"></div>
<p class="visually-hidden no-print" id="timersay" role="status"></p>
<script src="../assets/app.js?v=${V.js}"></script>
</body>
</html>
`;
}

// ---------- home page ----------
function homePage(list) {
  // Category first (Hauptgericht, Beilage, Gebäck …), then the tags by how often they occur.
  const tagsOf = r => [...new Set([r.category, ...autoTags(r)].filter(Boolean))];
  const cats = [...new Set(list.map(x => x.r.category).filter(Boolean))];
  const counts = {};
  list.forEach(({ r }) => autoTags(r).forEach(t => counts[t] = (counts[t] || 0) + 1));
  const tags = [...cats.sort((a, b) => list.filter(x => x.r.category === b).length - list.filter(x => x.r.category === a).length),
    ...Object.keys(counts).filter(t => !cats.includes(t)).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b, 'de'))];
  const cards = list.map(({ slug, r }, i) => {
    const t = tagsOf(r);
    const search = [r.name, r.short, r.cuisine, ...t, ...r.ingredients.flatMap(g => g.items.map(i => i.name))].join(' ').toLowerCase();
    const total = r.time.prep + r.time.cook;
    let pic;
    if (r.photo) {
      const thumb = r.photo.src.replace('assets/photos/', 'assets/photos/thumb/');
      const src = existsSync(join(ROOT, thumb)) ? thumb : r.photo.src;
      pic = `<img src="${esc(src)}" alt="" width="600" height="450"${i > 3 ? ' loading="lazy"' : ''} decoding="async">`;
    } else pic = ill(r.icon, 'card-ill');
    const amount = `${r.servings} ${esc(r.servings === 1 ? unitOf(r).one : unitOf(r).many)}`;
    return `<li data-tags="${esc(t.join('|'))}" data-search="${esc(search)}">
<a href="${slug}/"><span class="pic${r.photo ? '' : ' drawn'}">${pic}</span><span class="ct"><strong>${esc(r.name)}</strong><span class="cs">${esc(r.short)}</span><span class="cm"><span>${fmtMin(total)}</span><span class="cx">${amount}</span></span></span></a>
</li>`;
  }).join('\n');
  return `${head({ title: `${SITE_NAME} – unsere Familienrezepte`, desc: 'Unsere Familienrezepte, phone-tauglich zum Kochen, zum Ausdrucken und mit einem Tipp in die Bring!-Einkaufsliste.', url: SITE, depth: '' })}
<body class="home">
${sprite(list.map(x => x.r.icon))}
<main class="wrap">
<header class="home-head">
<h1>${SITE_NAME}</h1>
<p class="lead">Was wir gerne kochen, und was als Nächstes dran ist.</p>
</header>
<div class="finder" role="search">
<label class="search"><span class="visually-hidden">Rezepte durchsuchen</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="q" type="search" placeholder="Rezept oder Zutat suchen" autocomplete="off" enterkeyhint="search"></label>
<div class="filters" aria-label="Nach Stichwort filtern">${tags.map(t => `<button type="button" class="chip" aria-pressed="false" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
</div>
<p class="count" id="count" aria-live="polite">${list.length} Rezepte</p>
<ul class="cards" id="cards">
${cards}
</ul>
<p class="empty" id="empty" hidden>Nichts gefunden. Anderen Suchbegriff probieren oder <button type="button" class="link" id="clear">Filter löschen</button>.</p>
</main>
<div class="timerbar" id="timerbar" hidden role="region" aria-label="Laufende Timer"></div>
<p class="visually-hidden" id="timersay" role="status"></p>
<script src="assets/home.js?v=${V.home}"></script>
<script src="assets/app.js?v=${V.js}"></script>
</body>
</html>
`;
}

const notFound = () => `${head({ title: `Nicht gefunden – ${SITE_NAME}`, desc: 'Diese Seite gibt es nicht.', url: SITE + '404.html', depth: '/rezepte/' })}
<body>
${masthead('/rezepte/')}
<main class="wrap"><h1>Diese Seite gibt es nicht</h1><p class="lead">Vielleicht wurde das Rezept umbenannt. Alle Rezepte stehen auf der <a href="/rezepte/">Startseite</a>.</p></main>
</body>
</html>
`;

// ---------- run ----------
const files = readdirSync(join(ROOT, 'recipes')).filter(f => f.endsWith('.json')).sort();
const list = files.map(f => {
  const slug = f.replace(/\.json$/, '');
  let r;
  try { r = JSON.parse(readFileSync(join(ROOT, 'recipes', f), 'utf8')); }
  catch (e) { problems.push(`${slug}: kein gültiges JSON (${e.message})`); return null; }
  check(slug, r);
  return { slug, r };
}).filter(Boolean);

const NAMES = Object.fromEntries(list.map(({ slug, r }) => [slug, r.name]));
for (const { slug, r } of list) if (r.sideRecipe && !NAMES[r.sideRecipe]) problems.push(`${slug}: sideRecipe "${r.sideRecipe}" gibt es nicht`);

if (problems.length) { console.error('Build abgebrochen:\n  ' + problems.join('\n  ')); process.exit(1); }

list.sort((a, b) => b.r.added.localeCompare(a.r.added) || a.r.name.localeCompare(b.r.name, 'de'));
for (const { slug, r } of list) {
  const dir = join(ROOT, slug);
  if (!existsSync(dir)) mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), recipePage(slug, r));
}
writeFileSync(join(ROOT, 'index.html'), homePage(list));
writeFileSync(join(ROOT, '404.html'), notFound());
writeFileSync(join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${SITE}</loc></url>\n${list.map(({ slug }) => `<url><loc>${SITE}${slug}/</loc></url>`).join('\n')}\n</urlset>\n`);
if (hints.length) console.log('Hinweise:\n  ' + hints.join('\n  '));
console.log(`Gebaut: ${list.length} Rezepte (${list.map(x => x.slug).join(', ')})`);
