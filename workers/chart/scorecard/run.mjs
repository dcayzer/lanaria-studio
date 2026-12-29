// Scores the chart engine over the whole motif set. See README.md.
//   node run.mjs [--accept] [--only=cat,fox] [--mesh=14 --sizes=3,4,7]
//   node run.mjs --main    the main route instead of the redraw, for comparison
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

if (isMainThread) {
  const { build } = await import("esbuild");
  fs.mkdirSync(here("./out"), { recursive: true });
  const engineDir = here("../../../supabase/functions/chart");
  const swap = { "https://deno.land/x/imagescript@1.2.17/mod.ts": here("../imagescript-lite.ts"), "https://esm.sh/@supabase/supabase-js@2": here("../stub-supabase.ts") };
  const common = {
    bundle: true, ignoreAnnotations: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], target: "es2022", logLevel: "error", nodePaths: [here("../node_modules")],
    plugins: [{ name: "deno-urls", setup(b) { b.onResolve({ filter: /^https:\/\// }, (a) => ({ path: swap[a.path] })); } }],
  };
  await build({ ...common, entryPoints: [here("../worker.ts")], outfile: here("./out/engine.mjs") });
  await build({ ...common, stdin: { contents: `export { scoreChart } from ${JSON.stringify(engineDir + "/chart-score.ts")}; export { fillRect, scanSubject } from ${JSON.stringify(here("../../../src/lib/subject-fit.ts"))};`, resolveDir: engineDir, loader: "ts" }, outfile: here("./out/tools.mjs") });

  const { icons } = JSON.parse(fs.readFileSync(here("./motifs.json")));
  const only = arg("only")?.split(",");
  const pictures = [
    ...fs.readdirSync(here("./pictures")).map((f) => ({ name: `app ${f.replace(".png", "")}`, file: here(`./pictures/${f}`) })),
    ...Object.entries(icons).flatMap(([set, names]) => names.map((n) => ({ name: n, set, icon: n }))),
  ].filter((p) => !only || only.some((o) => p.name === o || p.name === `app ${o}`));
  // 42, 56 and 98 stitches: 3, 4 and 7 inches on 14 mesh.
  const mesh = Number(arg("mesh") ?? 14), sizes = (arg("sizes") ?? "3,4,7").split(",").map(Number);
  const jobs = pictures.flatMap((p) => sizes.map((inches) => ({ ...p, inches, mesh })));
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs.length, Number(process.env.THREADS ?? os.availableParallelism())) }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { root: here("./"), redraw: !process.argv.includes("--main") } });
    const give = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else { w.terminate(); done(); } };
    w.on("message", (r) => { results.push(r); if (results.length % 50 === 0) console.log(`${results.length} of ${jobs.length}`); give(); });
    w.on("error", fail);
    give();
  })));

  results.sort((a, b) => a.key.localeCompare(b.key));
  const kinds = ["lost", "wrong", "heavy", "gaps", "uneven", "strays", "total"];
  const sum = (rs, k) => Math.round(rs.reduce((t, r) => t + (r.score?.[k] ?? 0), 0));
  const broken = results.filter((r) => r.error);
  console.log(`\n${results.length} charts. ${kinds.map((k) => `${k} ${sum(results, k)}`).join(", ")}`);
  for (const r of broken) console.log(`FAILED ${r.key}: ${r.error}`);

  fs.writeFileSync(here(process.argv.includes("--main") ? "./out/sheet-main.html" : "./out/sheet.html"), `<!doctype html><meta charset="utf-8"><title>Chart scorecard</title><style>body{font:14px system-ui;margin:16px;display:flex;flex-wrap:wrap;gap:12px}figure{margin:0;width:420px}img{width:208px;image-rendering:pixelated}figcaption{padding:2px}</style>`
    + [...results].filter((r) => r.score).sort((a, b) => b.score.total - a.score.total).map((r) => `<figure><img src="${r.picture}"><img src="${r.chart}"><figcaption>${r.key}: ${r.score.total}</figcaption></figure>`).join("\n"));

  if (process.argv.includes("--main")) { fs.writeFileSync(here("./out/main-route.json"), JSON.stringify(results.map(({ key, score, error }) => ({ key, score, error })))); process.exit(0); }
  fs.writeFileSync(here("./out/scores.json"), JSON.stringify(results.map(({ key, score, error }) => ({ key, score, error }))));
  const now = Object.fromEntries(results.filter((r) => r.score).map((r) => [r.key, r.score.total]));
  const file = here("./baseline.json");
  if (process.argv.includes("--accept")) {
    fs.writeFileSync(file, JSON.stringify(now, null, 1) + "\n");
    console.log("Saved as the new baseline.");
    process.exit(broken.length ? 1 : 0);
  }
  const base = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
  const both = Object.keys(now).filter((k) => k in base);
  const was = both.reduce((t, k) => t + base[k], 0), is = both.reduce((t, k) => t + now[k], 0);
  const worse = both.filter((k) => now[k] > base[k] + 12).sort((a, b) => now[b] - base[b] - (now[a] - base[a]));
  console.log(`Against the baseline: ${Math.round(was)} then, ${Math.round(is)} now.`);
  for (const k of worse) console.log(`  worse: ${k}, ${base[k]} to ${now[k]}`);
  if (broken.length || worse.length || is > was * 1.02 + 5) { console.log("The engine has got worse. Look at out/sheet.html before going further."); process.exit(1); }
  console.log("No worse than before.");
} else {
  const { root, redraw } = workerData;
  const { Resvg } = await import("@resvg/resvg-js");
  const { fillRect, scanSubject, scoreChart } = await import(root + "out/tools.mjs");
  console.log = console.warn = () => {};
  const engine = (await import(root + "out/engine.mjs")).default;
  const sets = {};
  const SIDE = 1024;
  // The picture as the app would send it: enlarged to fill the canvas (subject-fit.ts).
  const draw = (job) => {
    let inner, w = 1024, h = 1024;
    if (job.file) {
      const png = fs.readFileSync(job.file);
      w = png.readUInt32BE(16); h = png.readUInt32BE(20);
      inner = `<image width="${w}" height="${h}" href="data:image/png;base64,${png.toString("base64")}"/>`;
    } else {
      const set = (sets[job.set] ??= JSON.parse(fs.readFileSync(root + `node_modules/@iconify-json/${job.set}/icons.json`)));
      const icon = set.icons[job.icon], iw = icon.width ?? set.width ?? 16, ih = icon.height ?? set.height ?? 16;
      inner = `<svg x="150" y="150" width="724" height="724" viewBox="0 0 ${iw} ${ih}">${icon.body}</svg>`;
    }
    const at = (side, r) => new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><rect width="100%" height="100%" fill="#fff"/><svg x="${r.x * side}" y="${r.y * side}" width="${r.w * side}" height="${r.h * side}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${inner}</svg></svg>`).render();
    const s = Math.min(1 / w, 1 / h), whole = { w: w * s, h: h * s, x: (1 - w * s) / 2, y: (1 - h * s) / 2 };
    // scanSubject reads the picture itself, squashed to a square, as the app does.
    const small = at(200, { x: 0, y: 0, w: 1, h: 1 }), scan = scanSubject(small.pixels, 200, 200);
    return at(SIDE, (scan && fillRect(scan, w / h, 1)) ?? whole);
  };
  parentPort.on("message", async (job) => {
    const key = `${job.name} ${job.inches}in`;
    try {
      const img = draw(job), png = img.asPng(), px = img.pixels, rgb = new Uint8Array(SIDE * SIDE * 3);
      for (let i = 0; i < SIDE * SIDE; i++) { rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; }
      const url = "data:image/png;base64," + png.toString("base64");
      const res = await engine.fetch(new Request("http://x/", { method: "POST", body: JSON.stringify({ imageUrl: url, brand: "appletons", mesh: job.mesh, finishedWidthInches: job.inches, finishedHeightInches: job.inches, mode: "motif", inputType: "generated", shading: "none", shape: "rectangle", border: null, geometric: false, redraw }) }), {});
      const c = await res.json();
      if (!res.ok) throw new Error(c.error);
      const cells = [];
      for (const [v, n] of c.pixelsRLE) for (let k = 0; k < n; k++) cells.push(v);
      const score = scoreChart(rgb, SIDE, SIDE, cells, c.width, c.height, c.palette.map((p) => p.hex), c.palette.findIndex((p) => p.id === "BG"));
      const rects = cells.map((v, i) => `<rect x="${i % c.width}" y="${(i / c.width) | 0}" width="1.03" height="1.03" fill="${c.palette[v].hex}"/>`).join("");
      const chart = "data:image/png;base64," + new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${c.width * 4}" height="${c.height * 4}" viewBox="0 0 ${c.width} ${c.height}" shape-rendering="crispEdges">${rects}</svg>`).render().asPng().toString("base64");
      const picture = "data:image/png;base64," + new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260"><image width="260" height="260" href="${url}"/></svg>`).render().asPng().toString("base64");
      parentPort.postMessage({ key, score, chart, picture });
    } catch (e) {
      parentPort.postMessage({ key, error: String(e?.message ?? e) });
    }
  });
}
