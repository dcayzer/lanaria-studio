// Generate an image from prompts using Cloudflare Workers AI.
// Returns { imageUrl } as a data URL the client can render directly.
//
// First choice is FLUX.2 [klein] 4B, which follows descriptions (such as where
// an object is worn or placed) more closely. flux-1-schnell is the fallback.
//
// Model constraints:
//  1. klein takes multipart form data: prompt, width, height.
//  2. schnell takes ONLY JSON prompt / steps / seed, reads about the first 256
//     tokens (so the subject MUST come first) and has a 2048 character limit.
//  3. Neither has a negative prompt. Naming unwanted things tends to draw them,
//     so negativePrompt is accepted but not sent.

const MAX_PROMPT = 2048;
const PRIMARY_MODEL = "flux-2-klein-4b";
const FALLBACK_MODEL = "flux-1-schnell";
const REWRITE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STYLE = "Flat illustration with solid colour areas and crisp edges, no gradients, no shadows, no fabric or stitch texture.";
const HOUSE = "Symmetrical building with simple rectangular four-pane windows and one chimney.";
const DRINK = "Salt rim and citrus pith in cream, not pure white.";
const WHOLE = "Full-length view of the entire subject from top to bottom, every part of it visible, with space around it.";

// Only requests that put something on, or in the grip of, a subject are
// rewritten. "A house on a hill" is left exactly as typed.
const PLACEMENT = /\b(wearing|wears|holding|holds|(on|around|round|upon|over|under|in|to) (its|his|her|their)|(on|around|round) the (head|neck|tail|back|paws?|legs?|ears?|nose))\b/i;
// The user asked for part of the subject, so do not demand all of it.
const PARTIAL = /\b(portrait|bust|close[- ]?up|headshot|head study|head and shoulders|head only|(head|face) of|[a-z]+'s (head|face))\b/i;

const REWRITE_RULES = [
  "You edit descriptions for an image generator, which draws familiar objects in their usual place even when told otherwise.",
  "Rewrite the description so every object that is worn, held or placed is described by its physical shape and its exact location.",
  "For each such object, state first the outline that makes it recognisable (for example its points, brim, loops or handle), then its material.",
  "Mention only ornament and colours that the user asked for or that such an object always has. Keep it under 25 words per object.",
  "If an object's name suggests a different location from the one requested, do not use that name: describe what it looks like instead, and add the words 'head bare' or similar, naming its usual location, which must differ from the requested one.",
  "Keep every subject, colour, pose and style word exactly. Add no new objects, colours or scenery. Do not use negations other than the word bare.",
  "If nothing needs changing, return the description unchanged.",
  "Reply with the description only, on one line.",
  "Example: a cat with a bow tie on its tail -> a cat, neck bare, with a small ribbon tied in a symmetrical two-loop knot around its tail",
].join(" ");

// Period words describe how a picture is drawn, not only its colours. Lines are
// kept bold and shading stepped so the result can still be charted.
const ANTIQUE = "Drawn as a 19th-century antique engraving, hand-tinted natural history plate: hand-drawn ink outline, lifelike proportions, shading in a few distinct tones, muted aged colours.";
const VINTAGE = "Drawn as a vintage early 20th-century lithograph book illustration: hand-drawn outline, gentle stepped shading, soft muted colours.";
const CHARTABLE = "Bold clear lines and distinct colour areas, no smooth gradients, no fabric or stitch texture.";

/** The user's own words, without the style wording the app appends. */
function userWords(prompt: string): { words: string; appended: string } {
  const text = prompt.trim().replace(/["“”]/g, "");
  const cut = text.search(/, (single subject|flat painterly style)/);
  return cut > 0 ? { words: text.slice(0, cut), appended: text.slice(cut + 2) } : { words: text, appended: "" };
}

// Style and subject checks read the user's original words; "rewritten" only
// changes how the objects are described to the image model.
function buildPrompt(subject: string, rewritten?: string): string {
  let text = subject.trim().replace(/["\u201C\u201D]/g, "");
  const original = userWords(text).words;
  const period = /\b(antique|heritage|victorian|georgian|engraving|engraved)\b/i.test(text)
    ? ANTIQUE
    : /\bvintage\b/i.test(text) ? VINTAGE : "";
  const muted = /\b(muted|faded|aged)\b/i.test(text);
  // The app appends modern style words that would override a period look.
  if (period) text = text.replace(/,\s*(flat painterly style|bold colour)/gi, "");
  if (muted) text = text.replace(/,\s*bold colour/gi, "");
  const extras: string[] = [];
  if (text.includes(", single subject") && !PARTIAL.test(original)) extras.push(WHOLE);
  if (period) extras.push(period);
  if (muted) extras.push("Muted, faded palette.");
  if (/\b(house|cottage|manor|townhouse|building)\b/i.test(text)) extras.push(HOUSE);
  if (/\b(cocktail|margarita|martini|lime|lemon|salt rim)\b/i.test(text)) extras.push(DRINK);
  // The drawing style goes straight after the user's own words, ahead of the
  // app's appended wording, so the model gives it weight.
  const cut = text.indexOf(", single subject");
  let first = cut > 0 ? text.slice(0, cut) : text;
  const rest = cut > 0 ? text.slice(cut + 2) : "";
  if (rewritten) first = rewritten;
  return [`${first}.`, ...extras, rest && `${rest}.`, period ? CHARTABLE : STYLE]
    .filter(Boolean).join(" ").slice(0, MAX_PROMPT);
}

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** "neck bare ... around its neck" would cancel the placement, so drop the "bare". */
function dropContradictions(text: string): string {
  return text.replace(/,?\s*\b(\w+) bare\b/gi, (match, part) =>
    new RegExp(`\\b(on|around|round|upon|to) (its|his|her|their|the) ${part}\\b`, "i").test(text) ? "" : match);
}

/** Returns undefined (keep the user's words) unless a sound rewrite comes back. */
async function rewritePlacement(words: string, accountId: string, apiToken: string): Promise<string | undefined> {
  if (!PLACEMENT.test(words) || words.length > 600) return undefined;
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${REWRITE_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "system", content: REWRITE_RULES }, { role: "user", content: words }],
        temperature: 0.1,
        max_tokens: 200,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return undefined;
    const out = String((await res.json())?.result?.response ?? "").trim().replace(/^["']|["'.]+$/g, "");
    const sound = out.length >= words.length * 0.6 && out.length <= words.length * 3 + 120 && !/\n|->|:/.test(out);
    return sound && out !== words ? dropContradictions(out) : undefined;
  } catch (err) {
    console.error("rewrite failed", String(err));
    return undefined;
  }
}

async function callModel(
  url: string,
  init: () => RequestInit,
): Promise<{ b64?: string; status?: number; detail?: string }> {
  try {
    const res = await fetch(url, init());
    const text = await res.text();
    if (!res.ok) return { status: res.status, detail: text.slice(0, 500) };
    const b64 = JSON.parse(text)?.result?.image;
    return b64 ? { b64 } : { status: res.status, detail: text.slice(0, 500) };
  } catch (err) {
    return { detail: String(err).slice(0, 500) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { positivePrompt, width = 1024, height = 1024 } = await req.json();

    if (!positivePrompt || typeof positivePrompt !== "string") {
      return reply({ error: "positivePrompt is required" }, 400);
    }

    const accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
    const apiToken = Deno.env.get("CLOUDFLARE_API_TOKEN");
    if (!accountId || !apiToken) {
      return reply({ error: "CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN is not configured" }, 500);
    }

    const { words } = userWords(positivePrompt);
    const rewritten = await rewritePlacement(words, accountId, apiToken);
    if (rewritten) console.log("rewritten:", words, "=>", rewritten);
    const prompt = buildPrompt(positivePrompt, rewritten);
    const run = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/`;
    const auth = { Authorization: `Bearer ${apiToken}` };

    let result = await callModel(`${run}${PRIMARY_MODEL}`, () => {
      const form = new FormData();
      form.append("prompt", prompt);
      form.append("width", "1024");
      form.append("height", "1024");
      return { method: "POST", headers: auth, body: form };
    });
    let model = PRIMARY_MODEL;

    if (!result.b64) {
      console.error("primary model failed, using fallback", result.status, result.detail);
      model = FALLBACK_MODEL;
      result = await callModel(`${run}${FALLBACK_MODEL}`, () => ({
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, steps: 6 }),
      }));
    }

    const b64 = result.b64;
    if (!b64) {
      console.error("Workers AI error", result.status, result.detail);
      return reply({ error: "Image generation failed", status: result.status, detail: result.detail }, 502);
    }
    console.log("generated with", model);

    const mime = b64.startsWith("iVBOR") ? "image/png" : "image/jpeg";
    return reply({ imageUrl: `data:${mime};base64,${b64}`, width, height, model });
  } catch (err) {
    console.error("generate error", err);
    return reply({ error: "Unexpected error", detail: String(err).slice(0, 500) }, 500);
  }
});
