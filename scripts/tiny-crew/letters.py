"""
The headline's letters as solids, one file per look: python letters.py <repo root> [look ...]
Units are ems. A letter stands on y = 0 with its front face at z = 0 and its body behind it, so that
scaled by the font size it covers the page's own letter exactly.
"""

import sys
from pathlib import Path

import numpy as np

from bin import Bin
from glyphs import FACES, cap, flatten, offset, sweep


def outset(contours, amount):
    return [(offset(c, amount), sharp, hole) for c, sharp, hole in contours]


def calibre(out):
    """Applied steel letters: a mirror face, a wide polished bevel and a grained flank on a small foot."""
    file = Bin()
    bevel, depth = 0.015, 0.2
    for char, glyph in FACES["calibre"]["glyphs"].items():
        contours = flatten(glyph["path"], np.radians(4))
        node = file.node(char, advance=glyph["advance"])
        file.prim(node, "face", *cap(outset(contours, -bevel), 0, True))
        front, side, back = sweep(contours, [(-bevel, 0), (0, -bevel), (0, -depth + bevel), (-bevel, -depth)])
        file.prim(node, "bevel", *(np.concatenate(pair) for pair in zip(front, back)))
        file.prim(node, "side", *side)
        file.prim(node, "face", *cap(outset(contours, -bevel), -depth, False))
        if char == "i":
            every = np.concatenate([c for c, _, _ in contours])
            stem = every[every[:, 1] < 0.5]
            file.prim(node, "bevel", *pin((stem[:, 0].min() + stem[:, 0].max()) / 2, 0.45, 0.66, -depth / 2, 0.011))
    file.save(out / "calibre-letters.bin")


def night(out):
    """Buildings: a glazed front set back in a slim frame, flanks with windows of their own, a flat back."""
    file = Bin()
    frame, reveal, depth = 0.0155, 0.02, 0.23
    for char, glyph in FACES["night"]["glyphs"].items():
        contours = flatten(glyph["path"], np.radians(6))
        node = file.node(char, advance=glyph["advance"])
        file.prim(node, "glass", *cap(outset(contours, -frame), -reveal, True))
        profile = [(-frame, -reveal), (-frame, 0), (-0.003, 0), (0, -0.003), (0, -0.02), (0, -depth)]
        walls = sweep(contours, profile)
        file.prim(node, "frame", *(np.concatenate(pair) for pair in zip(*walls[:4])))
        file.prim(node, "side", *walls[4])
        file.prim(node, "frame", *cap(contours, -depth, False))
        if char == "i":
            every = np.concatenate([c for c, _, _ in contours])
            stem = every[every[:, 1] < 0.62]
            x = (stem[:, 0].min() + stem[:, 0].max()) / 2
            for dx, dz in ((-0.035, -0.06), (0.035, -0.06), (-0.035, -0.17), (0.035, -0.17)):
                file.prim(node, "frame", *pin(x + dx, 0.58, 0.68, dz, 0.007, 12))
    file.save(out / "night-letters.bin")


def pin(x, y0, y1, z, r, sides=20):
    """The rod that carries the dot of an i."""
    turn = np.linspace(0, 2 * np.pi, sides + 1)
    ring = np.stack([np.cos(turn), np.zeros_like(turn), np.sin(turn)], axis=1)
    low, high = ring * r + (x, y0, z), ring * r + (x, y1, z)
    a, b, c, d = low[1:], low[:-1], high[:-1], high[1:]
    na, nb = ring[1:], ring[:-1]
    positions = np.stack([a, b, c, a, c, d], axis=1).reshape(-1, 3)
    normals = np.stack([na, nb, nb, na, nb, na], axis=1).reshape(-1, 3)
    return positions, normals


root = Path(sys.argv[1]) / "src/assets/lab/tiny-crew/models"
root.mkdir(parents=True, exist_ok=True)
looks = {"calibre": calibre, "night": night}
for name in sys.argv[2:] or looks:
    looks[name](root)
