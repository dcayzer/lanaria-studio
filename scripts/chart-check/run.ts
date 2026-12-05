let h: any; (Deno as any).serve = (f: any) => { h = f; };
const logs: string[] = []; const orig = console.log; console.log = (...a) => logs.push(a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" ")); console.warn = console.log;
await import(Deno.env.get("ENGINE") || "/home/claude/lanaria-studio/supabase/functions/chart/index.ts");
const e = (k: string) => Deno.env.get(k);
const b = await Deno.readFile(e("IMG")!); let s = ""; for (const c of b) s += String.fromCharCode(c);
const body: any = { imageUrl: "data:image/png;base64," + btoa(s), brand: e("BRAND") || "appletons", mesh: +(e("MESH") || 14), finishedWidthInches: +(e("W") || 8), finishedHeightInches: +(e("H") || 8), mode: e("MODE") || "motif", inputType: e("INPUT") || "generated", shading: e("SHADE") || "none" };
const t0 = performance.now();
const res = await h(new Request("http://x", { method: "POST", body: JSON.stringify(body) }));
await Deno.writeTextFile(e("OUT")!, await res.text()); await Deno.writeTextFile(e("OUT")! + ".log", logs.join("\n")); orig("status", res.status, Math.round(performance.now() - t0), "ms");
