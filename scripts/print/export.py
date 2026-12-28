"""
Writes the lily for the slicer and for the page:

    /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/print/export.py

- scripts/print/out/lily.stl: the lily with its supports and raft, standing on the build plate at z = 0,
  in millimetres. slice.mjs hands it to PrusaSlicer.
- scripts/print/out/lily.json: where that model's middle is, so layer pictures can be laid back over it.
- src/assets/lab/print/lily.bin and lily-lite.bin: what the page draws. Positions in 16 bits, normals in
  8, and per point: (u, v) along and across its part, what kind of part it is, a number that differs
  from part to part, how thick the resin is behind it and how open it is to the room. Supports and raft
  come as meshes of their own, each support point marked with the piece it breaks away with.
  Zipped here and unzipped by the page (the technique of the tiny-crew study's pack.py).
"""

import json
import struct
import sys
import time
from pathlib import Path

import numpy as np

sys.path.append(str(Path(__file__).parent))
import lily  # noqa: E402
import supports  # noqa: E402
from pack import THICKEST, Pack, openness, thickness, tree_of  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).parent / "out"
ASSETS = ROOT / "src/assets/lab/print"


def stl(path, points, faces):
    tri = points[faces].astype("<f4")
    normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-20)
    record = np.zeros(len(faces), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    record["n"], record["v"] = normal, tri
    with open(path, "wb") as file:
        file.write(b"lily".ljust(80, b" "))
        file.write(struct.pack("<I", len(faces)))
        file.write(record.tobytes())


def main():
    OUT.mkdir(exist_ok=True)
    ASSETS.mkdir(parents=True, exist_ok=True)
    start = time.time()

    # The print: the detailed lily, supports planned against it, and a raft.
    points, faces, *_ = lily.merge(lily.build("print"))
    print(f"print model: {len(faces)} triangles")
    sp, sf, piece, rp, rf, pieces = supports.build(points, faces)
    lift = supports.LIFT + supports.RAFT
    all_points = np.concatenate([points, sp, rp]) + [0, 0, lift]
    all_faces = np.concatenate([faces, sf + len(points), rf + len(points) + len(sp)])
    stl(OUT / "lily.stl", all_points, all_faces)
    lo, hi = all_points.min(0), all_points.max(0)
    (OUT / "lily.json").write_text(json.dumps(dict(centre=[(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], size=list(hi - lo), lift=lift)))
    print(f"lily.stl: {len(all_faces)} triangles, {hi[0] - lo[0]:.1f} x {hi[1] - lo[1]:.1f} x {hi[2]:.1f} mm, {time.time() - start:.0f} s")

    support_normals, _ = supports.vertex_normals(sp, sf)
    raft_normals, _ = supports.vertex_normals(rp, rf)
    for level, name in (("web", "lily"), ("lite", "lily-lite")):
        began = time.time()
        p, f, uv, kind, seed = lily.merge(lily.build(level))
        n, _ = supports.vertex_normals(p, f)
        tree = tree_of(p, f)
        # The supports and raft shade the lily too, but it is drawn without them at the end: leave them out.
        seen = openness(tree, p, n, 14.0)
        thick = thickness(tree, p, n)
        tags = np.stack([kind, np.round(seed * 255), np.round(thick / THICKEST * 255), np.round(np.clip(seen, 0, 1) * 255)], 1)
        pack = Pack()
        pack.mesh("lily", p, f, n, uv, tags)
        zero = np.zeros((len(sp), 2))
        tags = np.stack([np.full(len(sp), lily.KIND["support"]), piece, np.full(len(sp), 255 * 1.0 / THICKEST), np.full(len(sp), 215)], 1)
        pack.mesh("supports", sp, sf, support_normals, zero, tags)
        tags = np.tile([lily.KIND["raft"], 0, 255 * supports.RAFT / THICKEST, 230], (len(rp), 1))
        pack.mesh("raft", rp, rf, raft_normals, np.zeros((len(rp), 2)), tags)
        pack.save(
            ASSETS / f"{name}.bin",
            kinds=lily.KINDS,
            veins=lily.VEINS,
            thickest=THICKEST,
            lift=lift,
            height=float(hi[2]),
            pieces=[dict(centre=[round(float(x), 3) for x in r["centre"]], tip=[round(float(x), 3) for x in r["tip"]], low=round(r["low"], 3), high=round(r["high"], 3)) for r in pieces],
            flower=dict(origin=[float(x) for x in lily.ORIGIN], axis=[float(x) for x in lily.AXIS]),
        )
        print(f"  {level}: {time.time() - began:.0f} s")


main()
