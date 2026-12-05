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
const HOUSE = "Symmetrical building with a front door, simple rectangular four-pane windows and one chimney.";
const DRINK = "Salt rim and citrus pith in cream, not pure white.";
const SIDE = "Side profile view, seen directly from the side.";
// Only when the user asks for it.
const SIDE_ASKED = /\b(side[- ]?(view|on|profile|facing)|(in|side) profile|profile view|(viewed |seen )?from the side)\b/i;
const WHOLE = "Full-length view of the entire subject from top to bottom, every part of it visible, with space around it.";

// The model draws headwear on the head wherever it is asked to go, so only
// headwear placed elsewhere (or held) is reworded. All other requests are sent
// exactly as typed.
const HEADWEAR = "(?:crown|coronet|tiara|diadem|circlet|hat|bonnet|helmet)s?";
const GAP = "(?:(?!(?:with|and|wearing)\\b)[\\w-]+ )";
const OFF_HEAD = new RegExp(
  `\\b${HEADWEAR} ${GAP}{0,3}?(?:on|around|round|upon|over|under|to|about) (?:its|his|her|their|the) (?:neck|tail|back|paws?|legs?|ears?|nose|shoulders?|feet|foot)\\b` +
    `|\\b(?:holding|holds|carrying|carries) (?:a|an|the|its|his|her|their) ${GAP}{0,2}?${HEADWEAR}\\b`,
  "i",
);
// The user asked for part of the subject, so do not demand all of it.
const PARTIAL = /\b(portrait|bust|close[- ]?up|headshot|head study|head and shoulders|head only|(head|face) of|[a-z]+'s (head|face))\b/i;

const REWRITE_RULES = [
  "You edit descriptions for an image generator, which draws headwear on the head even when told to put it elsewhere.",
  "Change only the name of the headwear: replace it with a description of its physical shape, outline first (for example its points or brim), then its material. Keep it under 25 words.",
  "Copy every other word of the description exactly as written, including the colour, style, view and pose words.",
  "Keep any colour or ornament the user gave the headwear, and add none that it does not always have.",
  "Add the words 'head bare' after the subject. Add no new objects, colours or scenery.",
  "Reply with the description only, on one line.",
  "Example: a cat with a red hat on its tail -> a cat, head bare, with a red rounded dome with a flat brim, made of felt, on its tail",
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
  if (/\b(margarita|salt(ed)?[- ]rim(med)?)\b/i.test(original)) extras.push(DRINK);
  // The drawing style goes straight after the user's own words, ahead of the
  // app's appended wording, so the model gives it weight.
  const cut = text.indexOf(", single subject");
  let first = cut > 0 ? text.slice(0, cut) : text;
  const rest = cut > 0 ? text.slice(cut + 2) : "";
  if (rewritten) first = rewritten;
  return [SIDE_ASKED.test(original) && SIDE, `${first}.`, ...extras, rest && `${rest}.`, period ? CHARTABLE : STYLE]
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

/** True when every word the user typed, other than the headwear's name, survives. */
function keepsWords(words: string, out: string): boolean {
  const have = new Set(out.toLowerCase().match(/[a-z0-9'-]+/g) ?? []);
  const skip = new RegExp(`^(?:a|an|the|its|his|her|their|${HEADWEAR})$`);
  return (words.toLowerCase().match(/[a-z0-9'-]+/g) ?? []).every((w) => skip.test(w) || have.has(w));
}

/** Returns undefined (keep the user's words) unless a sound rewrite comes back. */
async function rewritePlacement(words: string, accountId: string, apiToken: string): Promise<string | undefined> {
  if (!OFF_HEAD.test(words) || words.length > 600) return undefined;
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
    if (!sound || out === words || !keepsWords(words, out)) {
      console.log("rewrite rejected:", words, "=>", out);
      return undefined;
    }
    return dropContradictions(out);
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
