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
    "stigma", "ovary", "bud", "papilla", "support", "raft",
]  # fmt: skip
KIND = {name: k for k, name in enumerate(KINDS)}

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


def blade(name, spec, detail, kinds, vein_count):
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
    lean = N * np.cos(arc)[..., None] - B * np.sin(arc)[..., None]

    # The furrow down the middle, deepest at the claw.
    furrow = spec["furrow"] * (1 - 0.8 * U) * np.exp(-((x / spec["furrow_width"]) ** 2))
    # Ruffles: waves that grow toward the margin, with their own rhythm on each side.
    wave = np.zeros_like(x)
    for amp, freq, left, right, power in spec["ruffles"]:
        phase = np.where(V < 0, left, right)
        wave += amp * np.abs(V) ** power * np.sin(TAU * (freq * U + phase))
    wave *= spec["ruffle_along"](u)[:, None]
    # A slow roll of the whole blade from side to side.
    wave += spec["sway"][0] * V * np.sin(TAU * (spec["sway"][1] * U + spec["sway"][2])) * smooth(U * 3)
    mid = centre + B * across[..., None] + N * rise[..., None] + lean * (wave - furrow)[..., None]

    normal = grid_normals(mid)
    if np.sum(normal * lean) < 0:
        normal = -normal
    edge = spec["edge"]
    body = edge + (spec["thick"](u)[:, None] - edge) * (1 - V**2) ** 1.4
    keel = spec["keel"] * (1 - U) ** 0.7 * np.exp(-((x / (spec["furrow_width"] * 1.3)) ** 2))
    lift_in = np.zeros_like(x)
    lift_out = keel
    if detail["relief"]:
        fade = smooth((1 - np.abs(V)) * 6) * smooth(U * 12) * (1 - 0.45 * U)
        ribs = veins(U, V * 0.5 + 0.5, vein_count, spec["seed"]) * fade
        lift_in = lift_in - spec["vein"] * 0.7 * ribs
        lift_out = lift_out + spec["vein"] * ribs
    part = shell(name, mid, normal, body, lift_in, lift_out, kinds, spec["seed"])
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


def papillae(name, petal, count, rng, detail):
    """Raised spots on the inner face near the throat: low warts further out, small fingers at the base."""
    sides, rings = detail["spot"]
    found = []
    tries = 0
    while len(found) < count and tries < count * 60:
        tries += 1
        u = 0.07 + 0.36 * rng.random() ** 1.5
        v = (0.14 + 0.72 * rng.random()) * rng.choice([-1, 1])
        if abs(v) > 0.9 - 0.9 * u:
            continue
        p = at_uv(petal.inner, u, v)
        if all(np.linalg.norm(p - q) > 0.95 + 1.2 * u for q, *_ in found):
            found.append((p, u, v))
    points, faces, uvs = [], [], []
    for p, u, v in found:
        normal = unit(at_uv(petal.normal, u, v))
        tall = (1.25 - 2.0 * u) * (0.75 + 0.5 * rng.random())
        height = max(0.32, tall)
        radius = (0.3 + 0.16 * rng.random()) * (1.0 if height < 0.7 else 0.82)
        side = unit(np.cross(normal, [0.3, 0.5, 0.8]))
        other = np.cross(normal, side)
        lean = unit(normal + 0.25 * (rng.random() - 0.5) * side + 0.25 * (rng.random() - 0.5) * other)
        base = len(points)
        for k in range(rings + 1):
            s = k / (rings + 1)
            r = radius * (1 - s**2.2) ** 0.6 * (1.25 - 0.25 * smooth(s * 4))
            centre = p + lean * (height * s) - normal * 0.12 * (k == 0)
            for j in range(sides):
                a = TAU * j / sides
                points.append(centre + (side * math.cos(a) + other * math.sin(a)) * r)
                uvs.append((u, v * 0.5 + 0.5))
        points.append(p + lean * height)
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

STEM = [(0, 0, 0), (0.9, 0.5, 13), (-0.5, -0.4, 28), (0.7, 0.2, 40), ORIGIN - AXIS * 9 + [-0.3, 0, 0], ORIGIN - AXIS * 0.5]


def tepal_spec(rng, k, inner):
    """One tepal. Every number that shapes it is drawn again for each, so no two match."""
    turn = rad(90 + 120 * k + (60 if not inner else 0) + rng.uniform(-5, 5))
    radial = OUT * math.cos(turn) + ALONG * math.sin(turn)
    start = rad(rng.uniform(4, 8) if inner else rng.uniform(9, 13))
    # Petals stand more upright in the throat, so they lie inside the sepals where the two overlap.
    half = rad(rng.uniform(50, 58) if inner else rng.uniform(64, 72))
    back = rad(rng.uniform(128, 150) if inner else rng.uniform(150, 178))
    curl = rad(rng.uniform(25, 60))
    bend, roll = rad(rng.uniform(-11, 11)), rad(rng.uniform(-24, 24))
    length = rng.uniform(43.5, 47) if inner else rng.uniform(45, 49)
    widest = rng.uniform(9.8, 11.2) if inner else rng.uniform(5.9, 6.8)
    rise, fall = (rng.uniform(0.74, 0.86), rng.uniform(0.62, 0.72)) if inner else (rng.uniform(0.85, 0.98), rng.uniform(0.74, 0.84))
    peak = (rise / (rise + fall)) ** rise * (fall / (rise + fall)) ** fall
    claw = 1.7 if inner else 1.9
    cup = [rad(rng.uniform(62, 76)), rad(rng.uniform(13, 22) if inner else rng.uniform(22, 32)), rad(rng.uniform(-16, -4))]
    ruffle = rng.uniform(1.25, 1.8) if inner else rng.uniform(0.5, 0.85)
    tangent = AXIS * math.cos(start) + radial * math.sin(start)
    normal = -radial * math.cos(start) + AXIS * math.sin(start)
    return dict(
        seed=rng.random(),
        length=length,
        at=ORIGIN + radial * (1.3 if inner else 1.9) + AXIS * (0.5 if inner else -0.2),
        frame=(tangent, normal, np.cross(tangent, normal)),
        pitch=lambda u: start + (half - start) * smooth(u / 0.5) ** 0.9 + (back - half) * smooth((u - 0.4) / 0.6) ** 1.25 + curl * smooth((u - 0.82) / 0.18),
        yaw=lambda u: bend * u**1.6,
        twist=lambda u: roll * smooth((u - 0.25) / 0.75) ** 1.3,
        width=lambda u: 0.14 + claw * (1 - u) ** 0.5 * (1 - smooth(u / 0.32)) + widest * u**rise * (1 - u) ** fall / peak,
        cup=lambda u: cup[0] + (cup[1] - cup[0]) * smooth(u / 0.34) + (cup[2] - cup[1]) * smooth((u - 0.5) / 0.5),
        furrow=rng.uniform(0.5, 0.68),
        furrow_width=rng.uniform(0.62, 0.8),
        keel=rng.uniform(0.42, 0.6),
        ruffles=[
            (ruffle, rng.uniform(4.4, 6.4), rng.random(), rng.random(), rng.uniform(2.0, 2.8)),
            (ruffle * rng.uniform(0.3, 0.5), rng.uniform(9.5, 13.5), rng.random(), rng.random(), rng.uniform(2.6, 3.6)),
            (ruffle * rng.uniform(0.1, 0.2), rng.uniform(19, 27), rng.random(), rng.random(), 4.0),
        ],
        ruffle_along=lambda u: smooth((u - 0.14) / 0.3) * (1 - 0.7 * smooth((u - 0.86) / 0.14)),
        sway=(rng.uniform(0.3, 0.9), rng.uniform(0.8, 1.5), rng.random()),
        thick=lambda u: 1.45 - 0.85 * u,
        edge=0.42,
        vein=0.055,
    )


def leaf_spec(rng, at, tangent, away, length, widest):
    start = rad(rng.uniform(28, 40))
    half, back = rad(rng.uniform(58, 76)), rad(rng.uniform(98, 128))
    bend, roll = rad(rng.uniform(-14, 14)), rad(rng.uniform(-30, 30))
    cup = [rad(rng.uniform(55, 70)), rad(rng.uniform(26, 38)), rad(rng.uniform(8, 18))]
    t = tangent * math.cos(start) + away * math.sin(start)
    n = -away * math.cos(start) + tangent * math.sin(start)
    return dict(
        seed=rng.random(),
        slim=0.62,
        length=length,
        at=at,
        frame=(t, n, np.cross(t, n)),
        pitch=lambda u: start + (half - start) * smooth(u / 0.45) + (back - half) * smooth((u - 0.35) / 0.65) ** 1.4,
        yaw=lambda u: bend * u**1.5,
        twist=lambda u: roll * smooth((u - 0.2) / 0.8),
        width=lambda u: 0.12 + 1.5 * (1 - u) ** 0.6 * (1 - smooth(u / 0.25)) + widest * u**0.62 * (1 - u) ** 0.92 / 0.513,
        cup=lambda u: cup[0] + (cup[1] - cup[0]) * smooth(u / 0.3) + (cup[2] - cup[1]) * smooth((u - 0.4) / 0.6),
        furrow=rng.uniform(0.3, 0.42),
        furrow_width=rng.uniform(0.5, 0.62),
        keel=rng.uniform(0.4, 0.55),
        ruffles=[(rng.uniform(0.22, 0.4), rng.uniform(1.8, 3.2), rng.random(), rng.random(), 2.0)],
        ruffle_along=lambda u: smooth((u - 0.1) / 0.3),
        sway=(rng.uniform(0.2, 0.5), rng.uniform(0.6, 1.1), rng.random()),
        thick=lambda u: 1.15 - 0.6 * u,
        edge=0.42,
        vein=0.05,
    )


def stem_at(path, z):
    k = int(np.argmin(np.abs(path[:, 2] - z)))
    return path[k], unit(path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)])


def anther(name, at, along, face, detail, rng):
    """An anther: two long lobes of pollen with a groove between them, held at its middle."""
    length, wide, deep = rng.uniform(6.6, 8.2), rng.uniform(0.95, 1.15), rng.uniform(0.7, 0.85)
    count = count_for(length, detail, 14) * 2
    s = np.linspace(-1, 1, count)
    bow = rng.uniform(0.25, 0.6)
    side = unit(np.cross(along, face))
    path = at + along[None] * (s * length / 2)[:, None] + face[None] * (bow * (s**2 - 0.25))[:, None] + face * deep * 0.8
    around = detail["around"] + 8
    angle = TAU * np.arange(around) / around
    body = (1 - np.abs(s) ** 2.6) ** 0.5
    groove = 1 - 0.3 * np.exp(-(((angle - math.pi / 2 + math.pi) % TAU - math.pi) / 0.42) ** 2) - 0.16 * np.exp(-(((angle + math.pi / 2 + math.pi) % TAU - math.pi) / 0.34) ** 2)
    radius = np.maximum(body[:, None], 0.08) * groove[None, :]
    seed = rng.random()
    if detail["relief"]:
        u, v = np.meshgrid(np.linspace(0, 1, count), np.arange(around) / around, indexing="ij")
        radius = radius * (1 + 0.07 * pollen(u, v, seed))
    return tube(name, path, radius, around, KIND["anther"], seed, start=side, squash=(wide, deep))


def stigma(name, at, axis, detail, rng):
    """Three swollen lobes around a small hollow, wider than the style that carries them."""
    around, rings = detail["around"] * 2, max(8, detail["around"])
    side = unit(np.cross(axis, [0.2, 1, 0.1]))
    other = np.cross(axis, side)
    turn = rng.random() * TAU
    points, uvs = [], []
    for k in range(rings + 1):
        lat = math.pi * k / rings  # 0 at the top
        for j in range(around):
            a = TAU * j / around
            lobes = 1 + 0.26 * math.cos(3 * a + turn) * math.sin(lat) ** 1.5
            r = 1.55 * lobes
            dimple = 0.5 * math.exp(-((lat / 0.5) ** 2))
            radial = math.sin(lat) * r
            height = math.cos(lat) * 1.2 * (1 + 0.12 * math.cos(3 * a + turn)) - dimple + 0.5
            points.append(at + (side * math.cos(a) + other * math.sin(a)) * radial + axis * height)
            uvs.append((k / rings, j / around))
    return Part(name, np.array(points), grid_faces(rings + 1, around, wrap=True), np.array(uvs), KIND["stigma"], rng.random())


def bud(name, base, axis, detail, rng):
    """A closed bud: three sepals edge to edge, a ridge down each and a seam between them."""
    length = 27.0
    count = count_for(length, detail, 24) * 2
    s = np.linspace(0, 1, count)
    lean = unit(np.cross(axis, [0, 1, 0]))
    path = base + axis[None] * (s * length)[:, None] + lean[None] * (1.6 * np.sin(s * math.pi * 0.9) * s)[:, None]
    around = detail["around"] * 3
    angle = TAU * np.arange(around) / around
    body = 1.45 + 3.15 * np.sin(math.pi * np.clip(s, 0, 1) ** 0.82) ** 0.85 * (1 - 0.25 * s)
    body = body * (1 - smooth((s - 0.93) / 0.07) * 0.82)
    third = ((angle[None, :] * 3 / TAU + 0.5 + 0.12 * s[:, None]) % 1) - 0.5  # 0 on a ridge, ±0.5 on a seam
    ridge = 0.075 * np.exp(-((third / 0.07) ** 2)) + 0.05 * np.cos(TAU * third)
    seam = -0.11 * np.exp(-(((np.abs(third) - 0.5) / 0.035) ** 2))
    grow = smooth(s * 6)[:, None]
    radius = body[:, None] * (1 + (ridge + seam) * grow)
    if detail["relief"]:
        u, v = np.meshgrid(s, np.arange(around) / around, indexing="ij")
        radius = radius + 0.035 * veins(u, (third + 0.5), 9, 0.37) * grow
    part = tube(name, path, radius, around, KIND["bud"], rng.random(), start=lean)
    part.tip = path[-1]
    return part


def build(level="web", seed=11):
    """Every part of the lily at one level of detail."""
    detail = DETAIL[level]
    parts = []

    # Stem and the stalk under the flower, swelling where the tepals sit.
    stem = spline(STEM, count_for(64, detail) * 2)
    s = np.linspace(0, 1, len(stem))
    radius = 1.8 - 0.45 * s + 0.95 * smooth((s - 0.94) / 0.06) + 0.25 * np.exp(-((s - 0.0) / 0.03) ** 2)
    around = detail["around"] + 8
    angle = TAU * np.arange(around) / around
    ribs = 1 + 0.035 * np.cos(6 * angle[None, :] + 4 * s[:, None]) * (1 - smooth((s[:, None] - 0.9) / 0.1))
    parts.append(tube("stem", stem, radius[:, None] * ribs, around, KIND["stem"], 0.2))

    # Tepals: the sepals first, the petals inside them.
    for inner in (False, True):
        for k in range(3):
            name = f"{'petal' if inner else 'sepal'}-{k}"
            spec = tepal_spec(dice(name, seed), k, inner)
            tepal = blade(name, spec, detail, (KIND["tepal_in"], KIND["tepal_out"], KIND["tepal_rim"]), 11 if inner else 7)
            parts.append(tepal)
            parts.append(papillae(f"{name}-spots", tepal, 46 if inner else 24, dice(name + "-spots", seed), detail))

    # The pistil: ovary, style, stigma. The style rises a little toward the sky, as on a leaning flower.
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
    parts.append(tube("style", style, 0.62 + 0.1 * s + 0.35 * smooth((s - 0.9) / 0.1), detail["around"] + 4, KIND["style"], 0.6))
    parts.append(stigma("stigma", style_tip - unit(style[-1] - style[-2]) * 0.4, unit(style[-1] - style[-2]), detail, dice("stigma", seed)))

    # Six stamens, one before each tepal.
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
        parts.append(tube(f"filament-{k}", path, 0.56 - 0.2 * s, detail["around"], KIND["filament"], rng.random()))
        end = unit(path[-1] - path[-3])
        # An anther lies across its filament and tips whichever way it was last knocked.
        across = unit(np.cross(end, radial) + end * rng.uniform(-0.55, 0.55) + radial * rng.uniform(-0.45, 0.45))
        face = unit(np.cross(across, np.cross(end, across)) * -1)
        parts.append(anther(f"anther-{k}", path[-1] - end * 0.15, across, -face, detail, rng))

    # Leaves up the stem, a third of a turn and a little more apart, shorter toward the top.
    rng = dice("leaves", seed)
    turn = rng.random() * TAU
    for k, (z, length, widest) in enumerate([(6.5, 41, 4.5), (14.5, 39, 4.3), (23, 35, 4.0), (30.5, 31, 3.7), (37.5, 22, 3.0)]):
        at, tangent = stem_at(stem, z)
        turn += rad(137.5) + rng.uniform(-0.2, 0.2)
        if k == 4:
            turn = rad(152)  # the bract under the bud's stalk
        away = unit(np.array([math.cos(turn), math.sin(turn), 0]) - tangent * tangent[2] * 0)
        away = unit(away - tangent * np.dot(away, tangent))
        spec = leaf_spec(rng, at + away * 1.0, tangent, away, length, widest)
        parts.append(blade(f"leaf-{k}", spec, detail, (KIND["leaf_in"], KIND["leaf_out"], KIND["tepal_rim"]), 4))

    # The bud on its own stalk.
    at, tangent = stem_at(stem, 38.5)
    bud_axis = unit([-0.3, 0.16, 0.94])
    bud_base = np.array([-10.5, 5.6, 53.5])
    stalk = spline([at, at + [-3.2, 1.7, 3.4], bud_base - bud_axis * 6.5 + [-0.6, 0.3, 0], bud_base + bud_axis * 0.8], count_for(22, detail) * 2)
    s = np.linspace(0, 1, len(stalk))
    parts.append(tube("bud-stalk", stalk, 1.25 - 0.2 * s + 0.5 * smooth((s - 0.88) / 0.12), detail["around"] + 4, KIND["stem"], 0.8))
    parts.append(bud("bud", bud_base, bud_axis, detail, dice("bud", seed)))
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
