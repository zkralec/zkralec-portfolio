"""
The small model files the page downloads, and the two things baked into every point of them: how open it
is to its surroundings and how much material lies behind it. One mesh per name: positions in 16 bits,
normals in 8, (u, v) in 16, four bytes of tags, and triangle indices as differences. Zipped here and
unzipped by the page, so the size does not depend on what the server compresses. After the tiny-crew
study's pack.py; read by src/scripts/print/pack.ts.
"""

import gzip
import json
import struct

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

THICKEST = 5.0  # millimetres of resin that count as "thick"; more reads the same


def openness(tree, points, normals, reach, rays=56):
    """How much of the half sphere over each point is open within `reach` (from the tiny-crew pack)."""
    k = np.arange(rays) + 0.5
    r, a = np.sqrt(k / rays), k * 2.39996323
    local = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - k / rays)], 1)
    out = np.empty(len(points))
    for m, (p, n) in enumerate(zip(points, normals)):
        side = np.array([0, 1, 0]) if abs(n[0]) > 0.8 else np.array([1, 0, 0])
        u = np.cross(n, side)
        u /= np.linalg.norm(u)
        dirs = local @ np.stack([u, np.cross(n, u), n])
        start = Vector(p + n * 0.02)
        seen = 0.0
        for d in dirs:
            hit = tree.ray_cast(start, Vector(d), reach)
            seen += 1 if hit[0] is None else (hit[3] / reach) ** 2 * 0.7
        out[m] = seen / rays
    return out


def thickness(tree, points, normals):
    """Millimetres of resin behind each point, straight in."""
    out = np.empty(len(points))
    for m, (p, n) in enumerate(zip(points, normals)):
        hit = tree.ray_cast(Vector(p - n * 0.02), Vector(-n), THICKEST * 2)
        out[m] = THICKEST if hit[0] is None else min(hit[3] + 0.02, THICKEST)
    return out


class Pack:
    def __init__(self):
        self.meshes, self.chunks, self.size = [], [], 0

    def push(self, array):
        data = np.ascontiguousarray(array).tobytes()
        data += b"\0" * (-len(data) % 4)
        self.chunks.append(data)
        at, self.size = self.size, self.size + len(data)
        return at

    def mesh(self, name, points, faces, normals, uv, tags, **extras):
        lo, hi = points.min(0), points.max(0)
        span = np.maximum(hi - lo, 1e-9)
        self.meshes.append(
            dict(
                name=name,
                count=len(points),
                tris=len(faces),
                lo=[round(float(x), 4) for x in lo],
                span=[round(float(x), 4) for x in span],
                p=self.push(np.round((points - lo) / span * 65535).astype("<u2").T),
                n=self.push(np.round(normals * 127).astype(np.int8).T),
                t=self.push(np.round(np.clip(uv, 0, 1) * 65535).astype("<u2").T),
                g=self.push(tags.astype(np.uint8).T),
                i=self.push(np.diff(faces.reshape(-1), prepend=0).astype("<i4")),
                **extras,
            )
        )

    def save(self, path, **facts):
        header = json.dumps(dict(meshes=self.meshes, **facts), separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        raw = struct.pack("<I", len(header)) + header + b"".join(self.chunks)
        zipped = gzip.compress(raw, 9, mtime=0)
        path.write_bytes(zipped)
        tris = sum(m["tris"] for m in self.meshes)
        print(f"{path.name}: {tris} triangles, {len(raw) / 1e3:.0f} KB, {len(zipped) / 1e3:.0f} KB zipped")


def tree_of(points, faces):
    return BVHTree.FromPolygons([tuple(p) for p in points], [tuple(f) for f in faces], epsilon=0)
