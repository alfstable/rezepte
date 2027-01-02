# Unsere Küche

Our family recipes as a small website: made for the phone at the stove, prints on one A4 page, and sends the ingredients to the Bring! app with one tap.

Live: https://alfstable.github.io/rezepte/

## What the site does
- **Home page**: photo grid (the drawn dish icon when a recipe has no photo), search by dish or ingredient (`tomat` finds everything with tomatoes), filter by category or tag. Search and filters end up in the URL, so a filtered list can be shared.
- **Recipe page**: tick off ingredients and steps (remembered on the device), change the number of servings (quantities and the Bring link follow), tap a time like `10–15 Min.` to start a timer that rings, keep the screen on while cooking, print. A running timer fills up as time passes and has a name, its step number and a colour of its own. Timers survive a reload, and they show and ring on every page of the site, also on the home page; tapping one leads back to its step. On touch, a bubble above the finger shows what a hold does. While one runs, the screen stays on by itself, so the phone does not lock and the alarm rings. The plus buttons fit the timer: +1 for short ones, +5 from 10 minutes, +10 from an hour, and a second step where there is room. Stopping it, adding time or clearing all ticks needs a short hold, so a stray tap loses nothing; a green tick (and a short buzz on Android) confirms it. Motion is off when the phone asks for reduced motion.
- **Bring import**: every page carries schema.org `Recipe` data. Bring's server reads it from the page URL:

      https://api.getbring.com/rest/bringrecipes/deeplink?url=<URL-encoded page>&source=web&baseQuantity=<servings>&requestedQuantity=<servings>

  Guide: https://sites.google.com/getbring.com/bring-import-dev-guide/web-to-app-integration · Checker: https://getbring.com/en/integration-check

## How it is built
Every recipe is one JSON file in `recipes/`. `tools/build.mjs` turns them into the HTML pages, so all pages share one design and the visible recipe and the Bring data can never drift apart.

    recipes/<slug>.json   source of truth, one per recipe   <- edit these
    tools/build.mjs       builds <slug>/index.html, index.html, 404.html, sitemap.xml
    tools/check.mjs       checks every page: one A4 page, Bring data, phone width, no JS errors
    assets/style.css      all styles (phone first, dark mode, print)
    assets/app.js         recipe page: tick-off, servings, timers, screen on, print
    assets/home.js        home page: search and tags
    assets/icons.svg      step and dish symbols, made by tools/icons.mjs (only the used ones are inlined per page)

The generated `index.html` files are committed, because GitHub Pages serves `main` as it is. Never edit them by hand; edit the JSON and rebuild.

## Adding a recipe
1. Create `recipes/<slug>.json` (lowercase, hyphens, no umlauts: `kaesespaetzle`). Copy an existing one as a start.
2. If it has a hero photo (`assets/photos/<slug>.jpg`, 16:9, 1200 px wide): `python3 tools/thumbs.py` makes the 4:3 overview thumbnail.
3. `node tools/build.mjs` (no install needed). It stops with a clear message if something is missing or wrong.
4. `node tools/check.mjs` (needs Playwright). Every recipe must print on **one** A4 page; shorten text if it spills.
5. Commit everything and push to `main`. GitHub Pages publishes within about a minute.

### Recipe file format
```jsonc
{
  "name": "Coq au Vin",
  "short": "One line for the card on the home page.",
  "lead": "One or two sentences under the title.",
  "description": "For search engines and Bring. Mention the source: 'Nach RecipeTin Eats, angepasst.'",
  "added": "2026-11-30",                 // newest recipes come first on the home page
  "icon": "pot",                         // dish illustration, see icons below
  "servings": 4,
  "printPages": 2,                       // optional: allow more than one A4 page (only when Aron agreed)
  "yield": { "one": "Blech", "many": "Bleche", "note": "ca. 70 Stück" },  // optional: count trays etc. instead of portions
  "time": { "prep": 20, "cook": 90, "active": 50, "extra": "+ über Nacht marinieren" },  // minutes; extra optional
  "category": "Hauptgericht",
  "cuisine": "Französisch",
  "tags": ["Geflügel", "Gäste", "Am Vortag"],   // "Schnell" is added automatically for ≤ 45 min
  "nutrition": { "calories": 495, "protein": 42 },  // optional, per serving
  "early": "Shown as 'Früh anfangen' box: marinating, soaking, resting, dough.",  // optional
  "ingredients": [
    { "group": "Marinade", "items": [
      { "q": "4", "name": "Hähnchenoberkeulen", "note": "mit Haut und Knochen" },
      { "q": "3–4 Zweige", "name": "Thymian", "bring": "1 Bund Thymian" },
      { "q": "ca. 1 l", "name": "heißes Wasser", "bring": false },
      { "name": "Salz, Pfeffer", "bring": ["Salz", "Pfeffer"] }
    ]}
  ],
  "steps": [
    { "icon": "sear", "title": "Hähnchen anbraten, mittelhohe Hitze.", "text": "Hautseite [2–3 Min.|Hähnchen anbraten] bis tief goldbraun." }
  ],
  "side": "Kartoffelpüree.",             // optional
  "sideRecipe": "naan",                  // optional: slug of a recipe on the site, linked after the side
  "drink": "Trockener Spätburgunder.",   // optional
  "notes": ["Small print under the recipe."],  // optional
  "source": { "title": "Coq au Vin", "by": "RecipeTin Eats", "url": "https://…", "remark": "Original für 6 Portionen" },  // own family recipe: { "title": "…", "by": "Aron", "own": true }, no url needed
  "photo": { "src": "assets/photos/<slug>.jpg", "alt": "…", "credit": "Wer das Foto gemacht hat", "href": "https://…" },  // optional hero photo, 1200 px wide, 16:9
  "video": { "youtube": "hJswLfXL_GA", "name": "Coq au Vin" }   // optional, loads only when opened
}
```

Rules:
- **Quantities** (`q`): number first, then unit: `350 g`, `2 EL`, `1 Bund`, `ca. 1 l`, `3–4 Zweige`, `je 1 TL`, `½ Bund`. They scale with the servings.
- **Bring line**: by default `q + name` (e.g. `800 g Süßkartoffeln`), German supermarket names. Use `"bring"` when the shopping item differs (a string, a list, or `false` to leave it out).
- **Totals for Bring**: an ingredient used in several groups goes on the shopping list once, with its total (50 g + 75 g Butter = 125 g). So don't add up by hand or set `"bring": false` for the second one; the build does it when the product name and kind of unit match, and tells you when they don't.
- **Optional**: `"optional": true` on a group or an item adds ` (optional)` to its Bring lines, so it can be spotted and unticked in Bring's import screen (Bring has no ingredient sections). Name the group e.g. `"Toppings (optional)"` so the page says it too.
- **Amounts in steps**: never type them, point to the ingredient: `{Passata|passierte Tomaten}` shows "600 g Passata", `{1/2 Butter|Soße/Butter}` half the butter of the group Soße, `{|Gewürzpulver}` only the amount, `{=2–3 EL|Wasser}` an amount that isn't in the list. Amount and ingredient are bold together, so keep the name inside the braces. They all follow the servings. The build stops when an ingredient isn't found, is ambiguous or is used beyond its amount, and lists ingredients no step mentions.
- **Steps**: start with the action and the heat or doneness cue. `[10–15 Min.|Hack anbraten]` marks a time and names its timer: what is cooking plus what happens, at most 22 characters, unique enough to tell two running timers apart. Times up to 6 hours become tappable timers and need a name; longer ones don't.
- **Link preview** (WhatsApp etc.): a recipe with a `photo` shares that photo (`og:image` with size); without one the site card `assets/share.png` is used. WhatsApp caches previews per URL.
- **Illustrations**: line symbols in one style. A hero `photo` is optional and only when we chose it on purpose; always credit it. The step and dish names are listed in `tools/icons.mjs`. A verb stands below each step symbol (`DO` in `tools/build.mjs`); a step can set its own with `"do": "Bräunen"` (at most 12 characters).
- **Symbols** all come from one parts kit in `tools/icons.mjs`; never edit `assets/icons.svg` by hand. Rules: 48×48 grid, line 3 with round ends, drawing inside 1 to 47. A step shows a vessel or surface, the food in it (tinted) and at most one sign of the action. One flame is gentle heat, three are strong heat; an arrow shows where the food moves. If no symbol fits a step, draw a new one from the parts rather than reuse a near miss:
  1. Say in one line what you see at the stove in that step, and combine the parts.
  2. Run `node tools/icons.mjs && node tools/build.mjs`.
  3. Show it, mixed with others and without words at phone size, to someone who has not seen it. Redraw it if the first guess is wrong.
  4. `node tools/check.mjs` checks size, line width and weight.
- **Source**: always credit with a link.
- No caraway (Kümmel); the build refuses it. Cumin (Kreuzkümmel) is fine.

Font: Bitter (SIL Open Font License), self-hosted in `assets/fonts/` so no request goes to Google.
