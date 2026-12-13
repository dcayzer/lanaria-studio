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
  heritage:
    "Traditional European folk painting, like an antique hand-painted naive oil painting: lifelike proportions and natural form, soft modelled shading in several tones, rich muted heritage colours such as deep red, ochre, sage, navy and warm brown, careful detail in fur, feathers and foliage, warm and timeless. Plain ivory background, no stitch texture.",
  realistic:
    "Realistic painterly rendering: lifelike proportions, natural colours and convincing light and form, painted with a limited palette so each area reads as a few clear tones.",
};

export function artStyleText(id: unknown): string | null {
  if (typeof id !== "string" || !(id in ART_STYLES)) return null;
  return `${ART_STYLES[id]} ${CHARTABLE}`;
}
