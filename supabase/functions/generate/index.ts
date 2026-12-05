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

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STYLE = "Flat illustration with solid colour areas and crisp edges, no gradients, no shadows, no fabric or stitch texture.";
const HOUSE = "Symmetrical building with simple rectangular four-pane windows and one chimney.";
const DRINK = "Salt rim and citrus pith in cream, not pure white.";

// Period words describe how a picture is drawn, not only its colours. Lines are
// kept bold and shading stepped so the result can still be charted.
const ANTIQUE = "Drawn as a 19th-century antique engraving, hand-tinted natural history plate: hand-drawn ink outline, lifelike proportions, shading in a few distinct tones, muted aged colours.";
const VINTAGE = "Drawn as a vintage early 20th-century lithograph book illustration: hand-drawn outline, gentle stepped shading, soft muted colours.";
const CHARTABLE = "Bold clear lines and distinct colour areas, no smooth gradients, no fabric or stitch texture.";

function buildPrompt(subject: string): string {
  let text = subject.trim();
  const period = /\b(antique|heritage|victorian|georgian|engraving|engraved)\b/i.test(text)
    ? ANTIQUE
    : /\bvintage\b/i.test(text) ? VINTAGE : "";
  const muted = /\b(muted|faded|aged)\b/i.test(text);
  // The app appends modern style words that would override a period look.
  if (period) text = text.replace(/,\s*(flat painterly style|bold colour)/gi, "");
  if (muted) text = text.replace(/,\s*bold colour/gi, "");
  const extras: string[] = [];
  if (period) extras.push(period);
  if (muted) extras.push("Muted, faded palette.");
  if (/\b(house|cottage|manor|townhouse|building)\b/i.test(text)) extras.push(HOUSE);
  if (/\b(cocktail|margarita|martini|lime|lemon|salt rim)\b/i.test(text)) extras.push(DRINK);
  // The drawing style goes straight after the user's own words, ahead of the
  // app's appended wording, so the model gives it weight.
  const cut = text.indexOf(", single subject");
  const first = cut > 0 ? text.slice(0, cut) : text;
  const rest = cut > 0 ? text.slice(cut + 2) : "";
  return [`${first}.`, ...extras, rest && `${rest}.`, period ? CHARTABLE : STYLE]
    .filter(Boolean).join(" ").slice(0, MAX_PROMPT);
}

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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

    const prompt = buildPrompt(positivePrompt);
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
