"""Outlines from glyphs.json as polylines, and solids made from them by carrying the outline along a profile."""

import json
import math
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np

FACES = json.loads((Path(__file__).parent / "glyphs.json").read_text())


def flatten(path, step=math.radians(5)):
    """Contours as (points, sharp corner flags), outer ones counter-clockwise and holes clockwise."""
    contours, points = [], []

    def quad(a, b, c):
        a, b, c = map(np.array, (a, b, c))
        turn = abs(angle(b - a, c - b))
        count = max(1, math.ceil(turn / step))
        for k in range(1, count + 1):
            t = k / count
            points.append(tuple((1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c))

    for op, args in path:
        if op == "moveTo":
            points = [tuple(args[0])]
        elif op == "lineTo":
            points.append(tuple(args[0]))
        elif op == "qCurveTo":
            start = points[-1]
            off, end = args[:-1], args[-1]
            for k, control in enumerate(off):
                stop = end if k == len(off) - 1 else [(control[0] + off[k + 1][0]) / 2, (control[1] + off[k + 1][1]) / 2]
                quad(start, control, stop)
                start = stop
        elif op == "closePath":
            clean = []
            for p in points:
                if not clean or math.dist(p, clean[-1]) > 1e-4:
                    clean.append(p)
            if math.dist(clean[0], clean[-1]) < 1e-4:
                clean.pop()
            contours.append(np.array(clean))
    result = []
    for k, c in enumerate(contours):
        depth = sum(inside(c[0], other) for j, other in enumerate(contours) if j != k)
        ccw = area(c) > 0
        if ccw != (depth % 2 == 0):
            c = c[::-1]
        before = c - np.roll(c, 1, axis=0)
        after = np.roll(c, -1, axis=0) - c
        sharp = np.array([abs(angle(u, v)) > math.radians(24) for u, v in zip(before, after)])
        result.append((c, sharp, depth % 2 == 1))
    return result


def angle(u, v):
    return math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])


def area(c):
    x, y = c[:, 0], c[:, 1]
    return 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))


def inside(p, c):
    hit = False
    for (x0, y0), (x1, y1) in zip(c, np.roll(c, -1, axis=0)):
        if (y0 > p[1]) != (y1 > p[1]) and p[0] < (x1 - x0) * (p[1] - y0) / (y1 - y0) + x0:
            hit = not hit
    return hit


def edges(c):
    d = np.roll(c, -1, axis=0) - c
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    return np.stack([d[:, 1], -d[:, 0]], axis=1)  # The normal of the edge from point i, away from the solid


def offset(c, amount):
    after = edges(c)
    before = np.roll(after, 1, axis=0)
    miter = (before + after) / np.maximum(1 + np.sum(before * after, axis=1, keepdims=True), 0.35)
    return c + miter * amount


def cap(contours, z, up):
    """A flat face over the outline: triangles as corners."""
    out = []
    outers = [c for c, _, hole in contours if not hole]
    holes = [c for c, _, hole in contours if hole]
    for outer in outers:
        rings = [outer] + [h for h in holes if inside(h[0], outer)]
        points = np.concatenate(rings).astype(np.float64)
        ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
        index = earcut.triangulate_float64(points, ends).reshape(-1, 3)
        a, b, c = (points[index[:, k]] for k in range(3))
        turn = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
        index = np.where((turn > 0)[:, None] == up, index, index[:, ::-1])
        flat = points[index.reshape(-1)]
        out.append(np.column_stack([flat, np.full(len(flat), z)]))
    positions = np.concatenate(out)
    normals = np.tile([0, 0, 1.0 if up else -1.0], (len(positions), 1))
    return positions, normals


def sweep(contours, profile):
    """
    Side walls: the outline carried along `profile`, a list of (outset, z) from front to back.
    Returns one (positions, normals) per profile segment, with corners kept sharp where the outline turns.
    """
    walls = []
    rows = [[offset(c, out) for c, _, _ in contours] for out, _ in profile]
    for k in range(len(profile) - 1):
        (o0, z0), (o1, z1) = profile[k], profile[k + 1]
        slope = np.array([-(z1 - z0), o1 - o0])
        slope /= np.linalg.norm(slope)
        positions, normals = [], []
        for n, (c, sharp, _) in enumerate(contours):
            edge = edges(c)
            before = np.roll(edge, 1, axis=0)
            soft = before + edge
            soft /= np.linalg.norm(soft, axis=1, keepdims=True)
            following = np.roll(np.arange(len(c)), -1)
            start = np.where(sharp[:, None], edge, soft)
            stop = np.where(sharp[following][:, None], edge, soft[following])
            f, b = rows[k][n], rows[k + 1][n]
            quad = [(f, None, z0, start), (b, None, z1, start), (b, following, z1, stop), (f, following, z0, stop)]
            corner = []
            for ring, order, z, normal in quad:
                p = ring if order is None else ring[order]
                corner.append(
                    (
                        np.column_stack([p, np.full(len(p), z)]),
                        np.column_stack([normal * slope[0], np.full(len(p), slope[1])]),
                    )
                )
            for tri in ((0, 1, 2), (0, 2, 3)):
                positions.append(np.stack([corner[t][0] for t in tri], axis=1).reshape(-1, 3))
                normals.append(np.stack([corner[t][1] for t in tri], axis=1).reshape(-1, 3))
        walls.append((np.concatenate(positions), np.concatenate(normals)))
    return walls
