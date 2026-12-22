"""Three pixel font files, built from drawings in text files. `umm-dev pixel-font` runs this.

`small.txt` is the text face: 7 rows of capital, 5 of small letter and 2 under the line, on a 10 row
em, so one drawn pixel is a tenth of the font's size (20 px of type is a 2 px pixel). It gives two
weights: 400 as drawn, and 800 with each pixel drawn twice as wide, as a 16-bit console game made its
bold. Doubling fills in a letter whose strokes stand a pixel apart, so those are drawn, in
`small-bold.txt`. `tall.txt` is the heading and number face: 12 rows of capital on a 20 row em; its
small letters are its capitals.

A drawing is the character on a line of its own, its rows (`#` ink, `.` nothing), then a blank line.
The outlines are rectangles on the pixel grid, so at a whole number of screen pixels a row the edges
fall on the screen's own and nothing is blurred.

Needs fonttools and brotli, and Pillow for --sheet. The same drawings give the same bytes.
"""

import argparse
import sys
from pathlib import Path

try:
    import brotli  # noqa: F401  (fonttools packs a woff2 with it)
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen
except ImportError as e:
    sys.exit(f"needs {e.name}: python -m pip install fonttools brotli")

HERE = Path(__file__).parent
UNIT = 100  # font units a drawn pixel
SMALL = {"cap": 7, "em": 10, "space": 3}
TALL = {"cap": 12, "em": 20, "space": 4}


def above(cap, em):
    """Rows over the baseline: the capital sits in the middle of the em, so a line box centres the
    word by eye."""
    return (em + cap) // 2


def read(file, cap, em, **_):
    """The drawings by character. A row's own character is `#` or `.`, so a lone `#` or `.` is told
    from a row by where it stands: first after a blank line."""
    glyphs, ch = {}, None
    try:
        lines = Path(file).read_text(encoding="utf-8").splitlines()
    except OSError as e:
        sys.exit(f"{file}: {e.strerror}")
    for line in lines:
        if ch is None:
            if line:
                ch = line
                if len(ch) != 1:
                    sys.exit(f"{file}: {ch!r} is not one character (a blank line inside a drawing?)")
                if ch in glyphs:
                    sys.exit(f"{file}: {ch!r} is drawn twice")
                glyphs[ch] = []
        elif line == "":
            ch = None
        else:
            glyphs[ch].append(line)
    most = cap + em - above(cap, em)
    for c, rows in glyphs.items():
        if len({len(r) for r in rows}) != 1:
            sys.exit(f"{file}: {c!r} is uneven: {rows}")
        if set("".join(rows)) - {"#", "."}:
            sys.exit(f"{file}: {c!r} has a mark that is not # or .")
        if len(rows) > most:
            sys.exit(f"{file}: {c!r} is {len(rows)} rows, and {most} fit on a line")
    return glyphs


def bold(rows):
    """Each pixel twice as wide."""
    return ["".join("#" if "#" in (a, b) else "." for a, b in zip(r + ".", "." + r)) for r in rows]


def outline(rows, cap):
    """Rectangles: each row's runs, joined down the rows while they match."""
    pen = TTGlyphPen(None)
    open_, boxes = {}, []
    for y, r in enumerate([*rows, "." * len(rows[0])]):
        runs, x = set(), 0
        while x < len(r):
            if r[x] == "#":
                x0 = x
                while x < len(r) and r[x] == "#":
                    x += 1
                runs.add((x0, x))
            else:
                x += 1
        for run in sorted(k for k in open_ if k not in runs):
            boxes.append((*run, open_.pop(run), y))
        for run in sorted(runs):
            open_.setdefault(run, y)
    for x0, x1, y0, y1 in boxes:
        a, b, t, u = x0 * UNIT, x1 * UNIT, (cap - y0) * UNIT, (cap - y1) * UNIT
        pen.moveTo((a, u))
        pen.lineTo((a, t))
        pen.lineTo((b, t))
        pen.lineTo((b, u))
        pen.closePath()
    return pen.glyph()


def build(out, family, weight, drawings, digit, cap, em, space, caps_only=False):
    names, cmap, glyphs, widths = [".notdef", "space"], {32: "space", 160: "space"}, {}, {}
    glyphs[".notdef"] = outline(["#" * 4] + ["#..#"] * (cap - 2) + ["#" * 4], cap)
    glyphs["space"] = TTGlyphPen(None).glyph()
    widths[".notdef"], widths["space"] = 5 * UNIT, space * UNIT
    for ch, rows in drawings.items():
        w = len(rows[0])
        if ch in "0123456789" and w != digit:
            sys.exit(f"{family} {weight}: {ch!r} is {w} wide; a digit is {digit}, so a clock holds still")
        n = f"u{ord(ch):04X}"
        names.append(n)
        cmap[ord(ch)] = n
        if caps_only and ch.isalpha():
            cmap[ord(ch.lower())] = n
        glyphs[n] = outline(rows, cap)
        widths[n] = (w + 1) * UNIT
    # Typographer's quotes are the plain ones, unless they are drawn.
    for a, b in (("\u2019", "'"), ("\u2018", "'"), ("\u201c", '"'), ("\u201d", '"')):
        if ord(b) in cmap:
            cmap.setdefault(ord(a), cmap[ord(b)])
    fb = FontBuilder(em * UNIT, isTTF=True)
    fb.setupGlyphOrder(names)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    glyf = fb.font["glyf"]
    fb.setupHorizontalMetrics(
        {n: (widths[n], glyf[n].xMin if glyf[n].numberOfContours else 0) for n in names}
    )
    up = above(cap, em) * UNIT
    down = em * UNIT - up
    fb.setupHorizontalHeader(ascent=up, descent=-down)
    fb.setupNameTable({"familyName": family, "styleName": "Bold" if weight > 500 else "Regular"})
    fb.setupOS2(
        sTypoAscender=up, sTypoDescender=-down, sTypoLineGap=0, usWinAscent=up, usWinDescent=down,
        version=4, usWeightClass=weight, sCapHeight=cap * UNIT, sxHeight=5 * UNIT, fsSelection=0x80 | 0x40,
    )
    fb.setupPost()
    fb.font.flavor = "woff2"
    # A fixed date, so a rebuild with the same drawings is the same file.
    fb.font["head"].created = fb.font["head"].modified = 3849120000
    fb.font.recalcTimestamp = False
    out.parent.mkdir(parents=True, exist_ok=True)
    fb.save(out)
    print(f"{out.name}: {len(names)} glyphs, {out.stat().st_size} bytes")


def sheet(file, small, heavy, tall, text):
    """Every face on one picture, three screen pixels to a drawn one."""
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        sys.exit("--sheet needs Pillow: python -m pip install pillow")
    signs = " ".join(c for c in small if not c.isascii())
    lines = []
    for face, m in ((small, SMALL), (heavy, SMALL), (tall, TALL)):
        lines += [(face, m, t) for t in text]
        lines.append((face, m, "0123456789 " + " ".join(c for c in face if c in "!?&%+$#:;.,()/'\"")))
        if face is not tall and signs:
            lines.append((face, m, signs))
    wide = 0
    for face, m, t in lines:
        wide = max(wide, sum(len(g[0]) + 1 if (g := pick(face, c)) else m["space"] for c in t))
    im = Image.new("RGB", (wide + 12, sum(m["cap"] + 7 for _, m, _ in lines) + 6), "#283038")
    d, y = ImageDraw.Draw(im), 6
    for face, m, t in lines:
        x = 6
        for ch in t:
            rows = pick(face, ch)
            if not rows:
                x += m["space"]
                continue
            for col, by in (("#101020", 1), ("#f8f8f8", 0)):
                for j, r in enumerate(rows):
                    for i, c in enumerate(r):
                        if c == "#":
                            d.point((x + i + by, y + j + by), col)
            x += len(rows[0]) + 1
        y += m["cap"] + 7
    file.parent.mkdir(parents=True, exist_ok=True)
    im.resize((im.width * 3, im.height * 3), Image.NEAREST).save(file)
    print(f"{file.name}: the sheet")


def pick(face, ch):
    return face.get(ch) or face.get(ch.upper())


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--family", required=True)
    p.add_argument("--slug", required=True)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--small")
    p.add_argument("--bold")
    p.add_argument("--tall")
    p.add_argument("--sheet", type=Path)
    p.add_argument("--text", action="append")
    a = p.parse_args()

    # A game's drawings are laid over the kit's: the same character replaces, a new one is added.
    own = read(a.small, **SMALL) if a.small else {}
    small = {**read(HERE / "small.txt", **SMALL), **own}
    drawn = {c: r for c, r in read(HERE / "small-bold.txt", **SMALL).items() if c not in own}
    if a.bold:
        drawn.update(read(a.bold, **SMALL))
    heavy = {**{c: bold(r) for c, r in small.items()}, **drawn}
    tall = {**read(HERE / "tall.txt", **TALL), **(read(a.tall, **TALL) if a.tall else {})}

    build(a.out / f"{a.slug}-small-400.woff2", f"{a.family} Small", 400, small, 4, **SMALL)
    build(a.out / f"{a.slug}-small-800.woff2", f"{a.family} Small", 800, heavy, 5, **SMALL)
    build(a.out / f"{a.slug}-tall.woff2", f"{a.family} Tall", 800, tall, 8, **TALL, caps_only=True)
    if a.sheet:
        text = a.text or ["The quick brown fox jumps over a lazy dog", "Drum more swarms"]
        sheet(a.sheet, small, heavy, tall, text)


if __name__ == "__main__":
    main()
