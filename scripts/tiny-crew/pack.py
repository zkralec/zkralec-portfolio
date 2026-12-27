"""
The small model file the page downloads: one mesh per joint, positions in 16 bits, normals in 8, and three
bytes on every vertex: its material (an index into PALETTE), how open it is to its surroundings, and a
spare one (the direction a track link runs in). Zipped here and unzipped by the page, so the size does not
depend on what the server compresses. Written by crew.py and letters_pack.py, read by play/pack.ts.
"""

import gzip
import json
import struct

import numpy as np

PALETTE = [
    "paint", "graphite", "tyre", "steel", "chrome", "light", "screen", "pad", "signal", "hull", "wet", "deck",
    "gate", "frame", "inside", "ceiling", "wood", "cloth", "paper", "leaf", "book", "beam", "treadL", "treadR",
    "glass", "side", "crate", "label",
]  # fmt: skip


def split(p, n, t, longest):
    """Halves every edge longer than `longest` until none is left. Neighbours halve the same edges."""
    while True:
        a, b, c = p[0::3], p[1::3], p[2::3]
        ends = [(0, 1), (1, 2), (2, 0)]
        size = np.stack([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1), np.linalg.norm(a - c, axis=1)], 1)
        worst = size.argmax(1)
        todo = size.max(1) > longest
        if not todo.any():
            return p, n, t
        tri = np.stack([a, b, c], 1)
        nor = n.reshape(-1, 3, 3)
        out_p, out_n, out_t = [tri[~todo]], [nor[~todo]], [t[~todo]]
        for k, (i, j) in enumerate(ends):
            pick = todo & (worst == k)
            if not pick.any():
                continue
            o = 3 - i - j
            tp, tn = tri[pick], nor[pick]
            mp, mn = (tp[:, i] + tp[:, j]) / 2, tn[:, i] + tn[:, j]
            mn /= np.maximum(np.linalg.norm(mn, axis=1, keepdims=True), 1e-9)
            out_p += [np.stack([tp[:, i], mp, tp[:, o]], 1), np.stack([mp, tp[:, j], tp[:, o]], 1)]
            out_n += [np.stack([tn[:, i], mn, tn[:, o]], 1), np.stack([mn, tn[:, j], tn[:, o]], 1)]
            out_t += [t[pick], t[pick]]
        p, n, t = np.concatenate(out_p).reshape(-1, 3), np.concatenate(out_n).reshape(-1, 3), np.concatenate(out_t)


class Pack:
    def __init__(self):
        self.parts, self.chunks, self.size, self.tris = [], [], 0, 0

    def push(self, array):
        data = array.tobytes()
        data += b"\0" * (-len(data) % 4)
        self.chunks.append(data)
        at, self.size = self.size, self.size + len(data)
        return at

    def part(self, name, parent=-1, t=(0, 0, 0), q=(0, 0, 0, 1), mesh=None, **extras):
        """`mesh` is (positions, normals, tags) with three corners to a triangle, tags (n, 3) in bytes."""
        part = {"name": name, "parent": parent}
        if any(abs(x) > 1e-9 for x in t):
            part["t"] = [round(float(x), 5) for x in t]
        if any(abs(x) > 1e-9 for x in q[:3]):
            part["q"] = [round(float(x), 6) for x in q]
        if extras:
            part["extras"] = extras
        if mesh is not None:
            p, n, tags = mesh
            lo, hi = p.min(0), p.max(0)
            span = np.maximum(hi - lo, 1e-9)
            packed = np.round((p - lo) / span * 65535).astype(np.uint16)
            normals = np.round(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9) * 127).astype(np.int8)
            keys = np.concatenate([packed.astype(np.int32), normals.astype(np.int32), tags.astype(np.int32)], 1)
            _, first, index = np.unique(keys, axis=0, return_index=True, return_inverse=True)
            # In the order they are used, which zips better and draws faster.
            order = np.argsort(np.minimum.reduceat(np.arange(len(keys))[np.argsort(index.reshape(-1), kind="stable")], np.concatenate([[0], np.cumsum(np.bincount(index.reshape(-1)))[:-1]])))
            rank = np.empty_like(order)
            rank[order] = np.arange(len(order))
            first, index = first[order], rank[index.reshape(-1)]
            count = len(first)
            assert count < 65536, name
            part |= {
                "count": count,
                "tris": len(index) // 3,
                "lo": [round(float(x), 5) for x in lo],
                "span": [round(float(x), 5) for x in span],
                "v": self.push(packed[first].T.copy()),
                "n": self.push(normals[first].T.copy()),
                "g": self.push(tags[first].astype(np.uint8).T.copy()),
                "i": self.push(np.diff(index, prepend=0).astype(np.int16)),
            }
            self.tris += len(index) // 3
        self.parts.append(part)
        return len(self.parts) - 1

    def save(self, path):
        header = json.dumps({"palette": PALETTE, "parts": self.parts}, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        raw = struct.pack("<I", len(header)) + header + b"".join(self.chunks)
        zipped = gzip.compress(raw, 9, mtime=0)
        path.write_bytes(zipped)
        print(f"{path.name}: {len(self.parts)} parts, {self.tris} triangles, {len(raw) / 1e3:.0f} KB, {len(zipped) / 1e3:.0f} KB zipped")


def openness(tree, points, normals, reach, rays=72):
    """How much of the half sphere over each point is open within `reach`."""
    from mathutils import Vector

    k = np.arange(rays) + 0.5
    r, a = np.sqrt(k / rays), k * 2.39996323
    local = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - k / rays)], 1)
    out = np.empty(len(points))
    for m, (p, n) in enumerate(zip(points, normals)):
        side = np.array([0, 1, 0]) if abs(n[0]) > 0.8 else np.array([1, 0, 0])
        u = np.cross(n, side)
        u /= np.linalg.norm(u)
        dirs = local @ np.stack([u, np.cross(n, u), n])
        start = Vector(p + n * 0.0015)
        seen = 0.0
        for d in dirs:
            hit = tree.ray_cast(start, Vector(d), reach)
            seen += 1 if hit[0] is None else (hit[3] / reach) ** 2 * 0.7
        out[m] = seen / rays
    return out


def save(roots, path, fine=None):
    """Writes the models made with kit.py. `fine` gives a longest edge for materials that need more vertices."""
    from kit import TO_WEB
    from mathutils.bvhtree import BVHTree

    pack = Pack()
    for root in roots:
        joints, frames = [], []

        def walk(joint, parent, frame):
            q = joint.turn.to_quaternion()
            own = np.eye(4)
            own[:3, :3] = TO_WEB @ np.array(joint.turn.to_matrix()) @ TO_WEB.T
            own[:3, 3] = TO_WEB @ np.array(joint.at)
            joints.append((joint, parent, (q.x, q.z, -q.y, q.w)))
            frames.append(frame @ own)
            index = len(joints) - 1
            for child in joint.children:
                walk(child, index, frames[index])

        walk(root, -1, np.eye(4))
        meshes, soup = [], []
        for (joint, _, _), frame in zip(joints, frames):
            if not joint.meshes:
                meshes.append(None)
                continue
            p, n, t = [], [], []
            for material, parts in joint.meshes.items():
                name, _, spare = material.partition("@")
                for q, m in parts:
                    tag = np.tile([PALETTE.index(name), 255, int(spare or 0)], (len(q) // 3, 1))
                    if name in (fine or {}):
                        q, m, tag = split(q, m, tag, fine[name])
                    p.append(q)
                    n.append(m)
                    t.append(tag)
            if "-v" in __import__("sys").argv:
                tally = {}
                for q, tag in zip(p, t):
                    tally[PALETTE[tag[0, 0]]] = tally.get(PALETTE[tag[0, 0]], 0) + len(q) // 3
                print(f"    {joint.name}: {sum(tally.values())} {tally}")
            p, n, t = np.concatenate(p), np.concatenate(n), np.concatenate(t)
            soup.append(p @ frame[:3, :3].T + frame[:3, 3])
            meshes.append((p, n, np.repeat(t, 3, axis=0)))
        corners = np.concatenate(soup)
        tree = BVHTree.FromPolygons([tuple(v) for v in corners], [(3 * k, 3 * k + 1, 3 * k + 2) for k in range(len(corners) // 3)], epsilon=0)
        size = float(np.linalg.norm(corners.max(0) - corners.min(0)))
        base = len(pack.parts)
        before = pack.tris
        for (joint, parent, q), frame, mesh in zip(joints, frames, meshes):
            if mesh:
                p, n, t = mesh
                keys = np.round(np.concatenate([p, n * 0.05], 1), 4)
                _, first, index = np.unique(keys, axis=0, return_index=True, return_inverse=True)
                n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
                seen = openness(tree, p[first] @ frame[:3, :3].T + frame[:3, 3], n[first] @ frame[:3, :3].T, min(0.22, size * 0.2))
                t[:, 1] = np.round(np.clip(seen, 0, 1)[index.reshape(-1)] * 51) * 5
                mesh = (p, n, t)
            pack.part(joint.name, -1 if parent < 0 else base + parent, TO_WEB @ np.array(joint.at), q, mesh, **joint.extras)
        print(f"  {root.name}: {pack.tris - before} triangles, {sum(1 for m in meshes if m)} meshes")
    pack.save(path)
