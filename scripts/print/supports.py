"""
Supports for printing the lily, the way a resin slicer plans them: a thin head on every point that would
otherwise start in mid-air, a pillar from there down to a raft on the build plate, and struts between
neighbouring pillars so the tall ones stand still.

The lily is printed stem first. In its own frame that is from z = 0 upward, so "below" here means lower z:
nearer the plate. A point needs a head if it is the lowest of its neighbourhood (the tip of a drooping
leaf, a curled petal tip, the low end of an anther), or if it lies on a face that looks nearly straight
down. Needs Blender for its ray casts.
"""

import math

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

LIFT = 6.0  # the gap between raft and stem
RAFT = 1.2  # the raft's thickness
HEAD = 0.21  # radius where a head meets the lily
PILLAR = 0.5
STRUT = 0.3
SIDES = 8


def vertex_normals(points, faces):
    a, b, c = (points[faces[:, k]] for k in range(3))
    face = np.cross(b - a, c - a)
    out = np.zeros_like(points)
    for k in range(3):
        np.add.at(out, faces[:, k], face)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12), face


class Scene:
    def __init__(self, points, faces):
        self.points, self.faces = points, faces
        self.tree = BVHTree.FromPolygons([tuple(p) for p in points], [tuple(f) for f in faces], epsilon=0)

    def ray(self, start, direction, reach=1e6):
        hit = self.tree.ray_cast(Vector(start), Vector(direction), reach)
        return None if hit[0] is None else hit[3]

    def inside(self, point):
        """Whether a point is within the solid: it is if a ray from it crosses the surface an odd number of times."""
        direction = Vector((0.5345, 0.2673, 0.8018))
        at, count = Vector(point), 0
        for _ in range(64):
            hit = self.tree.ray_cast(at, direction, 1e6)
            if hit[0] is None:
                break
            count += 1
            at = hit[0] + direction * 1e-4
        return count % 2 == 1

    def clear(self, start, direction, reach, margin=0.0):
        """Whether a rod of radius `margin` from `start` along `direction` meets nothing."""
        direction = np.asarray(direction, float)
        if self.ray(start, direction, reach) is not None:
            return False
        if margin:
            side = np.cross(direction, [1, 0, 0] if abs(direction[0]) < 0.9 else [0, 1, 0])
            side /= np.linalg.norm(side)
            other = np.cross(direction, side)
            for off in (side, -side, other, -other):
                if self.ray(np.asarray(start) + off * margin, direction, reach) is not None:
                    return False
        return True


def thin(order, points, gap, taken=()):
    kept = list(taken)
    out = []
    for k in order:
        p = points[k]
        if all(np.linalg.norm(p - q) > gap for q in kept):
            kept.append(p)
            out.append(k)
    return out


def contacts(points, faces, scene, log=print):
    """Where heads go: (point, outward normal) pairs."""
    normals, face_normals = vertex_normals(points, faces)
    z = points[:, 2]
    lowest = np.full(len(points), np.inf)
    for a, b in ((0, 1), (1, 2), (2, 0)):
        np.minimum.at(lowest, faces[:, a], z[faces[:, b]])
        np.minimum.at(lowest, faces[:, b], z[faces[:, a]])
    islands = np.where((z < lowest) & (normals[:, 2] < -0.3) & (z > 1.5))[0]
    islands = [k for k in islands[np.argsort(z[islands])] if not scene.inside(points[k] + normals[k] * 0.06)]
    islands = thin(islands, points, 4.5)
    log(f"  {len(islands)} islands")

    # Faces that look nearly straight down, sampled every few millimetres.
    area = np.linalg.norm(face_normals, axis=1)
    down = np.where((face_normals[:, 2] / np.maximum(area, 1e-12) < -0.8) & (area > 1e-6))[0]
    centres = points[faces[down]].mean(1)
    unit = face_normals[down] / area[down, None]
    keep = centres[:, 2] > 3
    centres, unit = centres[keep], unit[keep]
    rng = np.random.default_rng(5)
    order = [k for k in rng.permutation(len(centres)) if not scene.inside(centres[k] + unit[k] * 0.06)][:6000]
    overhangs = thin(order, centres, 11.0, [points[k] for k in islands])
    log(f"  {len(overhangs)} overhang points")
    return [(points[k], normals[k]) for k in islands] + [(centres[k], unit[k]) for k in overhangs]


def route(scene, point, normal, floor):
    """A head from `point` and a straight pillar below it that miss the lily, or None."""
    best = None
    turn = math.atan2(normal[1], normal[0])
    for reach in (2.6, 4.0, 6.0, 9.0, 13.0):
        for tilt in (0, 22, 40, 55):
            for step in range(1 if tilt == 0 else 8):
                a = turn + step * math.pi / 4 * (1 if step % 2 == 0 else -1)
                t = math.radians(tilt)
                d = np.array([math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), -math.cos(t)])
                if np.dot(d, normal) < 0.25:
                    continue
                if not scene.clear(point + d * 0.08, d, reach, 0.25):
                    continue
                elbow = point + d * reach
                drop = scene.ray(elbow, (0, 0, -1), 1e6)
                clear = all(scene.ray(elbow + np.array(off) * 0.75, (0, 0, -1), elbow[2] - floor) is None for off in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)))
                cost = reach + tilt * 0.08 + step * 0.3
                if drop is None and clear:
                    if best is None or cost < best[0]:
                        best = (cost, elbow, floor)
                elif drop is not None and drop > 7 and best is None and reach <= 4:
                    best = (cost + 100, elbow, elbow[2] - drop)
            if best is not None and best[0] < 100:
                return best[1], best[2]
    return (best[1], best[2]) if best else None


# ---- geometry ----------------------------------------------------------------------------------------


class Soup:
    def __init__(self):
        self.points, self.faces, self.piece, self.count = [], [], [], 0

    def rod(self, a, b, ra, rb, piece, cap=True):
        a, b = np.asarray(a, float), np.asarray(b, float)
        axis = b - a
        length = np.linalg.norm(axis)
        if length < 1e-6:
            return
        axis /= length
        side = np.cross(axis, [1, 0, 0] if abs(axis[0]) < 0.9 else [0, 1, 0])
        side /= np.linalg.norm(side)
        other = np.cross(axis, side)
        angle = 2 * math.pi * np.arange(SIDES) / SIDES
        ring = side[None] * np.cos(angle)[:, None] + other[None] * np.sin(angle)[:, None]
        base = self.count
        self.points += [a + ring * ra, b + ring * rb, a[None] - axis * ra * 0.6 * cap, b[None] + axis * rb * 0.6 * cap]
        k = np.arange(SIDES)
        j = (k + 1) % SIDES
        low, high = base + 2 * SIDES, base + 2 * SIDES + 1
        self.faces += [
            np.stack([base + k, base + j, base + SIDES + j], 1),
            np.stack([base + k, base + SIDES + j, base + SIDES + k], 1),
            np.stack([base + j, base + k, np.full(SIDES, low)], 1),
            np.stack([base + SIDES + k, base + SIDES + j, np.full(SIDES, high)], 1),
        ]
        self.count += 2 * SIDES + 2
        self.piece += [piece] * (2 * SIDES + 2)

    def arrays(self):
        return np.concatenate(self.points), np.concatenate(self.faces), np.array(self.piece)


def hull(points):
    """The convex outline of points in the plane, anticlockwise."""
    pts = sorted(map(tuple, points))

    def half(seq):
        out = []
        for p in seq:
            while len(out) >= 2 and (out[-1][0] - out[-2][0]) * (p[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    return np.array(half(pts) + half(pts[::-1]))


def raft(feet, margin=3.2, steps=7):
    """A plate under every foot: their outline pushed outward and rounded, with a chamfer toward the lily."""
    outline = hull(feet)
    ring = []
    count = len(outline)
    for k in range(count):
        p, before, after = outline[k], outline[k - 1], outline[(k + 1) % count]
        a = math.atan2(*(p - before)[::-1]) - math.pi / 2
        b = math.atan2(*(after - p)[::-1]) - math.pi / 2
        while b < a:
            b += 2 * math.pi
        for s in range(steps + 1):
            t = a + (b - a) * s / steps
            ring.append((math.cos(t), math.sin(t), p[0], p[1]))
    ring = np.array(ring)
    centre = ring[:, 2:].mean(0)
    n = len(ring)
    bottom, top = -LIFT - RAFT, -LIFT
    layers = [(margin, bottom), (margin, bottom + RAFT * 0.45), (margin - RAFT * 0.55, top)]
    points = [np.concatenate([ring[:, 2:] + ring[:, :2] * m, np.full((n, 1), z)], 1) for m, z in layers]
    points += [np.array([[*centre, bottom]]), np.array([[*centre, top]])]
    k = np.arange(n)
    j = (k + 1) % n
    faces = []
    for row in range(2):
        faces += [np.stack([row * n + k, row * n + j, (row + 1) * n + j], 1), np.stack([row * n + k, (row + 1) * n + j, (row + 1) * n + k], 1)]
    faces += [np.stack([j, k, np.full(n, 3 * n)], 1), np.stack([2 * n + k, 2 * n + j, np.full(n, 3 * n + 1)], 1)]
    return np.concatenate(points), np.concatenate(faces)


def build(points, faces, log=print):
    """
    Plans and builds the supports. Returns their points, triangles and, per point, the piece it belongs
    to (pillars joined by struts come away together), then the raft, then one record per piece.
    """
    scene = Scene(points, faces)
    floor = -LIFT
    plans = []
    for point, normal in contacts(points, faces, scene, log):
        found = route(scene, point, normal, floor)
        if found:
            plans.append(dict(tip=point - normal * 0.2, elbow=found[0], foot=found[1], grounded=abs(found[1] - floor) < 1e-6))
    # The stem stands on a ring of short pillars and one in the middle.
    stem = points[points[:, 2] < 0.4]
    centre = np.array([stem[:, 0].mean(), stem[:, 1].mean()])
    for k in range(7):
        a = 2 * math.pi * k / 6
        off = np.array([math.cos(a), math.sin(a)]) * (0 if k == 6 else 1.15)
        top = scene.ray((*(centre + off), floor), (0, 0, 1), 20)
        if top is not None:
            tip = np.array([*(centre + off), floor + top + 0.25])
            plans.append(dict(tip=tip, elbow=tip - [0, 0, 1.6], foot=floor, grounded=True))
    log(f"  {len(plans)} supports, {sum(not p['grounded'] for p in plans)} standing on the lily")

    # Struts: each tall pillar is tied to its nearest neighbours in a zigzag.
    ties = []
    grounded = [k for k, p in enumerate(plans) if p["grounded"] and p["elbow"][2] - floor > 9]
    for k in grounded:
        near = sorted((np.linalg.norm(plans[k]["elbow"][:2] - plans[j]["elbow"][:2]), j) for j in grounded if j != k)
        for gap, j in near[:2]:
            if 3.5 < gap < 16 and (j, k) not in ties and (k, j) not in ties:
                ties.append((k, j))
    parent = list(range(len(plans)))

    def root(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    soup = Soup()
    struts = 0
    for a, b in ties:
        pa, pb = plans[a]["elbow"], plans[b]["elbow"]
        top = min(pa[2], pb[2]) - 1.5
        gap = np.linalg.norm(pa[:2] - pb[:2])
        z, flip, made = floor + 2.5, False, False
        while z + gap * 0.9 < top:
            lo, hi = (pa, pb) if flip else (pb, pa)
            start, end = np.array([lo[0], lo[1], z]), np.array([hi[0], hi[1], z + gap * 0.9])
            d = end - start
            length = np.linalg.norm(d)
            if scene.clear(start, d / length, length, 0.2):
                parent[root(a)] = root(b)
                made = True
                struts += 1
                plans[a].setdefault("struts", []).append((start, end))
            z += gap * 0.9 + 13.0
            flip = not flip
        if not made:
            continue
    log(f"  {struts} struts")

    pieces = {}
    for k, plan in enumerate(plans):
        piece = pieces.setdefault(root(k), len(pieces))
        tip, elbow, foot = plan["tip"], plan["elbow"], plan["foot"]
        d = elbow - tip
        length = np.linalg.norm(d)
        neck = tip + d / length * min(2.4, length)
        soup.rod(tip, neck, HEAD, PILLAR * 0.92, piece)
        if length > 2.4:
            soup.rod(neck, elbow, PILLAR * 0.92, PILLAR, piece)
        base = np.array([elbow[0], elbow[1], foot])
        height = elbow[2] - foot
        wide = PILLAR + min(0.28, height * 0.004)
        if plan["grounded"]:
            soup.rod(base, base + [0, 0, 0.5], 1.5, 1.5, piece, cap=False)
            soup.rod(base + [0, 0, 0.5], base + [0, 0, 1.7], 1.5, wide, piece, cap=False)
            soup.rod(base + [0, 0, 1.7], elbow, wide, PILLAR, piece)
        else:
            soup.rod(base - [0, 0, 0.2], base + [0, 0, 1.2], HEAD * 1.6, PILLAR, piece)
            soup.rod(base + [0, 0, 1.2], elbow, PILLAR, PILLAR, piece)
        for start, end in plan.get("struts", []):
            soup.rod(start, end, STRUT, STRUT, piece)
    p, f, piece = soup.arrays()
    feet = np.array([[plan["elbow"][0], plan["elbow"][1]] for plan in plans if plan["grounded"]])
    raft_points, raft_faces = raft(feet)
    records = []
    for index in range(len(pieces)):
        own = p[piece == index]
        tips = np.array([plan["tip"] for k, plan in enumerate(plans) if pieces[root(k)] == index])
        records.append(dict(centre=own.mean(0), tip=tips.mean(0), low=float(own[:, 2].min()), high=float(own[:, 2].max())))
    log(f"  {len(records)} pieces, {len(f)} triangles")
    return p, f, piece, raft_points, raft_faces, records
