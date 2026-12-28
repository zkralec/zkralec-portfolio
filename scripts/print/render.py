"""
Close-ups of the lily in Cycles, to judge the model before any of it reaches the page:

    /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/print/render.py -- --out <folder>

Options: --level render|print|web|lite, --views flower,throat,back,anthers,plant,bud, --size 1400,
--samples 96, --clay (grey and opaque, which shows the form without the resin's glow).
"""

import argparse
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.append(str(Path(__file__).parent))
import lily  # noqa: E402

args = argparse.ArgumentParser()
args.add_argument("--out", required=True)
args.add_argument("--level", default="render")
args.add_argument("--views", default="flower,throat,back,anthers,plant,bud")
args.add_argument("--size", type=int, default=1200)
args.add_argument("--samples", type=int, default=72)
args.add_argument("--clay", action="store_true")
args.add_argument("--soak", type=float, default=2.4)
args.add_argument("--haze", type=float, default=0.3)
args.add_argument("--clear", type=float, default=0.34)
args.add_argument("--tag", default="")
args.add_argument("--green", type=float, default=0.15)
args = args.parse_args(sys.argv[sys.argv.index("--") + 1 :])

FLOWER = lily.ORIGIN + lily.AXIS * 13
LIFT = lily.unit(lily.UP - lily.AXIS * lily.AXIS[2])
# Where the camera stands, what it looks at, and its focal length in millimetres.
VIEWS = {
    "flower": (FLOWER + lily.AXIS * 112 + lily.UP * 52 + np.array([0, -70, 0]), FLOWER + [0, 0, 1], 85),
    "throat": (lily.ORIGIN + lily.AXIS * 118 + LIFT * 22 + np.array([0, 14, 0]), lily.ORIGIN + lily.AXIS * 12, 85),
    "back": (FLOWER - lily.AXIS * 95 + np.array([-70, 115, -18]), FLOWER + [-2, 0, -2], 85),
    "anthers": (lily.ORIGIN + lily.AXIS * 62 + LIFT * 24 + np.array([0, -50, 0]), lily.ORIGIN + lily.AXIS * 30 + LIFT * 3.5, 100),
    "plant": (np.array([120.0, -285.0, 95.0]), np.array([3.0, 0.0, 47.0]), 112),
    "bud": (np.array([-95.0, -85.0, 78.0]), np.array([-9.0, 3.0, 52.0]), 100),
}


def mesh_from(parts, name="lily"):
    points, faces, *_ = lily.merge(parts)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set("co", points.ravel())
    mesh.loops.add(len(faces) * 3)
    mesh.loops.foreach_set("vertex_index", faces.ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set("loop_start", np.arange(len(faces)) * 3)
    mesh.update()
    mesh.validate()
    mesh.shade_smooth()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def resin():
    """
    Orange resin you can partly see through. Light that enters scatters under the skin and comes out
    orange, further for red than for green or blue, so thin edges and backlit petals glow. Part of it
    passes straight through, and what does is soaked up on the way, more in the thick parts.
    """
    material = bpy.data.materials.new("resin")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    skin = nodes.new("ShaderNodeBsdfPrincipled")
    skin.inputs["Base Color"].default_value = (1.0, args.green, 0.004, 1)
    skin.inputs["Roughness"].default_value = 0.22
    skin.inputs["IOR"].default_value = 1.5
    skin.subsurface_method = "RANDOM_WALK"
    skin.inputs["Subsurface Weight"].default_value = 1.0
    skin.inputs["Subsurface Radius"].default_value = (1.0, 0.85, 0.7)
    skin.inputs["Subsurface Scale"].default_value = args.haze
    skin.inputs["Subsurface Anisotropy"].default_value = 0.6
    skin.inputs["Transmission Weight"].default_value = args.clear
    soak = nodes.new("ShaderNodeVolumeAbsorption")
    soak.inputs["Color"].default_value = (1.0, 0.36, 0.04, 1)
    soak.inputs["Density"].default_value = args.soak
    links.new(skin.outputs[0], out.inputs["Surface"])
    if args.clear > 0:
        links.new(soak.outputs[0], out.inputs["Volume"])
    return material


def clay():
    material = bpy.data.materials.new("clay")
    material.use_nodes = True
    skin = material.node_tree.nodes["Principled BSDF"]
    skin.inputs["Base Color"].default_value = (0.55, 0.55, 0.55, 1)
    skin.inputs["Roughness"].default_value = 0.55
    return material


def lamp(name, at, toward, size, watts, color=(1, 1, 1)):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size, data.size_y = size
    data.energy = watts
    data.color = color
    ob = bpy.data.objects.new(name, data)
    ob.location = at
    ob.rotation_euler = (Vector(toward) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def camera(at, toward, focal):
    data = bpy.data.cameras.new("camera")
    data.lens = focal
    data.sensor_width = 36
    data.clip_start, data.clip_end = 1, 5000
    ob = bpy.data.objects.new("camera", data)
    ob.location = at
    ob.rotation_euler = (Vector(toward) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def setup(size, samples):
    scene = bpy.context.scene
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 10
    scene.cycles.transmission_bounces = 8
    scene.cycles.glossy_bounces = 4
    scene.cycles.volume_bounces = 2
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.sample_clamp_indirect = 8
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 93
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.view_settings.look = "None"
    scene.unit_settings.scale_length = 0.001
    world = bpy.data.worlds.new("room")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.006, 0.006, 0.006, 1)
    scene.world = world
    return scene


def main():
    start = time.time()
    scene = setup(args.size, args.samples)
    ob = mesh_from(lily.build(args.level))
    ob.data.materials.append(clay() if args.clay else resin())
    print(f"built {len(ob.data.polygons)} triangles in {time.time() - start:.1f} s")

    # A cold studio: one large soft box high on the left, a strip behind to light the petals through, and
    # a low fill so the shadows keep their shape. Sizes and distances are in millimetres.
    scale = 0.017  # the scene is in millimetres, so a watt here is worth far less than in a room
    centre = (8, 0, 62)
    lamp("key", (-170, -210, 260), centre, (260, 260), 5.2e7 * scale, (1, 0.985, 0.97))
    lamp("back", (120, 260, 150), centre, (90, 320), 7.0e7 * scale, (1, 0.97, 0.94))
    lamp("fill", (260, -160, 20), centre, (300, 300), 0.9e7 * scale, (0.92, 0.96, 1))
    lamp("under", (-40, -60, -220), centre, (240, 240), 0.5e7 * scale, (1, 1, 1))

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for name in args.views.split(","):
        at, toward, focal = VIEWS[name]
        scene.camera = camera(at, toward, focal)
        scene.render.filepath = str(out / f"{name}{'-clay' if args.clay else ''}{args.tag}.jpg")
        began = time.time()
        bpy.ops.render.render(write_still=True)
        print(f"{name}: {time.time() - began:.0f} s")


main()
