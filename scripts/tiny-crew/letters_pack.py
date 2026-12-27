"""
Night's letters for the page that moves: the same buildings as letters.py makes, in the small file format,
with what it takes to knock one over: the corners it can land on, its centre of mass and its inertia.

    python letters_pack.py <repo root>
"""

import sys
from pathlib import Path

import numpy as np
from scipy.spatial import ConvexHull

from glyphs import FACES, cap, flatten, offset, sweep
from pack import PALETTE, Pack

FRAME, REVEAL, DEPTH = 0.0155, 0.02, 0.23


def outset(contours, amount):
    return [(offset(c, amount), sharp, hole) for c, sharp, hole in contours]


def corners(contours, most=12):
    """The convex outline, thinned to the corners that matter."""
    points = np.concatenate([c for c, _, _ in contours])
    ring = points[ConvexHull(points).vertices]
    while len(ring) > most:
        a, b, c = np.roll(ring, 1, 0), ring, np.roll(ring, -1, 0)
        lost = np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]))
        ring = np.delete(ring, lost.argmin(), 0)
    return ring


def moments(contours):
    """Area, centre and second moments of the front, from its triangles."""
    p, _ = cap(contours, 0, True)
    a, b, c = (p[k::3, :2] for k in range(3))
    area = 0.5 * np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]))
    middle = ((a + b + c) / 3 * area[:, None]).sum(0) / area.sum()
    a, b, c = a - middle, b - middle, c - middle
    square = (a * a + b * b + c * c + a * b + b * c + c * a) / 6
    return area.sum(), middle, (square * area[:, None]).sum(0) / area.sum()


pack = Pack()
for char, glyph in FACES["night"]["glyphs"].items():
    if char == ".":  # The finished room takes its place
        continue
    contours = flatten(glyph["path"], np.radians(10))
    profile = [(-FRAME, -REVEAL), (-FRAME, 0), (0, 0), (0, -0.02), (0, -DEPTH)]
    walls = sweep(contours, profile)
    parts = [("glass", cap(outset(contours, -FRAME), -REVEAL, True)), *(("frame", w) for w in walls[:3]), ("side", walls[3]), ("frame", cap(contours, -DEPTH, False))]
    p = np.concatenate([q for _, (q, _) in parts])
    n = np.concatenate([m for _, (_, m) in parts])
    tags = np.concatenate([np.tile([PALETTE.index(name), 255, 0], (len(q), 1)) for name, (q, _) in parts])
    area, middle, square = moments(contours)
    pack.part(
        char,
        mesh=(p, n, tags),
        advance=round(glyph["advance"], 4),
        area=round(float(area), 4),
        middle=[round(float(v), 4) for v in middle],
        square=[round(float(v), 5) for v in square],
        corners=[round(float(v), 4) for v in corners(contours).ravel()],
    )
pack.save(Path(sys.argv[1]) / "src/assets/lab/tiny-crew/models/letters.bin")
