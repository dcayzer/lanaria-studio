// deno test -A --no-check supabase/functions/generate/test-in-shape.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

let handler: (req: Request) => Promise<Response>;
(Deno as unknown as { serve: unknown }).serve = (f: typeof handler) => { handler = f; };
Deno.env.set("OPENAI_API_KEY", "test");
Deno.env.set("SUPABASE_URL", "https://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
Deno.env.delete("CLOUDFLARE_ACCOUNT_ID");
await import("./index.ts");

// A PNG header of a given size (enough for the size check; the stand-in for
// the image service never decodes it).
function png(w: number, h: number): string {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h);
  let s = ""; for (const c of b) s += String.fromCharCode(c);
  return "data:image/png;base64," + btoa(s);
}

type Call = { url: string; form?: FormData; json?: Record<string, unknown> };
async function run(body: Record<string, unknown>, editStatus = 200): Promise<{ calls: Call[]; out: Record<string, unknown> }> {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "u", email_confirmed_at: "x" }));
    if (url.includes("reserve_generation")) return new Response(JSON.stringify({ ok: true, id: 1, remaining: 3 }));
    if (url.includes("release_generation")) return new Response("{}");
    if (url.endsWith("/images/edits")) {
      calls.push({ url, form: init?.body as FormData });
      return editStatus === 200
        ? new Response(JSON.stringify({ data: [{ b64_json: "SHAPED" }] }))
        : new Response("no", { status: editStatus });
    }
    if (url.endsWith("/images/generations")) {
      calls.push({ url, json: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ data: [{ b64_json: "PLAIN" }] }));
    }
    throw new Error("unexpected " + url);
  }) as typeof fetch;
  const res = await handler(new Request("http://x", { method: "POST", headers: { Authorization: "Bearer user" }, body: JSON.stringify(body) }));
  return { calls, out: await res.json() };
}

const scene = { positivePrompt: "a farmyard with a barn and pigs, flat painterly style", width: 768, height: 1712, artStyle: "scene", composition: "TRIMMED-WORDS" };

Deno.test("a scene with the shape is painted inside it", async () => {
  const { calls, out } = await run({ ...scene, shapeImage: png(768, 1712), shapeMask: png(768, 1712) });
  assertEquals(calls.length, 1);
  assert(calls[0].url.endsWith("/images/edits"));
  const f = calls[0].form!;
  assertEquals(f.get("size"), "768x1712");
  assert(f.get("image") instanceof Blob && f.get("mask") instanceof Blob);
  const prompt = String(f.get("prompt"));
  assert(prompt.includes("only inside the transparent area"), prompt);
  assert(prompt.includes("fills the whole of the shape"), prompt);
  assert(!prompt.includes("TRIMMED-WORDS"), "the trimming words are not sent with the shape");
  assertEquals(out.inShape, true);
  assertEquals(out.imageUrl, "data:image/png;base64,SHAPED");
});

Deno.test("if painting in the shape fails, the scene is made as before", async () => {
  const { calls, out } = await run({ ...scene, shapeImage: png(768, 1712), shapeMask: png(768, 1712) }, 400);
  assertEquals(calls.map((c) => c.url.split("/").pop()), ["edits", "generations"]);
  const prompt = String(calls[1].json!.prompt);
  assert(prompt.includes("TRIMMED-WORDS"), prompt);
  assert(prompt.includes("fills the whole picture right to every edge"), prompt);
  assertEquals(calls[1].json!.size, "768x1712");
  assertEquals(out.inShape, undefined);
});

Deno.test("a picture and mask of different sizes are not used", async () => {
  const { calls } = await run({ ...scene, shapeImage: png(768, 1712), shapeMask: png(1024, 1024) });
  assertEquals(calls.map((c) => c.url.split("/").pop()), ["generations"]);
});

Deno.test("a motif is made exactly as before", async () => {
  const { calls } = await run({ positivePrompt: "a whippet, single subject, isolated", width: 1024, height: 1024, artStyle: "heritage" });
  assertEquals(calls.map((c) => c.url.split("/").pop()), ["generations"]);
  assertEquals(calls[0].json!.size, "1024x1024");
});
