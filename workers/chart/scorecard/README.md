# Chart scorecard

Charts 132 motifs at three small sizes with the engine as it stands, scores
every chart against its picture (`supabase/functions/chart/chart-score.ts`),
and fails if the engine has got worse than `baseline.json`.

- `npm ci && npm run check`: score the engine. Writes `out/sheet.html`, with every
  picture beside its chart, worst first.
- `npm run accept`: after looking at the sheet, make today's scores the baseline.

It runs by itself on GitHub for any branch that touches the engine
(`.github/workflows/chart-scorecard.yml`).

The six pictures in `pictures/` were made in the app. The rest are open icon
sets installed from npm for testing only (Fluent Emoji, MIT; OpenMoji,
CC BY-SA 4.0): none of them ships in the app.
