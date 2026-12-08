import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { requestProblem } from "./request-limits.ts";

Deno.env.set("SUPABASE_URL", "https://xursfpypryhdfuyshpve.supabase.co");
const png = "data:image/png;base64,iVBORw0KGgo=";

Deno.test("accepts what the app sends", () => {
  assertEquals(requestProblem(png, 18, 10, 12), null);
  assertEquals(requestProblem("https://xursfpypryhdfuyshpve.supabase.co/storage/v1/object/sign/designs/u/1.png?token=x", 13, 8, 8), null);
  assertEquals(requestProblem(png, 18, 55, 55), null); // 990 stitches a side
});

Deno.test("refuses pictures from anywhere else", () => {
  for (const url of [
    "https://example.com/a.png",
    "https://other.supabase.co/storage/v1/object/sign/designs/a.png",
    "https://xursfpypryhdfuyshpve.supabase.co/storage/v1/object/sign/chart-debug/a.png",
    "http://169.254.169.254/latest",
    "data:text/html;base64,AAAA",
    "",
  ]) assertEquals(requestProblem(url, 18, 10, 10) !== null, true, url);
});

Deno.test("refuses oversized or invalid canvases", () => {
  assertEquals(requestProblem(png, 18, 56, 10) !== null, true);
  assertEquals(requestProblem(png, 18, 10, 0) !== null, true);
  assertEquals(requestProblem(png, "x", 10, 10) !== null, true);
  assertEquals(requestProblem("data:image/png;base64," + "A".repeat(12_000_001), 18, 10, 10) !== null, true);
});
