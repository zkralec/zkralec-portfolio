"""
Fonts for /lab/tiny-crew: for each look, the web subsets the page loads and the outlines of the
headline's glyphs, which letters.py turns into 3D letters. Both come from the same static instance,
so a model letter covers its HTML letter exactly.

    python fonts.py <folder with the original .ttf files> <repo root>

Needs fonttools[woff] and skia-pathops. The originals are from github.com/google/fonts, all under the
SIL Open Font License 1.1; the licenses are copied next to the subsets. Subsets are modified versions,
so they are renamed: two of the families reserve their names.
"""

import json
import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer

# The headlines that are built: every letter of them becomes a solid
HEADLINE = "Say when. I put AI to work."
NIGHT = HEADLINE + " Say hello."
# Set in the same face, but only on the page
TITLES = "Ticket Triage Endpoint Support Network Operations Identity & Access"
LATIN = "".join(map(chr, range(0x20, 0x7F))) + " ·–—‘’“”…"

# name, source, axes, new family name, characters, and characters that are not built
CUTS = [
    ("calibre-display", "hubot.ttf", {"wdth": 86, "wght": 600}, "Crew Calibre Display", HEADLINE),
    ("calibre-text", "hubot.ttf", {"wdth": 100, "wght": 450}, "Crew Calibre Text", LATIN),
    ("calibre-strong", "hubot.ttf", {"wdth": 100, "wght": 650}, "Crew Calibre Strong", LATIN),
    ("night-display", "bigshoulders.ttf", {"opsz": 72, "wght": 800}, "Crew Night Display", NIGHT, TITLES),
    ("night-text", "overpass.ttf", {"wght": 450}, "Crew Night Text", LATIN),
    ("night-strong", "overpass.ttf", {"wght": 700}, "Crew Night Strong", LATIN),
]


def rename(font, family):
    table = font["name"]
    for record in list(table.names):
        if record.nameID in (1, 3, 4, 6, 16, 17, 21, 22, 25):
            table.removeNames(nameID=record.nameID)
    for name_id, value in ((1, family), (3, family), (4, family), (6, family.replace(" ", ""))):
        table.setName(value, name_id, 3, 1, 0x409)
    table.setName("Regular", 2, 3, 1, 0x409)


def outlines(font, text):
    """Contours in em units, as lines and cubic or quadratic segments."""
    em = font["head"].unitsPerEm
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    result = {}
    for char in sorted(set(text) - {" "}):
        pen = DecomposingRecordingPen(glyphs)
        glyphs[cmap[ord(char)]].draw(pen)
        path = [[op, [[x / em, y / em] for x, y in points if (x, y) is not None]] for op, points in pen.value]
        result[char] = {"advance": glyphs[cmap[ord(char)]].width / em, "path": path}
    return result


def main():
    source, root = Path(sys.argv[1]), Path(sys.argv[2])
    out = root / "src/assets/lab/tiny-crew/fonts"
    out.mkdir(parents=True, exist_ok=True)
    faces = {}
    for name, file, axes, family, text, *more in CUTS:
        font = TTFont(source / file)
        if axes:
            font = instancer.instantiateVariableFont(font, axes)
        if name.endswith("display"):
            keep = [font.getBestCmap()[ord(c)] for c in set("".join([text, *more]))]
            removeOverlaps(font, keep)
            hhea = font["hhea"]
            em = font["head"].unitsPerEm
            faces[name.split("-")[0]] = {
                "ascent": hhea.ascent / em,
                "descent": hhea.descent / em,
                "glyphs": outlines(font, text),
            }
        options = subset.Options(flavor="woff2", layout_features=["kern", "mark", "mkmk", "ccmp"])
        options.name_IDs = ["*"]
        subsetter = subset.Subsetter(options)
        subsetter.populate(text="".join([text, *more]))
        subsetter.subset(font)
        rename(font, family)
        font.flavor = "woff2"
        target = out / f"{name}.woff2"
        font.save(target)
        print(f"{target.name:26} {target.stat().st_size / 1024:6.1f} KB")
    for file in ("hubot", "bigshoulders", "overpass"):
        shutil.copy(source / f"{file}-OFL.txt", out / f"{file}-OFL.txt")
    (root / "scripts/tiny-crew/glyphs.json").write_text(json.dumps(faces))


main()
