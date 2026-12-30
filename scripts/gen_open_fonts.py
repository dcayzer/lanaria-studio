"""Chart replacement fonts from openly licensed typefaces (SIL Open Font
License 1.1, or Apache License 2.0 for Homemade Apple).

Writes src/data/open-fonts.ts. These are NEW fonts, built only from the font
files in scripts/open-fonts-src/ (each with its OFL.txt). They never read or
change Delaney's hand-charted fonts in src/data/hand-charted-fonts.ts.

Run: python3 scripts/gen_open_fonts.py
"""
import json, string
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
from skimage.morphology import skeletonize
import open_font_raster as V2

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "open-fonts-src"
OUT = ROOT.parent / "src" / "data" / "open-fonts.ts"
S = 48  # pixels per stitch when rendering


def load(name, size, weight=None):
    f = ImageFont.truetype(str(SRC / name), size)
    if weight is not None:
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
    return f


def cap_px(font, ref):
    l, t, r, b = font.getbbox(ref, anchor="ls")
    return -t


def render(font, ch, top_rows, bottom_rows, stroke, thr, mono=False):
    """Render one character; return a 0/1 grid of top_rows+bottom_rows rows
    with the baseline at row index top_rows-1 (ink bottoms sit on it)."""
    H = (top_rows + bottom_rows) * S
    l, t, r, b = font.getbbox(ch, anchor="ls", stroke_width=stroke)
    W = int(r - l) + 4 * S
    im = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(im)
    d.text((2 * S - l, top_rows * S), ch, fill=255, font=font, anchor="ls",
           stroke_width=stroke, stroke_fill=255)
    a = np.asarray(im, dtype=float) / 255.0
    cols = W // S
    a = a[:, : cols * S]
    if mono:
        # monoline: follow the centre line of each stroke, one stitch wide
        sk = skeletonize(a > 0.5).astype(float)
        cnt = sk.reshape(top_rows + bottom_rows, S, cols, S).sum(axis=(1, 3))
        g = (cnt >= S * thr)
        return skeletonize(g).astype(int)
    cov = a.reshape(top_rows + bottom_rows, S, cols, S).mean(axis=(1, 3))
    g = (cov >= thr).astype(int)
    # keep thin strokes joined: a cell between two inked neighbours that the
    # outline still touches noticeably is filled
    weak = cov >= thr * 0.45
    for _ in range(2):
        n4 = np.zeros_like(g)
        n4[1:, :] += g[:-1, :]; n4[:-1, :] += g[1:, :]
        n4[:, 1:] += g[:, :-1]; n4[:, :-1] += g[:, 1:]
        lab_before = ndimage.label(g, structure=np.ones((3, 3)))[1]
        cand = weak & (g == 0) & (n4 >= 1)
        for y, x in zip(*np.nonzero(cand)):
            g2 = g.copy(); g2[y, x] = 1
            if ndimage.label(g2, structure=np.ones((3, 3)))[1] < lab_before:
                g = g2
                lab_before -= 1
    return g


def trim_cols(g):
    xs = np.nonzero(g.any(axis=0))[0]
    if len(xs) == 0:
        return g[:, :1]
    return g[:, xs.min(): xs.max() + 1]


def to_rows(g):
    return ["".join(str(int(v)) for v in row) for row in g]


def shadow(g):
    """Drop shadow in the second colour: one stitch right and one down."""
    h, w = g.shape
    out = np.zeros((h + 1, w + 1), int)
    out[:h, :w] = g
    sh = np.zeros_like(out)
    sh[1:, 1:] = g
    out[(sh == 1) & (out == 0)] = 2
    return out


def widen(g):
    """Add one stitch to each side of every stroke, but never close a gap of
    three stitches or fewer (the counter of an A, the notch at the top of X and
    Y): a cell is only added where the stroke beside it has open space at
    least three more stitches beyond it."""
    h, w = g.shape
    p = np.pad(g, ((0, 0), (3, 3)))
    out = g.copy()
    for y in range(h):
        for x in range(w):
            if g[y, x]:
                continue
            c = x + 3
            left = p[y, c - 1] and not p[y, c + 1] and not p[y, c + 2] and not p[y, c + 3]
            right = p[y, c + 1] and not p[y, c - 1] and not p[y, c - 2] and not p[y, c - 3]
            if left or right:
                out[y, x] = 1
    return out


def flowers(g, step=5):
    """Patchwork flowers: on a regular lattice every five stitches, wherever
    a five-by-five block is all stitched, open the four stitches around the
    centre so a small four-petal flower shows in the canvas colour."""
    h, w = g.shape
    out = g.copy()
    for y in range(2, h - 2):
        for x in range(2, w - 2):
            if y % step == step // 2 and x % step == step // 2 and g[y - 2:y + 3, x - 2:x + 3].all():
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    out[y + dy, x + dx] = 0
    return out


def inline(g, depth=3.0):
    """Inline lettering: an open line of canvas down the middle of every
    thick stroke, kept only where there are at least two stitches of thread
    on each side, so thin hairlines stay solid."""
    edt = ndimage.distance_transform_edt(np.pad(g, 1))[1:-1, 1:-1]
    sk = skeletonize(g.astype(bool))
    out = g.copy()
    out[sk & (edt >= depth)] = 0
    return out


def patchwork(g):
    """Patchwork lettering. Upright and slanted strokes are widened to about
    five stitches (one extra stitch either side; thin bars stay plain). Then
    one regular lattice runs through every letter: an open stitch every second
    row and every second column, kept only where it has stitched neighbours on
    all four sides. The stitches left between the open ones form a grid of
    small crosses, the reverse of an open-diamond fill, and because the
    lattice is shared the pattern lines up across a whole word."""
    g = widen(g)
    h, w = g.shape
    out = g.copy()
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if y % 2 == 1 and x % 2 == 1 and g[y, x] and g[y - 1, x] and g[y + 1, x] \
                    and g[y, x - 1] and g[y, x + 1] and g[y - 1, x - 1] and g[y - 1, x + 1] \
                    and g[y + 1, x - 1] and g[y + 1, x + 1]:
                out[y, x] = 0
    return out


# Letters redrawn by hand for the Homemade Apple scripts, where charting the
# font straight gave broken or unreadable shapes at this size. Each entry is
# the stitch rows (# = stitch) and which of those rows sits on the baseline.
SCRIPT_FIXES = {
    "n": ([
        ".#..###...",
        ".#.#...#..",
        ".##....#..",
        "#......#.#",
        "#.......#.",
    ], 4),
    "k": ([
        "......#..",
        ".....#.#.",
        "....#..#.",
        "....#.#..",
        "...#.#...",
        "...##....",
        "..##..##.",
        "..#..#..#",
        ".#.####..",
        ".#....#..",
        "#......##",
    ], 10),
    "e": ([
        "....##..",
        "...#..#.",
        "..#.##..",
        ".#......",
        "#.....#.",
        ".#####..",
    ], 5),
    "f": ([
        ".......##.",
        "......#..#",
        "......#.#.",
        ".....#.#..",
        ".....##...",
        "....#.....",
        "....#.....",
        "..######..",
        "...#......",
        "...#......",
        "..#.......",
        "..#.......",
        ".#........",
        ".#........",
        "#.........",
    ], 10),
    "j": ([
        ".....#",
        "......",
        "....#.",
        "....#.",
        "...#..",
        "...#..",
        "...#..",
        "..#...",
        "#.#...",
        ".#....",
    ], 5),
    "x": ([
        "#.#...#",
        "...#.#.",
        "....#..",
        "...#.#.",
        "..#...#",
    ], 4),
    "B": ([
        "..####...",
        ".#.#..#..",
        "#..#...#.",
        "...#...#.",
        "...#..#..",
        "...####..",
        "...#...#.",
        "..#.....#",
        "..#.....#",
        "..#....#.",
        ".#.####..",
    ], 10),
    "D": ([
        "..#####...",
        ".#.#...#..",
        "#..#....#.",
        "...#....#.",
        "...#....#.",
        "..#.....#.",
        "..#.....#.",
        "..#....#..",
        ".#....#...",
        "##..##....",
        "#.##......",
    ], 10),
    "F": ([
        "...#######",
        "..#...#...",
        ".#....#...",
        "......#...",
        ".....#....",
        "...#####..",
        ".....#....",
        "....#.....",
        "....#.....",
        "...#......",
        ".##.......",
    ], 10),
    "Q": ([
        "....###...",
        "...#...#..",
        "..#.....#.",
        ".#......#.",
        ".#......#.",
        "#.......#.",
        "#......#..",
        "#...#.#...",
        ".#...#....",
        "..###.#...",
        ".......##.",
    ], 10),
    "R": ([
        "..####.....",
        ".#.#..#....",
        "#..#...#...",
        "...#...#...",
        "...#..#....",
        "...####....",
        "...#.#.....",
        "..#...#....",
        "..#....#...",
        "..#.....#..",
        ".#.......##",
    ], 10),
    "S": ([
        ".....###.",
        "....#...#",
        "...#.....",
        "...#.....",
        "....#....",
        ".....##..",
        ".......#.",
        "........#",
        "........#",
        "#......#.",
        ".######..",
    ], 10),
    "T": ([
        ".#########",
        "#....#....",
        ".....#....",
        ".....#....",
        "....#.....",
        "....#.....",
        "....#.....",
        "...#......",
        "...#......",
        "#..#......",
        ".##.......",
    ], 10),
    "W": ([
        "#.........##",
        ".#.........#",
        ".#....#....#",
        ".#....#...#.",
        "..#...#...#.",
        "..#..#.#..#.",
        "..#..#.#.#..",
        "...#.#.#.#..",
        "...#.#..##..",
        "...##...#...",
        "....#...#...",
    ], 10),
}

# Posy Script letters redrawn by hand at Delaney's request (the charted
# originals were lumpy or unclear), plus dots on i and j.
POSY_FIXES = {
    "a": ([
        "..###...",
        ".#...#..",
        "#....#..",
        "#....#..",
        "#...##.#",
        ".###.##.",
    ], 5),
    "b": ([
        "...#...",
        "..#.#..",
        "..#.#..",
        "..##...",
        ".##....",
        ".#.##..",
        ".#...#.",
        "#....#.",
        "#....#.",
        "#...#..",
        ".###...",
    ], 10),
    "d": ([
        "......#.",
        "......#.",
        ".....#..",
        ".....#..",
        ".....#..",
        "..####..",
        ".#..#...",
        "#...#...",
        "#...#...",
        "#..##..#",
        ".##..##.",
    ], 10),
    "i": ([
        ".#..",
        "....",
        "..#.",
        "..#.",
        ".#..",
        ".#.#",
        "..#.",
    ], 6),
    "j": ([
        "....#.",
        "......",
        "....#.",
        "....#.",
        "....#.",
        "....#.",
        "...#..",
        "...#..",
        "...#..",
        "...#..",
        "#.#...",
        ".#....",
    ], 7),
    "k": ([
        "...#.....",
        "..#.#....",
        "..#.#....",
        "..##.....",
        ".##......",
        ".#...##..",
        ".#..#..#.",
        "#..####..",
        "#.#..#...",
        "#.....#.#",
        "#......#.",
    ], 10),
    "q": ([
        "..###...",
        ".#...#..",
        "#....#..",
        "#....#..",
        "#...##..",
        ".###.#..",
        ".....#..",
        ".....#..",
        ".....#.#",
        ".....##.",
    ], 5),
    "s": ([
        "....#..",
        "...#.#.",
        "..#....",
        "..#....",
        "...##..",
        "#....#.",
        ".####..",
    ], 6),
    "t": ([
        "...#...",
        "...#...",
        "..#....",
        "######.",
        "..#....",
        ".#.....",
        ".#.....",
        "#......",
        "#....#.",
        ".####..",
    ], 9),
    "w": ([
        ".#.......#",
        ".#...#...#",
        "#....#..#.",
        "#....#..#.",
        "#...#.#.#.",
        ".###...#..",
    ], 5),
    "x": ([
        ".##...#..",
        "#..#.#...",
        "....#....",
        "....#....",
        "...#.#..#",
        ".##...##.",
    ], 5),
    "z": ([
        "..####.",
        ".#...#.",
        "....#..",
        "...#...",
        "..##...",
        ".#..##.",
        ".....#.",
        ".....#.",
        ".#..#..",
        "..##...",
    ], 5),
    "G": ([
        "......###..",
        "....##...#.",
        "...#.....#.",
        "..#.....#..",
        ".#.........",
        ".#.........",
        "#....####..",
        "#.......#..",
        "#.......#..",
        "#.......#..",
        ".#.....#...",
        "..#...#....",
        "...###.....",
    ], 11),
    "D": ([
        "...######...",
        ".##..#....#.",
        "#....#.....#",
        "#....#.....#",
        ".#..#......#",
        "....#......#",
        "....#......#",
        "...#......#.",
        "...#......#.",
        ".###.....#..",
        "#..#....#...",
        "#...####....",
        ".###........",
    ], 11),
    "M": ([
        "....#.....#....",
        "...#.#...#.#...",
        "...#.#...#.#...",
        "..#...#.#..#...",
        "..#...#.#..#...",
        "..#....#...#...",
        ".#.....#...#...",
        ".#.........#...",
        ".#.........#...",
        "#..........#...",
        "#..........#...",
        "#...........#.#",
        "#............#.",
    ], 11),
    "N": ([
        "....#.......#",
        "...#.#......#",
        "...#.#......#",
        "..#...#.....#",
        "..#...#.....#",
        "..#....#....#",
        ".#.....#....#",
        ".#......#...#",
        ".#......#...#",
        "#........#..#",
        "#........#.#.",
        "#.........##.",
        "#............",
    ], 11),
}


def place_fix(fix, top, bottom):
    rows, base = fix
    w = max(len(r) for r in rows)
    g = np.zeros((top + bottom, w), int)
    for i, r in enumerate(rows):
        y = top - 1 - base + i
        for x, c in enumerate(r):
            if c == "#":
                g[y, x] = 1
    return g


V2_S = 32  # pixels per stitch for the second method
V2_DYS = (-8, -4, 0, 4, 8)  # heights tried for the whole font, in pixels


def v2_glyphs(spec, chars, dys):
    """Chart chars with the second method (open_font_raster.py), trying the
    whole font at each height in dys and keeping the closest overall."""
    probe = load(spec["file"], 200, spec.get("weight"))
    size = int(200 * spec["cap"] * V2_S / cap_px(probe, spec["ref"]))
    font = load(spec["file"], size, spec.get("weight"))
    best = None
    for dy in dys:
        out, tot = {}, 0.0
        for ch in chars:
            g, err = V2.chart_letter(font, ch, spec["top"], spec["bottom"], int(spec["stroke"] * V2_S),
                                     V2_S, spec["thr"], spec.get("mono", False), dy)
            out[ch] = g.astype(int)
            tot += err
        if best is None or tot < best[1]:
            best = (out, tot)
    return best[0]


def build(spec):
    if spec.get("engine") == "v2":
        return build_v2(spec)
    font_file, ref, cap_rows = spec["file"], spec["ref"], spec["cap"]
    probe = load(font_file, 200, spec.get("weight"))
    size = int(200 * cap_rows * S / cap_px(probe, ref))
    font = load(font_file, size, spec.get("weight"))
    top, bottom = spec["top"], spec["bottom"]
    glyphs = {}
    for ch in spec["chars"]:
        if ch in spec.get("fixes", {}):
            g = place_fix(spec["fixes"][ch], top, bottom)
        else:
            g = render(font, ch, top, bottom, int(spec["stroke"] * S), spec["thr"], spec.get("mono", False))
        if spec.get("effect") == "patchwork":
            g = patchwork(g)
        elif spec.get("effect") == "flowers":
            g = flowers(g)
        elif spec.get("effect") == "inline":
            g = inline(g)
        g = trim_cols(g)
        if spec.get("effect") == "shadow":
            g = shadow(g)
        glyphs[ch] = g
    # crop shared empty rows top and bottom so the box is as tight as the ink
    allrows = np.zeros(max(g.shape[0] for g in glyphs.values()), bool)
    for g in glyphs.values():
        allrows[: g.shape[0]] |= g.any(axis=1)
    r0 = int(np.nonzero(allrows)[0].min()); r1 = int(np.nonzero(allrows)[0].max())
    out = {ch: to_rows(g[r0: r1 + 1]) for ch, g in glyphs.items()}
    boxH = r1 - r0 + 1
    baseline = top - 1 - r0 + (1 if spec.get("effect") == "shadow" else 0)
    return {
        "id": spec["id"], "label": spec["label"], "boxH": boxH,
        "baseline": baseline, "colours": 2 if spec.get("effect") == "shadow" else 1,
        "coverage": spec["coverage"], "missing": "", "source": spec["source"],
        "glyphs": out,
    }


def effect(spec, g):
    if spec.get("effect") == "patchwork":
        g = patchwork(g)
    elif spec.get("effect") == "flowers":
        g = flowers(g)
    elif spec.get("effect") == "inline":
        g = inline(g)
    g = trim_cols(g)
    if spec.get("effect") == "shadow":
        g = shadow(g)
    return g


def build_v2(spec):
    """A font charted with the second method. With v2_chars, only those
    letters are charted again and they go into the box the first method gave
    the font (Sancreek: Delaney fixed its capitals by hand on that box)."""
    only = spec.get("v2_chars")
    if only:
        first = build({**spec, "engine": None})
        top_crop = spec["top"] - 1 - first["baseline"]
        new = v2_glyphs(spec, only, (0,))
        for ch, g in new.items():
            g = effect(spec, g)
            assert not g[:top_crop].any() and not g[top_crop + first["boxH"]:].any(), ch
            first["glyphs"][ch] = to_rows(g[top_crop: top_crop + first["boxH"]])
        return first
    glyphs = {ch: effect(spec, g) for ch, g in v2_glyphs(spec, spec["chars"], V2_DYS).items()}
    allrows = np.zeros(max(g.shape[0] for g in glyphs.values()), bool)
    for g in glyphs.values():
        allrows[: g.shape[0]] |= g.any(axis=1)
    r0 = int(np.nonzero(allrows)[0].min()); r1 = int(np.nonzero(allrows)[0].max())
    return {
        "id": spec["id"], "label": spec["label"], "boxH": r1 - r0 + 1,
        "baseline": spec["top"] - 1 - r0 + (1 if spec.get("effect") == "shadow" else 0),
        "colours": 2 if spec.get("effect") == "shadow" else 1,
        "coverage": spec["coverage"], "missing": "", "source": spec["source"],
        "glyphs": {ch: to_rows(g[r0: r1 + 1]) for ch, g in glyphs.items()},
    }


UP, LO, DG = string.ascii_uppercase, string.ascii_lowercase, string.digits
SPECS = [
    dict(id="open-script", label="Script", file="homemadeapple_HomemadeApple-Regular.ttf",
         ref="x", cap=7, top=16, bottom=7, stroke=0.0, thr=0.25, mono=True, chars=UP + LO, fixes=SCRIPT_FIXES,
         coverage="A-Z, a-z", source="Homemade Apple, Apache License 2.0"),
    dict(id="open-dainty-script", label="Dainty Script", file="sacramento_Sacramento-Regular.ttf",
         ref="x", cap=9, top=21, bottom=16, stroke=0.0, thr=0.25, mono=True, chars=UP + LO,
         coverage="A-Z, a-z", source="Sacramento by Astigmatic, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
    dict(id="open-posy-script", label="Posy Script", file="sendflowers_SendFlowers-Regular.ttf",
         ref="x", cap=7, top=16, bottom=7, stroke=0.0, thr=0.25, mono=True, chars=UP + LO, fixes=POSY_FIXES,
         coverage="A-Z, a-z", source="Send Flowers, SIL Open Font License 1.1"),
    # Bolder handwriting, charted with strokes one to two stitches wide.
    dict(id="open-quick-pen", label="Nothing You Could Do", file="nothingyoucoulddo_NothingYouCouldDo.ttf",
         ref="x", cap=8, top=19, bottom=9, stroke=0.0, thr=0.4, chars=UP + LO,
         coverage="A-Z, a-z", source="Nothing You Could Do by Kimberly Geswein, SIL Open Font License 1.1"),
    dict(id="open-caveat-bold", label="Caveat Bold", file="caveat_Caveat[wght].ttf", weight=700,
         ref="x", cap=8, top=19, bottom=9, stroke=0.0, thr=0.4, chars=UP + LO,
         coverage="A-Z, a-z", source="Caveat by Impallari Type, SIL Open Font License 1.1"),
    dict(id="open-felt-tip", label="Felt Tip Script", file="marckscript_MarckScript-Regular.ttf",
         ref="x", cap=8, top=19, bottom=9, stroke=0.0, thr=0.4, chars=UP + LO,
         coverage="A-Z, a-z", source="Marck Script by Denis Masharov, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
    dict(id="open-satisfy", label="Satisfy", file="satisfy_Satisfy-Regular.ttf",
         ref="x", cap=8, top=19, bottom=9, stroke=0.0, thr=0.4, chars=UP + LO,
         coverage="A-Z, a-z", source="Satisfy by Sideshow, Apache License 2.0"),
    # Batch chosen by Delaney on 13 Dec 2026. Fonts whose licence reserves
    # their name have working names here. engine="v2": charted again with the
    # second method (open_font_raster.py) on 30 Dec 2026 and checked by
    # Delaney in the alphabet fixer; the alphabets she had already fixed by
    # hand keep the first method so her fixes still sit on the letters she
    # fixed. The rest move to v2 as she checks them.
    dict(engine="v2", v2_chars=LO, id="open-sancreek", label="Sancreek", file="sancreek_Sancreek-Regular.ttf",
         ref="H", cap=15, top=19, bottom=6, stroke=0.0, thr=0.5, chars=UP + LO,
         coverage="A-Z, a-z", source="Sancreek by Vernon Adams, SIL Open Font License 1.1"),
    dict(engine="v2", id="open-sweetie", label="Sweetie Script", file="bonbon_Bonbon-Regular.ttf",
         ref="x", cap=10, top=24, bottom=10, stroke=0.0, thr=0.25, mono=True, chars=UP + LO,
         coverage="A-Z, a-z", source="Bonbon by Cyreal, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
    dict(id="open-syne-tactile", label="Syne Tactile", file="synetactile_SyneTactile-Regular.ttf",
         ref="x", cap=10, top=22, bottom=9, stroke=0.0, thr=0.3, chars=UP + LO,
         coverage="A-Z, a-z", source="Syne Tactile by Bonjour Monde and Lucas Descroix, SIL Open Font License 1.1"),
    dict(id="open-inline-serif", label="Inline Serif", file="ribeyemarrow_RibeyeMarrow-Regular.ttf",
         ref="H", cap=17, top=21, bottom=7, stroke=0.0, thr=0.35, chars=UP + LO,
         coverage="A-Z, a-z", source="Ribeye Marrow by Astigmatic, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
    dict(id="open-blackletter", label="Blackletter", file="unifrakturmaguntia_UnifrakturMaguntia-Book.ttf",
         ref="x", cap=12, top=24, bottom=8, stroke=0.0, thr=0.5, chars=UP + LO,
         coverage="A-Z, a-z", source="UnifrakturMaguntia by J. Wust, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
    dict(id="open-hairline-serif", label="Hairline Serif", file="almendradisplay_AlmendraDisplay-Regular.ttf",
         ref="H", cap=17, top=22, bottom=8, stroke=0.0, thr=0.2, chars=UP + LO,
         coverage="A-Z, a-z", source="Almendra Display by Ana Sanfelippo, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
    dict(id="open-inline-didone", label="Inline Didone", file="abrilfatface_AbrilFatface-Regular.ttf",
         ref="H", cap=24, top=27, bottom=9, stroke=0.0, thr=0.5, chars=UP + LO, effect="inline",
         coverage="A-Z, a-z", source="Abril Fatface by TypeTogether, SIL Open Font License 1.1"),
    dict(engine="v2", id="open-copperplate", label="Copperplate", file="playfairdisplay_PlayfairDisplay-Italic[wght].ttf",
         weight=800, ref="H", cap=17, top=22, bottom=11, stroke=0.06, thr=0.48, chars=UP + LO + DG,
         coverage="A-Z, a-z, 0-9", source="Playfair Display Italic, SIL Open Font License 1.1"),
    dict(id="open-shadow-serif", label="Shadow Serif", file="playfairdisplay_PlayfairDisplay[wght].ttf",
         weight=700, ref="H", cap=15, top=17, bottom=3, stroke=0.15, thr=0.42, chars=UP,
         effect="shadow", coverage="A-Z", source="Playfair Display, SIL Open Font License 1.1"),
    dict(engine="v2", id="open-gingham-block", label="Gingham Block Letters", file="arvo_Arvo-Bold.ttf",
         ref="H", cap=15, top=17, bottom=2, stroke=0.0, thr=0.7, chars=UP,
         effect="patchwork", coverage="A-Z", source="Arvo, SIL Open Font License 1.1"),
    dict(engine="v2", id="open-patchwork-flower", label="Patchwork Flower Serif", file="ultra_Ultra-Regular.ttf",
         ref="H", cap=21, top=23, bottom=2, stroke=0.0, thr=0.5, chars=UP,
         effect="flowers", coverage="A-Z", source="Ultra, Apache License 2.0"),
    # Added on 30 Dec 2026 at Delaney's request, charted with the second
    # method. Stoke's licence reserves its name, so it has a working name.
    # Checked by Delaney in the alphabet fixer on 30 Dec 2026.
    dict(engine="v2", id="open-flared-serif", label="Flared Serif", file="stoke_Stoke-Regular.ttf",
         ref="H", cap=17, top=22, bottom=10, stroke=0.0, thr=0.45, chars=UP + LO + DG,
         coverage="A-Z, a-z, 0-9", source="Stoke by Sorkin Type, SIL Open Font License 1.1 (charted, renamed as the licence requires)"),
]


def main():
    import sys
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(max_workers=2) as ex:
        fonts = list(ex.map(build, SPECS))
    lines = [
        "// GENERATED by scripts/gen_open_fonts.py -- do not hand-edit.",
        "// Replacement alphabets charted from openly licensed fonts (SIL Open Font",
        "// License 1.1 or Apache License 2.0; licence files in scripts/open-fonts-src/). Built only from",
        "// those font files, never from any other chart.",
        'import type { HandFont } from "./hand-charted-fonts";',
        "",
        "export const OPEN_FONTS: (HandFont & { source: string })[] = " + json.dumps(fonts, indent=1) + ";",
        "",
    ]
    OUT.write_text("\n".join(lines))
    for f in fonts:
        print(f["id"], "boxH", f["boxH"], "baseline", f["baseline"], len(f["glyphs"]), "glyphs")


if __name__ == "__main__":
    main()
