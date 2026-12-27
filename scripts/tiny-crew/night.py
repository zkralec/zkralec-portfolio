"""
Night's crew and gate: harbour machines at the scale of a model railway. A slewing crane, a scanner on a
mast, a deckhand with two arms, straddle carriers and a facade cradle, around a barge that waits at the
gates of a lock.

    Blender -b --python scripts/tiny-crew/night.py -- <repo root>
"""

import math
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).parent))
from kit import *  # noqa: E402, F403

SIDE = (90, 0, 90)
UP = (90, 0, 0)


def bar(joint, material, a, b, w, h=None, round=0.003):
    """A straight box section from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    h = h or w
    yaw = math.degrees(math.atan2(d.x, -d.y)) if abs(d.x) + abs(d.y) > 1e-6 else 0
    pitch = math.degrees(math.atan2(math.hypot(d.x, d.y), d.z))
    box(joint, material, (w, h, d.length), (a + b) / 2, (pitch, 0, yaw), round=round, segments=2)


def wheel(joint, r=0.06, w=0.04):
    cylinder(joint, "tyre", r, w, axis="x", round=r * 0.22, sides=36)
    for side in (-1, 1):
        turned(joint, "steel", eased(r * 0.55, 0.006, 0.002, 1), (side * w / 2, 0, 0), turn=(0, 90 * side, 0), sides=28)
        for k in range(5):
            a = 2 * math.pi * k / 5
            cylinder(joint, "graphite", r * 0.09, 0.006, (side * (w / 2 + 0.005), r * 0.34 * math.cos(a), r * 0.34 * math.sin(a)), axis="x", sides=10, round=0.001)


def floodlight(joint, at, turn=(0, 0, 0), size=0.03):
    """A small lamp shining down its own -z."""
    matrix = place(at, turn)
    box(joint, "graphite", (size * 1.5, size, size * 0.7), matrix @ Vector((0, 0, size * 0.35)), turn, round=size * 0.14)
    box(joint, "light", (size * 1.25, size * 0.75, 0.003), matrix @ Vector((0, 0, -0.001)), turn, round=0.001, segments=1)


def bolts(joint, points, r=0.008, h=0.006):
    """Hexagonal bolt heads, standing on their points."""
    for k, at in enumerate(points):
        cylinder(joint, "steel", r, h, (at[0], at[1], at[2] + h / 2), sides=6, round=r * 0.16, steps=1, turn=(0, 0, 17 * k))


def treads(joint, outline, x, w, every=0.021):
    """The links of a track, laid along its outline (y, z)."""
    points = [Vector(p) for p in outline]
    total = sum((b - a).length for a, b in zip(points, points[1:] + points[:1]))
    count = round(total / every)
    step, due = total / count, 0.0
    for a, b in zip(points, points[1:] + points[:1]):
        d = b - a
        while due < d.length:
            at = a + d * (due / d.length)
            box(joint, "tyre", (w, step * 0.62, 0.011), (x, at.x, at.y), (math.degrees(math.atan2(d.y, d.x)), 0, 0), round=0.0025, segments=1)
            due += step
        due -= d.length


# ---- the crew -------------------------------------------------------------------------------------

# A luffing crane on a wheeled portal.
crane = model("crane")
for x in (-1, 1):
    for y in (-1, 1):
        bar(crane, "paint", (x * 0.27, y * 0.23, 0.1), (x * 0.15, y * 0.13, 0.56), 0.05, 0.05, round=0.01)
        bogie = Joint(f"wheel{'L' if x < 0 else 'R'}{'F' if y < 0 else 'B'}", crane, (x * 0.28, y * 0.24, 0.055))
        wheel(bogie, 0.055, 0.045)
        box(crane, "graphite", (0.075, 0.13, 0.05), (x * 0.28, y * 0.24, 0.112), round=0.012)
    bar(crane, "paint", (x * 0.245, -0.2, 0.2), (x * 0.245, 0.2, 0.2), 0.026, round=0.006)
    bar(crane, "steel", (x * 0.245, -0.2, 0.2), (x * 0.17, 0.14, 0.5), 0.012)
for y in (-1, 1):
    bar(crane, "paint", (-0.21, y * 0.18, 0.33), (0.21, y * 0.18, 0.33), 0.026, round=0.006)
plate(crane, "paint", rect(0.42, 0.38, r=0.05), 0.045, at=(0, 0, 0.575), round=0.012, segments=2)
ring(crane, "graphite", 0.15, 0.1, 0.03, (0, 0, 0.61), round=0.006)
bolts(crane, [(x * 0.185, y * 0.165, 0.597) for x in (-1, 1) for y in (-1, 1)] + [(x * 0.185, 0, 0.597) for x in (-1, 1)])
for x in (-1, 1):  # A ladder up one leg on either side
    foot, top = Vector((x * 0.268, -0.262, 0.13)), Vector((x * 0.156, -0.168, 0.55))
    for side in (-0.019, 0.019):
        bar(crane, "steel", foot + Vector((side, 0, 0)), top + Vector((side, 0, 0)), 0.005, round=0.001)
    for k in range(12):
        at = foot.lerp(top, (k + 0.5) / 12)
        bar(crane, "steel", at + Vector((-0.019, 0, 0)), at + Vector((0.019, 0, 0)), 0.004, round=0.001)
for x in (-1, 1):
    floodlight(crane, (x * 0.14, -0.17, 0.545), (-22, 0, 0))
turret = Joint("turret", crane, (0, 0, 0.625))
turned(turret, "steel", eased(0.13, 0.02, 0.005), (0, 0, 0), sides=56)
plate(turret, "paint", rounded([(-0.13, -0.16), (0.13, -0.16), (0.15, 0.3), (-0.15, 0.3)], 0.04, 6), 0.03, at=(0, 0, 0.034), round=0.008, segments=2)
box(turret, "paint", (0.24, 0.2, 0.17), (0, 0.19, 0.135), round=0.028, segments=4)
box(turret, "graphite", (0.26, 0.09, 0.13), (0, 0.335, 0.11), round=0.014)
for k in range(5):
    box(turret, "graphite", (0.17, 0.006, 0.01), (0, 0.089, 0.09 + k * 0.022), round=0.001, segments=1)
box(turret, "graphite", (0.05, 0.05, 0.07), (0.085, -0.09, 0.08), round=0.012)
box(turret, "screen", (0.036, 0.004, 0.03), (0.085, -0.117, 0.09), round=0.001, segments=1)
for x in (-1, 1):
    plate(turret, "paint", rounded([(-0.12, 0), (0.12, 0), (0.05, 0.34), (-0.02, 0.34)], [0.01, 0.01, 0.03, 0.03], 5), 0.018, [rounded([(-0.06, 0.05), (0.07, 0.05), (0.025, 0.24), (0.0, 0.24)], 0.015, 4)], (x * 0.065, 0.02, 0.045), SIDE, round=0.004)
cylinder(turret, "steel", 0.032, 0.16, (0, 0.035, 0.36), axis="x", round=0.004, sides=36)
bolts(turret, [(x * 0.108, y, 0.05) for x in (-1, 1) for y in (-0.13, -0.03, 0.27)], 0.007)
for y in (0.12, 0.26):  # Rails around the machinery house
    for x in (-1, 1):
        bar(turret, "paint", (x * 0.112, y, 0.21), (x * 0.112, y, 0.29), 0.007, round=0.001)
for x in (-1, 1):
    bar(turret, "paint", (x * 0.112, 0.12, 0.287), (x * 0.112, 0.26, 0.287), 0.007, round=0.001)
bar(turret, "paint", (-0.112, 0.26, 0.287), (0.112, 0.26, 0.287), 0.007, round=0.001)
Joint("winch", turret, (0, 0.045, 0.4))
Joint("ramA", turret, (0, -0.135, 0.062))
box(turret, "graphite", (0.07, 0.05, 0.04), (0, -0.135, 0.062), round=0.008)
# The boom: a girder with round openings, and an inner section that slides out of it
OUTER, HALF = 1.3, 0.058
boom = Joint("boom", turret, (0, 0.0, 0.125), short=1.4, long=2.3)
for x in (-1, 1):
    z, holes = 0.2, []
    while z < OUTER - 0.09:
        holes.append(circle(0.034, (0, z), 28))
        z += 0.093
    side = rounded([(-HALF, -0.045), (HALF, -0.045), (HALF, OUTER), (-HALF, OUTER)], [0.045, 0.045, 0.004, 0.004], 7)
    plate(boom, "paint", side, 0.008, holes, (x * 0.047, 0, 0), SIDE, round=0.002)
for y in (-1, 1):
    box(boom, "paint", (0.112, 0.008, OUTER - 0.03), (0, y * HALF, 0.015 + OUTER / 2), round=0.002, segments=1)
box(boom, "graphite", (0.12, HALF * 2 + 0.026, 0.055), (0, 0, OUTER - 0.02), round=0.008)
for z in (0.09, OUTER - 0.02):
    for x in (-1, 1):
        for y in (-0.03, 0.03):
            cylinder(boom, "steel", 0.0065, 0.007, (x * (0.0535 if z < 1 else 0.062), y, z), axis="x", sides=6, round=0.001, steps=1)
cylinder(boom, "steel", 0.024, 0.15, axis="x", sides=32)
Joint("ramB", boom, (0, -HALF - 0.016, 0.47))
box(boom, "graphite", (0.05, 0.034, 0.06), (0, -HALF - 0.014, 0.47), round=0.008)
stem = Joint("stem", boom, (0, 0, 0))
box(stem, "chrome", (0.072, 0.094, 1.26), (0, 0, 0.71), round=0.006)
for x in (-1, 1):
    plate(stem, "paint", link((0, 1.31), 0.047, (0, 1.4), 0.036, 28), 0.009, at=(x * 0.041, 0, 0), turn=SIDE, round=0.002, segments=2)
tip = Joint("tip", stem, (0, 0, 1.4))
turned(tip, "steel", [(0.012, -0.012), (0.046, -0.012), (0.046, -0.006), (0.038, 0), (0.046, 0.006), (0.046, 0.012), (0.012, 0.012)], axis="x", sides=40, angle=28)
cylinder(tip, "graphite", 0.014, 0.11, axis="x", sides=20)
box(tip, "beacon", (0.018, 0.018, 0.018), (0, 0.045, 0.03), round=0.004)

# What hangs from it: a spreader with four clamps, on four wires (their length is set by the scene).
spreader = model("spreader")
for x in (-1, 1):
    bar(spreader, "paint", (x * 0.11, -0.1, 0), (x * 0.11, 0.1, 0), 0.022, 0.026, round=0.004)
    bar(spreader, "paint", (-0.15, x * 0.08, 0.012), (0.15, x * 0.08, 0.012), 0.022, 0.026, round=0.004)
    for end in (-1, 1):
        box(spreader, "stripe", (0.034, 0.0245, 0.0285), (end * 0.137, x * 0.08, 0.012), round=0.003, segments=2)
    for y in (-1, 1):
        plate(spreader, "graphite", rounded([(-0.016, 0.01), (0.016, 0.01), (0.012, -0.085), (-0.012, -0.085)], 0.005, 3), 0.012, at=(x * 0.163, y * 0.08, 0.0), turn=SIDE, round=0.002)
        box(spreader, "amber", (0.012, 0.028, 0.02), (x * 0.156, y * 0.08, -0.074), round=0.004)
box(spreader, "graphite", (0.12, 0.1, 0.045), (0, 0, 0.036), round=0.01)
box(spreader, "beacon", (0.014, 0.014, 0.012), (0.035, -0.03, 0.064), round=0.003)
Joint("eye", spreader, (0, 0, 0.06))

hook = model("hook")  # The block between the two falls and the slings: a sheave between cheeks
for x in (-1, 1):
    plate(hook, "paint", link((0, 0.012), 0.03, (0, -0.03), 0.016, 28), 0.007, at=(x * 0.013, 0, 0), turn=SIDE, round=0.002, segments=2)
turned(hook, "steel", [(0.006, -0.008), (0.024, -0.008), (0.024, -0.005), (0.018, 0), (0.024, 0.005), (0.024, 0.008), (0.006, 0.008)], (0, 0, 0.012), axis="x", sides=40, angle=28)
cylinder(hook, "graphite", 0.008, 0.042, (0, 0, 0.012), axis="x", sides=24, round=0.001)
cylinder(hook, "graphite", 0.0065, 0.03, (0, 0, -0.045), sides=20, round=0.001)
torus(hook, "steel", 0.013, 0.0038, (0, 0, -0.068), axis="y", sides=36)

# The scanner: a mast on a low base; its bar draws a line of light over whatever passes.
scanner = model("scanner")
plate(scanner, "paint", rounded([(-0.17, -0.24), (0.17, -0.24), (0.17, 0.24), (-0.17, 0.24)], 0.07, 8), 0.07, at=(0, 0, 0.115), round=0.022, segments=4)
plate(scanner, "graphite", rounded([(-0.175, -0.245), (0.175, -0.245), (0.175, 0.245), (-0.175, 0.245)], 0.07, 8), 0.028, at=(0, 0, 0.078), round=0.006)
for x in (-1, 1):
    for y in (-1, 1):
        w = Joint(f"wheel{'L' if x < 0 else 'R'}{'F' if y < 0 else 'B'}", scanner, (x * 0.165, y * 0.15, 0.05))
        wheel(w, 0.05, 0.036)
box(scanner, "light", (0.2, 0.004, 0.012), (0, -0.246, 0.08), round=0.001, segments=1)
turret = Joint("turret", scanner, (0, 0.06, 0.15))
turned(turret, "graphite", eased(0.075, 0.035, 0.006), sides=44)
bar(turret, "paint", (0, 0, 0.03), (0, 0, 0.44), 0.062, round=0.012)
bar(turret, "steel", (0, 0, 0.4), (0, 0, 0.78), 0.04, round=0.006)
head = Joint("head", turret, (0, 0, 0.76))
box(head, "paint", (0.075, 0.09, 0.075), (0, 0, 0), round=0.018, segments=3)
bar(head, "paint", (0, -0.03, 0.012), (0, -0.56, 0.012), 0.034, 0.03, round=0.008)
box(head, "paint", (0.4, 0.05, 0.036), (0, -0.56, 0.0), round=0.014, segments=3)
box(head, "graphite", (0.37, 0.03, 0.012), (0, -0.56, -0.02), round=0.003)
box(head, "light", (0.35, 0.008, 0.004), (0, -0.56, -0.027), round=0.001, segments=1)
for x in (-0.12, 0.12):
    cylinder(head, "graphite", 0.016, 0.018, (x, -0.577, -0.004), axis="y", sides=24, round=0.003)
    cylinder(head, "screen", 0.009, 0.004, (x, -0.588, -0.004), axis="y", sides=20, round=0.001)
hose(head, "graphite", [(0.02, 0.0, 0.03), (0.02, -0.16, 0.075), (0.02, -0.4, 0.06), (0.02, -0.52, 0.02)], 0.006, sides=10)

# The deckhand: a tracked base and two arms with suction cups, to take a load by its wall.
deckhand = model("deckhand")
for x in (-1, 1):
    track = rounded([(-0.2, 0.007), (0.2, 0.007), (0.235, 0.05), (0.2, 0.094), (-0.2, 0.094), (-0.235, 0.05)], 0.04, 6)
    plate(deckhand, "tyre", track, 0.064, at=(x * 0.165, 0, 0), turn=SIDE, round=0.006)
    treads(deckhand, track, x * 0.165, 0.074)
    for k in range(4):
        cylinder(deckhand, "graphite", 0.034, 0.07, (x * 0.165, -0.15 + k * 0.1, 0.05), axis="x", sides=28, round=0.004)
        cylinder(deckhand, "steel", 0.02, 0.078, (x * 0.165, -0.15 + k * 0.1, 0.05), axis="x", sides=24, round=0.003)
plate(deckhand, "paint", rounded([(-0.14, -0.2), (0.14, -0.2), (0.14, 0.2), (-0.14, 0.2)], 0.04, 7), 0.085, at=(0, 0, 0.12), round=0.016, segments=4)
box(deckhand, "graphite", (0.284, 0.404, 0.003), (0, 0, 0.128), round=0.001, segments=1)  # The joint between two castings
box(deckhand, "stripe", (0.22, 0.022, 0.036), (0, -0.205, 0.094), round=0.005)
for x in (-1, 1):
    floodlight(deckhand, (x * 0.092, -0.222, 0.142), (-90, 0, 0), 0.028)
box(deckhand, "graphite", (0.18, 0.14, 0.05), (0, 0.09, 0.175), round=0.014)
for k in range(6):
    box(deckhand, "tyre", (0.12, 0.007, 0.004), (0, 0.05 + k * 0.016, 0.2), round=0.001, segments=1)
bolts(deckhand, [(x * 0.115, y, 0.161) for x in (-1, 1) for y in (-0.165, 0.0, 0.165)], 0.006, 0.005)
bar(deckhand, "graphite", (-0.1, 0.16, 0.16), (-0.1, 0.16, 0.33), 0.007, round=0.001)
cylinder(deckhand, "signal", 0.014, 0.022, (-0.1, 0.16, 0.338), sides=24, round=0.004)
for side, name in ((-1, "L"), (1, "R")):
    Joint("outlet" + name, deckhand, (side * 0.06, 0.03, 0.19))
for side, name in ((-1, "L"), (1, "R")):
    t = Joint("turret" + name, deckhand, (side * 0.105, -0.06, 0.16))
    turned(t, "graphite", eased(0.05, 0.03, 0.005), sides=36)
    box(t, "paint", (0.05, 0.075, 0.09), (0, 0, 0.065), round=0.016, segments=3)
    lift = Joint("upper" + name, t, (0, 0, 0.08), length=0.26)
    cylinder(lift, "graphite", 0.032, 0.075, axis="x", sides=32, round=0.005)
    slot = link((0, 0.075), 0.012, (0, 0.195), 0.01, 20)
    for x in (-1, 1):
        plate(lift, "paint", link((0, 0), 0.034, (0, 0.26), 0.026, 28), 0.012, [slot], (x * 0.013, 0, 0), SIDE, round=0.003, segments=2)
    box(lift, "graphite", (0.014, 0.03, 0.2), (0, 0, 0.135), round=0.003)
    for end in (0, 0.26):
        cylinder(lift, "steel", 0.013, 0.082 if end == 0 else 0.072, (0, 0, end), axis="x", sides=6, round=0.002, steps=1)
    f = Joint("fore" + name, lift, (0, 0, 0.26), length=0.24)
    cylinder(f, "graphite", 0.026, 0.066, axis="x", sides=28, round=0.004)
    plate(f, "paint", link((0, 0), 0.027, (0, 0.24), 0.019, 28), 0.026, turn=SIDE, round=0.008, segments=3)
    cylinder(f, "graphite", 0.0105, 0.085, (0, 0.034, 0.075), sides=20, round=0.002)
    cylinder(f, "chrome", 0.0055, 0.11, (0, 0.032, 0.14), sides=16, round=0.001)
    box(f, "graphite", (0.022, 0.026, 0.016), (0, 0.022, 0.196), round=0.003)
    Joint("inlet" + name, f, (side * 0.016, 0.02, 0.03))
    w = Joint("wrist" + name, f, (0, 0, 0.24))
    cylinder(w, "graphite", 0.02, 0.05, axis="x", sides=24, round=0.003)
    box(w, "graphite", (0.03, 0.03, 0.03), (0, 0, 0.022), round=0.006)
    cylinder(w, "steel", 0.023, 0.005, (0, 0, 0.039), sides=32, round=0.001)
    cup = [(0.0, 0.041), (0.025, 0.041), (0.03, 0.045), (0.026, 0.049), (0.032, 0.053), (0.047, 0.061), (0.047, 0.064), (0.03, 0.061), (0.0, 0.06)]
    turned(w, "tyre", cup, sides=44, angle=50)

# The straddle carrier: four tall legs that drive over a load and lift it between them.
carrier = model("carrier")
for x in (-1, 1):
    for y in (-1, 1):
        bar(carrier, "paint", (x * 0.23, y * 0.24, 0.1), (x * 0.23, y * 0.24, 0.62), 0.042, 0.052, round=0.009)
        w = Joint(f"wheel{'L' if x < 0 else 'R'}{'F' if y < 0 else 'B'}", carrier, (x * 0.23, y * 0.24, 0.062))
        wheel(w, 0.062, 0.048)
        box(carrier, "graphite", (0.07, 0.07, 0.05), (x * 0.23, y * 0.24, 0.128), round=0.012)
    bar(carrier, "paint", (x * 0.23, -0.31, 0.62), (x * 0.23, 0.31, 0.62), 0.05, 0.06, round=0.01)
    bar(carrier, "paint", (x * 0.23, -0.24, 0.2), (x * 0.23, 0.24, 0.2), 0.03, round=0.006)
for y in (-1, 1):
    bar(carrier, "paint", (-0.23, y * 0.2, 0.63), (0.23, y * 0.2, 0.63), 0.045, round=0.008)
box(carrier, "graphite", (0.26, 0.2, 0.08), (0, 0.0, 0.69), round=0.02, segments=3)
box(carrier, "paint", (0.2, 0.14, 0.03), (0, 0.0, 0.74), round=0.01)
box(carrier, "beacon", (0.02, 0.02, 0.02), (0.07, 0, 0.765), round=0.004)
for x in (-1, 1):
    floodlight(carrier, (x * 0.15, -0.3, 0.6), (-20, 0, 0), 0.026)
hoist = Joint("hoist", carrier, (0, 0, 0.42))
box(hoist, "graphite", (0.36, 0.28, 0.03), (0, 0, 0), round=0.008)
for x in (-1, 1):
    for y in (-1, 1):
        bar(hoist, "steel", (x * 0.12, y * 0.09, 0), (x * 0.12, y * 0.09, 0.2), 0.008)

# The facade cradle: hangs from two davits on a roof and works its way down the glass.
cradle = model("cradle")
box(cradle, "paint", (0.5, 0.13, 0.03), (0, 0, 0), round=0.008)
for y in (-0.06, 0.06):
    for z in (0.07, 0.13):
        bar(cradle, "paint", (-0.25, y, z), (0.25, y, z), 0.011)
    for x in (-0.245, -0.08, 0.08, 0.245):
        bar(cradle, "paint", (x, y, 0), (x, y, 0.135), 0.011)
for x in (-1, 1):
    box(cradle, "graphite", (0.05, 0.1, 0.07), (x * 0.2, 0, 0.05), round=0.01)
    bar(cradle, "steel", (x * 0.2, 0, 0.08), (x * 0.2, 0, 1.0), 0.005)
floodlight(cradle, (0.02, 0.075, 0.12), (60, 0, 180), 0.03)
turret = Joint("turret", cradle, (0.02, 0.0, 0.02))
turned(turret, "graphite", eased(0.04, 0.03, 0.005), sides=32)
bar(turret, "paint", (0, 0, 0.02), (0, 0, 0.17), 0.034, round=0.01)
bar(turret, "paint", (0, 0, 0.165), (0.02, 0.1, 0.27), 0.028, round=0.008)
bar(turret, "graphite", (-0.05, 0.115, 0.28), (0.09, 0.115, 0.28), 0.018)
davit = model("davit")
for x in (-1, 1):
    bar(davit, "steel", (x * 0.2, 0.2, 0), (x * 0.2, 0.2, 0.14), 0.02)
    bar(davit, "steel", (x * 0.2, 0.24, 0.135), (x * 0.2, -0.075, 0.16), 0.02)
    box(davit, "graphite", (0.05, 0.09, 0.045), (x * 0.2, 0.24, 0.022), round=0.006)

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
        box(room, "graphite", (0.006, 0.006, RH - 0.03), (x, y * (RD / 2 - 0.012), RH / 2), round=0.001, segments=1)
for y in (-0.05, 0.05):
    for x in (-1, 1):
        box(room, "graphite", (0.006, 0.006, RH - 0.03), (x * (RW / 2 - 0.012), y, RH / 2), round=0.001, segments=1)
box(room, "inside", (RW - 0.026, RD - 0.026, 0.004), (0, 0, 0.021), round=0.001, segments=1)
box(room, "ceiling", (RW - 0.026, RD - 0.026, 0.004), (0, 0, RH - 0.025), round=0.001, segments=1)
# Someone will work here: a desk with a screen, a chair, shelves, a plant, a lamp over the table
box(room, "wood", (0.118, 0.05, 0.005), (-0.052, -0.02, 0.078), round=0.0015, segments=2)
for x in (-0.106, 0.002):
    for y in (-0.04, 0.0):
        box(room, "graphite", (0.004, 0.004, 0.055), (x, y, 0.05), round=0.0008, segments=1)
box(room, "graphite", (0.05, 0.003, 0.03), (-0.06, -0.006, 0.103), (8, 0, 0), round=0.001, segments=1)
box(room, "screen", (0.046, 0.001, 0.026), (-0.06, -0.0082, 0.103), (8, 0, 0), round=0.0004, segments=1)
box(room, "graphite", (0.006, 0.01, 0.012), (-0.06, 0.0, 0.085), round=0.001, segments=1)
box(room, "paper", (0.02, 0.014, 0.0015), (-0.02, -0.028, 0.0815), (0, 0, 14), round=0.0004, segments=1)
turned(room, "paint", [(0, 0), (0.0045, 0), (0.0052, 0.009), (0.0042, 0.009), (0.0038, 0.002), (0, 0.002)], (-0.092, -0.03, 0.0805), sides=20)
plate(room, "cloth", rect(0.036, 0.034, r=0.01), 0.006, at=(-0.045, -0.072, 0.056), round=0.002, segments=2)
plate(room, "cloth", rect(0.034, 0.03, r=0.01), 0.005, at=(-0.045, -0.09, 0.08), turn=(82, 0, 0), round=0.002, segments=2)
cylinder(room, "steel", 0.0022, 0.03, (-0.045, -0.072, 0.039), sides=12, round=0.0004)
for k in range(5):
    a = 2 * math.pi * k / 5
    bar(room, "steel", (-0.045, -0.072, 0.026), (-0.045 + 0.016 * math.cos(a), -0.072 + 0.016 * math.sin(a), 0.0245), 0.003, round=0.0006)
# Shelves along the back
for z in (0.05, 0.094, 0.138, 0.182):
    box(room, "wood", (0.092, 0.03, 0.004), (0.082, 0.112, z), round=0.0008, segments=1)
for x in (0.037, 0.127):
    box(room, "wood", (0.004, 0.03, 0.162), (x, 0.112, 0.104), round=0.0008, segments=1)
k = 0
for z in (0.052, 0.096, 0.14):
    x = 0.043
    while x < 0.116:
        w = 0.0035 + 0.003 * ((k * 37) % 11) / 10
        h = 0.022 + 0.011 * ((k * 53) % 13) / 12
        if (k * 29) % 7 != 0:
            box(room, ("cloth", "paper", "paint", "graphite", "paper", "wood")[k % 6], (w, 0.02, h), (x + w / 2, 0.108, z + h / 2), round=0.0005, segments=1)
        x += w + (0.0006 if (k * 29) % 7 else 0.008)
        k += 1
# A plant by the window, a picture on the back wall, a rug
turned(room, "paper", [(0, 0), (0.012, 0), (0.0155, 0.026), (0.0135, 0.026), (0.012, 0.021), (0, 0.021)], (0.112, -0.075, 0.023), sides=28)
for k in range(17):
    a, lean = k * 2.399, 0.25 + 0.75 * ((k * 31) % 17) / 17
    tip = (0.112 + 0.026 * lean * math.cos(a), -0.075 + 0.026 * lean * math.sin(a), 0.066 + 0.055 * (1.1 - lean))
    bar(room, "leaf", (0.112, -0.075, 0.042), tip, 0.0014, round=0.0003)
    ball(room, "leaf", 0.0085, tip, sides=12, squash=0.6)
box(room, "graphite", (0.062, 0.003, 0.044), (-0.066, 0.124, 0.142), round=0.0008, segments=1)
box(room, "paper", (0.056, 0.001, 0.038), (-0.066, 0.1222, 0.142), round=0.0004, segments=1)
plate(room, "cloth", rect(0.15, 0.1, r=0.004), 0.002, at=(-0.04, -0.055, 0.0238), round=0.0006)
cylinder(room, "graphite", 0.0008, 0.07, (-0.05, -0.028, 0.198), sides=8, round=0.0002)
turned(room, "graphite", [(0.003, 0.018), (0.006, 0.018), (0.02, 0.0), (0.0188, 0.0), (0.005, 0.0165)], (-0.05, -0.028, 0.148), sides=36)
ball(room, "light", 0.0065, (-0.05, -0.028, 0.153), sides=16)
box(room, "inside", (RW - 0.03, 0.004, RH - 0.05), (0, 0.128, RH / 2), round=0.0005, segments=1)
for x in (-1, 1):
    box(room, "pane", (0.003, RD - 0.03, RH - 0.04), (x * (RW / 2 - 0.013), 0, RH / 2), round=0.0005, segments=1)
for y in (-1, 1):
    box(room, "pane", (RW - 0.03, 0.003, RH - 0.04), (0, y * (RD / 2 - 0.013), RH / 2), round=0.0005, segments=1)

plot = model("plot")  # Where it will stand: a footing with its bolts and a line of light
box(plot, "graphite", (0.36, 0.36, 0.02), (0, 0, 0.01), round=0.004)
for x in (-1, 1):
    for y in (-1, 1):
        cylinder(plot, "steel", 0.012, 0.05, (x * 0.13, y * 0.13, 0.04), sides=16, round=0.002)
for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
    bar(plot, "signal", (a[0] * 0.166, a[1] * 0.166, 0.021), (b[0] * 0.166, b[1] * 0.166, 0.021), 0.007)

# ---- the barge ------------------------------------------------------------------------------------

barge = model("barge")
BL, BW = 2.5, 0.92
hull = rounded([(-BL / 2, -BW / 2 + 0.16), (-BL / 2 + 0.2, -BW / 2), (BL / 2 - 0.42, -BW / 2), (BL / 2, -0.13), (BL / 2, 0.13), (BL / 2 - 0.42, BW / 2), (-BL / 2 + 0.2, BW / 2), (-BL / 2, BW / 2 - 0.16)], [0.1, 0.12, 0.35, 0.1, 0.1, 0.35, 0.12, 0.1], 10)
plate(barge, "hull", hull, 0.3, at=(0, 0, -0.03), round=0.02, segments=3)
inner = [(x * 0.965, y * 0.93) for x, y in hull]
plate(barge, "graphite", [(x * 1.006, y * 1.016) for x, y in hull], 0.024, at=(0, 0, 0.052), round=0.007, segments=3)  # A strake to rub along the quay
plate(barge, "wet", inner, 0.02, at=(0, 0, 0.128), round=0.004)
plate(barge, "paint", hull, 0.03, [[(x * 0.975, y * 0.95) for x, y in hull]], (0, 0, 0.145), round=0.006)
for x in (-0.95, -0.2, 0.75):
    for y in (-1, 1):
        for dx in (-0.035, 0.035):
            turned(barge, "steel", [(0.016, 0), (0.016, 0.035), (0.024, 0.045), (0.024, 0.055), (0, 0.06)], (x + dx, y * 0.385, 0.138), sides=20)
for y in (-1, 1):
    bar(barge, "steel", (-0.45, y * 0.24, 0.142), (0.55, y * 0.24, 0.142), 0.012)
plate(barge, "deck", rect(0.46, 0.42, r=0.02), 0.03, at=(0.3, 0, 0.152), round=0.006)
Joint("bed", barge, (0.3, 0, 0.167))
# Deck plates: raised edges where they are welded, and a hatch
for x in (-0.83, -0.41, 0.72, 1.0):
    box(barge, "deck", (0.008, 0.8 if x < 0.9 else 0.5, 0.004), (x, 0, 0.139), round=0.0015, segments=1)
box(barge, "deck", (0.2, 0.2, 0.012), (-0.18, -0.2, 0.143), round=0.004)
bar(barge, "steel", (-0.21, -0.27, 0.153), (-0.15, -0.27, 0.153), 0.006)

for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):  # Painted corners around the place where a load is set down
    cx, cy = 0.3 + x * 0.315, y * 0.292
    box(barge, "marking", (0.12, 0.017, 0.0016), (cx - x * 0.0515, cy, 0.1388), round=0.0005, segments=1)
    box(barge, "marking", (0.017, 0.103, 0.0016), (cx, cy - y * 0.06, 0.1388), round=0.0005, segments=1)
for k in range(4):  # A coiled rope, its end laid out along the deck
    torus(barge, "rope", 0.052 + 0.001 * (k % 2), 0.0085, (-0.52 + 0.002 * k, 0.25 - 0.002 * k, 0.147 + 0.0135 * k), sides=48, around=12)
hose(barge, "rope", [(-0.465, 0.25, 0.146), (-0.44, 0.31, 0.146), (-0.36, 0.335, 0.146), (-0.27, 0.345, 0.146), (-0.235, 0.385, 0.158)], 0.0085, sides=12)
for x in (-0.86, -0.36, 0.16, 0.62):  # Old tyres hang along its sides
    for y in (-1, 1):
        torus(barge, "tyre", 0.062, 0.024, (x, y * (BW / 2 + 0.018), -0.012), axis="y", sides=44, around=14)
        for dx in (-0.03, 0.03):
            bar(barge, "steel", (x + dx, y * (BW / 2 + 0.012), 0.035), (x + dx * 0.6, y * (BW / 2 + 0.008), 0.15), 0.004, round=0.001)

house = model("house")  # The barge's wheelhouse, with its mast
box(house, "paint", (0.22, 0.42, 0.16), (0, 0, 0.078), round=0.03, segments=4)
box(house, "glazing", (0.004, 0.3, 0.05), (0.112, 0, 0.103), round=0.001, segments=1)
for y in (-0.08, 0.08):
    box(house, "paint", (0.006, 0.008, 0.052), (0.113, y, 0.103), round=0.001, segments=1)
bar(house, "steel", (0, 0, 0.15), (0, 0, 0.48), 0.014)
bar(house, "steel", (0, -0.09, 0.38), (0, 0.09, 0.38), 0.01)
box(house, "light", (0.02, 0.02, 0.02), (0, 0, 0.49), round=0.004)
box(house, "beacon", (0.018, 0.018, 0.018), (0, -0.09, 0.395), round=0.004)

# ---- the lock -------------------------------------------------------------------------------------

LEAF = 1.96
leaf = model("leaf")  # One gate of the pair: hinged at x = 0, the top of its walkway at z = 0
DEEP = 1.24
box(leaf, "gate", (LEAF, 0.045, DEEP), (LEAF / 2, 0, -0.026 - DEEP / 2), round=0.006)
for k in range(9):
    x = 0.06 + k * (LEAF - 0.12) / 8
    for y in (-1, 1):
        box(leaf, "gate", (0.03, 0.06, DEEP - 0.02), (x, y * 0.045, -0.026 - DEEP / 2), round=0.005)
for z in (-0.13, -0.32, -0.51, -0.7, -0.89, -1.08):
    for y in (-1, 1):
        box(leaf, "gate", (LEAF - 0.02, 0.05, 0.028), (LEAF / 2, y * 0.045, z), round=0.005)
        for k in range(8):  # Bolts where the ribs cross
            x = 0.06 + (k + 0.5) * (LEAF - 0.12) / 8
            for dx in (-0.045, 0.045):
                cylinder(leaf, "steel", 0.0065, 0.006, (x + dx, y * 0.072, z), axis="y", sides=6, round=0.001, steps=1)
box(leaf, "deck", (LEAF + 0.02, 0.26, 0.026), (LEAF / 2, 0, -0.013), round=0.006)
for y in (-1, 1):
    box(leaf, "paint", (LEAF + 0.02, 0.012, 0.036), (LEAF / 2, y * 0.134, -0.013), round=0.003)
    for z in (0.09, 0.17):
        bar(leaf, "paint", (0.02, y * 0.12, z - 0.003), (LEAF - 0.02, y * 0.12, z - 0.003), 0.01)
    for k in range(9):
        x = 0.03 + k * (LEAF - 0.06) / 8
        bar(leaf, "paint", (x, y * 0.12, -0.013), (x, y * 0.12, 0.177), 0.01)
box(leaf, "signal", (LEAF - 0.06, 0.006, 0.012), (LEAF / 2, -0.142, -0.013), round=0.001, segments=1)
cylinder(leaf, "graphite", 0.07, DEEP + 0.05, (0, 0, -DEEP / 2), sides=36, round=0.01)

steps = model("steps")  # A ladder down a quay wall; its top is at z = 0
for x in (-1, 1):
    bar(steps, "steel", (x * 0.05, -0.024, -1.0), (x * 0.05, -0.024, 0.05), 0.009, round=0.002)
    bar(steps, "steel", (x * 0.05, -0.024, 0.05), (x * 0.05, 0.05, 0.05), 0.009, round=0.002)
for k in range(14):
    bar(steps, "steel", (-0.05, -0.024, -0.05 - k * 0.07), (0.05, -0.024, -0.05 - k * 0.07), 0.007, round=0.001)

beacon = model("mast")  # The signal that holds ships back
turned(beacon, "graphite", eased(0.07, 0.03, 0.006), sides=36)
bar(beacon, "paint", (0, 0, 0.02), (0, 0, 0.72), 0.034, round=0.008)
box(beacon, "graphite", (0.12, 0.07, 0.27), (0, -0.03, 0.82), round=0.02, segments=3)
for k, kind in enumerate(("signal", "off")):
    ring(beacon, "graphite", 0.043, 0.034, 0.03, (0, -0.072, 0.88 - k * 0.115), axis="y", round=0.003, sides=40)
    cylinder(beacon, kind, 0.034, 0.012, (0, -0.066, 0.88 - k * 0.115), axis="y", sides=36, round=0.004)

post = model("lamp")  # Lights along the quay
turned(post, "graphite", eased(0.03, 0.02, 0.004), sides=28)
bar(post, "graphite", (0, 0, 0.01), (0, 0, 0.5), 0.014)
bar(post, "graphite", (0, 0.01, 0.5), (0, -0.13, 0.5), 0.014, 0.012)
box(post, "light", (0.012, 0.1, 0.004), (0, -0.08, 0.491), round=0.001, segments=1)

bollard = model("bollard")
turned(bollard, "graphite", [(0, 0), (0.05, 0), (0.05, 0.012), (0.03, 0.022), (0.028, 0.06), (0.042, 0.075), (0.042, 0.09), (0.03, 0.1), (0, 0.1)], sides=32)

unit = model("unit")  # Plant on a roof
box(unit, "paint", (0.16, 0.13, 0.08), (0, 0, 0.05), round=0.008)
cylinder(unit, "graphite", 0.045, 0.012, (-0.03, 0, 0.094), sides=28, round=0.002)
for k in range(4):
    box(unit, "graphite", (0.1, 0.003, 0.008), (0, -0.066, 0.03 + k * 0.015), round=0.0005, segments=1)
aerial = model("aerial")
bar(aerial, "steel", (0, 0, 0), (0, 0, 0.32), 0.012)
bar(aerial, "steel", (-0.05, 0, 0.2), (0.05, 0, 0.2), 0.007)
box(aerial, "beacon", (0.018, 0.018, 0.018), (0, 0, 0.33), round=0.004)

if __name__ == "__main__":
    save(Path(sys.argv[sys.argv.index("--") + 1]) / "src/assets/lab/tiny-crew/models/night.bin")
