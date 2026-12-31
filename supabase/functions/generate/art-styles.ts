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
  // The look of a traditional painted motif with shading a stitcher can
  // follow (Delaney, 25 Dec 2026: glossy wellies charted as a mass of
  // reflections and shadows). Matte, evenly lit, each colour in a few tones.
  heritage:
    "Painted as a traditional European storybook illustration, like a plate from an antique children's book or a Victorian card: graceful lifelike form, refined heritage colours, flat opaque matte gouache in soft even light. Each colour is painted in two or three clear tones only, a base with one darker and one lighter tone, laid as clean shapes with crisp edges. Matte surfaces without shine, gloss or reflections, and the subject sits on plain white without a cast shadow. Simple, elegant and timeless, with no washes, streaks, blending or speckled texture. Plain white background.",
  // Pattern: one small motif that the app repeats across the canvas, drawn
  // in the same flat graphic look as Graphic so every preview matches
  // (Delaney, 27 Dec 2026: pattern pictures came out as blocky stitch
  // examples). No mention of cross-stitch or a stitch count, which made the
  // model draw pixel art; the app sizes the motif to its detail.
  pattern:
    "Drawn as one small, simple motif in a modern flat vector graphic style, like a clean sticker or icon design: bold simplified shapes, smooth even outlines of one weight, flat solid colour fills with no shading, no gradients, no texture and no highlights, three or four distinct colours, sturdy shapes with no hairline strokes or fine detail, nearly symmetrical where the subject allows, shown once only and centred with generous empty space all round. Smooth curves, not pixel art. Plain white background.",
  // Scenes (Delaney, 31 Dec 2026): the look of a traditional hand-painted
  // canvas, leaning heritage rather than graphic, after the stockings she
  // likes (a woodland fox and hedgehog in snow, deer under a snowy pine, a
  // decorated tree with holly, a hunting scene). The scene fills the whole
  // picture, as it fills the whole canvas shape. Large areas are one calm
  // colour: graded bands across a sky chart as stripes ("bad WordArt from
  // 2003"). Shading is kept for the subjects, in painted patches that follow
  // their form, as a painted canvas does it. Nothing names needlepoint,
  // stitches or a canvas, which makes the model draw stitch texture or pixel
  // art, and nothing names an object to draw it for, which it would draw.
  scene:
    "A complete scene that fills the whole picture right to every edge, with no border, frame, margin, vignette or white space, and nothing floating on a plain background. Painted as a traditional storybook scene in opaque matte gouache: lifelike animals, trees and buildings drawn with care and character, in rich natural heritage colours and soft even light. Each large area (the sky, water, a field of snow or grass) is one calm colour, never a gradient and never a series of graded bands or stripes; any shadow on it is a soft painted shape, such as the shadow under a snowdrift. The subjects have crisp clean edges and are shaded in a few tones laid as distinct painted shapes that follow their form (the folds of a cloud, clumps of pine needles, an animal's fur, the side of a hill), not in stripes. Small details such as stars, snowflakes, berries or flowers may be scattered through the scene. Charming, elegant and timeless. No washes, streaks, sheen, texture or speckle.",
  realistic:
    "Realistic painterly rendering: lifelike proportions, natural colours and convincing light and form, painted with a limited palette so each area reads as a few clear tones.",
};

/** The scene style when the picture is painted inside the canvas shape (the
 *  image model is given the shape): the scene fills the shape, not the whole
 *  picture, and the rest stays plain. */
export const SCENE_IN_SHAPE = ART_STYLES.scene.replace(
  "A complete scene that fills the whole picture right to every edge, with no border, frame, margin, vignette or white space, and nothing floating on a plain background.",
  "A complete scene that fills the whole of the shape it is painted in, right up to its edge, with no border, frame, margin or vignette inside it.",
);

export function artStyleText(id: unknown, inShape = false): string | null {
  if (typeof id !== "string" || !(id in ART_STYLES)) return null;
  if (id === "scene" && inShape) return `${SCENE_IN_SHAPE} No fabric or stitch texture.`;
  // Graphic and Heritage carry their own outline and shading wording.
  const suffix = id === "classic" || id === "pattern" ? "Distinct colour areas, no fabric or stitch texture." : id === "heritage" || id === "scene" ? "No fabric or stitch texture." : CHARTABLE;
  return `${ART_STYLES[id]} ${suffix}`;
}

/** The medium named first, so a small image model gives the style most weight. */
export const ART_STYLE_LEAD: Record<string, string> = {
  classic: "Flat vector graphic illustration of",
  heritage: "Traditional storybook gouache illustration of",
  pattern: "Flat vector graphic illustration of a single small motif of",
  scene: "Traditional storybook gouache painting of",
};
