// deno test -A --no-check supabase/functions/generate/test-plain-walls.ts
// A Heritage building has plain walls unless the customer says what it is
// built of (Delaney, 1 Jan 2027: Heritage houses always came out in brick).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
(Deno as unknown as { serve: unknown }).serve = () => {};
const { buildPrompt } = await import("./index.ts");
const APP = ", single subject, flat painterly style";
const plain = (words: string, style = "heritage") => buildPrompt(words + APP, undefined, style).includes("smooth painted plaster");

Deno.test("a Heritage building is given plain walls and a plain roof", () => {
  for (const w of ["a house", "Georgian house", "a pretty country cottage with roses", "a farmhouse", "townhouses in a row", "the village church", "our home in the Cotswolds", "a château", "a doll's house"]) assert(plain(w), w);
});
Deno.test("what the customer asks for wins", () => {
  for (const w of ["a red brick house", "Cotswold stone cottage", "a thatched cottage", "a half-timbered Tudor inn", "log cabin house", "a house with a slate roof"]) assert(!plain(w), w);
});
Deno.test("nothing else changes: other subjects, and other styles", () => {
  for (const w of ["a duck", "a greenhouse", "a tulip", "a housefly", "a home run baseball"]) assert(!plain(w), w);
  for (const s of ["classic", "scene", "pattern"]) assert(!plain("a house", s), s);
});
Deno.test("the picture model is never told about brick unless the customer is", () => {
  const p = buildPrompt("a Georgian house" + APP, undefined, "heritage");
  assertEquals(/brick|block|tile/i.test(p), false);
});
