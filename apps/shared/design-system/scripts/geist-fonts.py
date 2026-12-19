"""Issue #647: make the self-hosted Geist and Geist Mono files in src/assets/fonts from the `geist` npm package, and print the fallback metrics for base.css.

  uv run --no-project --with 'fonttools[woff]==4.69.1' python scripts/geist-fonts.py   (from apps/shared/design-system)

Each family is cut into the subsets Google Fonts served for it before (#647): `latin` (every page needs it, the portal preloads Geist's) and `ext` (latin-ext,
vietnamese, cyrillic and cyrillic-ext; plus symbols2 for Geist Mono), which a browser fetches only for a character in its unicode-range. The variable axis (100-900),
the default OpenType features and tabular figures (tnum) stay; the stylistic sets the portal never turns on go. The fallback metrics use next/font's method (next/dist/compiled/@next/font/dist/local/
get-fallback-metrics-from-font-file.js): size-adjust from the a-z average width against the local font (Arial; Courier New for Geist Mono), then ascent, descent and line gap divided by it.
"""
import json, pathlib, shutil, subprocess, tempfile
from fontTools import subset
from fontTools.ttLib import TTFont

VERSION = "1.10.0"
OUT = pathlib.Path(__file__).resolve().parent.parent / "src" / "assets" / "fonts"
LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"
LATIN_EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF"
VIETNAMESE = "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB"
CYRILLIC = "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116"
CYRILLIC_EXT = "U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F"
SYMBOLS2 = "U+2000-2001,U+2004-2008,U+200A,U+23B8-23BD,U+2500-259F"
# The a-z average width per em of each local fallback: Arial is next/font's DEFAULT_SANS_SERIF_FONT (934.51 / 2048); every Courier New glyph is 1229 / 2048.
ARIAL, COURIER_NEW = 934.5116279069767 / 2048, 1229 / 2048
FAMILIES = {
    "geist": ("geist-sans/Geist-Variable.woff2", [CYRILLIC_EXT, CYRILLIC, VIETNAMESE, LATIN_EXT], ARIAL),
    "geist-mono": ("geist-mono/GeistMono-Variable.woff2", [CYRILLIC_EXT, CYRILLIC, VIETNAMESE, LATIN_EXT, SYMBOLS2], COURIER_NEW),
}


def ranges(text: str) -> str:
    """A unicode-range list, merged and sorted, as CSS (`U+0000-00FF, U+0131`)."""
    points = set()
    for part in text.split(","):
        low, _, high = part.strip()[2:].partition("-")
        points.update(range(int(low, 16), int(high or low, 16) + 1))
    spans, start = [], None
    for point in sorted(points):
        if start is None: start = last = point
        elif point == last + 1: last = point
        else: spans.append((start, last)); start = last = point
    spans.append((start, last))
    return ", ".join(f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}" for a, b in spans)


def cut(source: pathlib.Path, target: pathlib.Path, unicodes: str) -> None:
    options = subset.Options(flavor="woff2", name_IDs=["*"], name_languages=["*"], notdef_outline=True)
    options.layout_features += ["tnum"]  # the default features (kerning, ligatures, marks) and the tabular figures of font-variant-numeric:tabular-nums
    font = TTFont(source, recalcTimestamp=False)  # the same bytes on every run
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=subset.parse_unicodes(unicodes.replace(",", " ")))
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)


def fallback(source: pathlib.Path, local_width: float) -> dict:
    font = TTFont(source)
    cmap, hmtx, head, hhea = font.getBestCmap(), font["hmtx"], font["head"], font["hhea"]
    widths = [hmtx[cmap[ord(char)]][0] for char in "aaabcdeeeefghiijklmnnoopqrrssttuvwxyz      "]
    size = sum(widths) / len(widths) / head.unitsPerEm / local_width
    percent = lambda value: f"{abs(value * 100):.2f}%"
    return {"size-adjust": percent(size), "ascent-override": percent(hhea.ascent / (head.unitsPerEm * size)),
            "descent-override": percent(hhea.descent / (head.unitsPerEm * size)), "line-gap-override": percent(hhea.lineGap / (head.unitsPerEm * size))}


def main() -> None:
    with tempfile.TemporaryDirectory() as temp:
        tarball = subprocess.run(["npm", "pack", f"geist@{VERSION}", "--silent"], cwd=temp, check=True, capture_output=True, text=True).stdout.strip()
        subprocess.run(["tar", "xzf", tarball], cwd=temp, check=True)
        package = pathlib.Path(temp) / "package"
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(package / "LICENSE.txt", OUT / "OFL.txt")
        report = {}
        for name, (file, extended, local_width) in FAMILIES.items():
            source = package / "dist" / "fonts" / file
            cut(source, OUT / f"{name}-latin.woff2", LATIN)
            cut(source, OUT / f"{name}-ext.woff2", ",".join(extended))
            report[name] = {"latin": ranges(LATIN), "ext": ranges(",".join(extended)), "fallback": fallback(source, local_width),
                            "bytes": {part: (OUT / f"{name}-{part}.woff2").stat().st_size for part in ("latin", "ext")}}
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
