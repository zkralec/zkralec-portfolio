"""
The model file /lab/tiny-crew loads: a JSON header with the parts of every model, then their vertices.
Written by letters.py (plain Python) and by the Blender scripts, read by src/scripts/tiny-crew/kit.ts.
Everything here is y up, z towards the reader, like three.js.
"""

import json
import struct

import numpy as np


class Bin:
    def __init__(self):
        self.nodes = []
        self.chunks = []
        self.size = 0

    def _push(self, array):
        data = array.tobytes()
        data += b"\0" * (-len(data) % 4)
        offset = self.size
        self.chunks.append(data)
        self.size += len(data)
        return offset

    def node(self, name, parent=-1, t=(0, 0, 0), q=(0, 0, 0, 1), **extras):
        self.nodes.append(
            {
                "name": name,
                "parent": parent,
                "t": [round(float(x), 6) for x in t],
                "q": [round(float(x), 6) for x in q],
                "extras": extras,
                "prims": [],
            }
        )
        return len(self.nodes) - 1

    def prim(self, node, material, positions, normals, extra=None):
        """Triangles as three corners each: positions and normals are (3n, 3); equal corners are welded."""
        positions = np.asarray(positions, np.float32)
        normals = np.asarray(normals, np.float32)
        length = np.linalg.norm(normals, axis=1, keepdims=True)
        normals = normals / np.maximum(length, 1e-9)
        packed = np.clip(np.round(normals * 32767), -32767, 32767).astype(np.int16)
        parts = [np.round(positions, 5), (packed // 64).astype(np.float32)]
        if extra is not None:
            extra = np.asarray(extra, np.float32).reshape(len(positions), -1)
            parts.append(np.round(extra, 3))
        keys = np.concatenate(parts, axis=1) + 0.0
        _, first, index = np.unique(keys, axis=0, return_index=True, return_inverse=True)
        index = index.reshape(-1)
        padded = np.zeros((len(first), 4), np.int16)
        padded[:, :3] = packed[first]
        kind = np.uint16 if len(first) < 65535 else np.uint32
        entry = {
            "m": material,
            "count": len(first),
            "v": self._push(positions[first]),
            "n": self._push(padded),
            "i": self._push(index.astype(kind)),
            "tris": len(index) // 3,
            "wide": kind is np.uint32,
        }
        if extra is not None:
            entry["x"] = self._push(extra[first])
            entry["xs"] = extra.shape[1]
        self.nodes[node]["prims"].append(entry)

    def save(self, path):
        header = json.dumps({"nodes": self.nodes}, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        with open(path, "wb") as file:
            file.write(struct.pack("<I", len(header)))
            file.write(header)
            for chunk in self.chunks:
                file.write(chunk)
        tris = sum(p["tris"] for n in self.nodes for p in n["prims"])
        print(f"{path}: {len(self.nodes)} parts, {tris} triangles, {(self.size + len(header)) / 1e6:.2f} MB")
