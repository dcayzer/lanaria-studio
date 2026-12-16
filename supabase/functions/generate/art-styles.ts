// Drawing styles a customer can pick. Each replaces the house style wording
// and is written to keep the picture chartable: clear outlines, a limited set
// of distinct colours, and shading in steps rather than smooth blends.
// The ids are shared with the app (src/lib/art-styles.ts).

const CHARTABLE = "Clear outlines and distinct colour areas, shading in a few separate tones rather than smooth gradients, no fabric or stitch texture.";

export const ART_STYLES: Record<string, string> = {
  preppy:
    "Bold graphic illustration in a coastal preppy style: saturated colours such as hot pink, kelly green, true red, cobalt and citron, confident clean outlines, flat colour fills, cheerful and playful.",
  botanical:
    "Drawn as a botanical illustration plate: true-to-nature form, fine ink outline, natural colours, gentle shading in a few distinct tones, on a plain pale background.",
  whimsical:
    "Whimsical storybook illustration: charming, slightly naive shapes, friendly character, soft cheerful colours and simple outlines.",
  vintage:
    "Drawn as a vintage early 20th-century lithograph book illustration: hand-drawn outline, gentle stepped shading, soft muted colours.",
  folk:
    "Folk art style: flat stylised shapes, symmetrical decorative motifs, simple bold outlines, rich traditional colours such as deep red, ochre, forest green and navy, like hand-painted Scandinavian folk art.",
  ornate:
    "Ornate heritage design: rich decorative detail, scrolling leaves and flourishes, symmetrical arrangement, jewel tones with gold accents, in the manner of Arts and Crafts and Baroque textiles.",
  popart:
    "Pop art style: bold black outlines, flat areas of bright primary colour, high contrast, graphic and punchy, like a 1960s pop art screen print.",
  // "Graphic" in the app (id kept as classic so saved designs still match).
  classic:
    "Drawn as a modern flat vector graphic, like a clean sticker or icon design: bold simplified shapes, smooth even outlines of one weight, flat solid colour fills with no shading, no gradients, no texture and no highlights, very little fine detail, friendly and easy to read at a glance. Plain white background.",
  heritage:
    "Painted as a richly detailed traditional European watercolour and gouache illustration, like an antique Victorian Christmas card or a plate from an old storybook: layered painterly brushwork, realistic texture and form, soft natural light and shading in many tones, abundant fine hand-painted detail, no heavy outlines, elegant, luxurious and timeless. Plain white background.",
  // Pattern: one small motif that the app repeats across the canvas.
  pattern:
    "Drawn as one tiny, very simple stylised motif for a cross-stitch sampler, like a single little flower or sprig from a traditional sampler, simple enough to be stitched in about fourteen stitches: a few bold chunky shapes only, each a solid flat colour, three or four strong distinct colours, thick simple stem, no thin lines, no fine detail, no shading, nearly symmetrical, shown once only and centred with generous empty space all round. Plain white background.",
  realistic:
    "Realistic painterly rendering: lifelike proportions, natural colours and convincing light and form, painted with a limited palette so each area reads as a few clear tones.",
};

export function artStyleText(id: unknown): string | null {
  if (typeof id !== "string" || !(id in ART_STYLES)) return null;
  // Graphic and Heritage carry their own outline and shading wording.
  const suffix = id === "classic" || id === "pattern" ? "Distinct colour areas, no fabric or stitch texture." : id === "heritage" ? "No fabric or stitch texture." : CHARTABLE;
  return `${ART_STYLES[id]} ${suffix}`;
}

/** The medium named first, so a small image model gives the style most weight. */
export const ART_STYLE_LEAD: Record<string, string> = {
  classic: "Flat vector graphic illustration of",
  heritage: "Antique watercolour and gouache painting of",
  pattern: "A single small stylised sampler motif of",
};

/** App wording that pulls every picture towards a simple flat drawing. */
export const SIMPLIFYING = /,\s*(clean simple edges|strong silhouette|designed for needlepoint charting|simplified into clear bands and shapes)/gi;
