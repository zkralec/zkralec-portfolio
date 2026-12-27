"""
Machine parts for the crew, built in Blender without any downloaded model: bevelled boxes, turned parts,
plates with cut-outs, gears, screws and hoses, hung on named joints and written as one file.

Blender's axes while modelling: x right, y away from the reader, z up; a robot faces -y.
"""

import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.append(str(Path(__file__).parent))
from bin import Bin  # noqa: E402

TO_WEB = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # Blender's axes to y up


class Joint:
    def __init__(self, name, parent=None, at=(0, 0, 0), turn=(0, 0, 0), **extras):
        self.name = name
        self.parent = parent
        self.at = Vector(at)
        self.turn = Euler([math.radians(a) for a in turn])
        self.extras = extras
        self.meshes = {}
        self.children = []
        if parent:
            parent.children.append(self)

    def add(self, material, positions, normals):
        self.meshes.setdefault(material, []).append((positions, normals))


ROOTS = []


def model(name, **extras):
    root = Joint(name, **extras)
    ROOTS.append(root)
    return root


def save(path):
    file = Bin()

    def write(joint, parent):
        q = joint.turn.to_quaternion()
        node = file.node(
            joint.name,
            parent,
            TO_WEB @ np.array(joint.at),
            (q.x, q.z, -q.y, q.w),
            **joint.extras,
        )
        for material, parts in joint.meshes.items():
            file.prim(node, material, np.concatenate([p for p, _ in parts]), np.concatenate([n for _, n in parts]))
        for child in joint.children:
            write(child, node)

    for root in ROOTS:
        write(root, -1)
    file.save(path)


# ---- turning Blender objects into triangles -------------------------------------------------------


def place(at, turn):
    return Matrix.Translation(Vector(at)) @ Euler([math.radians(a) for a in turn]).to_matrix().to_4x4()


def take(ob, joint, material, at=(0, 0, 0), turn=(0, 0, 0), angle=32):
    """Evaluates an object's modifiers, moves it into place and files its triangles under a joint."""
    graph = bpy.context.evaluated_depsgraph_get()
    evaluated = ob.evaluated_get(graph)
    mesh = bpy.data.meshes.new_from_object(evaluated, depsgraph=graph)
    if angle is not None:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.set_sharp_from_angle(angle=math.radians(angle))
    collect(mesh, joint, material, place(at, turn))
    bpy.data.meshes.remove(mesh)
    bpy.data.objects.remove(ob)


def collect(mesh, joint, material, matrix):
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    loops = np.empty(count * 3, np.int64)
    mesh.loop_triangles.foreach_get("loops", loops)
    corner = np.empty(len(mesh.loops), np.int64)
    mesh.loops.foreach_get("vertex_index", corner)
    positions = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", positions)
    normals = np.empty(len(mesh.loops) * 3)
    mesh.corner_normals.foreach_get("vector", normals)
    m = np.array(matrix)
    p = positions.reshape(-1, 3)[corner[loops]] @ m[:3, :3].T + m[:3, 3]
    n = normals.reshape(-1, 3)[loops] @ np.linalg.inv(m[:3, :3])
    if np.linalg.det(m[:3, :3]) < 0:
        p = p.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3)
        n = n.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3)
    joint.add(material, p @ TO_WEB.T, n @ TO_WEB.T)


def thing(data):
    ob = bpy.data.objects.new("part", data)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def from_bmesh(bm):
    mesh = bpy.data.meshes.new("part")
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    return thing(mesh)


def bevel(ob, width, segments, angle=30):
    if width <= 0:
        return
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.harden_normals = True
    m.use_clamp_overlap = True


# ---- parts ----------------------------------------------------------------------------------------

AXIS = {"z": (0, 0, 0), "x": (0, 90, 0), "y": (90, 0, 0)}


def box(joint, material, size, at=(0, 0, 0), turn=(0, 0, 0), round=0.01, segments=3, taper=None):
    """A box with rounded edges; `taper` scales its top in x and y."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if taper and v.co.z > 0:
            v.co.x *= taper[0]
            v.co.y *= taper[1]
    ob = from_bmesh(bm)
    bevel(ob, min(round, min(size) * 0.49), segments)
    take(ob, joint, material, at, turn, angle=None)


def turned(joint, material, profile, at=(0, 0, 0), axis="z", turn=None, sides=48, angle=30, cap=True):
    """A turned part: (radius, height) points swept around an axis."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append(
                [
                    bm.verts.new((r * math.cos(2 * math.pi * k / sides), r * math.sin(2 * math.pi * k / sides), z))
                    for k in range(sides)
                ]
            )
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            j = (k + 1) % sides
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[j], b[k]))
            elif len(b) == 1:
                bm.faces.new((a[k], a[j], b[0]))
            else:
                bm.faces.new((a[k], a[j], b[j], b[k]))
    if cap:
        if len(rings[0]) > 1:
            bm.faces.new(rings[0][::-1])
        if len(rings[-1]) > 1:
            bm.faces.new(rings[-1])
    ob = from_bmesh(bm)
    take(ob, joint, material, at, turn if turn is not None else AXIS[axis], angle)


def eased(r, h, round, steps=4, z=0.0):
    """The profile of a cylinder with rounded rims, standing on z."""
    round = min(round, r * 0.98, h * 0.49)
    out = [(0, z)]
    for k in range(steps + 1):
        a = math.pi / 2 * k / steps
        out.append((r - round + round * math.sin(a), z + round - round * math.cos(a)))
    for k in range(steps + 1):
        a = math.pi / 2 * k / steps
        out.append((r - round + round * math.cos(a), z + h - round + round * math.sin(a)))
    out.append((0, z + h))
    return out


def cylinder(joint, material, r, h, at=(0, 0, 0), axis="z", round=0.006, sides=48, turn=None, steps=3):
    """A cylinder centred on `at`."""
    turned(joint, material, eased(r, h, round, steps, -h / 2), at, axis, turn, sides, angle=40)


def ring(joint, material, r, inner, h, at=(0, 0, 0), axis="z", round=0.004, sides=64, turn=None):
    c = min(round, (r - inner) * 0.45, h * 0.45)
    profile = [
        (inner, -h / 2 + c), (inner + c, -h / 2), (r - c, -h / 2), (r, -h / 2 + c),
        (r, h / 2 - c), (r - c, h / 2), (inner + c, h / 2), (inner, h / 2 - c), (inner, -h / 2 + c),
    ]  # fmt: skip
    turned(joint, material, profile, at, axis, turn, sides, angle=30, cap=False)


def ball(joint, material, r, at=(0, 0, 0), sides=40, squash=1.0):
    steps = sides // 2
    profile = [
        (r * math.sin(math.pi * k / steps), -r * squash * math.cos(math.pi * k / steps)) for k in range(steps + 1)
    ]
    profile[0] = (0, profile[0][1])
    profile[-1] = (0, profile[-1][1])
    turned(joint, material, profile, at, sides=sides, angle=80)


def torus(joint, material, r, tube, at=(0, 0, 0), axis="z", sides=64, around=16, turn=None):
    profile = [
        (r + tube * math.cos(2 * math.pi * k / around), tube * math.sin(2 * math.pi * k / around))
        for k in range(around + 1)
    ]
    turned(joint, material, profile, at, axis, turn, sides, angle=80, cap=False)


def plate(joint, material, outline, thickness, holes=(), at=(0, 0, 0), turn=(0, 0, 0), round=0.004, segments=1):
    """A flat part cut from sheet, centred on its thickness, with bevelled edges inside and out."""
    curve = bpy.data.curves.new("plate", "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    round = min(round, thickness * 0.45)
    for loop in (outline, *holes):
        spline = curve.splines.new("POLY")
        spline.points.add(len(loop) - 1)
        for point, (x, y) in zip(spline.points, loop):
            point.co = (x, y, 0, 1)
        spline.use_cyclic_u = True
        spline.use_smooth = True
    curve.extrude = thickness / 2 - round
    curve.bevel_depth = round
    curve.bevel_resolution = segments - 1
    curve.offset = -round
    take(thing(curve), joint, material, at, turn, angle=28)


def hose(joint, material, points, r, at=(0, 0, 0), smooth=True, sides=12, resolution=12):
    """A cable or bent rod through points."""
    curve = bpy.data.curves.new("hose", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = r
    curve.bevel_resolution = max(0, sides // 4 - 1)
    curve.use_fill_caps = True
    curve.resolution_u = resolution
    if smooth:
        spline = curve.splines.new("BEZIER")
        spline.bezier_points.add(len(points) - 1)
        for point, co in zip(spline.bezier_points, points):
            point.co = co
            point.handle_left_type = point.handle_right_type = "AUTO"
    else:
        spline = curve.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for point, co in zip(spline.points, points):
            point.co = (*co, 1)
    take(thing(curve), joint, material, at, angle=50)


# ---- outlines -------------------------------------------------------------------------------------


def circle(r, at=(0, 0), sides=40, start=0.0):
    return [
        (at[0] + r * math.cos(start + 2 * math.pi * k / sides), at[1] + r * math.sin(start + 2 * math.pi * k / sides))
        for k in range(sides)
    ]


def link(a, ra, b, rb, sides=36):
    """The outline around two circles, like a connecting rod."""
    a, b = Vector(a), Vector(b)
    d = b - a
    length = d.length
    along = math.atan2(d.y, d.x)
    lean = math.acos(max(-1, min(1, (ra - rb) / length)))
    points = []
    half = sides // 2
    for k in range(half + 1):
        t = along + lean + (2 * math.pi - 2 * lean) * k / half
        points.append((a.x + ra * math.cos(t), a.y + ra * math.sin(t)))
    for k in range(half + 1):
        t = along - lean + 2 * lean * k / half
        points.append((b.x + rb * math.cos(t), b.y + rb * math.sin(t)))
    return points


def rounded(points, r, steps=5):
    """Rounds the corners of a polygon; r may be a list."""
    out = []
    n = len(points)
    for k in range(n):
        p, a, b = Vector(points[k]), Vector(points[k - 1]), Vector(points[(k + 1) % n])
        radius = r[k] if isinstance(r, (list, tuple)) else r
        u, v = (a - p).normalized(), (b - p).normalized()
        half = u.angle(v) / 2
        reach = min(radius / math.tan(half), (a - p).length * 0.49, (b - p).length * 0.49)
        if radius <= 0 or reach < 1e-5:
            out.append(tuple(p))
            continue
        start, end = p + u * reach, p + v * reach
        for s in range(steps + 1):
            t = s / steps
            q = start * (1 - t) ** 2 + p * 2 * t * (1 - t) + end * t * t
            out.append((q.x, q.y))
    return out


def rect(w, h, at=(0, 0), r=0.0, steps=5):
    x, y = at
    points = [(x - w / 2, y - h / 2), (x + w / 2, y - h / 2), (x + w / 2, y + h / 2), (x - w / 2, y + h / 2)]
    return rounded(points, r, steps) if r else points


def windows(count, inner, outer, spoke, start=0.0, steps=10, r=0.012):
    """The openings between the spokes of a wheel."""
    out = []
    for k in range(count):
        middle = start + 2 * math.pi * (k + 0.5) / count
        half = math.pi / count
        a = half - spoke / 2 / outer
        b = half - spoke / 2 / inner
        if b <= 0.02:
            b = 0.02
        points = [
            (outer * math.cos(middle - a + 2 * a * s / steps), outer * math.sin(middle - a + 2 * a * s / steps))
            for s in range(steps + 1)
        ]
        points += [
            (inner * math.cos(middle + b - 2 * b * s / 3), inner * math.sin(middle + b - 2 * b * s / 3)) for s in range(4)
        ]
        out.append(rounded(points, [r] + [0] * (steps - 1) + [r, r, 0, 0, r], 4))
    return out


def teeth(count, tip, root, share=0.42, crown=0.55):
    """The outline of a toothed wheel."""
    points = []
    step = 2 * math.pi / count
    for k in range(count):
        a = k * step
        wide, narrow = step * share, step * share * crown
        for r, t in ((root, -wide), (tip - (tip - root) * 0.35, -wide * 0.86), (tip, -narrow * 0.55),
                     (tip, narrow * 0.55), (tip - (tip - root) * 0.35, wide * 0.86), (root, wide)):  # fmt: skip
            points.append((r * math.cos(a + t), r * math.sin(a + t)))
    return points


# ---- small assemblies -----------------------------------------------------------------------------


def gear(joint, material, count, tip, thickness, at=(0, 0, 0), turn=(0, 0, 0), depth=None, spokes=5, spoke=None, hub=None, rim=None, round=0.003, start=0.0):
    depth = depth or tip * 0.075
    root = tip - depth
    rim = rim or tip * 0.13
    hub = hub or tip * 0.24
    holes = windows(spokes, hub, root - rim, spoke or tip * 0.11, start, r=tip * 0.06) if spokes else []
    plate(joint, material, teeth(count, tip, root), thickness, holes, at, turn, round)


def screw(joint, material, r, h=None, at=(0, 0, 0), axis="z", turn=None, slot=20):
    """A slotted screw head standing on `at`."""
    h = h or r * 0.55
    turn = turn if turn is not None else AXIS[axis]
    gap = r * 0.13
    halves = []
    for side in (1, -1):
        start = math.asin(gap / r)
        points = [
            (r * math.cos(start + (math.pi - 2 * start) * k / 14), side * r * math.sin(start + (math.pi - 2 * start) * k / 14))
            for k in range(15)
        ]
        halves.append(points if side > 0 else points[::-1])
    matrix = place(at, turn)
    twist = Matrix.Rotation(math.radians(slot), 4, "Z")
    for points in halves:
        points = [tuple((twist @ Vector((x, y, 0))).xy) for x, y in points]
        centre = matrix @ Vector((0, 0, h * 0.62))
        plate(joint, material, points, h * 0.76, (), centre, turn, round=r * 0.1)
    turned(joint, material, eased(r * 0.97, h * 0.35, r * 0.04, 1), at, turn=turn, sides=28)


def jewel(joint, r, at=(0, 0, 0), axis="z", turn=None, setting="gold", stone="ruby", h=None):
    """A ruby bearing in its gold setting, standing on `at`."""
    h = h or r * 0.5
    turn = turn if turn is not None else AXIS[axis]
    turned(joint, setting, [(r * 0.7, 0), (r, 0), (r, h * 0.7), (r * 0.93, h), (r * 0.76, h), (r * 0.7, h * 0.6)], at, turn=turn, sides=40, angle=25, cap=False)
    turned(joint, stone, [(0, h * 0.42), (r * 0.12, h * 0.42), (r * 0.16, h * 0.5), (r * 0.3, h * 0.74), (r * 0.5, h * 0.84), (r * 0.72, h * 0.8), (r * 0.72, 0)], at, turn=turn, sides=36, angle=40, cap=False)
