"""
One lily, as numbers. Nothing here needs Blender: every part is a set of points, triangles and a few
values per point, built from the plant's anatomy.

A lily flower has six tepals in two whorls. The three outer ones (sepals) are narrow, the three inner ones
(petals) are wide and sit inside them. Each has a narrow claw at the base, a furrow down the middle that
shows as a keel on the back, raised papillae near the throat, parallel veins, a ruffled margin and a tip
that curls back. Six stamens stand opposite the tepals: a curved filament carrying an anther fixed at its
middle, so it tilts. One pistil stands in the centre: a ribbed ovary, a long style and a stigma in three
lobes. Leaves are narrow, sit directly on the stem and arch away from it. A bud is the three sepals closed
edge to edge around the rest.

Units are millimetres at print size. z is up, the stem starts at the origin, and the flower leans toward
+x. Read by render.py, supports.py and export.py.
"""

import math
import zlib

import numpy as np

TAU = 2 * math.pi

# What a point belongs to. The page's shader draws veins, pollen and the like from this and (u, v).
KINDS = [
    "tepal_in", "tepal_out", "tepal_rim", "leaf_in", "leaf_out", "stem", "filament", "anther", "style",
    "stigma", "ovary", "bud", "papilla", "support", "raft", "sepal_in", "sepal_out",
]  # fmt: skip
KIND = {name: k for k, name in enumerate(KINDS)}
# Veins across a blade, and how high they stand in millimetres: the shader draws the same ones.
VEINS = dict(tepal=11, sepal=7, leaf=5)

# Points along and across a blade, and around a tube, for each level of detail.
DETAIL = {
    "render": dict(rows=420, cols=181, around=40, along=4.0, spot=(12, 6), relief=True),
    "print": dict(rows=260, cols=97, around=28, along=3.0, spot=(10, 5), relief=True),
    "web": dict(rows=132, cols=45, around=16, along=1.6, spot=(8, 3), relief=False),
    "lite": dict(rows=72, cols=25, around=10, along=1.0, spot=(6, 2), relief=False),
}


def dice(name, seed=11):
    """Random numbers that belong to one part, so every level of detail builds the same plant."""
    return np.random.default_rng([seed, zlib.crc32(name.encode())])


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rad(degrees):
    return np.asarray(degrees, float) * math.pi / 180


class Part:
    """Points, triangles, and per point: (u, v), the kind, and a number that differs from part to part."""

    def __init__(self, name, points, faces, uv, kind, seed=0.0):
        self.name = name
        self.points = np.asarray(points, float)
        self.faces = np.asarray(faces, np.int64)
        self.uv = np.asarray(uv, float)
        self.kind = np.broadcast_to(np.asarray(kind, np.int64), (len(self.points),)).copy()
        self.seed = float(seed)


def quads(a, b, c, d):
    """Two triangles for each quad a-b-c-d."""
    a, b, c, d = (np.asarray(x).ravel() for x in (a, b, c, d))
    return np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])


def grid_faces(rows, cols, offset=0, flip=False, wrap=False):
    r, c = np.meshgrid(np.arange(rows - 1), np.arange(cols if wrap else cols - 1), indexing="ij")
    n = (c + 1) % cols
    a, b, cc, d = r * cols + c, (r + 1) * cols + c, (r + 1) * cols + n, r * cols + n
    faces = quads(a, d, cc, b) if flip else quads(a, b, cc, d)
    return faces + offset


def grid_normals(grid):
    du = np.gradient(grid, axis=0)
    dv = np.gradient(grid, axis=1)
    return unit(np.cross(du, dv))


# ---- relief: the fine detail of a surface, as a height over (u, v) --------------------------------
# The same formulas are in src/scripts/print/resin.ts, which draws them as bumps instead of moving points.


def veins(u, v, count, seed):
    """Parallel veins: narrow ridges that follow the blade's outline, each wandering a little."""
    wander = 0.16 * np.sin(TAU * (1.3 * u + seed)) + 0.07 * np.sin(TAU * (3.1 * u + 2.7 * seed))
    ridge = 0.5 + 0.5 * np.cos(TAU * (v * count + wander))
    fine = 0.5 + 0.5 * np.cos(TAU * (v * count * 3 + 0.5 + 2 * wander))
    return ridge**4 + 0.3 * fine**3


def pollen(u, v, seed):
    """The grainy coat of an anther."""
    a = np.sin(TAU * (23 * u + 3 * np.sin(TAU * (7 * v + seed))))
    b = np.sin(TAU * (9 * v + 2.5 * np.sin(TAU * (11 * u + 3 * seed))))
    c = np.sin(TAU * (41 * u + 17 * v + seed))
    return 0.4 * a * b + 0.3 * c * np.sin(TAU * (29 * v - 13 * u))


# ---- blades: tepals and leaves ---------------------------------------------------------------------


def shell(name, mid, normal, thick, lift_in, lift_out, kinds, seed, rim=0.5):
    """A blade with real thickness: an inner face, an outer face and a rounded rim, closed all round."""
    rows, cols = mid.shape[:2]
    inner = mid + normal * (thick / 2 + lift_in)[..., None]
    outer = mid - normal * (thick / 2 + lift_out)[..., None]
    r = np.concatenate([np.zeros(cols), np.arange(1, rows), np.full(cols - 1, rows - 1), np.arange(rows - 2, 0, -1)])
    c = np.concatenate([np.arange(cols), np.full(rows - 1, cols - 1), np.arange(cols - 2, -1, -1), np.zeros(rows - 2)])
    r, c = r.astype(int), c.astype(int)
    inward = mid[np.clip(r, 1, rows - 2), np.clip(c, 1, cols - 2)]
    ring = mid[r, c] + unit(mid[r, c] - inward) * (thick[r, c] * rim)[:, None]

    u, v = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, cols), indexing="ij")
    uv = np.stack([u, v], -1).reshape(-1, 2)
    n = rows * cols
    points = np.concatenate([inner.reshape(-1, 3), outer.reshape(-1, 3), ring])
    uvs = np.concatenate([uv, uv, uv[r * cols + c]])
    kind = np.concatenate([np.full(n, kinds[0]), np.full(n, kinds[1]), np.full(len(ring), kinds[2])])

    faces = [grid_faces(rows, cols), grid_faces(rows, cols, n, flip=True)]
    k = np.arange(len(r))
    j = (k + 1) % len(r)
    top, bottom = r * cols + c, n + r * cols + c
    faces += [quads(top[k], 2 * n + k, 2 * n + j, top[j]), quads(2 * n + k, bottom[k], bottom[j], 2 * n + j)]
    faces = np.concatenate(faces)
    # The inner face must look along the normal it was built from.
    a, b, cc = (points[faces[0, i]] for i in range(3))
    if np.dot(np.cross(b - a, cc - a), normal[0, 0]) < 0:
        faces = faces[:, ::-1]
    return Part(name, points, faces, uvs, kind, seed)


def blade(name, spec, detail, kinds, vein_count, spots=()):
    """
    A tepal or a leaf. A centre line leaves `at` along the frame's tangent and turns as it goes: `pitch`
    bends it back, away from its inner face, `yaw` bends it sideways and `twist` rolls it. Across the line
    the blade is an arc, cupped toward the inner face at the base and flatter or rolled back toward the tip.
    """
    rows, cols = detail["rows"], detail["cols"]
    if spec.get("slim"):
        rows, cols = max(24, int(rows * spec["slim"])), max(13, int(cols * spec["slim"]) | 1)
    u = np.linspace(0, 1, rows)
    v = np.linspace(-1, 1, cols)
    step = spec["length"] / (rows - 1)
    pitch, yaw, twist = spec["pitch"](u), spec["yaw"](u), spec["twist"](u)

    t, n, b = (np.array(x, float) for x in spec["frame"])
    c = np.array(spec["at"], float)
    centre, T, N, B = [], [], [], []
    for i in range(rows):
        if i:
            dp, dy, dt = pitch[i] - pitch[i - 1], yaw[i] - yaw[i - 1], twist[i] - twist[i - 1]
            t, n = t * math.cos(dp) - n * math.sin(dp), n * math.cos(dp) + t * math.sin(dp)
            t, b = t * math.cos(dy) + b * math.sin(dy), b * math.cos(dy) - t * math.sin(dy)
            n, b = n * math.cos(dt) + b * math.sin(dt), b * math.cos(dt) - n * math.sin(dt)
            t = unit(t)
            n = unit(n - t * np.dot(n, t))
            b = np.cross(t, n)
            c = c + t * step
        centre.append(c), T.append(t), N.append(n), B.append(b)
    centre, N, B = np.array(centre)[:, None], np.array(N)[:, None], np.array(B)[:, None]

    U, V = u[:, None], v[None, :]
    w = spec["width"](u)[:, None]
    x = w * V
    arc = spec["cup"](u)[:, None] * V
    safe = np.where(np.abs(arc) < 1e-5, 1.0, arc)
    across = np.where(np.abs(arc) < 1e-5, x, x * np.sin(safe) / safe)
    rise = np.where(np.abs(arc) < 1e-5, x * arc / 2, x * (1 - np.cos(safe)) / safe)
    # A crease: the two halves also meet at an angle along the midrib, like a folded sheet.
    rise = rise + np.tan(spec.get("crease", 0.0)) * np.sqrt(x**2 + 0.3**2) * (1 - 0.6 * U)
    lean = N * np.cos(arc)[..., None] - B * np.sin(arc)[..., None]

    # The furrow down the middle, deepest at the claw.
    furrow = spec["furrow"] * spec["furrow_along"](u)[:, None] * np.exp(-((x / spec["furrow_width"]) ** 2))
    # Ruffles: folds that grow toward the margin, each side with its own rhythm, never evenly spaced.
    wave = np.zeros_like(x)
    for amp, freq, left, right, power in spec["ruffles"]:
        phase = np.where(V < 0, left, right)
        wander = 0.05 * np.sin(TAU * (1.7 * U + 3 * phase)) + 0.025 * np.sin(TAU * (4.3 * U + 7 * phase))
        wave += amp * np.abs(V) ** power * np.sin(TAU * (freq * (U + wander) + phase))
    wave *= spec["ruffle_along"](u)[:, None]
    # Pleats: shallow folds that run the length of the blade on either side of the midrib.
    amp, count, left, right = spec["pleats"]
    wave += amp * np.sin(TAU * (count * np.abs(V) + np.where(V < 0, left, right))) * smooth(np.abs(V) * 3.5) * smooth((1 - np.abs(V)) * 5) * spec["pleat_along"](u)[:, None]
    # A slow roll of the whole blade from side to side.
    wave += spec["sway"][0] * V * np.sin(TAU * (spec["sway"][1] * U + spec["sway"][2])) * smooth(U * 3)
    mid = centre + B * across[..., None] + N * rise[..., None] + lean * (wave - furrow)[..., None]

    normal = grid_normals(mid)
    if np.sum(normal * lean) < 0:
        normal = -normal
    # Thin at the margin, an even blade inside it, and a thick rib down the middle.
    edge = spec["edge"]
    # At its root the blade thins to nothing, so it grows out of the stem instead of ending in a cut.
    margin = smooth((1 - np.abs(V)) * w / spec["margin"]) * smooth(U / spec["root"])
    body = edge + (spec["blade"](u)[:, None] - edge) * margin
    body = body + (spec["thick"](u)[:, None] - spec["blade"](u)[:, None]) * np.exp(-((x / spec["rib"]) ** 2)) * margin
    keel = spec["keel"] * (1 - U) ** 0.7 * np.exp(-((x / (spec["furrow_width"] * 1.3)) ** 2)) * smooth(U / spec["root"])
    # The furrow's two lips stand up on the inner face.
    lips = spec["lips"] * spec["furrow_along"](u)[:, None] * np.exp(-(((np.abs(x) - spec["furrow_width"] * 1.7) / (spec["furrow_width"] * 0.8)) ** 2))
    lift_in = lips
    lift_out = keel
    if detail["relief"]:
        fade = smooth((1 - np.abs(V)) * 6) * smooth(U * 12) * (1 - 0.45 * U)
        ribs = veins(U, V * 0.5 + 0.5, vein_count, spec["seed"]) * fade
        lift_in = lift_in - spec["vein"] * 0.7 * ribs + spot_relief(spots, U, x, spec["length"])
        lift_out = lift_out + spec["vein"] * ribs
    part = shell(name, mid, normal, body, lift_in, lift_out, kinds, spec["seed"], rim=0.3)
    part.inner = mid + normal * (body / 2 + lift_in)[..., None]
    part.normal = normal
    part.width = w
    return part


def at_uv(grid, u, v):
    """A point of a (rows, cols) grid at u in 0..1 and v in -1..1."""
    rows, cols = grid.shape[:2]
    r, c = u * (rows - 1), (v * 0.5 + 0.5) * (cols - 1)
    r0, c0 = min(int(r), rows - 2), min(int(c), cols - 2)
    fr, fc = r - r0, c - c0
    return (
        grid[r0, c0] * (1 - fr) * (1 - fc)
        + grid[r0 + 1, c0] * fr * (1 - fc)
        + grid[r0, c0 + 1] * (1 - fr) * fc
        + grid[r0 + 1, c0 + 1] * fr * fc
    )


def plan_spots(spec, count, rng):
    """
    Where the raised spots of a tepal stand, measured on the flat blade: millimetres along and across.
    Close to the furrow at the base they are short fingers; further out they flatten into low warts and
    thin out.
    """
    length, found, tries = spec["length"], [], 0
    while len(found) < count and tries < count * 80:
        tries += 1
        u = 0.085 + 0.36 * rng.random() ** 1.7
        half = float(spec["width"](np.array([u]))[0])
        # Most stand in rows beside the furrow; the rest scatter toward the margin as the blade widens.
        near = rng.random() < 0.55
        x = (rng.uniform(1.3, 2.9) if near else rng.uniform(2.4, 2.4 + (0.2 + 1.5 * u) * half)) * rng.choice([-1, 1])
        if abs(x) > 0.84 * half:
            continue
        at = np.array([u * length, x])
        if any(np.linalg.norm(at - q["at"]) < 0.8 + 1.7 * u for q in found):
            continue
        finger = rng.random() < 1.2 - 5.0 * u
        found.append(
            dict(
                at=at,
                u=u,
                v=x / half,
                height=rng.uniform(0.6, 1.05) * (1 - 1.5 * u) if finger else rng.uniform(0.18, 0.36),
                radius=rng.uniform(0.3, 0.4) if finger else rng.uniform(0.38, 0.62),
                oval=rng.uniform(0.78, 1.28),
                turn=rng.random() * math.pi,
            )
        )
    return found


def spot_relief(spots, U, x, length):
    """The spots as a height over the blade: each a rounded top on a skirt that runs out into the face."""
    out = np.zeros(np.broadcast_shapes(U.shape, x.shape))
    along = np.broadcast_to(U * length, out.shape)
    across = np.broadcast_to(x, out.shape)
    for spot in spots:
        reach = spot["radius"] * 2.2
        rows = np.where(np.abs(along[:, 0] - spot["at"][0]) < reach)[0]
        if not len(rows):
            continue
        r0, r1 = rows[0], rows[-1] + 1
        da, dx = along[r0:r1] - spot["at"][0], across[r0:r1] - spot["at"][1]
        c, s = math.cos(spot["turn"]), math.sin(spot["turn"])
        d = np.hypot((da * c + dx * s) / spot["oval"], (dx * c - da * s) * spot["oval"]) / spot["radius"]
        dome = np.sqrt(np.maximum(1 - d**2, 0)) * 0.7 + np.exp(-((d / 0.9) ** 2)) * 0.3
        out[r0:r1] = np.maximum(out[r0:r1], spot["height"] * dome * (d < 2.2))
    return out


def papillae(name, petal, spots, detail):
    """The spots as small domes of their own, for the levels of detail too coarse to raise them from the face."""
    sides, rings = detail["spot"]
    points, faces, uvs = [], [], []
    for spot in spots:
        u, v = spot["u"], spot["v"]
        p = at_uv(petal.inner, u, v)
        normal = unit(at_uv(petal.normal, u, v))
        side = unit(np.cross(normal, [0.3, 0.5, 0.8]))
        other = np.cross(normal, side)
        c, s = math.cos(spot["turn"]), math.sin(spot["turn"])
        side, other = side * c + other * s, other * c - side * s
        base = len(points)
        for k in range(rings + 1):
            t = k / (rings + 1)
            r = spot["radius"] * ((1 - t**2) ** 0.5 * 0.7 + (1 - t) ** 3 * 0.9)
            centre = p + normal * (spot["height"] * t - 0.12 * (k == 0))
            for j in range(sides):
                a = TAU * j / sides
                points.append(centre + (side * math.cos(a) * spot["oval"] + other * math.sin(a) / spot["oval"]) * r)
                uvs.append((u, v * 0.5 + 0.5))
        points.append(p + normal * spot["height"])
        uvs.append((u, v * 0.5 + 0.5))
        tip = len(points) - 1
        for k in range(rings):
            for j in range(sides):
                a, b = base + k * sides + j, base + k * sides + (j + 1) % sides
                faces += [(a, b, b + sides), (a, b + sides, a + sides)]
        for j in range(sides):
            faces.append((base + rings * sides + j, base + rings * sides + (j + 1) % sides, tip))
    return Part(name, np.array(points), np.array(faces), np.array(uvs), KIND["papilla"], petal.seed)


# ---- tubes: stem, filaments, style, anthers, bud ---------------------------------------------------


def spline(points, count):
    """A smooth line through points (Catmull-Rom), `count` samples spaced evenly along it."""
    p = np.asarray(points, float)
    p = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    fine = []
    for k in range(len(p) - 3):
        t = np.linspace(0, 1, 40, endpoint=False)[:, None]
        a, b, c, d = p[k], p[k + 1], p[k + 2], p[k + 3]
        fine.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    fine = np.concatenate(fine + [p[-2][None]])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(fine, axis=0), axis=1))])
    want = np.linspace(0, along[-1], count)
    return np.stack([np.interp(want, along, fine[:, k]) for k in range(3)], 1)


def frames(path, start=None):
    """A tangent and two sides for every point of a path, carried along without twisting."""
    t = unit(np.gradient(path, axis=0))
    side = unit(np.cross(t[0], [0, 1, 0] if abs(t[0][1]) < 0.9 else [1, 0, 0])) if start is None else unit(start)
    side = unit(side - t[0] * np.dot(side, t[0]))
    sides = [side]
    for k in range(1, len(path)):
        side = unit(side - t[k] * np.dot(side, t[k]))
        sides.append(side)
    sides = np.array(sides)
    return t, sides, np.cross(t, sides)


def tube(name, path, radius, around, kind, seed=0.0, start=None, cap=(True, True), squash=None):
    """
    A tube along a path. `radius` is one number per point, or (points, around) for a shaped section.
    Each end closes on a low dome.
    """
    t, e1, e2 = frames(path, start)
    count = len(path)
    radius = np.asarray(radius, float)
    if radius.ndim == 1:
        radius = np.repeat(radius[:, None], around, 1)
    angle = TAU * np.arange(around) / around
    ring = e1[:, None] * np.cos(angle)[None, :, None] + e2[:, None] * np.sin(angle)[None, :, None]
    if squash is not None:
        ring = e1[:, None] * np.cos(angle)[None, :, None] * squash[0] + e2[:, None] * np.sin(angle)[None, :, None] * squash[1]
    points = (path[:, None] + ring * radius[..., None]).reshape(-1, 3)
    u, v = np.meshgrid(np.linspace(0, 1, count), np.arange(around) / around, indexing="ij")
    uv = np.stack([u, v], -1).reshape(-1, 2)
    faces = [grid_faces(count, around, wrap=True, flip=True)]
    extra, extra_uv = [], []
    for end, row, sign in ((0, 0, -1), (1, count - 1, 1)):
        if not cap[end]:
            continue
        mean = radius[row].mean()
        extra.append(path[row] + t[row] * sign * mean * 0.45)
        extra_uv.append((float(end), 0.0))
        tip = len(points) + len(extra) - 1
        k = np.arange(around)
        a, b = row * around + k, row * around + (k + 1) % around
        faces.append(np.stack([a, b, np.full(around, tip)], 1) if sign > 0 else np.stack([b, a, np.full(around, tip)], 1))
    if extra:
        points = np.concatenate([points, extra])
        uv = np.concatenate([uv, extra_uv])
    return Part(name, points, np.concatenate(faces), uv, kind, seed)


def count_for(length, detail, least=8):
    return max(least, int(length * detail["along"]))


# ---- the plant --------------------------------------------------------------------------------------

LEAN = rad(30)
AXIS = np.array([math.sin(LEAN), 0.0, math.cos(LEAN)])  # the way the open flower faces
ORIGIN = np.array([7.0, 0.0, 56.0])  # where its tepals meet
OUT = unit(np.cross([0, 1, 0], AXIS))  # across the flower, toward its low side
ALONG = np.cross(AXIS, OUT)
UP = np.array([0.0, 0.0, 1.0])

STEM = [(0, 0, 0), (0.9, 0.5, 13), (-0.5, -0.4, 28), (0.7, 0.2, 40), ORIGIN - AXIS * 9 + [-0.3, 0, 0], ORIGIN + AXIS * 1.0]


def tepal_spec(rng, k, inner):
    """One tepal. Every number that shapes it is drawn again for each, so no two match."""
    turn = rad(90 + 120 * k + (60 if not inner else 0) + rng.uniform(-5, 5))
    radial = OUT * math.cos(turn) + ALONG * math.sin(turn)
    start = rad(rng.uniform(4, 8) if inner else rng.uniform(9, 13))
    # Petals stand more upright in the throat, so they lie inside the sepals where the two overlap.
    half = rad(rng.uniform(50, 58) if inner else rng.uniform(63, 70))
    back = rad(rng.uniform(116, 138) if inner else rng.uniform(124, 150))
    back -= rad(34) * max(0.0, -radial[2]) / 0.5  # the low side of a leaning flower curls back less
    curl = rad(rng.uniform(6, 30))
    bend, roll = rad(rng.uniform(-11, 11)), rad(rng.uniform(-24, 24))
    length = rng.uniform(43.5, 47) if inner else rng.uniform(45, 49)
    widest = rng.uniform(9.8, 11.2) if inner else rng.uniform(5.9, 6.8)
    rise, fall = (rng.uniform(0.78, 0.9), rng.uniform(0.84, 0.96)) if inner else (rng.uniform(0.88, 1.0), rng.uniform(0.95, 1.08))
    peak = (rise / (rise + fall)) ** rise * (fall / (rise + fall)) ** fall
    claw = 2.5 if inner else 2.7
    cup = [rad(rng.uniform(64, 78)), rad(rng.uniform(13, 22) if inner else rng.uniform(22, 32)), rad(rng.uniform(-16, -4))]
    ruffle = rng.uniform(1.7, 2.4) if inner else rng.uniform(0.6, 1.0)
    pleat = rng.uniform(0.3, 0.5) if inner else rng.uniform(0.14, 0.24)
    tangent = AXIS * math.cos(start) + radial * math.sin(start)
    normal = -radial * math.cos(start) + AXIS * math.sin(start)
    return dict(
        seed=rng.random(),
        length=length + 1.8,
        # The claw starts inside the swelling at the top of the stalk, so no cut end shows.
        at=ORIGIN + radial * (0.9 if inner else 1.3) + AXIS * (-1.6 if inner else -2.2),
        frame=(tangent, normal, np.cross(tangent, normal)),
        pitch=lambda u: start + (half - start) * smooth(u / 0.5) ** 0.9 + (back - half) * smooth((u - 0.4) / 0.6) ** 1.25 + curl * smooth((u - 0.78) / 0.22),
        yaw=lambda u: bend * u**1.6,
        twist=lambda u: roll * smooth((u - 0.25) / 0.75) ** 1.3,
        width=lambda u: 0.12 + claw * (1 - u) ** 0.5 * (1 - smooth(u / 0.3)) + widest * u**rise * (1 - u) ** fall / peak,
        cup=lambda u: cup[0] + (cup[1] - cup[0]) * smooth(u / 0.34) + (cup[2] - cup[1]) * smooth((u - 0.5) / 0.5),
        furrow=rng.uniform(0.85, 1.05),
        furrow_along=lambda u: 0.06 + 0.94 * (1 - smooth(u / 0.6)) ** 1.3,
        furrow_width=rng.uniform(0.6, 0.78),
        lips=rng.uniform(0.24, 0.36),
        keel=rng.uniform(0.42, 0.6),
        ruffles=[
            (ruffle, rng.uniform(3.1, 4.5), rng.random(), rng.random(), rng.uniform(1.9, 2.5)),
            (ruffle * rng.uniform(0.28, 0.42), rng.uniform(6.8, 9.4), rng.random(), rng.random(), rng.uniform(2.6, 3.4)),
        ],
        ruffle_along=lambda u: smooth((u - 0.16) / 0.3) * (1 - smooth((u - 0.8) / 0.19)),
        pleats=(pleat, rng.uniform(1.3, 2.1), rng.random(), rng.random()),
        pleat_along=lambda u: smooth((u - 0.06) / 0.2) * (1 - smooth((u - 0.5) / 0.4)),
        sway=(rng.uniform(0.3, 0.9), rng.uniform(0.8, 1.5), rng.random()),
        thick=lambda u: 1.5 - 0.85 * u,
        blade=lambda u: 0.72 - 0.26 * u,
        rib=rng.uniform(1.7, 2.2),
        margin=1.8,
        root=0.085,
        edge=0.3,
        vein=0.085,
    )


def leaf_spec(rng, at, tangent, away, length, widest, spread=None):
    """A leaf: it clasps the stem with a wide base, then arches away and droops a little at the tip."""
    start = rad(spread[0] if spread else rng.uniform(10, 18))
    half, back = rad(spread[1] if spread else rng.uniform(56, 74)), rad(spread[2] if spread else rng.uniform(92, 118))
    bend, roll = rad(rng.uniform(-14, 14)), rad(rng.uniform(-30, 30))
    cup = [rad(rng.uniform(40, 52)), rad(rng.uniform(16, 26)), rad(rng.uniform(2, 10))]
    t = tangent * math.cos(start) + away * math.sin(start)
    n = -away * math.cos(start) + tangent * math.sin(start)
    return dict(
        seed=rng.random(),
        slim=0.62,
        length=length,
        at=at,
        frame=(t, n, np.cross(t, n)),
        pitch=lambda u: start + (half - start) * smooth(u / 0.4) + (back - half) * smooth((u - 0.35) / 0.65) ** 1.4,
        yaw=lambda u: bend * u**1.5,
        twist=lambda u: roll * smooth((u - 0.2) / 0.8),
        width=lambda u: 0.1 + 1.25 * (1 - u) ** 0.6 * (1 - smooth(u / 0.2)) + widest * u**0.62 * (1 - u) ** 1.05 / 0.487,
        cup=lambda u: cup[0] + (cup[1] - cup[0]) * smooth(u / 0.26) + (cup[2] - cup[1]) * smooth((u - 0.4) / 0.6),
        furrow=rng.uniform(0.42, 0.55),
        furrow_along=lambda u: 1 - 0.75 * u,
        furrow_width=rng.uniform(0.42, 0.52),
        lips=0.0,
        keel=rng.uniform(0.45, 0.6),
        ruffles=[(rng.uniform(0.25, 0.45), rng.uniform(1.6, 2.8), rng.random(), rng.random(), 2.0)],
        ruffle_along=lambda u: smooth((u - 0.1) / 0.3) * (1 - smooth((u - 0.85) / 0.15)),
        pleats=(rng.uniform(0.1, 0.18), rng.uniform(1.0, 1.6), rng.random(), rng.random()),
        pleat_along=lambda u: smooth((u - 0.08) / 0.2) * (1 - smooth((u - 0.6) / 0.35)),
        sway=(rng.uniform(0.2, 0.5), rng.uniform(0.6, 1.1), rng.random()),
        thick=lambda u: 0.95 - 0.45 * u,
        blade=lambda u: 0.5 - 0.14 * u,
        rib=0.8,
        crease=rad(rng.uniform(9, 16)),
        margin=1.6,
        root=0.05,
        edge=0.28,
        vein=0.11,
    )


def stem_at(path, z):
    k = int(np.argmin(np.abs(path[:, 2] - z)))
    return path[k], unit(path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)])


def anther(name, at, along, face, detail, rng):
    """
    An anther: two long sacs of pollen side by side, a deep groove between them on the open face and a
    shallower one on the back where the filament holds it at the middle. It tapers to both ends.
    """
    length, wide, deep = rng.uniform(6.6, 8.2), rng.uniform(1.05, 1.25), rng.uniform(0.78, 0.92)
    count = count_for(length, detail, 14) * 2
    s = np.linspace(-1, 1, count)
    bow = rng.uniform(0.3, 0.7)
    side = unit(np.cross(along, face))
    path = at + along[None] * (s * length / 2)[:, None] + face[None] * (bow * (s**2 - 0.2))[:, None] + face * deep * 0.75
    around = detail["around"] + 12
    angle = TAU * np.arange(around) / around
    body = (1 - np.abs(s) ** 2.8) ** 0.55 * (1 + 0.06 * np.sin(s * 2.3 + bow * 9))

    def dent(at, width):
        return np.exp(-((((angle - at + math.pi) % TAU - math.pi) / width) ** 2))

    groove = 1 - 0.46 * dent(math.pi / 2, 0.3) - 0.26 * dent(-math.pi / 2, 0.36) + 0.07 * dent(0, 0.7) + 0.07 * dent(math.pi, 0.7)
    radius = np.maximum(body[:, None], 0.06) * groove[None, :]
    seed = rng.random()
    if detail["relief"]:
        u, v = np.meshgrid(np.linspace(0, 1, count), np.arange(around) / around, indexing="ij")
        radius = radius * (1 + 0.075 * pollen(u, v, seed) * np.minimum(body[:, None] * 2, 1))
    return tube(name, path, radius, around, KIND["anther"], seed, start=side, squash=(wide, deep))


def stigma(name, at, axis, detail, rng):
    """Three swollen lobes, each split by a shallow cleft that runs to a hollow in the middle."""
    around, rings = detail["around"] * 3, max(10, detail["around"] + 4)
    side = unit(np.cross(axis, [0.2, 1, 0.1]))
    other = np.cross(axis, side)
    turn = rng.random() * TAU
    points, uvs = [], []
    for k in range(rings + 1):
        lat = math.pi * (k / rings) ** 0.85 * 0.9  # 0 at the top; the underside runs into the style
        for j in range(around):
            a = TAU * j / around
            lobe = math.cos(3 * a + turn)
            swell = 1 + 0.3 * lobe * math.sin(lat) ** 1.2
            cleft = 0.5 + 0.5 * lobe
            radial = math.sin(lat) * 1.5 * swell + 0.5 * smooth((lat - 2.0) / 0.8)
            height = math.cos(lat) * 1.05 * (1 + 0.16 * lobe) - 0.55 * math.exp(-((lat / 0.45) ** 2)) - 0.22 * cleft**6 * math.exp(-(((lat - 0.7) / 0.6) ** 2))
            if detail["relief"]:
                radial *= 1 + 0.035 * math.sin(19 * a + 5 * lat) * math.sin(13 * lat + 2 * a) * math.sin(lat)
            points.append(at + (side * math.cos(a) + other * math.sin(a)) * radial + axis * (height + 0.75))
            uvs.append((k / rings, j / around))
    return Part(name, np.array(points), grid_faces(rings + 1, around, wrap=True), np.array(uvs), KIND["stigma"], rng.random())


def bud(name, base, axis, detail, rng):
    """A closed bud: three sepals edge to edge, a ridge down each and a seam where two meet."""
    length = 28.0
    count = count_for(length, detail, 24) * 2
    s = np.linspace(0, 1, count)
    lean = unit(np.cross(axis, [0, 1, 0]))
    path = base + axis[None] * (s * length)[:, None] + lean[None] * (1.9 * np.sin(s * math.pi * 0.9) * s)[:, None]
    around = detail["around"] * 3
    angle = TAU * np.arange(around) / around
    # Slim where it leaves the stalk, widest past the middle, closing to a blunt point.
    body = 1.5 + 3.3 * np.sin(math.pi * s**0.86) ** 1.3 * (1 - 0.2 * s)
    body = body * np.sqrt(np.maximum(1 - np.clip((s - 0.86) / 0.14, 0, 1) ** 2.4, 0.004))
    third = ((angle[None, :] * 3 / TAU + 0.5 + 0.2 * s[:, None] + 0.04 * np.sin(5 * s[:, None])) % 1) - 0.5  # 0 on a ridge, ±0.5 on a seam
    ridge = 0.07 * np.exp(-((third / 0.06) ** 2)) + 0.055 * np.cos(TAU * third) + 0.02 * np.exp(-(((np.abs(third) - 0.22) / 0.05) ** 2))
    seam = -(0.09 + 0.1 * s[:, None] ** 3) * np.exp(-(((np.abs(third) - 0.5) / 0.035) ** 2))
    grow = smooth(s * 5)[:, None]
    lopsided = 1 + 0.035 * np.cos(angle[None, :] + 1.3 + 2 * s[:, None])
    radius = body[:, None] * (1 + (ridge + seam) * grow) * lopsided
    if detail["relief"]:
        u, v = np.meshgrid(s, np.arange(around) / around, indexing="ij")
        radius = radius + 0.04 * veins(u, (third + 0.5), 9, 0.37) * grow * np.minimum(body[:, None] / 3, 1)
    part = tube(name, path, radius, around, KIND["bud"], rng.random(), start=lean)
    part.tip = path[-1]
    return part


LEAVES = [(4.5, 42, 4.6), (10.5, 40, 4.4), (17, 37, 4.2), (23.5, 34, 3.9), (29.5, 30, 3.6)]  # height, length, half width
BRANCH = 37.5  # where the bud's stalk leaves the stem
BUD_AXIS = unit([-0.3, 0.16, 0.94])
BUD_BASE = np.array([-10.5, 5.6, 53.0])


def build(level="web", seed=11):
    """Every part of the lily at one level of detail."""
    detail = DETAIL[level]
    parts = []

    # The stem, a little thicker at each node where a leaf or the bud's stalk leaves it. Under the flower
    # it widens into the swelling the tepals grow from.
    stem = spline(STEM, count_for(64, detail) * 2)
    s = np.linspace(0, 1, len(stem))
    radius = 1.8 - 0.5 * s + 0.2 * np.exp(-((s / 0.03) ** 2))
    for z in [leaf[0] for leaf in LEAVES] + [BRANCH - 2, BRANCH]:
        radius += 0.2 * np.exp(-(((stem[:, 2] - z) / 1.5) ** 2))
    radius += 1.3 * smooth((s - 0.82) / 0.15) ** 1.4 * (1 - 0.5 * smooth((s - 0.975) / 0.025))
    around = detail["around"] + 8
    angle = TAU * np.arange(around) / around
    ribs = 1 + 0.03 * np.cos(6 * angle[None, :] + 4 * s[:, None]) * (1 - smooth((s[:, None] - 0.85) / 0.1))
    parts.append(tube("stem", stem, radius[:, None] * ribs, around, KIND["stem"], 0.2))

    # Tepals: the sepals first, the petals inside them.
    for inner in (False, True):
        for k in range(3):
            name = f"{'petal' if inner else 'sepal'}-{k}"
            spec = tepal_spec(dice(name, seed), k, inner)
            spots = plan_spots(spec, 62 if inner else 30, dice(name + "-spots", seed))
            # The outer three are sepals in all but colour, and carry fewer veins: the page's shader has to know.
            kinds = ("tepal_in", "tepal_out", "tepal_rim") if inner else ("sepal_in", "sepal_out", "tepal_rim")
            tepal = blade(name, spec, detail, tuple(KIND[kind] for kind in kinds), VEINS["tepal" if inner else "sepal"], spots)
            parts.append(tepal)
            if not detail["relief"]:
                parts.append(papillae(f"{name}-spots", tepal, spots, detail))

    # The pistil: ovary, style, stigma. The style rises a little toward the sky, as on a leaning flower,
    # and widens into the stigma.
    ovary_top = ORIGIN + AXIS * 8.2
    ovary = np.linspace(ORIGIN - AXIS * 0.6, ovary_top, count_for(9, detail, 10) * 2)
    s = np.linspace(0, 1, len(ovary))
    around = detail["around"] * 2
    angle = TAU * np.arange(around) / around
    lobes = 1 + 0.1 * np.cos(3 * angle) - 0.05 * np.cos(6 * angle)
    body = (1.05 + 0.6 * np.sin(math.pi * s**0.8) ** 0.7)[:, None] * (1 + (lobes[None, :] - 1) * smooth(s * 5)[:, None] * (1 - 0.6 * smooth((s - 0.8) / 0.2))[:, None])
    parts.append(tube("ovary", ovary, body, around, KIND["ovary"], 0.4, start=OUT))
    lift = unit(UP - AXIS * np.dot(UP, AXIS))
    style_tip = ovary_top + AXIS * 29.0 + lift * 5.5
    style = spline([ovary_top - AXIS * 0.8, ovary_top + AXIS * 9 + lift * 0.3, ovary_top + AXIS * 20 + lift * 2.4, style_tip], count_for(30, detail) * 2)
    s = np.linspace(0, 1, len(style))
    parts.append(tube("style", style, 0.5 + 0.14 * s + 0.5 * smooth((s - 0.86) / 0.14) ** 1.5, detail["around"] + 4, KIND["style"], 0.6))
    end = unit(style[-1] - style[-2])
    parts.append(stigma("stigma", style_tip - end * 0.5, end, detail, dice("stigma", seed)))

    # Six stamens, one before each tepal. A filament thins to a thread where it holds its anther.
    for k in range(6):
        rng = dice(f"stamen-{k}", seed)
        turn = rad(90 + 60 * k + rng.uniform(-9, 9))
        radial = OUT * math.cos(turn) + ALONG * math.sin(turn)
        reach, spread = rng.uniform(26.5, 31.5), rng.uniform(8.5, 13.0)
        foot = ORIGIN + radial * 1.35 + AXIS * 0.4
        knots = [foot]
        for f in (0.3, 0.65, 1.0):
            knots.append(foot + AXIS * reach * f + radial * spread * f**1.9 + lift * (3.2 * f**2.2) + ALONG * rng.uniform(-0.5, 0.5) * f)
        path = spline(knots, count_for(reach, detail) * 2)
        s = np.linspace(0, 1, len(path))
        parts.append(tube(f"filament-{k}", path, 0.6 - 0.26 * s - 0.14 * smooth((s - 0.82) / 0.18), detail["around"], KIND["filament"], rng.random(), squash=(1.12, 0.88)))
        end = unit(path[-1] - path[-3])
        # An anther lies across its filament and tips whichever way it was last knocked.
        across = unit(np.cross(end, radial) + end * rng.uniform(-0.55, 0.55) + radial * rng.uniform(-0.45, 0.45))
        face = unit(np.cross(across, np.cross(end, across)) * -1)
        parts.append(anther(f"anther-{k}", path[-1] - end * 0.1, across, -face, detail, rng))

    # Leaves up the stem, a little more than a third of a turn apart, shorter toward the top.
    rng = dice("leaves", seed)
    turn = rng.random() * TAU
    for k, (z, length, widest) in enumerate(LEAVES):
        at, tangent = stem_at(stem, z)
        turn += rad(137.5) + rng.uniform(-0.2, 0.2)
        away = unit(np.array([math.cos(turn), math.sin(turn), 0]))
        away = unit(away - tangent * np.dot(away, tangent))
        spec = leaf_spec(rng, at + away * 1.15 - tangent * 1.2, tangent, away, length, widest)
        parts.append(blade(f"leaf-{k}", spec, detail, (KIND["leaf_in"], KIND["leaf_out"], KIND["tepal_rim"]), VEINS["leaf"]))

    # The bud's stalk grows from the angle between the stem and a small leaf that spreads wide below it.
    at, tangent = stem_at(stem, BRANCH)
    toward = unit([BUD_BASE[0] - at[0], BUD_BASE[1] - at[1], 0])
    below, below_tangent = stem_at(stem, BRANCH - 2.2)
    spec = leaf_spec(rng, below + toward * 1.1 - below_tangent * 0.8, below_tangent, toward, 25, 3.2, spread=(46, 74, 102))
    parts.append(blade("leaf-bract", spec, detail, (KIND["leaf_in"], KIND["leaf_out"], KIND["tepal_rim"]), VEINS["leaf"]))
    stalk = spline([at - toward * 0.3, at + toward * 2.2 + UP * 4.2, BUD_BASE - BUD_AXIS * 6.5 + toward * 0.4, BUD_BASE + BUD_AXIS * 0.8], count_for(22, detail) * 2)
    s = np.linspace(0, 1, len(stalk))
    parts.append(tube("bud-stalk", stalk, 1.2 - 0.2 * s + 0.45 * (1 - smooth(s / 0.12)) + 0.5 * smooth((s - 0.8) / 0.2), detail["around"] + 4, KIND["stem"], 0.8))
    parts.append(bud("bud", BUD_BASE, BUD_AXIS, detail, dice("bud", seed)))
    return parts


def merge(parts):
    """All parts as one set of points and triangles."""
    points, faces, uv, kind, seed, base = [], [], [], [], [], 0
    for part in parts:
        points.append(part.points)
        faces.append(part.faces + base)
        uv.append(part.uv)
        kind.append(part.kind)
        seed.append(np.full(len(part.points), part.seed))
        base += len(part.points)
    return np.concatenate(points), np.concatenate(faces), np.concatenate(uv), np.concatenate(kind), np.concatenate(seed)


if __name__ == "__main__":
    for level in DETAIL:
        p, f, *_ = merge(build(level))
        print(f"{level}: {len(p)} points, {len(f)} triangles, {p.min(0).round(1)} to {p.max(0).round(1)}")
