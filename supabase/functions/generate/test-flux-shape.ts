// deno test -A --no-check supabase/functions/generate/test-flux-shape.ts
// A scene with its canvas shape, made with FLUX on Cloudflare (no OpenAI key).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

let handler: (req: Request) => Promise<Response>;
(Deno as unknown as { serve: unknown }).serve = (f: typeof handler) => { handler = f; };
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
const { fluxSize } = await import("./index.ts");

function png(w: number, h: number): string {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h);
  let s = ""; for (const c of b) s += String.fromCharCode(c);
  return "data:image/png;base64," + btoa(s);
}

type Call = { model: string; form: FormData };
async function run(body: Record<string, unknown>, refStatus = 200): Promise<{ calls: Call[]; out: Record<string, unknown> }> {
  Deno.env.delete("OPENAI_API_KEY");
  Deno.env.set("CLOUDFLARE_ACCOUNT_ID", "acct");
  Deno.env.set("CLOUDFLARE_API_TOKEN", "tok");
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "u", email_confirmed_at: "x" }));
    if (url.includes("reserve_generation")) return new Response(JSON.stringify({ ok: true, id: 1, remaining: 3 }));
    if (url.includes("release_generation")) return new Response("{}");
    if (url.includes("/ai/run/")) {
      const form = init?.body as FormData;
      calls.push({ model: url.split("/").pop()!, form });
      if (form.get("input_image_0") && refStatus !== 200) return new Response("no", { status: refStatus });
      return new Response(JSON.stringify({ result: { image: form.get("input_image_0") ? "iVBORSHAPED" : "iVBORPLAIN" } }));
    }
    throw new Error("unexpected " + url);
  }) as typeof fetch;
  const res = await handler(new Request("http://x", { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify(body) }));
  return { calls, out: await res.json() };
}

const scene = { positivePrompt: "a duck pond with reeds, flat painterly style", width: 768, height: 1712, artStyle: "scene", composition: "TRIMMED-WORDS" };
const shape = { shapeImage: png(768, 1712), shapeMask: png(768, 1712), shapeRef: png(224, 496) };

Deno.test("FLUX is shown the shape and paints at the scene's own size", async () => {
  const { calls, out } = await run({ ...scene, ...shape });
  assertEquals(calls.length, 1);
  const f = calls[0].form;
  assertEquals(calls[0].model, "flux-2-klein-9b");
  assert(f.get("input_image_0") instanceof Blob);
  assertEquals([f.get("width"), f.get("height")], ["768", "1712"]);
  const prompt = String(f.get("prompt"));
  assert(prompt.includes("Image 0 is a plan of the finished piece"), prompt);
  assert(prompt.includes("TRIMMED-WORDS"), "the words for the shape are still sent");
  assert(prompt.includes("fills the whole picture right to every edge"), "painted to every edge, as the app trims it");
  assert(!prompt.includes("transparent area"), "no mask wording for FLUX");
  assertEquals(out.inShape, true);
  assertEquals(out.imageUrl, "data:image/png;base64,iVBORSHAPED");
});

Deno.test("if FLUX refuses the shape, the scene is made as before", async () => {
  const { calls, out } = await run({ ...scene, ...shape }, 400);
  assertEquals(calls.length, 2);
  assert(calls[0].form.get("input_image_0") instanceof Blob);
  assertEquals(calls[1].form.get("input_image_0"), null);
  assertEquals([calls[1].form.get("width"), calls[1].form.get("height")], ["1024", "1536"]);
  assert(!String(calls[1].form.get("prompt")).includes("Image 0"));
  assertEquals(out.inShape, undefined);
  assertEquals(out.imageUrl, "data:image/png;base64,iVBORPLAIN");
});

Deno.test("a reference of 512 px or more is not sent", async () => {
  const { calls } = await run({ ...scene, ...shape, shapeRef: png(512, 1136) });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].form.get("input_image_0"), null);
});

Deno.test("a motif is made exactly as before", async () => {
  const { calls } = await run({ positivePrompt: "a whippet, single subject, isolated", width: 1024, height: 1024, artStyle: "heritage" });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].form.get("input_image_0"), null);
  assertEquals([calls[0].form.get("width"), calls[0].form.get("height")], ["1024", "1024"]);
});

Deno.test("FLUX sizes stay within 256 to 1920 in 16s, in proportion", () => {
  for (const [w, h] of [[656, 1968], [1968, 656], [1152, 1152], [768, 1712], [2000, 2000], [100, 300]]) {
    const s = fluxSize(w, h);
    assert(s.width % 16 === 0 && s.height % 16 === 0, JSON.stringify(s));
    assert(s.width >= 256 && s.width <= 1920 && s.height >= 256 && s.height <= 1920, JSON.stringify(s));
    if (Math.max(w, h) <= 1920 && Math.min(w, h) >= 256) assert(Math.abs(s.width / s.height - w / h) < 0.03, JSON.stringify([w, h, s]));
  }
  assertEquals(fluxSize(656, 1968), { width: 640, height: 1920 });
});
