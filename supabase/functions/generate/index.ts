// Generate an image from prompts using Cloudflare Workers AI (flux-1-schnell).
// Returns { imageUrl } as a data URL the client can render directly.
//
// Constraints of the model:
//  1. It accepts ONLY prompt / steps / seed. width or height => request rejected.
//  2. prompt must be <= 2048 characters.
//  3. It reads only about the first 256 tokens, so the subject MUST come first
//     and the style rules must stay short.
//  4. It has no negative prompt. Naming unwanted things tends to draw them, so
//     negativePrompt is accepted but not sent.

const MAX_PROMPT = 2048;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STYLE = "Flat illustration with solid colour areas and crisp edges, no gradients, no shadows, no fabric or stitch texture.";
const HOUSE = "Symmetrical building with simple rectangular four-pane windows and one chimney.";
const DRINK = "Salt rim and citrus pith in cream, not pure white.";

function buildPrompt(subject: string): string {
  let text = subject.trim();
  const extras: string[] = [];
  if (/\b(antique|vintage|heritage|muted|faded|aged|victorian|georgian)\b/i.test(text)) {
    text = text.replace(/,\s*bold colour/gi, "");
    extras.push("Muted, aged, antique palette.");
  }
  if (/\b(house|cottage|manor|townhouse|building)\b/i.test(text)) extras.push(HOUSE);
  if (/\b(cocktail|margarita|martini|lime|lemon|salt rim)\b/i.test(text)) extras.push(DRINK);
  return [`${text}.`, ...extras, STYLE].join(" ").slice(0, MAX_PROMPT);
}

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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

    const aiRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: buildPrompt(positivePrompt), steps: 6 }),
      },
    );

    if (!aiRes.ok) {
      const text = await aiRes.text();
      console.error("Workers AI error", aiRes.status, text);
      return reply({ error: "Image generation failed", status: aiRes.status, detail: text.slice(0, 500) }, 502);
    }

    const data = await aiRes.json();
    const b64: string | undefined = data?.result?.image;

    if (!b64) {
      const snippet = JSON.stringify(data).slice(0, 500);
      console.error("No image in response", snippet);
      return reply({ error: "No image returned", detail: snippet }, 502);
    }

    return reply({ imageUrl: `data:image/jpeg;base64,${b64}`, width, height });
  } catch (err) {
    console.error("generate error", err);
    return reply({ error: "Unexpected error", detail: String(err).slice(0, 500) }, 500);
  }
});
