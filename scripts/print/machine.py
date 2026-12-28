"""
The resin printer, built from machined parts and written for the page:

    /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/print/machine.py [-- --render <folder>]

A slab base carries the light under a shallow vat with a clear floor. Behind the vat stands a column with
a ground steel rail and a lead screw; a carriage rides them and holds the build plate out over the vat on
an arm. Nothing is hidden under a cover.

Millimetres; x right, y away from the reader, z up. The origin is the middle of the vat's floor, where the
resin cures. The carriage is built with the plate's face at z = 0, and the page lifts it. Groups: "body"
stands still, "carriage" moves up and down, "screw" turns, "lens" and "floor" are clear.

Writes src/assets/lab/print/machine.bin: one mesh per group and material, each point tagged with how open
it is to its surroundings.
"""

import math
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.append(str(Path(__file__).parent))
import kit  # noqa: E402
from kit import Group, box, cylinder, plate, rect, ring, screw, turned  # noqa: E402
from pack import Pack, openness, tree_of  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
MATERIALS = ["anodized", "plate", "steel", "black", "rubber", "glass", "film"]

# Heights, all from the vat floor.
BASE_TOP = -76.0
VAT_TOP = 20.0
COLUMN_TOP = 252.0
RAIL_Y, SCREW_X, SCREW_Y = 80.0, 25.0, 73.0
VAT_INNER = (150.0, 100.0)


def threaded(group, material, r, depth, pitch, low, high, at, around=20, per_turn=14):
    """A lead screw: a rod with one thread wound round it."""
    rows = int((high - low) / pitch * per_turn) + 1
    z = np.linspace(low, high, rows)[:, None]
    a = (2 * math.pi * np.arange(around + 1) / around)[None, :]
    wave = 0.5 + 0.5 * np.cos(a - 2 * math.pi * z / pitch)
    radius = r - depth + depth * np.clip(wave * 1.6 - 0.3, 0, 1)
    grid = np.stack([at[0] + radius * np.cos(a), at[1] + radius * np.sin(a), np.broadcast_to(z, radius.shape)], -1)
    normal = np.cross(np.gradient(grid, axis=1), np.gradient(grid, axis=0))
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    i, j = np.meshgrid(np.arange(rows - 1), np.arange(around), indexing="ij")
    corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i, j), (i + 1, j + 1), (i + 1, j)]
    p = np.stack([grid[a, b] for a, b in corners], 2).reshape(-1, 3)
    n = np.stack([normal[a, b] for a, b in corners], 2).reshape(-1, 3)
    group.add(material, p, n)


def cap_screws(group, points, axis="z", r=2.4, h=2.2):
    """Socket-head screws standing on the given points."""
    for at in points:
        cylinder(group, "black", r, h, at, axis, round=0.35, sides=20)
        cylinder(group, "black", r * 0.52, h * 0.5, tuple(np.array(at) + np.array({"z": (0, 0, h * 0.32), "y": (0, -h * 0.32, 0), "x": (h * 0.32, 0, 0)}[axis])), axis, round=0.1, sides=6)


def body():
    g = Group("body")
    # Base: a thick slab with a wide chamfer, on four feet.
    box(g, "anodized", (250, 224, 20), (0, 18, BASE_TOP - 10), round=2.2, segments=2)
    box(g, "anodized", (236, 210, 3), (0, 18, BASE_TOP - 21.5), round=1.0)
    for x in (-104, 104):
        for y in (-74, 110):
            turned(g, "rubber", [(0, 0), (11, 0), (12.5, 2), (12.5, 7), (10, 9), (0, 9)], (x, y, BASE_TOP - 32), sides=40)
    # A fine groove round the top of the slab, as a machinist would leave to frame the work.
    plate(g, "black", rect(226, 200, (0, 0), 6), 0.6, [rect(223, 197, (0, 0), 5)], (0, 18, BASE_TOP + 0.1), round=0.1, segments=1)

    # The light: a finned housing and a lens barrel pointing up at the vat's floor.
    box(g, "anodized", (104, 80, 18), (0, 0, BASE_TOP + 9), round=1.4)
    for side in (-1, 1):
        for k in range(11):
            box(g, "anodized", (15, 2.0, 15), (side * 59.5, -30 + k * 6, BASE_TOP + 8.5), round=0.5, segments=2)
        box(g, "anodized", (4, 66, 15), (side * 53.5, 0, BASE_TOP + 8.5), round=0.4)
    cap_screws(g, [(x, y, BASE_TOP + 18.9) for x in (-46, 46) for y in (-34, 34)])
    top = BASE_TOP + 18
    turned(g, "anodized", [(31, 0), (34, 0), (34, 5), (31.5, 7), (31.5, 15), (33, 16.5), (33, 21), (31.5, 22.5), (28, 22.5), (27, 21.5), (27, 16), (25, 14), (25, 0)], (0, 0, top), sides=96, cap=False)
    # Knurled focus ring: fine flutes round the barrel.
    for k in range(60):
        a = 2 * math.pi * k / 60
        box(g, "anodized", (1.0, 1.1, 5.6), (33.2 * math.cos(a), 33.2 * math.sin(a), top + 18.7), (0, 0, math.degrees(a)), round=0.25, segments=1)
    turned(g, "black", [(0, 0), (25.2, 0), (25.2, 13), (0, 13)], (0, 0, top + 0.5), sides=64)
    cap_screws(g, [(29.5 * math.cos(a), 29.5 * math.sin(a), top + 22.4) for a in (math.pi / 6 + k * math.pi / 3 for k in range(6))], r=1.3, h=1.2)

    # The vat stands on four posts so the light can be seen under it.
    for x in (-88, 88):
        for y in (-55, 55):
            turned(g, "steel", [(0, 0), (8, 0), (8, 3), (5.2, 4.5), (5.2, 64), (7, 65.5), (7, 70), (0, 70)], (x, y, BASE_TOP), sides=40)
    # Vat: a clamp frame under the film, a wall round it, a lip to pour from.
    inner = rect(*VAT_INNER, (0, 0), 9, 8)
    plate(g, "anodized", rect(200, 134, (0, 0), 10, 6), 6, [rect(VAT_INNER[0] - 3, VAT_INNER[1] - 3, (0, 0), 8, 8)] + [kit.circle(3.4, (x, y), 24) for x in (-88, 88) for y in (-55, 55)], (0, 0, -3.3), round=0.9)
    plate(g, "anodized", rect(170, 120, (0, 0), 13, 8), VAT_TOP, [inner], (0, 0, VAT_TOP / 2), round=1.1)
    # The film's clamping screws, a row along each side.
    cap_screws(g, [(x, y, -0.3) for x in (-91.5, 91.5) for y in (-36, -18, 0, 18, 36)] + [(x, y, -0.3) for y in (-62.5, 62.5) for x in (-60, -30, 0, 30, 60)], r=1.7, h=1.4)
    # Thumb nuts that hold the vat on its posts.
    for x in (-88, 88):
        for y in (-55, 55):
            turned(g, "steel", [(0, 0), (6.6, 0), (7.4, 0.8), (7.4, 5.4), (6.6, 6.2), (3.4, 6.2), (3.4, 8.4), (0, 8.4)], (x, y, -0.3), sides=40)
            for k in range(20):
                a = 2 * math.pi * k / 20
                box(g, "steel", (0.9, 1.3, 4.6), (x + 7.5 * math.cos(a), y + 7.5 * math.sin(a), 2.8), (0, 0, math.degrees(a)), round=0.25, segments=1)

    # Column: a plate on edge with lightening slots, bolted to the back of the base.
    slots = [rect(11, 46, (-25, z), 5.4, 6) for z in (-112, -52, 8, 68, 128)]
    plate(g, "anodized", rect(84, COLUMN_TOP - BASE_TOP, (0, 0), 3, 4), 30, slots, (0, 103, (COLUMN_TOP + BASE_TOP) / 2), (90, 0, 0), round=1.2)
    box(g, "anodized", (110, 46, 12), (0, 103, BASE_TOP + 6), round=1.4)
    cap_screws(g, [(x, y, BASE_TOP + 12.9) for x in (-47, 47) for y in (88, 118)], r=3.0, h=2.8)
    # Rail: ground steel with a race along each flank, bolted every 30 mm.
    low, high = BASE_TOP + 16, COLUMN_TOP - 8
    box(g, "steel", (15, 11, high - low), (0, RAIL_Y + 2.5, (low + high) / 2), round=0.5, segments=2)
    for side in (-1, 1):
        box(g, "black", (0.8, 3.0, high - low - 2), (side * 7.4, RAIL_Y + 1.5, (low + high) / 2), round=0.1, segments=1)
    cap_screws(g, [(0, RAIL_Y - 2.9, z) for z in np.arange(low + 15, high - 5, 30)], axis="y", r=2.3, h=1.0)
    # Bearing blocks for the lead screw, the motor above and the coupling between them.
    for z in (BASE_TOP + 22, COLUMN_TOP - 22):
        box(g, "anodized", (28, 24, 15), (SCREW_X, SCREW_Y + 5, z), round=1.0)
        ring(g, "steel", 8.5, 4.2, 3, (SCREW_X, SCREW_Y, z + (8.2 if z < 0 else -8.2)), sides=40)
    cylinder(g, "steel", 8, 16, (SCREW_X, SCREW_Y, COLUMN_TOP - 4), round=0.8)
    box(g, "anodized", (56, 50, 6), (SCREW_X - 8, SCREW_Y + 14, COLUMN_TOP + 7), round=1.0)
    box(g, "black", (42, 42, 34), (SCREW_X, SCREW_Y + 4, COLUMN_TOP + 27), round=2.4)
    box(g, "anodized", (42.6, 42.6, 7), (SCREW_X, SCREW_Y + 4, COLUMN_TOP + 13.5), round=1.6)
    box(g, "anodized", (42.6, 42.6, 7), (SCREW_X, SCREW_Y + 4, COLUMN_TOP + 40.5), round=1.6)
    cap_screws(g, [(SCREW_X + x, SCREW_Y + 4 + y, COLUMN_TOP + 43.9) for x in (-15.5, 15.5) for y in (-15.5, 15.5)], r=2.0, h=1.6)
    return g


def lead_screw():
    g = Group("screw")
    threaded(g, "steel", 4.0, 0.75, 4.0, BASE_TOP + 30, COLUMN_TOP - 30, (SCREW_X, SCREW_Y))
    cylinder(g, "steel", 3.2, 20, (SCREW_X, SCREW_Y, COLUMN_TOP - 22), round=0.3, sides=24)
    cylinder(g, "steel", 3.2, 12, (SCREW_X, SCREW_Y, BASE_TOP + 25), round=0.3, sides=24)
    return g


def carriage():
    g = Group("carriage")
    # Build plate: its face is ground flat, its shoulders slope so resin runs off.
    box(g, "plate", (132, 84, 3.2), (0, 0, 1.6), round=0.45, segments=2)
    box(g, "plate", (132, 84, 10), (0, 0, 8.2), round=0.6, segments=2, taper=(0.84, 0.74))
    # Ball joint, clamp and levelling knob.
    turned(g, "steel", [(0, 0), (13, 0), (13, 2), (9, 4), (9, 9), (11.5, 11), (11.5, 13), (0, 13)], (0, 0, 13), sides=56)
    box(g, "anodized", (38, 34, 22), (0, 2, 37), round=1.6)
    box(g, "black", (0.7, 34.4, 14), (0, 2, 37), round=0.1, segments=1)  # the clamp's slit
    for x in (-12, 12):
        cylinder(g, "black", 3.1, 3, (x, -15.6, 37), "y", round=0.4, sides=24)
        cylinder(g, "black", 1.6, 1.6, (x, -16.6, 37), "y", round=0.1, sides=6)
    turned(g, "black", [(0, 0), (9, 0), (9, 2), (15, 3.2), (15.8, 4), (15.8, 12.4), (15, 13.2), (7, 14), (0, 14)], (0, 2, 48), sides=72)
    for k in range(36):
        a = 2 * math.pi * k / 36
        box(g, "black", (1.3, 1.5, 8.6), (15.9 * math.cos(a), 2 + 15.9 * math.sin(a), 56.2), (0, 0, math.degrees(a)), round=0.35, segments=1)
    # Arm: a beam with a pocket milled through it, out from the bearing block to the clamp.
    arm = rect(42, 30, (0, 0), 4, 5)
    plate(g, "anodized", arm, 16, [rect(20, 12, (2, 0), 4, 5)], (0, 37, 38), (0, 0, 90), round=1.0)
    # Bearing block round the rail, with wiper caps and its four bolts.
    box(g, "anodized", (46, 24, 54), (0, RAIL_Y - 10, 53), round=1.6)
    for z in (25, 81):
        box(g, "black", (40, 20, 2.4), (0, RAIL_Y - 9, z), round=0.5)
    cap_screws(g, [(x, RAIL_Y - 22.9, z) for x in (-15, 15) for z in (36, 70)], axis="y", r=2.7, h=1.4)
    # Nut housing on the lead screw.
    box(g, "anodized", (24, 22, 26), (SCREW_X + 8, SCREW_Y - 1, 53), round=1.2)
    for z in (38.5, 67.5):
        ring(g, "steel", 9.5, 4.4, 3, (SCREW_X, SCREW_Y, z), sides=40)
    return g


def clear():
    lens, floor = Group("lens"), Group("floor")
    top = BASE_TOP + 18
    turned(lens, "glass", [(0, 13.5), (0, 20.5), (8, 20.1), (15, 18.8), (21, 16.4), (25, 13.5)], (0, 0, top), sides=96, angle=80, cap=False)
    box(floor, "film", (VAT_INNER[0], VAT_INNER[1], 0.5), (0, 0, -0.25), round=0.05, segments=1)
    return lens, floor


def weld(parts):
    """Corners that share a place and a normal become one point."""
    p = np.concatenate([q for q, _ in parts])
    n = np.concatenate([m for _, m in parts])
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    keys = np.round(np.concatenate([p * 200, n * 30], 1)).astype(np.int64)
    _, first, index = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    return p[first], n[first], index.reshape(-1, 3)


def render(groups, folder):
    """A grey picture of the machine from two sides, to check its proportions."""
    from mathutils import Vector

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1100, 1300
    scene.render.image_settings.file_format = "JPEG"
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    world = bpy.data.worlds.new("room")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.02, 0.02, 0.02, 1)
    scene.world = world
    looks = {"anodized": ((0.045, 0.047, 0.05), 1, 0.42), "plate": ((0.5, 0.5, 0.5), 1, 0.5), "steel": ((0.6, 0.6, 0.6), 1, 0.2), "black": ((0.012, 0.012, 0.012), 0, 0.45), "rubber": ((0.02, 0.02, 0.02), 0, 0.8), "glass": ((0.8, 0.85, 0.9), 0, 0.05), "film": ((0.6, 0.6, 0.6), 0, 0.2)}
    for group in groups:
        lift = 70 if group.name == "carriage" else 0
        for material, parts in group.meshes.items():
            p, n, index = weld(parts)
            mesh = bpy.data.meshes.new(group.name)
            mesh.from_pydata((p + [0, 0, lift]).tolist(), [], index.tolist())
            mesh.shade_smooth()
            mesh.normals_split_custom_set_from_vertices(n.tolist())
            mat = bpy.data.materials.new(material)
            mat.use_nodes = True
            skin = mat.node_tree.nodes["Principled BSDF"]
            color, metal, rough = looks[material]
            skin.inputs["Base Color"].default_value = (*color, 1)
            skin.inputs["Metallic"].default_value = metal
            skin.inputs["Roughness"].default_value = rough
            mesh.materials.append(mat)
            scene.collection.objects.link(bpy.data.objects.new(group.name, mesh))
    for name, at, size, watts in (("key", (-420, -520, 560), 500, 9e7), ("rim", (460, 380, 300), 300, 6e7), ("fill", (500, -500, 0), 600, 1.5e7)):
        data = bpy.data.lights.new(name, "AREA")
        data.size, data.energy = size, watts * 0.03
        ob = bpy.data.objects.new(name, data)
        ob.location = at
        ob.rotation_euler = (Vector((0, 20, 80)) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(ob)
    for name, at, toward in (("front", (-330, -760, 300), (0, 20, 78)), ("side", (640, -460, 180), (0, 30, 70)), ("close", (-180, -300, 130), (0, 10, 20))):
        data = bpy.data.cameras.new(name)
        data.lens, data.clip_end = 70, 5000
        ob = bpy.data.objects.new(name, data)
        ob.location = at
        ob.rotation_euler = (Vector(toward) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(ob)
        scene.camera = ob
        scene.render.filepath = str(Path(folder) / f"machine-{name}.jpg")
        bpy.ops.render.render(write_still=True)


def main():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    groups = [body(), lead_screw(), carriage(), *clear()]
    if "--render" in sys.argv:
        render(groups, sys.argv[sys.argv.index("--render") + 1])
        return

    # Openness is measured with the carriage part of the way up, against everything that is not clear.
    welded, soup, base = {}, [], 0
    solid = []
    for group in groups:
        lift = np.array([0, 0, 60.0 if group.name == "carriage" else 0])
        for material, parts in group.meshes.items():
            p, n, index = weld(parts)
            welded[group.name, material] = (p, n, index)
            if group.name not in ("lens", "floor"):
                solid.append((p + lift, index + base))
                base += len(p)
    tree = tree_of(np.concatenate([p for p, _ in solid]), np.concatenate([i for _, i in solid]))
    pack = Pack()
    for (group, material), (p, n, index) in welded.items():
        lift = np.array([0, 0, 60.0 if group == "carriage" else 0])
        seen = np.ones(len(p)) if group in ("lens", "floor") else openness(tree, p + lift, n, 55.0, rays=40)
        tags = np.stack([np.full(len(p), MATERIALS.index(material)), np.zeros(len(p)), np.zeros(len(p)), np.round(np.clip(seen, 0, 1) * 255)], 1)
        pack.mesh(f"{group}/{material}", p, index, n, np.zeros((len(p), 2)), tags)
        print(f"  {group}/{material}: {len(index)} triangles")
    pack.save(
        ROOT / "src/assets/lab/print/machine.bin",
        materials=MATERIALS,
        screw=[SCREW_X, SCREW_Y],
        vat=dict(inner=VAT_INNER, top=VAT_TOP),
        lens=dict(top=BASE_TOP + 18 + 20.5, radius=25),
    )


main()
