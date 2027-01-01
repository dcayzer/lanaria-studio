// Generate an image from prompts using OpenAI's image model when an
// OPENAI_API_KEY secret is set, otherwise Cloudflare Workers AI.
// Returns { imageUrl } as a data URL the client can render directly.
//
// First choice is FLUX.2 [klein] 4B, which follows descriptions (such as where
// an object is worn or placed) more closely. flux-1-schnell is the fallback.
//
// Model constraints:
//  1. klein takes multipart form data: prompt, width, height (256-1920), and
//     up to four reference pictures input_image_0..3, each under 512 x 512.
//  2. schnell takes ONLY JSON prompt / steps / seed, reads about the first 256
//     tokens (so the subject MUST come first) and has a 2048 character limit.
//  3. Neither has a negative prompt. Naming unwanted things tends to draw them,
//     so negativePrompt is accepted but not sent.

import { ART_STYLE_LEAD, artStyleText } from "./art-styles.ts";
import { MESSAGES, release, reserve } from "./limits.ts";

const MAX_PROMPT = 2048;
const PRIMARY_MODEL = "flux-2-klein-9b"; // Trial; previous choice: flux-2-klein-4b
const FALLBACK_MODEL = "flux-1-schnell";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Lanaria's house style (Delaney, December 2026): every picture is drawn this
// way unless a style is chosen or the customer's own words ask for an antique
// or vintage look.
const STYLE = "Elegant vintage folk-art illustration in a refined, traditional European storybook style. Flat, muted heritage colours, clean rounded outlines, simplified natural proportions and minimal decorative shading. Timeless, sophisticated and slightly whimsical. Suitable for needlepoint, with clearly defined colour areas and no intricate or excessively small details. Plain ivory background, no stitch texture.";
// Words drawn into a picture cannot be stitched cleanly; the model adds them
// to scenes (signs, plaques, door lettering) unless told not to.
const NO_TEXT = "No text, letters, words, numbers or signage anywhere in the picture.";
// A monogram, initials or a cipher would be drawn as a letter, but lettering is
// added in the app in the customer's own font. The model is asked for the
// surround only, with its centre left open.
const LETTER_WORDS = /\b(monogram(?:med)?|initials?|ciphers?|letters?|lettering|alphabet)\b/i;
const EMPTY_CENTRE = "The centre is left as a plain empty space with nothing in it, no letter, initial or monogram.";
const HOUSE = "Symmetrical building with a front door, simple rectangular four-pane windows and one chimney.";
// Heritage paints most houses in brick, and courses of brick cannot be charted
// (Delaney, 1 Jan 2027). The walls and roof are described as plain colour
// instead, unless the customer names what the building is made of. What is not
// wanted is never named, because naming it makes the image model draw it.
const PLAIN_WALLS = "The walls are smooth painted plaster in one plain colour and the roof is one plain colour, each a single flat unbroken area.";
const BUILDING = /\b(?:(?:town|farm|guest|summer|dolls?['\u2019]?s? ?|light|boat|coach|school)?houses?|(?:our|my|the|new|first|family|country) home|cottages?|manors?|mansions?|villas?|ch[aâ]teaux?|rector(?:y|ies)|vicarages?|lodges?|palaces?|castles?|church(?:es)?|chapels?|schools?|pubs?|inns?|shops?|mills?|hotels?|buildings?)\b/i;
const MADE_OF = /\b(?:bricks?|brickwork|red[- ]?brick|stones?|stonework|sandstone|limestone|flint|cobbles?|cobbled|granite|marble|timber(?:ed)?|half[- ]timbered|tudor|wattle|thatch(?:ed)?|log|logs|wood(?:en)?|clapboard|weatherboard(?:ed)?|shingles?|shingled|slates?|tiles?|tiled|ivy|ivy-covered|gingerbread|straw|sticks)\b/i;
const DRINK = "Salt rim and citrus pith in cream, not pure white.";
const SIDE = "Side profile view, seen directly from the side.";
// Only when the user asks for it.
const SIDE_ASKED = /\b(side[- ]?(view|on|profile|facing)|(in|side) profile|profile view|(viewed |seen )?from the side)\b/i;
const WHOLE = "Full-length view of the entire subject from top to bottom, with space around it.";

// The model draws some objects in their usual place whatever it is told. These
// fixed rules reword only those cases, the same way every time. Everything else
// is sent exactly as typed.
const CROWN = "(?:crown|coronet|tiara|diadem|circlet)s?";
const GAP = "(?:(?!(?:with|and|wearing)\\b)[\\w-]+ )";
const OWNER = "(?:its|his|her|their|the)";
// Only the placement is reworded; the object is never described.
const CROWN_ON_NECK = new RegExp(
  `\\b(${CROWN}) (?:worn )?(?:on|upon|around|round|about) (${OWNER}) neck\\b`,
  "gi",
);
const BOW_ON_TAIL = new RegExp(
  `\\b((?:bow|ribbon)s? ${GAP}{0,2}?)(?:tied )?(?:on|upon|around|round|to) (${OWNER}) tail\\b`,
  "gi",
);
// The user asked for part of the subject, so do not demand all of it.
const PARTIAL = /\b(portrait|bust|close[- ]?up|headshot|head study|head and shoulders|head only|(head|face) of|[a-z]+'s (head|face))\b/i;

// Period words describe how a picture is drawn, not only its colours. Lines are
// kept bold and shading stepped so the result can still be charted.
const ANTIQUE = "Drawn as a 19th-century antique engraving, hand-tinted natural history plate: hand-drawn ink outline, lifelike proportions, shading in a few distinct tones, muted aged colours.";
const VINTAGE = "Drawn as a vintage early 20th-century lithograph book illustration: hand-drawn outline, gentle stepped shading, soft muted colours.";
const CHARTABLE = "Bold clear lines and distinct colour areas, no smooth gradients, no fabric or stitch texture.";
// A scene painted inside the canvas shape: the image model is given the shape
// as the transparent part of a mask (Delaney, 31 Dec 2026: a farmyard on a
// stocking lost most of its barn and animals to the outline).
const IN_SHAPE = "Paint the scene only inside the transparent area, which is the exact shape of the finished piece, and compose it for that shape: arrange the whole scene inside it, with the main subjects where the shape is widest and nothing important cut by its edge, and the sky and ground carrying on right up to the edge. Everything outside the shape stays plain white.";
// The same for FLUX, which takes no mask but can be shown the shape as a
// reference picture (image 0). The picture is still painted to every edge:
// the app trims it to the outline, so nothing is lost if the model paints a
// little past it.
const IN_SHAPE_GUIDE = "Image 0 is a plan of the finished piece: the grey silhouette is its exact shape, in the same position and proportions as this picture. Compose the scene for that silhouette: the main subjects sit well inside it, where it is widest, and nothing important touches or crosses its edge. Paint the whole picture as one continuous scene in its own colours, right to every edge, inside and outside the silhouette alike.";

/** The user's own words, without the style wording the app appends. */
function userWords(prompt: string): { words: string; appended: string } {
  const text = prompt.trim().replace(/["“”]/g, "");
  const cut = text.search(/, (single subject|flat painterly style)/);
  return cut > 0 ? { words: text.slice(0, cut), appended: text.slice(cut + 2) } : { words: text, appended: "" };
}

// Style and subject checks read the user's original words; "rewritten" only
// changes how the objects are described to the image model.
// inShape: true for a mask (OpenAI), "guide" for a reference picture (FLUX).
function buildPrompt(subject: string, rewritten?: string, artStyle?: unknown, composition?: unknown, inShape: boolean | "guide" = false): string {
  let text = subject.trim().replace(/["\u201C\u201D]/g, "");
  const original = userWords(text).words;
  // A style chosen in the picker wins over words in the description, so
  // "a Georgian townhouse" describes the building, not how it is drawn.
  const chosen = artStyleText(artStyle, inShape === true);
  // Without a chosen style, only words that name a drawing style switch it.
  // "Georgian" and "Victorian" usually describe the subject, so they no longer do.
  const period = chosen
    ? chosen
    : /\b(antique|heritage|engraving|engraved)\b/i.test(text)
    ? ANTIQUE
    : /\bvintage\b/i.test(text) ? VINTAGE : "";
  const muted = /\b(muted|faded|aged)\b/i.test(text);
  // The app appends modern style words that would override a period look.
  // The app appends modern style words that would override the house or a
  // period look, so they are always dropped.
  text = text.replace(/,\s*(flat painterly style|bold colour|limited harmonious palette)/gi, "");
  if (muted) text = text.replace(/,\s*bold colour/gi, "");
  const extras: string[] = [];
  if (text.includes(", single subject") && !PARTIAL.test(original)) extras.push(WHOLE);
  if (period) extras.push(period);
  // How a scene is laid out for the canvas shape it fills (scene-area.ts):
  // painted inside the shape when the model is given it, otherwise told in
  // words which parts will be trimmed.
  if (inShape === true) extras.push(IN_SHAPE);
  else if (typeof composition === "string" && composition.trim()) extras.push(composition.trim().slice(0, 600));
  if (inShape === "guide") extras.push(IN_SHAPE_GUIDE);
  if (muted) extras.push("Muted, faded palette.");
  if (/\b(house|cottage|manor|townhouse|building)\b/i.test(text)) extras.push(HOUSE);
  if (artStyle === "heritage" && BUILDING.test(original) && !MADE_OF.test(original)) extras.push(PLAIN_WALLS);
  if (/\b(margarita|salt(ed)?[- ]rim(med)?)\b/i.test(original)) extras.push(DRINK);
  if (LETTER_WORDS.test(original)) extras.push(EMPTY_CENTRE);
  // The drawing style goes straight after the user's own words, ahead of the
  // app's appended wording, so the model gives it weight.
  const cut = text.indexOf(", single subject");
  let first = cut > 0 ? text.slice(0, cut) : text;
  const rest = cut > 0 ? text.slice(cut + 2) : "";
  if (rewritten) first = rewritten;
  const lead = chosen && typeof artStyle === "string" ? ART_STYLE_LEAD[artStyle] : undefined;
  if (lead) first = `${lead} ${first}`;
  return [SIDE_ASKED.test(original) && SIDE, `${first}.`, ...extras, rest && `${rest}.`, period && !chosen ? CHARTABLE : period ? "" : STYLE, NO_TEXT]
    .filter(Boolean).join(" ").slice(0, MAX_PROMPT);
}

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Drops the words that ask for a letter; the surround they describe stays. */
export function withoutLetters(words: string): string | undefined {
  if (!LETTER_WORDS.test(words)) return undefined;
  const out = words
    .replace(/\b(?:with|and|featuring|showing|bearing|containing)\s+(?:an?\s+|the\s+|my\s+|our\s+)?(?:[\w-]+\s+)?(?:monogram|initials?|cipher|letters?|lettering)(?:\s+[A-Z]{1,3}\b)?/gi, "")
    // "letter A", "initials JR": the letters go too.
    .replace(/\b(?:letters?|initials?|lettering)(?:\s+[A-Z]{1,3}\b)?\s*/g, "")
    .replace(/\b(?:Letters?|Initials?|Lettering)(?:\s+[A-Z]{1,3}\b)?\s*/g, "")
    // "monogram crest" keeps the crest; a monogram on its own becomes the frame.
    .replace(/\b(?:monogram(?:med)?|ciphers?)\b(?=\s+(?!with\b|and\b|in\b|of\b)[a-z])\s*/gi, "")
    .replace(/\b(?:monogram(?:med)?|ciphers?|alphabet)\b/gi, "ornamental frame")
    .replace(/\b([Aa]) ornamental\b/g, "$1n ornamental")
    .replace(/\s{2,}/g, " ").replace(/\s+,/g, ",").replace(/^\s*(?:in|of)\s+/i, "frame of ").trim();
  return out || "ornamental frame";
}

/** Returns undefined (keep the user's words) unless one of the fixed rules applies. */
function placeObjects(words: string): string | undefined {
  const bare: string[] = [];
  let out = words.replace(CROWN_ON_NECK, "$1 worn around $2 neck");
  // Do not ask for a bare head or neck if the user puts something there.
  if (words.search(CROWN_ON_NECK) >= 0 && !/\b(head|hat|bonnet|helmet)\b/i.test(words)) bare.push("head bare");
  const bow = out.search(BOW_ON_TAIL) >= 0;
  out = out.replace(BOW_ON_TAIL, "$1tied around $2 tail");
  if (bow && !/\b(neck|collar|scarf|necklace)\b/i.test(words)) bare.push("neck bare");
  if (out === words && !bare.length) return undefined;
  return [out.replace(/[.\s]+$/, ""), ...bare].join(", ");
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

/** The standard size nearest a picture's proportions: square, portrait or landscape. */
export function standardSize(width: number, height: number): { width: number; height: number } {
  const a = width / height;
  return a < 0.8 ? { width: 1024, height: 1536 } : a > 1.25 ? { width: 1536, height: 1024 } : { width: 1024, height: 1024 };
}

/** A size the models take as it is: sides in 16s, 1:3 to 3:1, 655,360 to
 *  8,294,400 pixels. */
export function validSize(w: number, h: number): boolean {
  return w > 0 && h > 0 && w % 16 === 0 && h % 16 === 0 && w / h >= 1 / 3 && w / h <= 3 && w * h >= 655360 && w * h <= 8294400;
}

/** The size asked for, kept within what the models take (sides in 16s,
 *  1:3 to 3:1, 655,360 to 8,294,400 pixels); square when nothing is asked. */
export function requestedSize(width: unknown, height: unknown): { width: number; height: number } {
  const w = Number(width), h = Number(height);
  if (!(w > 0) || !(h > 0)) return { width: 1024, height: 1024 };
  const a = Math.min(3, Math.max(1 / 3, w / h));
  const px = Math.min(8294400, Math.max(655360, w * h));
  const r16 = (v: number) => Math.round(v / 16) * 16;
  let hh = r16(Math.sqrt(px / a)), ww = r16(hh * a);
  while (ww * hh < 655360) { hh += 16; ww = r16(hh * a); }
  return { width: ww, height: hh };
}

/** The size asked for, as FLUX takes it: sides in 16s from 256 to 1920, in
 *  the same proportions as near as those allow. */
export function fluxSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, 1920 / Math.max(width, height));
  const side = (v: number) => Math.min(1920, Math.max(256, Math.floor((v * k) / 16) * 16));
  return { width: side(width), height: side(height) };
}

/** A PNG sent as a data URL, as bytes; null if it is not one or is too big
 *  for the image model (4 MB). */
export function pngBytes(url: unknown): Uint8Array | null {
  if (typeof url !== "string") return null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) return null;
  const bin = atob(m[1]);
  if (bin.length > 4 * 1024 * 1024) return null;
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  // The PNG signature.
  if (out[0] !== 0x89 || out[1] !== 0x50 || out[2] !== 0x4e || out[3] !== 0x47) return null;
  return out;
}

/** Width and height from a PNG's header. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

/** A scene painted inside the shape: the model fills the transparent part of
 *  the mask (images/edits). */
async function callOpenAIInShape(
  key: string, model: string, prompt: string, size: string, image: Uint8Array, mask: Uint8Array,
): Promise<{ b64?: string; status?: number; detail?: string }> {
  try {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("size", size);
    form.append("quality", Deno.env.get("OPENAI_IMAGE_QUALITY") || "medium");
    form.append("n", "1");
    form.append("image", new Blob([image], { type: "image/png" }), "shape.png");
    form.append("mask", new Blob([mask], { type: "image/png" }), "mask.png");
    const res = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
    const text = await res.text();
    if (!res.ok) return { status: res.status, detail: text.slice(0, 500) };
    const b64 = JSON.parse(text)?.data?.[0]?.b64_json;
    return b64 ? { b64 } : { status: res.status, detail: text.slice(0, 500) };
  } catch (err) {
    return { detail: String(err).slice(0, 500) };
  }
}

async function callOpenAI(
  key: string,
  model: string,
  prompt: string,
  size = "1024x1024",
): Promise<{ b64?: string; status?: number; detail?: string }> {
  try {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        prompt,
        size,
        quality: Deno.env.get("OPENAI_IMAGE_QUALITY") || "medium",
        n: 1,
      }),
    });
    const text = await res.text();
    if (!res.ok) return { status: res.status, detail: text.slice(0, 500) };
    const b64 = JSON.parse(text)?.data?.[0]?.b64_json;
    return b64 ? { b64 } : { status: res.status, detail: text.slice(0, 500) };
  } catch (err) {
    return { detail: String(err).slice(0, 500) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Held until an image is delivered; returned to the user if anything fails.
  let held: number | undefined;
  try {
    const { positivePrompt, width: askedW, height: askedH, artStyle, composition, shapeImage, shapeMask, shapeRef } = await req.json();
    // The picture's shape: a scene is asked for in its canvas area's own
    // proportions, so it fills the shape with little trimmed off.
    const { width, height } = requestedSize(askedW, askedH);
    const standard = standardSize(width, height);

    if (!positivePrompt || typeof positivePrompt !== "string") {
      return reply({ error: "positivePrompt is required" }, 400);
    }

    const accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
    const apiToken = Deno.env.get("CLOUDFLARE_API_TOKEN");
    const openaiKey = Deno.env.get("OPENAI_API_KEY");
    if (!openaiKey && (!accountId || !apiToken)) {
      return reply({ error: "CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN is not configured" }, 500);
    }

    const reservation = await reserve(req);
    if (!reservation.ok) {
      return reply({ error: MESSAGES[reservation.code], code: reservation.code }, reservation.status);
    }
    held = reservation.id;

    const { words } = userWords(positivePrompt);
    const placed = placeObjects(words);
    const rewritten = withoutLetters(placed ?? words) ?? placed;
    if (rewritten) console.log("rewritten:", words, "=>", rewritten);
    const prompt = buildPrompt(positivePrompt, rewritten, artStyle, composition);
    // The canvas shape, when the app sends it: a picture and a mask of the
    // same size, the mask clear where the scene is painted.
    const guideImage = pngBytes(shapeImage), guideMask = pngBytes(shapeMask);
    const guideSize = guideImage && guideMask ? pngSize(guideImage) : null;
    const guide = guideImage && guideMask && guideSize
      && JSON.stringify(guideSize) === JSON.stringify(pngSize(guideMask))
      && validSize(guideSize.width, guideSize.height)
      ? { image: guideImage, mask: guideMask, ...guideSize }
      : null;
    // OpenAI's image model (the one behind ChatGPT Images) is used whenever an
    // OPENAI_API_KEY secret is set; Cloudflare stays as the fallback.
    if (openaiKey) {
      const oaModel = Deno.env.get("OPENAI_IMAGE_MODEL") || "gpt-image-2.5-flare";
      // A scene painted inside the canvas shape. If that cannot be done, the
      // scene is made as before, laid out in words for the shape.
      if (guide) {
        const shaped = buildPrompt(positivePrompt, rewritten, artStyle, composition, true);
        const fit = await callOpenAIInShape(openaiKey, oaModel, shaped, `${guide.width}x${guide.height}`, guide.image, guide.mask);
        if (fit.b64) {
          console.log("generated in shape with", oaModel);
          held = undefined;
          return reply({ imageUrl: `data:image/png;base64,${fit.b64}`, width: guide.width, height: guide.height, model: oaModel, inShape: true, remaining: reservation.remaining });
        }
        console.error("painting in the shape failed, making the scene as before", fit.status, fit.detail);
      }
      // Flare and Sunburst take any size within their limits; other models
      // only the standard three, so a refused size is asked again at the
      // nearest of those.
      let oa = await callOpenAI(openaiKey, oaModel, prompt, `${width}x${height}`);
      if (!oa.b64 && oa.status === 400 && (width !== standard.width || height !== standard.height)) {
        console.error("custom size refused, using", standard, oa.detail);
        oa = await callOpenAI(openaiKey, oaModel, prompt, `${standard.width}x${standard.height}`);
      }
      if (oa.b64) {
        console.log("generated with", oaModel);
        held = undefined;
        return reply({ imageUrl: `data:image/png;base64,${oa.b64}`, width, height, model: oaModel, remaining: reservation.remaining });
      }
      console.error("OpenAI image failed", oa.status, oa.detail);
      if (!accountId || !apiToken) {
        await release(held);
        held = undefined;
        return reply({ error: "Image generation failed", status: oa.status, detail: oa.detail }, 502);
      }
    }
    const run = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/`;
    const auth = { Authorization: `Bearer ${apiToken}` };
    const klein = (text: string, size: { width: number; height: number }, ref?: Uint8Array) =>
      callModel(`${run}${PRIMARY_MODEL}`, () => {
        const form = new FormData();
        form.append("prompt", text);
        form.append("width", String(size.width));
        form.append("height", String(size.height));
        if (ref) form.append("input_image_0", new Blob([ref], { type: "image/png" }), "shape.png");
        return { method: "POST", headers: auth, body: form };
      });

    // A scene with its canvas shape: FLUX is shown the shape (under 512 px,
    // as it requires) and paints at the scene's own proportions. If it
    // refuses, the scene is made as before.
    const refBytes = guide ? pngBytes(shapeRef) : null;
    const refSize = refBytes ? pngSize(refBytes) : null;
    const shapeGuide = refBytes && refSize && refSize.width < 512 && refSize.height < 512 ? refBytes : null;
    let result: { b64?: string; status?: number; detail?: string } = {};
    let inShape = false;
    let sent = standard;
    if (shapeGuide) {
      sent = fluxSize(width, height);
      result = await klein(buildPrompt(positivePrompt, rewritten, artStyle, composition, "guide"), sent, shapeGuide);
      inShape = !!result.b64;
      if (!result.b64) {
        console.error("FLUX with the shape failed, making the scene as before", result.status, result.detail);
        sent = standard;
      }
    }
    if (!result.b64) result = await klein(prompt, standard);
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
      await release(held);
      held = undefined;
      // Cloudflare's own daily allowance running out reads as today's limit.
      if (result.status === 429) return reply({ error: MESSAGES.daily, code: "daily" }, 429);
      return reply({ error: "Image generation failed", status: result.status, detail: result.detail }, 502);
    }
    console.log(inShape ? "generated in shape with" : "generated with", model);

    const mime = b64.startsWith("iVBOR") ? "image/png" : "image/jpeg";
    held = undefined;
    return reply({
      imageUrl: `data:${mime};base64,${b64}`, width: sent.width, height: sent.height, model,
      ...(inShape ? { inShape: true } : {}), remaining: reservation.remaining,
    });
  } catch (err) {
    console.error("generate error", err);
    if (held !== undefined) await release(held);
    return reply({ error: "Unexpected error", detail: String(err).slice(0, 500) }, 500);
  }
});
export { buildPrompt };
