"""
The crew that moves: Night's machines again, light enough for a phone. Every joint is one mesh; its
materials are numbers on the vertices, next to how much of its surroundings each vertex sees, which
stands in for soft shadows the page has no time to compute.

    Blender -b --python scripts/tiny-crew/crew.py -- <repo root>
"""

import math
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).parent))
import kit  # noqa: E402

# Fewer sides and softer bevels than the stills: nothing here is seen closer than a hand's width away.
_turned, _bevel, _plate = kit.turned, kit.bevel, kit.plate


def turned(joint, material, profile, at=(0, 0, 0), axis="z", turn=None, sides=48, angle=30, cap=True):
    _turned(joint, material, profile, at, axis, turn, max(6, 2 * round(sides * 0.16)), angle, cap)


def bevel(ob, width, segments, angle=30):
    _bevel(ob, width, 1 if width < 0.006 else min(segments, 2), angle)


def plate(joint, material, outline, thickness, holes=(), at=(0, 0, 0), turn=(0, 0, 0), round=0.004, segments=1):
    _plate(joint, material, outline, thickness, holes, at, turn, round, min(segments, 2))


kit.turned, kit.bevel, kit.plate = turned, bevel, plate
from kit import *  # noqa: E402, F403
from pack import save  # noqa: E402

SIDE = (90, 0, 90)


def cylinder(joint, material, r, h, at=(0, 0, 0), axis="z", round=0.006, sides=48, turn=None, steps=3):
    """A cylinder centred on `at`, with one bevel around each rim if it is large enough to be seen."""
    b = min(round, h * 0.45, r * 0.5)
    rims = [(r, -h / 2), (r, h / 2)] if b < 0.0025 else [(r - b, -h / 2), (r, b - h / 2), (r, h / 2 - b), (r - b, h / 2)]
    turned(joint, material, [(0, -h / 2), *rims, (0, h / 2)], at, axis, turn, sides, angle=48)


def bar(joint, material, a, b, w, h=None, round=0.003):
    """A straight box section from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    yaw = math.degrees(math.atan2(d.x, -d.y)) if abs(d.x) + abs(d.y) > 1e-6 else 0
    pitch = math.degrees(math.atan2(math.hypot(d.x, d.y), d.z))
    box(joint, material, (w, h or w, d.length), (a + b) / 2, (pitch, 0, yaw), round=round if w > 0.02 else 0, segments=1)


def lamp(joint, at, turn=(0, 0, 0), size=0.03):
    matrix = place(at, turn)
    box(joint, "graphite", (size * 1.5, size, size * 0.7), matrix @ Vector((0, 0, size * 0.35)), turn, round=size * 0.14)
    box(joint, "light", (size * 1.2, size * 0.7, 0.003), matrix @ Vector((0, 0, -0.001)), turn, round=0)


def bolts(joint, points, r=0.008, h=0.006):
    for k, at in enumerate(points):
        cylinder(joint, "steel", r, h, (at[0], at[1], at[2] + h / 2), sides=18, round=0, steps=1, turn=(0, 0, 17 * k))


def treads(joint, outline, x, w, side, every=0.029):
    """The links of a track. Each knows which way it runs, so that the page can move it along."""
    points = [Vector(p) for p in outline]
    ends = points[1:] + points[:1]
    total = sum((b - a).length for a, b in zip(points, ends))
    count = round(total / every)
    step, due = total / count, 0.0
    for a, b in zip(points, ends):
        d = b - a
        while due < d.length:
            at = a + d * (due / d.length)
            turn = math.atan2(d.y, d.x)
            byte = round((turn % (2 * math.pi)) / (2 * math.pi) * 255)
            box(joint, f"{side}@{byte}", (w, step * 0.62, 0.012), (x, at.x, at.y), (math.degrees(turn), 0, 0), round=0)
            due += step
        due -= d.length
    joint.extras["pitch"] = round(step, 5)


def wheel(joint, at, r, w):
    cylinder(joint, "tyre", r, w, at, axis="x", round=r * 0.22, sides=56, steps=1)
    for side in (-1, 1):
        cylinder(joint, "steel", r * 0.55, w + 0.008, at, axis="x", sides=40, round=0.002, steps=1)


# ---- the crane ------------------------------------------------------------------------------------

crane = model("crane")
for x in (-1, 1):
    for y in (-1, 1):
        bar(crane, "paint", (x * 0.27, y * 0.23, 0.1), (x * 0.15, y * 0.13, 0.56), 0.05, 0.05, round=0.01)
        wheel(crane, (x * 0.28, y * 0.24, 0.055), 0.055, 0.045)
        box(crane, "graphite", (0.075, 0.13, 0.05), (x * 0.28, y * 0.24, 0.112), round=0.012)
    bar(crane, "paint", (x * 0.245, -0.2, 0.2), (x * 0.245, 0.2, 0.2), 0.026, round=0.006)
    bar(crane, "steel", (x * 0.245, -0.2, 0.2), (x * 0.17, 0.14, 0.5), 0.012)
for y in (-1, 1):
    bar(crane, "paint", (-0.21, y * 0.18, 0.33), (0.21, y * 0.18, 0.33), 0.026, round=0.006)
plate(crane, "paint", rect(0.42, 0.38, r=0.05), 0.045, at=(0, 0, 0.575), round=0.012, segments=2)
ring(crane, "graphite", 0.15, 0.1, 0.03, (0, 0, 0.61), round=0.006)
bolts(crane, [(x * 0.185, y * 0.165, 0.597) for x in (-1, 1) for y in (-1, 1)])
for x in (-1, 1):  # A ladder up one leg on either side
    foot, top = Vector((x * 0.268, -0.262, 0.13)), Vector((x * 0.156, -0.168, 0.55))
    for side in (-0.019, 0.019):
        bar(crane, "steel", foot + Vector((side, 0, 0)), top + Vector((side, 0, 0)), 0.006)
    for k in range(9):
        at = foot.lerp(top, (k + 0.5) / 9)
        bar(crane, "steel", at + Vector((-0.019, 0, 0)), at + Vector((0.019, 0, 0)), 0.005)
    lamp(crane, (x * 0.14, -0.17, 0.545), (-22, 0, 0))
turret = Joint("turret", crane, (0, 0, 0.625))
turned(turret, "steel", eased(0.13, 0.02, 0.005), (0, 0, 0), sides=64)
plate(turret, "paint", rounded([(-0.13, -0.16), (0.13, -0.16), (0.15, 0.3), (-0.15, 0.3)], 0.04, 4), 0.03, at=(0, 0, 0.034), round=0.008, segments=2)
box(turret, "paint", (0.24, 0.2, 0.17), (0, 0.19, 0.135), round=0.028, segments=2)
box(turret, "graphite", (0.26, 0.09, 0.13), (0, 0.335, 0.11), round=0.014)
for k in range(5):
    box(turret, "graphite", (0.17, 0.006, 0.01), (0, 0.089, 0.09 + k * 0.022), round=0)
box(turret, "graphite", (0.05, 0.05, 0.07), (0.085, -0.09, 0.08), round=0.012)
box(turret, "screen", (0.036, 0.004, 0.03), (0.085, -0.117, 0.09), round=0)
for x in (-1, 1):
    plate(turret, "paint", rounded([(-0.12, 0), (0.12, 0), (0.05, 0.34), (-0.02, 0.34)], [0.01, 0.01, 0.03, 0.03], 3), 0.018, [rounded([(-0.06, 0.05), (0.07, 0.05), (0.025, 0.24), (0.0, 0.24)], 0.015, 2)], (x * 0.065, 0.02, 0.045), SIDE, round=0.004)
cylinder(turret, "steel", 0.032, 0.16, (0, 0.035, 0.36), axis="x", round=0.004, sides=44)
for y in (0.12, 0.26):  # Rails around the machinery house
    for x in (-1, 1):
        bar(turret, "paint", (x * 0.112, y, 0.21), (x * 0.112, y, 0.29), 0.008)
for x in (-1, 1):
    bar(turret, "paint", (x * 0.112, 0.12, 0.287), (x * 0.112, 0.26, 0.287), 0.008)
bar(turret, "paint", (-0.112, 0.26, 0.287), (0.112, 0.26, 0.287), 0.008)
Joint("winch", turret, (0, 0.045, 0.4))
Joint("ramA", turret, (0, -0.135, 0.062))
box(turret, "graphite", (0.07, 0.05, 0.04), (0, -0.135, 0.062), round=0.008)
# The boom: a girder with round openings, and an inner section that slides out of it
OUTER, HALF = 1.3, 0.058
boom = Joint("boom", turret, (0, 0.0, 0.125), short=1.4, long=2.5)
for x in (-1, 1):
    z, holes = 0.2, []
    while z < OUTER - 0.09:
        holes.append(circle(0.034, (0, z), 14))
        z += 0.093
    side = rounded([(-HALF, -0.045), (HALF, -0.045), (HALF, OUTER), (-HALF, OUTER)], [0.045, 0.045, 0.004, 0.004], 5)
    plate(boom, "paint", side, 0.008, holes, (x * 0.047, 0, 0), SIDE, round=0.002)
for y in (-1, 1):
    box(boom, "paint", (0.112, 0.008, OUTER - 0.03), (0, y * HALF, 0.015 + OUTER / 2), round=0)
box(boom, "graphite", (0.08, 0.1, OUTER - 0.1), (0, 0, OUTER / 2), round=0)  # Shadow inside, behind the openings
box(boom, "graphite", (0.12, HALF * 2 + 0.026, 0.055), (0, 0, OUTER - 0.02), round=0.008)
cylinder(boom, "steel", 0.024, 0.15, axis="x", sides=40)
Joint("ramB", boom, (0, -HALF - 0.016, 0.47))
box(boom, "graphite", (0.05, 0.034, 0.06), (0, -HALF - 0.014, 0.47), round=0.008)
stem = Joint("stem", boom, (0, 0, 0))
box(stem, "chrome", (0.072, 0.094, 1.34), (0, 0, 0.67), round=0.006)
for x in (-1, 1):
    plate(stem, "paint", link((0, 1.31), 0.047, (0, 1.4), 0.036, 18), 0.009, at=(x * 0.041, 0, 0), turn=SIDE, round=0.002)
Joint("tip", stem, (0, 0, 1.4))
turned(stem, "steel", [(0.012, -0.012), (0.046, -0.012), (0.038, 0), (0.046, 0.012), (0.012, 0.012)], (0, 0, 1.4), axis="x", sides=56, angle=28)
cylinder(stem, "graphite", 0.014, 0.11, (0, 0, 1.4), axis="x", sides=28)

# What hangs from it: a spreader with four clamps under a hook block
spreader = model("spreader")
for x in (-1, 1):
    bar(spreader, "paint", (x * 0.11, -0.1, 0), (x * 0.11, 0.1, 0), 0.022, 0.026, round=0.004)
    bar(spreader, "paint", (-0.15, x * 0.08, 0.012), (0.15, x * 0.08, 0.012), 0.022, 0.026, round=0.004)
    for end in (-1, 1):
        box(spreader, "graphite", (0.034, 0.0245, 0.0285), (end * 0.137, x * 0.08, 0.012), round=0.003)
    for y in (-1, 1):
        plate(spreader, "graphite", rounded([(-0.016, 0.01), (0.016, 0.01), (0.012, -0.085), (-0.012, -0.085)], 0.005, 2), 0.012, at=(x * 0.163, y * 0.08, 0.0), turn=SIDE, round=0.002)
        box(spreader, "pad", (0.012, 0.028, 0.02), (x * 0.156, y * 0.08, -0.074), round=0.004)
box(spreader, "graphite", (0.12, 0.1, 0.045), (0, 0, 0.036), round=0.01)
hook = model("hook")
for x in (-1, 1):
    plate(hook, "paint", link((0, 0.012), 0.03, (0, -0.03), 0.016, 18), 0.007, at=(x * 0.013, 0, 0), turn=SIDE, round=0.002)
turned(hook, "steel", [(0.006, -0.008), (0.024, -0.008), (0.018, 0), (0.024, 0.008), (0.006, 0.008)], (0, 0, 0.012), axis="x", sides=48, angle=28)
cylinder(hook, "graphite", 0.008, 0.042, (0, 0, 0.012), axis="x", sides=24, round=0)
cylinder(hook, "graphite", 0.0065, 0.03, (0, 0, -0.045), sides=24, round=0)
torus(hook, "steel", 0.013, 0.0038, (0, 0, -0.068), axis="y", sides=48, around=6)

# ---- the deckhand ---------------------------------------------------------------------------------

# A tracked base, two arms that end in suction cups, and a work lamp on a mast. The lamp is how you know
# what it is paying attention to.
hand = model("hand")
for x, side in ((-1, "treadL"), (1, "treadR")):
    track = rounded([(-0.2, 0.007), (0.2, 0.007), (0.235, 0.05), (0.2, 0.094), (-0.2, 0.094), (-0.235, 0.05)], 0.04, 3)
    plate(hand, "tyre", [(p * 0.985, 0.05 + (q - 0.05) * 0.93) for p, q in track], 0.06, at=(x * 0.165, 0, 0), turn=SIDE, round=0.006)
    treads(hand, track, x * 0.165, 0.074, side)
    for k in range(4):
        cylinder(hand, "graphite", 0.034, 0.012, (x * 0.197, -0.15 + k * 0.1, 0.05), axis="x", sides=48, round=0.003, steps=1)
        cylinder(hand, "steel", 0.019, 0.018, (x * 0.199, -0.15 + k * 0.1, 0.05), axis="x", sides=36, round=0.003, steps=1)
plate(hand, "paint", rounded([(-0.14, -0.2), (0.14, -0.2), (0.14, 0.2), (-0.14, 0.2)], 0.04, 5), 0.085, at=(0, 0, 0.12), round=0.016, segments=2)
box(hand, "graphite", (0.284, 0.404, 0.003), (0, 0, 0.128), round=0)
box(hand, "graphite", (0.22, 0.022, 0.036), (0, -0.205, 0.094), round=0.005)
for x in (-1, 1):
    lamp(hand, (x * 0.092, -0.222, 0.142), (-90, 0, 0), 0.026)
box(hand, "graphite", (0.18, 0.14, 0.05), (0, 0.1, 0.175), round=0.014)
bolts(hand, [(x * 0.115, y, 0.161) for x in (-1, 1) for y in (-0.165, 0.165)], 0.006, 0.005)
bar(hand, "steel", (0, 0.12, 0.19), (0, 0.12, 0.335), 0.014)
for side, name in ((-1, "L"), (1, "R")):
    Joint("outlet" + name, hand, (side * 0.06, 0.05, 0.19))
pan = Joint("pan", hand, (0, 0.12, 0.335))
cylinder(pan, "graphite", 0.017, 0.022, (0, 0, 0.004), sides=36, round=0.002, steps=1)
for x in (-1, 1):
    box(pan, "graphite", (0.007, 0.022, 0.05), (x * 0.046, 0, 0.036), round=0.002)
box(pan, "graphite", (0.099, 0.022, 0.008), (0, 0, 0.014), round=0.002)
tilt = Joint("tilt", pan, (0, 0, 0.044))
box(tilt, "paint", (0.082, 0.036, 0.05), (0, 0.006, 0), round=0.008)
box(tilt, "graphite", (0.086, 0.008, 0.054), (0, -0.0125, 0), round=0.003)
box(tilt, "beam", (0.07, 0.003, 0.038), (0, -0.0172, 0), round=0)
for k in (-1, 0, 1):  # Fins that keep it cool
    box(tilt, "graphite", (0.004, 0.012, 0.038), (k * 0.022, 0.029, 0), round=0)
for side, name in ((-1, "L"), (1, "R")):
    t = Joint("turret" + name, hand, (side * 0.105, -0.06, 0.16))
    turned(t, "graphite", eased(0.05, 0.03, 0.005, 1), sides=44)
    box(t, "paint", (0.05, 0.075, 0.09), (0, 0, 0.065), round=0.016, segments=2)
    lift = Joint("upper" + name, t, (0, 0, 0.08), length=0.26)
    cylinder(lift, "graphite", 0.032, 0.075, axis="x", sides=44, round=0.005, steps=1)
    slot = link((0, 0.075), 0.012, (0, 0.195), 0.01, 10)
    for x in (-1, 1):
        plate(lift, "paint", link((0, 0), 0.034, (0, 0.26), 0.026, 18), 0.012, [slot], (x * 0.013, 0, 0), SIDE, round=0.003)
    box(lift, "graphite", (0.014, 0.03, 0.2), (0, 0, 0.135), round=0)
    for end in (0, 0.26):
        cylinder(lift, "steel", 0.013, 0.082 if end == 0 else 0.072, (0, 0, end), axis="x", sides=24, round=0, steps=1)
    f = Joint("fore" + name, lift, (0, 0, 0.26), length=0.24)
    cylinder(f, "graphite", 0.026, 0.066, axis="x", sides=40, round=0.004, steps=1)
    plate(f, "paint", link((0, 0), 0.027, (0, 0.24), 0.019, 18), 0.026, turn=SIDE, round=0.008, segments=2)
    cylinder(f, "graphite", 0.0105, 0.085, (0, 0.034, 0.075), sides=28, round=0)
    cylinder(f, "chrome", 0.0055, 0.11, (0, 0.032, 0.14), sides=24, round=0)
    box(f, "graphite", (0.022, 0.026, 0.016), (0, 0.022, 0.196), round=0.003)
    Joint("inlet" + name, f, (side * 0.016, 0.02, 0.03))
    w = Joint("wrist" + name, f, (0, 0, 0.24))
    cylinder(w, "graphite", 0.02, 0.05, axis="x", sides=32, round=0.003, steps=1)
    box(w, "graphite", (0.03, 0.03, 0.03), (0, 0, 0.022), round=0.006)
    cylinder(w, "steel", 0.023, 0.005, (0, 0, 0.039), sides=44, round=0)
    turned(w, "tyre", [(0.0, 0.041), (0.026, 0.041), (0.026, 0.049), (0.047, 0.061), (0.047, 0.064), (0.03, 0.061), (0.0, 0.06)], sides=56, angle=50)

# ---- the piece ------------------------------------------------------------------------------------

room = model("room")  # The headline's full stop: one finished room, lit, ready to be put in place
RW, RD, RH = 0.315, 0.3, 0.26
box(room, "frame", (RW, RD, 0.018), (0, 0, 0.009), round=0.004)
box(room, "frame", (RW, RD, 0.022), (0, 0, RH - 0.011), round=0.004)
for x in (-1, 1):
    for y in (-1, 1):
        box(room, "frame", (0.016, 0.016, RH - 0.03), (x * (RW / 2 - 0.009), y * (RD / 2 - 0.009), RH / 2), round=0.003)
for x in (-0.053, 0.053):
    for y in (-1, 1):
        box(room, "graphite", (0.006, 0.006, RH - 0.03), (x, y * (RD / 2 - 0.012), RH / 2), round=0)
for y in (-0.05, 0.05):
    for x in (-1, 1):
        box(room, "graphite", (0.006, 0.006, RH - 0.03), (x * (RW / 2 - 0.012), y, RH / 2), round=0)
box(room, "inside", (RW - 0.026, RD - 0.026, 0.004), (0, 0, 0.021), round=0)
box(room, "ceiling", (RW - 0.026, RD - 0.026, 0.004), (0, 0, RH - 0.025), round=0)
box(room, "inside", (RW - 0.03, 0.004, RH - 0.05), (0, 0.128, RH / 2), round=0)
box(room, "wood", (0.118, 0.05, 0.005), (-0.052, -0.02, 0.078), round=0.001)
for x in (-0.106, 0.002):
    for y in (-0.04, 0.0):
        box(room, "graphite", (0.004, 0.004, 0.055), (x, y, 0.05), round=0)
box(room, "graphite", (0.05, 0.003, 0.03), (-0.06, -0.006, 0.103), (8, 0, 0), round=0)
box(room, "screen", (0.046, 0.001, 0.026), (-0.06, -0.0082, 0.103), (8, 0, 0), round=0)
box(room, "graphite", (0.006, 0.01, 0.012), (-0.06, 0.0, 0.085), round=0)
box(room, "paper", (0.02, 0.014, 0.0015), (-0.02, -0.028, 0.0815), (0, 0, 14), round=0)
plate(room, "cloth", rect(0.036, 0.034, r=0.01, steps=2), 0.006, at=(-0.045, -0.072, 0.056), round=0.002)
plate(room, "cloth", rect(0.034, 0.03, r=0.01, steps=2), 0.005, at=(-0.045, -0.09, 0.08), turn=(82, 0, 0), round=0.002)
cylinder(room, "steel", 0.0022, 0.03, (-0.045, -0.072, 0.039), sides=24, round=0)
for k in range(5):
    a = 2 * math.pi * k / 5
    bar(room, "steel", (-0.045, -0.072, 0.026), (-0.045 + 0.016 * math.cos(a), -0.072 + 0.016 * math.sin(a), 0.0245), 0.003)
for z in (0.05, 0.094, 0.138, 0.182):
    box(room, "wood", (0.092, 0.03, 0.004), (0.082, 0.112, z), round=0)
for x in (0.037, 0.127):
    box(room, "wood", (0.004, 0.03, 0.162), (x, 0.112, 0.104), round=0)
k = 0
for z in (0.052, 0.096, 0.14):
    x = 0.043
    while x < 0.116:
        w = 0.0048 + 0.004 * ((k * 37) % 11) / 10
        h = 0.022 + 0.011 * ((k * 53) % 13) / 12
        if (k * 29) % 7 != 0:
            box(room, ("cloth", "paper", "book", "graphite", "paper", "wood")[k % 6], (w, 0.02, h), (x + w / 2, 0.108, z + h / 2), round=0)
        x += w + (0.0006 if (k * 29) % 7 else 0.008)
        k += 1
turned(room, "paper", [(0, 0), (0.012, 0), (0.0155, 0.026), (0.0135, 0.026), (0, 0.021)], (0.112, -0.075, 0.023), sides=36)
for k in range(14):
    a, lean = k * 2.399, 0.25 + 0.75 * ((k * 31) % 17) / 17
    tip = (0.112 + 0.026 * lean * math.cos(a), -0.075 + 0.026 * lean * math.sin(a), 0.066 + 0.055 * (1.1 - lean))
    bar(room, "leaf", (0.112, -0.075, 0.042), tip, 0.0016)
    ball(room, "leaf", 0.0092, tip, sides=12, squash=0.6)
box(room, "graphite", (0.062, 0.003, 0.044), (-0.066, 0.124, 0.142), round=0)
box(room, "paper", (0.056, 0.001, 0.038), (-0.066, 0.1222, 0.142), round=0)
box(room, "cloth", (0.15, 0.1, 0.002), (-0.04, -0.055, 0.0238), round=0)
cylinder(room, "graphite", 0.0008, 0.07, (-0.05, -0.028, 0.198), sides=20, round=0)
turned(room, "graphite", [(0.003, 0.018), (0.006, 0.018), (0.02, 0.0), (0.0188, 0.0), (0.005, 0.0165)], (-0.05, -0.028, 0.148), sides=44)
ball(room, "light", 0.0065, (-0.05, -0.028, 0.153), sides=24)

plot = model("plot")  # Where it will stand: a footing with its bolts and a line of light
box(plot, "graphite", (0.36, 0.36, 0.02), (0, 0, 0.01), round=0.004)
for x in (-1, 1):
    for y in (-1, 1):
        cylinder(plot, "steel", 0.012, 0.05, (x * 0.13, y * 0.13, 0.04), sides=30, round=0.002, steps=1)
for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
    bar(plot, "signal", (a[0] * 0.166, a[1] * 0.166, 0.021), (b[0] * 0.166, b[1] * 0.166, 0.021), 0.007)

# ---- the barge ------------------------------------------------------------------------------------

barge = model("barge")
BL, BW = 2.5, 0.92
hull = rounded([(-BL / 2, -BW / 2 + 0.16), (-BL / 2 + 0.2, -BW / 2), (BL / 2 - 0.42, -BW / 2), (BL / 2, -0.13), (BL / 2, 0.13), (BL / 2 - 0.42, BW / 2), (-BL / 2 + 0.2, BW / 2), (-BL / 2, BW / 2 - 0.16)], [0.1, 0.12, 0.35, 0.1, 0.1, 0.35, 0.12, 0.1], 7)
plate(barge, "hull", hull, 0.3, at=(0, 0, -0.03), round=0.02, segments=2)
inner = [(x * 0.965, y * 0.93) for x, y in hull]
plate(barge, "graphite", [(x * 1.006, y * 1.016) for x, y in hull], 0.024, at=(0, 0, 0.052), round=0.007, segments=2)
plate(barge, "wet", inner, 0.02, at=(0, 0, 0.128), round=0.004)
plate(barge, "graphite", hull, 0.03, [[(x * 0.975, y * 0.95) for x, y in hull]], (0, 0, 0.145), round=0.006)
plate(barge, "deck", rect(0.46, 0.42, r=0.02, steps=2), 0.03, at=(0.3, 0, 0.152), round=0.006)
Joint("bed", barge, (0.3, 0, 0.167))
for x in (-0.83, -0.41, 0.72, 1.0):
    box(barge, "deck", (0.008, 0.8 if x < 0.9 else 0.5, 0.004), (x, 0, 0.139), round=0)

# ---- the gate -------------------------------------------------------------------------------------

LEAF, DEEP = 1.96, 1.24
leaf = model("leaf", length=LEAF)  # Half a gate: it slides along x, the top of its walkway at z = 0
box(leaf, "gate", (LEAF, 0.045, DEEP), (LEAF / 2, 0, -0.026 - DEEP / 2), round=0)
for k in range(9):
    x = 0.06 + k * (LEAF - 0.12) / 8
    box(leaf, "gate", (0.03, 0.06, DEEP - 0.02), (x, -0.045, -0.026 - DEEP / 2), round=0.005)
for z in (-0.13, -0.32, -0.51, -0.7, -0.89, -1.08):
    box(leaf, "gate", (LEAF - 0.02, 0.05, 0.028), (LEAF / 2, -0.045, z), round=0.005)
    if z > -0.8:
        for k in range(8):
            x = 0.06 + (k + 0.5) * (LEAF - 0.12) / 8
            for dx in (-0.045, 0.045):
                cylinder(leaf, "steel", 0.0075, 0.006, (x + dx, -0.072, z), axis="y", sides=20, round=0, steps=1)
box(leaf, "deck", (LEAF, 0.26, 0.026), (LEAF / 2, 0, -0.013), round=0.004)
for y in (-1, 1):
    box(leaf, "graphite", (LEAF, 0.012, 0.036), (LEAF / 2, y * 0.134, -0.013), round=0)
    for z in (0.09, 0.17):
        bar(leaf, "graphite", (0.02, y * 0.12, z - 0.003), (LEAF - 0.02, y * 0.12, z - 0.003), 0.01)
    for k in range(9):
        x = 0.03 + k * (LEAF - 0.06) / 8
        bar(leaf, "graphite", (x, y * 0.12, -0.013), (x, y * 0.12, 0.177), 0.01)
box(leaf, "signal", (LEAF, 0.006, 0.012), (LEAF / 2, -0.142, -0.013), round=0)
box(leaf, "graphite", (0.03, 0.1, DEEP), (LEAF - 0.012, 0, -DEEP / 2), round=0.006)  # The edge that meets the other half

if __name__ == "__main__":
    save(ROOTS, Path(sys.argv[sys.argv.index("--") + 1]) / "src/assets/lab/tiny-crew/models/crew.bin", {"inside": 0.06, "ceiling": 0.06})
