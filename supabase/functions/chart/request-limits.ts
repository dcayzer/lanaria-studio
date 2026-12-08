// ---- Request limits -------------------------------------------------------
// The engine is open to the app without sign-in, so it only accepts what the
// app sends: a picture inside the request, or one in Lanaria's own storage,
// at a canvas size no real piece needs to exceed.
export const MAX_COLOURS = 60;
export const MAX_STITCHES_PER_SIDE = 1000;
const MAX_IMAGE_CHARS = 12_000_000; // about 9 MB of picture
const OWN_STORAGE = /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/(?:sign|public)\/designs\//;

export function requestProblem(imageUrl: unknown, mesh: unknown, widthIn: unknown, heightIn: unknown): string | null {
  if (typeof imageUrl !== "string") return "The picture is missing.";
  if (imageUrl.length > MAX_IMAGE_CHARS) return "The picture is too large.";
  const ownStorage = OWN_STORAGE.test(imageUrl) &&
    new URL(imageUrl).host === new URL(Deno.env.get("SUPABASE_URL") ?? "https://invalid.supabase.co").host;
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(imageUrl) && !ownStorage) {
    return "The picture must come from Lanaria Studio.";
  }
  const m = Number(mesh), w = Number(widthIn), h = Number(heightIn);
  if (![m, w, h].every((v) => Number.isFinite(v) && v > 0)) return "The canvas size is not valid.";
  if (Math.round(w * m) > MAX_STITCHES_PER_SIDE || Math.round(h * m) > MAX_STITCHES_PER_SIDE) {
    return `Charts can be at most ${MAX_STITCHES_PER_SIDE} stitches on each side.`;
  }
  return null;
}
