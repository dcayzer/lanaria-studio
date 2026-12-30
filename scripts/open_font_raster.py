"""Second charting method for the open alphabets (used by gen_open_fonts.py for
fonts marked engine="v2").

What Delaney's hand fixes to the first eight alphabets showed the first method
got wrong, and what this one does instead:

- Hairlines broke into dotted fragments: every stroke of the letter keeps at
  least a one-stitch path along its centre line, so nothing breaks.
- Counters (the inside of o, e, a, B, D, O) closed up: the middle line of
  every enclosed space in the letter is kept open wherever doing so does not
  break a stroke.
- Clumps where strokes meet and doubled stair-steps on thin diagonals: a
  stitch added only to keep a stroke joined is taken away again if the stroke
  stays joined without it, so thin diagonals step one stitch at a time.
- Symmetric letters (A, H, O, V, W, X...) came out lopsided: a letter that is
  symmetric in the font is placed so its middle falls on a stitch or between
  two, and charted exactly symmetric.
- Stems fell across two columns half-filled: each letter is tried at eight
  positions across the grid and the one that charts closest to the font is
  kept; the whole font is tried at five heights the same way, so crossbars
  and serifs land on whole rows.

Built only from the font files in scripts/open-fonts-src/.
"""
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage.morphology import skeletonize

EIGHT = np.ones((3, 3), bool)


def render_hr(font, ch, top, bottom, stroke, S, dx=0.0, dy=0.0):
    """The letter as a fine bitmap, S pixels to a stitch, shifted by dx, dy
    pixels; the baseline at the bottom of row top-1 when dy is 0."""
    H = (top + bottom) * S
    l, t, r, b = font.getbbox(ch, anchor="ls", stroke_width=stroke)
    W = (int(r - l) // S + 5) * S
    im = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(im)
    d.text((2 * S - l + dx, top * S + dy), ch, fill=255, font=font, anchor="ls",
           stroke_width=stroke, stroke_fill=255)
    return np.asarray(im, dtype=float) / 255.0


def per_cell(a, S, fn="mean"):
    rows, cols = a.shape[0] // S, a.shape[1] // S
    a = a[: rows * S, : cols * S].reshape(rows, S, cols, S)
    return a.mean(axis=(1, 3)) if fn == "mean" else a.sum(axis=(1, 3))


def n_parts(g):
    return ndimage.label(g, structure=EIGHT)[1]


def simple(g, y, x):
    """Can (y, x) be taken away without splitting or joining anything: its
    stitched neighbours form one 8-connected group and its empty neighbours
    touching it side-on form one group."""
    p = np.pad(g, 1)[y: y + 3, x: x + 3].copy()
    p[1, 1] = 0
    if p.sum() == 0:
        return False
    if ndimage.label(p, structure=EIGHT)[1] != 1:
        return False
    bg = 1 - p
    bg[1, 1] = 1
    lab, _ = ndimage.label(bg)  # 4-connected
    touching = {lab[yy, xx] for yy, xx in ((1, 0), (0, 1), (2, 1), (1, 2)) if bg[yy, xx]}
    return len(touching) == 1


def neighbours(g, y, x):
    p = np.pad(g, 1)[y: y + 3, x: x + 3]
    return int(p.sum() - p[1, 1])


def holes_of(a):
    """Enclosed empty spaces of the fine bitmap (not joined to the edge)."""
    bg = a < 0.5
    lab, n = ndimage.label(bg)
    edge = set(np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    return np.isin(lab, [i for i in range(1, n + 1) if i not in edge])


def keep_pieces(g, ink, cov, S):
    lab, n = ndimage.label(ink, structure=EIGHT)
    for i in range(1, n + 1):
        piece = lab == i
        if piece.sum() < 0.12 * S * S:
            continue
        pc = per_cell(piece.astype(float), S)
        if (g.astype(bool) & (pc > 0.02)).any():
            continue
        y, x = np.unravel_index(int(np.argmax(pc)), pc.shape)
        g[y, x] = 1


def drop_nubs(g, cov):
    """A short weak run of one or two stitches poking out of the top or bottom
    of a much longer flat edge (the overshoot of a round letter caught by the
    grid) is taken away. A pointed top such as the apex of an A sits on a
    short run and stays."""
    h, w = g.shape
    for y in range(h):
        x = 0
        while x < w:
            if not g[y, x]:
                x += 1
                continue
            xs = x
            while x < w and g[y, x]:
                x += 1
            xe = x - 1
            n = xe - xs + 1
            if n > 2 or cov[y, xs: xe + 1].max() >= 0.6:
                continue
            lo, hi = max(0, xs - 1), min(w, xe + 2)
            for out, inn in ((y - 1, y + 1), (y + 1, y - 1)):
                if not (0 <= inn < h):
                    continue
                if 0 <= out < h and g[out, lo:hi].any():
                    continue
                if not g[inn, lo:hi].all():
                    continue
                a0 = lo
                while a0 > 0 and g[inn, a0 - 1]:
                    a0 -= 1
                a1 = hi - 1
                while a1 < w - 1 and g[inn, a1 + 1]:
                    a1 += 1
                if a1 - a0 + 1 >= n + 4 and xs - a0 >= 2 and a1 - xe >= 2:
                    g[y, xs: xe + 1] = 0
                    break


def chart_filled(a, S, thr):
    """Chart a filled letter from its fine bitmap. Returns (grid, error)."""
    cov = per_cell(a, S)
    g = (cov >= thr).astype(np.uint8)
    ink = a >= 0.5
    # every stroke keeps a path along its centre line
    sk = skeletonize(ink)
    skc = per_cell(sk.astype(float), S, "sum") >= 0.3 * S
    added = (skc & (g == 0) & (cov >= 0.08))
    g[added] = 1
    # take away added stitches that are not needed to keep strokes joined,
    # weakest first, never the end of a stroke
    order = sorted(zip(*np.nonzero(added)), key=lambda p: cov[p])
    for _ in range(2):
        for y, x in order:
            if g[y, x] and neighbours(g, y, x) >= 2 and simple(g, y, x):
                g[y, x] = 0
    # every separate piece of the letter (the dot of an i, a detached
    # flourish) keeps at least its strongest stitch
    keep_pieces(g, ink, cov, S)
    # keep counters open at their true width: a stitch mostly inside an
    # enclosed space, or on its middle line, is left empty wherever that does
    # not break a stroke (Delaney opened clogged counters by hand in the
    # first alphabets)
    H = holes_of(a)
    closed = 0.0
    if H.any():
        hl, hn = ndimage.label(H)
        for i in range(1, hn + 1):
            hole = hl == i
            if hole.sum() < 0.3 * S * S:
                continue
            hs = skeletonize(hole)
            hc = per_cell(hs.astype(float), S, "sum") >= 0.3 * S
            hcov = per_cell(hole.astype(float), S)
            cand = (g == 1) & ((hcov >= 0.45) | (hc & (hcov >= 0.25)))
            for y, x in sorted(zip(*np.nonzero(cand)), key=lambda p: -hcov[p]):
                before = n_parts(g)
                g[y, x] = 0
                if n_parts(g) != before:
                    g[y, x] = 1
            # how much of this space's middle line is still stitched over:
            # a closed counter or a filled-in hollow stroke costs heavily
            core = hc & (hcov >= 0.2)
            if core.any():
                closed += 3.0 * float((g[core] == 1).sum())
    drop_nubs(g, cov)
    err = float(np.abs(cov - g).sum()) + closed
    return g, err


def chart_mono(a, S, thr):
    """Chart a monoline script from its fine bitmap: one stitch along the
    centre line of every stroke. Returns (grid, error)."""
    sk = skeletonize(a >= 0.5)
    cnt = per_cell(sk.astype(float), S, "sum") / S
    g = (cnt >= thr).astype(np.uint8)
    # join any gaps the centre line crosses between cells
    weak = (cnt >= 0.05) & (g == 0)
    want = ndimage.label(skeletonize(per_cell(sk.astype(float), S, "sum") > 0), structure=EIGHT)[1]
    for y, x in sorted(zip(*np.nonzero(weak)), key=lambda p: -cnt[p]):
        if n_parts(g) <= want:
            break
        before = n_parts(g)
        g[y, x] = 1
        if n_parts(g) >= before:
            g[y, x] = 0
    g = skeletonize(g.astype(bool)).astype(np.uint8)
    keep_pieces(g, a >= 0.5, per_cell(a, S), S)
    # drop one-stitch spurs the thinning leaves at corners
    for _ in range(2):
        for y, x in zip(*np.nonzero(g)):
            if neighbours(g, y, x) == 1:
                p = np.pad(g, 1)[y: y + 3, x: x + 3].copy(); p[1, 1] = 0
                ny, nx = [int(v[0]) for v in np.nonzero(p)]
                yy, xx = y + ny - 1, x + nx - 1
                if neighbours(g, yy, xx) >= 3 and cnt[y, x] < 0.5:
                    g[y, x] = 0
    err = float(np.abs(np.minimum(cnt, 1) - g).sum())
    return g, err


def mirror_axis(a):
    """Where a letter is mirror-symmetric, the pixel column of its axis."""
    ink = a >= 0.5
    xs = np.nonzero(ink.any(axis=0))[0]
    if len(xs) == 0:
        return None
    x0, x1 = xs.min(), xs.max()
    m = ink[:, x0: x1 + 1]
    inter = (m & m[:, ::-1]).sum()
    union = (m | m[:, ::-1]).sum()
    if union and inter / union >= 0.9:
        return (x0 + x1 + 1) / 2.0
    return None


def symmetrise(g, axis_cells):
    """Make a grid exactly mirror-symmetric about axis_cells (a cell boundary
    when whole, a cell centre when .5), keeping a stitch where either side
    has one."""
    h, w = g.shape
    out = g.copy()
    for x in range(w):
        mx = int(round(2 * axis_cells - 1 - x))
        if 0 <= mx < w:
            out[:, x] = g[:, x] | g[:, mx]
    return out


def chart_letter(font, ch, top, bottom, stroke, S, thr, mono, dy):
    """Try the letter at eight positions across the grid (or, if it is
    symmetric, at the two that put its middle on a stitch or between two) and
    keep the one that charts closest to the font."""
    best = None
    base = render_hr(font, ch, top, bottom, stroke, S, 0, dy)
    axis = None if mono else mirror_axis(base)
    if axis is not None:
        cands = []
        for target in (0.0, S / 2.0):
            dx = (target - axis) % S
            if dx > S / 2:
                dx -= S
            cands.append(dx)
    else:
        cands = [k * S / 8.0 for k in range(-4, 4)]
    for dx in cands:
        a = render_hr(font, ch, top, bottom, stroke, S, dx, dy)
        g, err = (chart_mono if mono else chart_filled)(a, S, thr)
        if axis is not None:
            ax = (axis + dx) / S
            g = symmetrise(g, ax)
        if best is None or err < best[1]:
            best = (g, err)
    return best
