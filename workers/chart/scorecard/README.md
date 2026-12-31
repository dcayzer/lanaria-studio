# Chart scorecard

Charts two sets of pictures with the engine as it stands, scores every chart
against its picture, and fails if the engine has got worse than
`baseline.json`.

- Flat artwork (Graphic): 138 motifs at 3, 4 and 7 inches, scored in stitches
  lost, wrong, heavy, out of line and so on (`supabase/functions/chart/chart-score.ts`).
- Shaded pictures (Heritage and uploads): 55 paintings, shaded motifs, pages
  photographed by hand and photographs at 4 and 8 inches, scored on how close
  the chart looks from across the room (`supabase/functions/chart/shade-score.ts`).

A change made for one picture is only good if the other 192 are no worse for
it. Do not add a repair pass for one picture; change the cost, and run this.

- `npm ci && npm run check`: score the engine. Writes `out/sheet.html`, with every
  picture beside its chart, worst first.
- `npm run accept`: after looking at the sheet, make today's scores the baseline.

It runs by itself on GitHub for any branch that touches the engine
(`.github/workflows/chart-scorecard.yml`).

`node run.mjs --only=shaded` runs the shaded set alone; `--main` runs the old
route for comparison.

In `shaded/`, `app-*` were made in the app (`app-house-blue` was put together again from a
screenshot; `app-house-garden` is one of the houses
set small among test icons, where its glazing bars are three pixels wide); the Greenaway, Crane, Caldecott and
Potter pictures are out of copyright (scans from Project Gutenberg), two of them
bent, shaded and blurred to stand in for a page photographed by hand, scored
against the same page seen flat (`*-flat.jpg`); the two photographs are CC0
(scikit-image). The shaded icons are Noto Emoji (Apache 2.0) and Fluent Emoji
(MIT), from npm.

Eight of the pictures in `pictures/` were made in the app. The other houses and
the bus were drawn for this, because windows are where straight lines go wrong. The rest are open icon
sets installed from npm for testing only (Fluent Emoji, MIT; OpenMoji,
CC BY-SA 4.0): none of them ships in the app.
