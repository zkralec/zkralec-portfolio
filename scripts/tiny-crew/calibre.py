"""
Calibre's crew and gate: machines made the way a watch movement is, from bevelled steel plates on
pillars, gilt wheels, ruby bearings and blued screws, with a balance wheel beating on their backs.

    Blender -b --python scripts/tiny-crew/calibre.py -- <repo root>
"""

import math
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).parent))
from kit import *  # noqa: E402, F403

SIDE = (90, 0, 90)  # Stands a plate on edge: its x runs back, its y up, its thickness along x


def out(side):
    return (0, 90 * side, 0)


def chassis(root):
    for side, name in ((-1, "wheelL"), (1, "wheelR")):
        wheel = Joint(name, root, (side * 0.275, 0.03, 0.2))
        gear(wheel, "steel", 72, 0.2, 0.03, turn=(0, 90, 0), depth=0.01, spokes=5, spoke=0.018, hub=0.046, rim=0.016, round=0.005)
        ring(wheel, "polish", 0.186, 0.171, 0.046, axis="x", round=0.007)
        cylinder(wheel, "steel", 0.03, 0.06, axis="x", round=0.006)
        jewel(wheel, 0.032, (side * 0.03, 0, 0), turn=out(side))
        plate(root, "steel", link((0, 0), 0.05, (0, 0.17), 0.035), 0.022, at=(side * 0.222, 0.03, 0.2), turn=SIDE, round=0.006)
        screw(root, "blue", 0.022, 0.014, (side * 0.234, 0.03, 0.36), turn=out(side))
    cylinder(root, "steel", 0.016, 0.52, (0, 0.03, 0.2), axis="x")
    for y in (-0.27, 0.3):
        ball(root, "synth", 0.042, (0, y, 0.042), sides=28)
        turned(root, "steel", [(0.03, 0.02), (0.05, 0.028), (0.056, 0.05), (0.05, 0.09), (0.03, 0.12), (0.03, 0.2)], (0, y, 0.02), sides=32)

    # The lower plate, and the upper one on four pillars, with the train running between them.
    base = link((0, -0.27), 0.1, (0, 0.27), 0.15, 56)
    plate(root, "bridge", base, 0.034, [circle(0.055, (0, -0.2)), circle(0.03, (0.07, 0.3), 24)], (0, 0, 0.215), round=0.007)
    top = rounded(
        [(-0.1, -0.33), (0.1, -0.33), (0.155, -0.1), (0.2, 0.02), (0.2, 0.16), (0.1, 0.2), (0.07, 0.4), (-0.07, 0.4), (-0.1, 0.2), (-0.2, 0.16), (-0.2, 0.02), (-0.155, -0.1)],
        [0.09, 0.09, 0.05, 0.05, 0.04, 0.05, 0.06, 0.06, 0.05, 0.04, 0.05, 0.05], 8)  # fmt: skip
    plate(root, "bridge", top, 0.034, [circle(0.05, (0.1, 0.075), 32), circle(0.05, (-0.1, 0.075), 32)], (0, 0, 0.39), round=0.009)
    for x, y in ((-0.075, -0.27), (0.075, -0.27), (-0.155, 0.11), (0.155, 0.11)):
        turned(root, "steel", [(0.026, 0), (0.026, 0.02), (0.017, 0.03), (0.017, 0.11), (0.026, 0.12), (0.026, 0.142)], (x, y, 0.232), sides=24)
        screw(root, "blue", 0.026, 0.016, (x, y, 0.406), slot=17 + 60 * x + 90 * y)
    train = Joint("train", root, (0.045, 0.1, 0.305))
    gear(train, "gold", 54, 0.17, 0.016, spokes=5, depth=0.013, rim=0.018, hub=0.04, spoke=0.016)
    turned(train, "steel", eased(0.028, 0.12, 0.004), (0, 0, -0.06), sides=24)
    second = Joint("second", root, (-0.035, -0.14, 0.33))
    gear(second, "gold", 40, 0.125, 0.014, spokes=4, depth=0.011, rim=0.015, hub=0.032, spoke=0.013, start=0.4)
    turned(second, "steel", eased(0.02, 0.12, 0.004), (0, 0, -0.08), sides=24)
    for x in (-0.1, 0.1):
        jewel(root, 0.03, (x, 0.075, 0.38))

    # The balance: a wheel with timing screws on a blue hairspring, under its cock.
    balance = Joint("balance", root, (0, 0.27, 0.475))
    ring(balance, "gold", 0.135, 0.112, 0.022, round=0.004)
    plate(balance, "gold", rect(0.236, 0.02), 0.012)
    plate(balance, "gold", rect(0.02, 0.236), 0.012)
    cylinder(balance, "gold", 0.02, 0.03, sides=20)
    for k in range(10):
        a = 2 * math.pi * (k + 0.5) / 10
        cylinder(balance, "gold", 0.0085, 0.016, (0.141 * math.cos(a), 0.141 * math.sin(a), 0), turn=(0, 90, math.degrees(a)), sides=12, round=0.002)
    spiral = [((0.018 + 0.0062 * t) * math.cos(t), (0.018 + 0.0062 * t) * math.sin(t), -0.03) for t in np.linspace(0, 2 * math.pi * 2, 60)]
    hose(balance, "blue", spiral, 0.0022, smooth=False, sides=8)
    cylinder(balance, "steel", 0.007, 0.13, (0, 0, -0.01), sides=12)
    cock = rounded([(-0.05, 0.13), (0.05, 0.13), (0.04, 0.02), (0.045, -0.04), (-0.045, -0.04), (-0.04, 0.02)], [0.03, 0.03, 0.05, 0.044, 0.044, 0.05], 8)
    plate(root, "bridge", cock, 0.024, at=(0, 0.27, 0.53), round=0.008)
    box(root, "bridge", (0.09, 0.05, 0.14), (0, 0.378, 0.468), round=0.01)
    jewel(root, 0.026, (0, 0.27, 0.54))
    screw(root, "blue", 0.022, 0.014, (0, 0.365, 0.542), slot=40)


def arm(root, at, upper=0.44, fore=0.4, name=""):
    """A two-link arm on a turntable. Returns the joint its tool hangs on."""
    turret = Joint("turret" + name, root, at)
    turned(turret, "steel", [(0, 0), (0.118, 0), (0.118, 0.012), (0.1, 0.02), (0.1, 0.03), (0, 0.03)], sides=56)
    plate(turret, "steel", teeth(52, 0.112, 0.103), 0.014, at=(0, 0, 0.034), round=0.002)
    turned(turret, "steel", eased(0.09, 0.02, 0.007), (0, 0, 0.04), sides=48)
    for side in (-1, 1):
        cheek = rounded([(-0.075, 0), (0.075, 0), (0.05, 0.12), (0.03, 0.2), (-0.03, 0.2), (-0.05, 0.12)], [0.01, 0.01, 0.06, 0.03, 0.03, 0.06], 8)
        plate(turret, "bridge", cheek, 0.02, [circle(0.02, (0, 0.075), 20)], (side * 0.062, 0, 0.05), SIDE, round=0.006)
        jewel(turret, 0.03, (side * 0.072, 0, 0.205), turn=out(side))
    lift = Joint("upper" + name, turret, (0, 0, 0.205), length=upper)
    for side in (-1, 1):
        body = link((0, 0), 0.04, (0, upper), 0.032, 40)
        slot = link((0, 0.085), 0.017, (0, upper - 0.075), 0.012, 20)
        plate(lift, "steel", body, 0.014, [slot], (side * 0.036, 0, 0), SIDE, round=0.0045)
        jewel(lift, 0.022, (side * 0.043, 0, upper), turn=out(side))
    cylinder(lift, "steel", 0.02, 0.1, axis="x", sides=24)
    for z in (0.14, upper - 0.12):
        cylinder(lift, "steel", 0.009, 0.075, (0, -0.02, z), axis="x", sides=14, round=0.002)
    # A gilt weight behind the shoulder balances the arm.
    plate(lift, "steel", link((0.02, 0), 0.03, (0.13, -0.055), 0.02, 24), 0.03, at=(0, 0, 0), turn=SIDE, round=0.005)
    cylinder(lift, "gold", 0.048, 0.062, (0, 0.14, -0.06), axis="x", round=0.01, sides=36)
    screw(lift, "blue", 0.024, 0.012, (0.031, 0.14, -0.06), turn=out(1))
    screw(lift, "blue", 0.024, 0.012, (-0.031, 0.14, -0.06), turn=out(-1))
    reach = Joint("fore" + name, lift, (0, 0, upper), length=fore)
    body = link((0, 0), 0.034, (0, fore), 0.022, 40)
    slot = link((0, 0.07), 0.014, (0, fore - 0.06), 0.008, 20)
    plate(reach, "bridge", body, 0.03, [slot], turn=SIDE, round=0.007)
    cylinder(reach, "steel", 0.018, 0.088, axis="x", sides=20)
    # The wire that works the fingers runs along the forearm over two rollers.
    hose(reach, "polish", [(0, 0.045, 0.02), (0, 0.034, fore * 0.5), (0, 0.026, fore - 0.01)], 0.004, sides=8)
    wrist = Joint("wrist" + name, reach, (0, 0, fore))
    cylinder(wrist, "steel", 0.02, 0.05, axis="x", sides=24)
    jewel(wrist, 0.016, (0.025, 0, 0), turn=out(1))
    jewel(wrist, 0.016, (-0.025, 0, 0), turn=out(-1))
    return wrist


def tweezers(wrist):
    """Two sprung blades that close on their tips."""
    roll = Joint("roll", wrist, length=0.25)
    turned(roll, "steel", [(0.012, 0), (0.026, 0.02), (0.026, 0.05), (0.018, 0.06)], sides=24)
    for side, name in ((-1, "tipL"), (1, "tipR")):
        blade = Joint(name, roll, (side * 0.012, 0, 0.05), length=0.2)
        outline = rounded([(-0.021, 0), (0.021, 0), (0.017, 0.09), (0.0055, 0.2), (-0.0055, 0.2), (-0.017, 0.09)], [0.004, 0.004, 0.05, 0.004, 0.004, 0.05], 6)
        plate(blade, "polish", outline, 0.008, at=(0, 0, 0), turn=SIDE, round=0.003)
    screw(roll, "blue", 0.014, 0.01, (0.024, 0, 0.036), turn=out(1))


def loupe(joint, k=1.5):
    """A watchmaker's magnifier: a short knurled barrel around a thick lens, looking along z of its joint."""
    r = lambda *points: [(a * k, b * k) for a, b in points]  # noqa: E731
    plate(joint, "black", teeth(84, 0.142 * k, 0.1385 * k, 0.3), 0.03 * k, [circle(0.122 * k, sides=72)], (0, 0, 0.012 * k), round=0.002)
    turned(joint, "black", r((0.118, -0.034), (0.124, -0.04), (0.13, -0.036), (0.1365, -0.008), (0.1365, 0.032), (0.13, 0.038), (0.124, 0.034), (0.122, 0.0), (0.118, -0.034)), sides=84, cap=False, angle=30)
    ring(joint, "polish", 0.132 * k, 0.119 * k, 0.01 * k, (0, 0, 0.04 * k), round=0.004)
    turned(joint, "glass", r((0, 0.04), (0.05, 0.036), (0.09, 0.027), (0.121, 0.013), (0.121, 0.0), (0.09, -0.012), (0.05, -0.02), (0, -0.023)), sides=72, angle=60)


# ---- the crew -------------------------------------------------------------------------------------

builder = model("builder")
chassis(builder)
tweezers(arm(builder, (0, -0.12, 0.407)))

inspector = model("inspector")
chassis(inspector)
tweezers(arm(inspector, (0, -0.12, 0.407), upper=0.4, fore=0.36))
# Its magnifier stands on a mast at the side and swings over the work.
REACH, TOP = 1.0, 0.62
mast = Joint("mast", inspector, (0.13, 0.02, 0.407))
turned(mast, "steel", [(0, 0), (0.042, 0), (0.042, 0.012), (0.024, 0.03), (0.017, 0.05), (0.017, TOP), (0, TOP)], sides=28)
ring(mast, "gold", 0.028, 0.014, 0.03, (0, 0, 0.36), sides=32)
screw(mast, "blue", 0.012, 0.012, (0.027, 0, 0.36), turn=out(1))
boom = Joint("boom", mast, (0, 0, TOP), length=REACH)
turned(boom, "steel", eased(0.034, 0.05, 0.006), (0, 0, -0.025), sides=28)
jewel(boom, 0.024, (0, 0, 0.022))
plate(boom, "steel", link((0, 0), 0.026, (0, -REACH + 0.2), 0.019, 32), 0.018, [link((0, -0.07), 0.01, (0, -REACH + 0.26), 0.007, 16)], (0, 0, 0.004), round=0.005)
hose(boom, "steel", [(0.222, -REACH, 0), (0.17, -REACH + 0.142, 0), (0, -REACH + 0.212, 0), (-0.17, -REACH + 0.142, 0), (-0.222, -REACH, 0)], 0.0105)
for side in (-1, 1):
    cylinder(boom, "steel", 0.018, 0.026, (side * 0.219, -REACH, 0), axis="x", sides=20)
    screw(boom, "blue", 0.013, 0.009, (side * 0.23, -REACH, 0), turn=out(side))
loupe(Joint("loupe", boom, (0, -REACH, 0)))

polisher = model("polisher")
chassis(polisher)
wrist = arm(polisher, (0, -0.12, 0.407), upper=0.42, fore=0.38)
turned(wrist, "steel", [(0.012, 0), (0.028, 0.015), (0.028, 0.09), (0.02, 0.1)], sides=24)
buff = Joint("buff", wrist, (0, 0, 0.1), length=0.05)
cylinder(buff, "steel", 0.012, 0.05, (0, 0, 0.01), sides=16)
turned(buff, "felt", eased(0.085, 0.045, 0.014, 4), (0, 0, 0.02), sides=48)

# A low tray on four wheels that brings parts and takes them away.
carrier = model("carrier")
plate(carrier, "bridge", rounded([(-0.17, -0.3), (0.17, -0.3), (0.17, 0.3), (-0.17, 0.3)], 0.07, 8), 0.03, [circle(0.055, (0, 0.17), 32)], (0, 0, 0.15), round=0.008)
for x in (-1, 1):
    for y in (-1, 1):
        wheel = Joint(f"wheel{'L' if x < 0 else 'R'}{'F' if y < 0 else 'B'}", carrier, (x * 0.2, y * 0.19, 0.1))
        gear(wheel, "steel", 40, 0.1, 0.026, turn=(0, 90, 0), depth=0.01, spokes=4, spoke=0.016, hub=0.03, rim=0.014)
        jewel(wheel, 0.02, (x * 0.012, 0, 0), turn=out(x))
        box(carrier, "steel", (0.02, 0.04, 0.07), (x * 0.168, y * 0.19, 0.118), round=0.005)
        screw(carrier, "blue", 0.02, 0.012, (x * 0.125, y * 0.25, 0.165), slot=33 * x + 20 * y)
for y in (-1, 1):
    cylinder(carrier, "steel", 0.011, 0.4, (0, y * 0.19, 0.1), axis="x", sides=16)
bed = Joint("bed", carrier, (0, -0.06, 0.166))
ring(bed, "steel", 0.15, 0.118, 0.03, (0, 0, 0.012), round=0.006)
jewel(carrier, 0.04, (0, 0.17, 0.145))

# ---- the piece: the headline's full stop, a cap jewel in its setting ------------------------------

def chaton(joint):
    turned(joint, "gold", [(0.118, -0.05), (0.137, -0.05), (0.14, -0.047), (0.14, -0.018), (0.186, -0.018), (0.19, -0.014), (0.19, 0.008), (0.186, 0.012), (0.143, 0.012), (0.14, 0.016), (0.14, 0.042), (0.134, 0.05), (0.126, 0.05), (0.118, 0.04), (0.118, -0.05)], sides=96, angle=28, cap=False)
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.5
        screw(joint, "blue", 0.017, 0.012, (0.1645 * math.cos(a), 0.1645 * math.sin(a), 0.012), slot=50 * k)


def cabochon(joint):
    turned(joint, "gem", [(0, -0.045), (0.112, -0.045), (0.119, -0.038), (0.119, 0.03), (0.112, 0.046), (0.096, 0.06), (0.07, 0.073), (0.04, 0.081), (0.018, 0.084), (0, 0.0845)], sides=96, angle=40)


stop = model("stop")
chaton(stop)
cabochon(stop)
chaton(model("chaton"))
cabochon(model("cabochon"))

bench = model("bench")  # A movement holder: the builder's workplace
turned(bench, "steel", [(0, 0), (0.2, 0), (0.205, 0.006), (0.205, 0.022), (0.19, 0.036), (0.13, 0.05), (0.1, 0.075), (0.092, 0.11), (0.1, 0.145), (0.15, 0.165), (0.21, 0.17), (0.216, 0.177), (0.216, 0.2), (0.21, 0.207), (0.15, 0.207), (0.15, 0.19), (0, 0.19)], sides=72, angle=24)
for k in range(3):
    a = 2 * math.pi * k / 3 + 0.2
    box(bench, "bridge", (0.05, 0.045, 0.05), (0.205 * math.cos(a), 0.205 * math.sin(a), 0.222), (0, 0, math.degrees(a)), round=0.008)
    screw(bench, "blue", 0.017, 0.012, (0.205 * math.cos(a), 0.205 * math.sin(a), 0.247), slot=60 * k)

seat = model("seat")  # Where it will stand: the empty setting at the end of the headline
turned(seat, "gold", [(0.142, 0.002), (0.142, 0.03), (0.148, 0.036), (0.2, 0.036), (0.206, 0.03), (0.206, 0)], sides=80, angle=28, cap=False)
turned(seat, "black", [(0, 0.006), (0.143, 0.006)], sides=64, cap=False)
for k in range(3):
    a = 2 * math.pi * k / 3 + 0.9
    cylinder(seat, "black", 0.013, 0.004, (0.174 * math.cos(a), 0.174 * math.sin(a), 0.036), sides=20, round=0.001)

# ---- the gate: an escapement lying on the plate ---------------------------------------------------

RIM, TEETH = 1.22, 15
wheel = model("escape")
points = []
for k in range(TEETH):
    a = 2 * math.pi * k / TEETH
    # A club tooth: a long back, an undercut front and a flat impulse face at the tip.
    for r, t in ((1.0, -0.155), (1.045, -0.06), (1.17, 0.012), (1.215, 0.0), (1.245, 0.05), (1.2, 0.062), (1.09, 0.035), (1.015, 0.06), (1.0, 0.1)):
        points.append((r * RIM / 1.22 * math.cos(a + t), r * RIM / 1.22 * math.sin(a + t)))
spokes = 5
plate(wheel, "gilt", points, 0.07, windows(spokes, 0.24, 0.87, 0.085, math.pi / 2, 28, 0.05), round=0.014, segments=2)
ring(wheel, "gilt", 0.985, 0.885, 0.03, (0, 0, 0.045), round=0.01, sides=120)
turned(wheel, "steel", [(0, -0.12), (0.15, -0.12), (0.15, 0.06), (0.13, 0.078), (0.075, 0.09), (0.07, 0.17), (0.055, 0.185), (0, 0.185)], sides=64, angle=28)
jewel(wheel, 0.05, (0, 0, 0.17))
for k in range(spokes):
    a = math.pi / 2 + 2 * math.pi * k / spokes
    screw(wheel, "blue", 0.038, 0.022, (0.185 * math.cos(a), 0.185 * math.sin(a), 0.035), slot=70 * k)
for k in range(TEETH):  # A cradle over each tooth, for one piece
    a = 2 * math.pi * (k - 0.35) / TEETH
    if k % 3 == 0:
        at = (0.935 * math.cos(a), 0.935 * math.sin(a), 0.06)
        turned(wheel, "polish", [(0.2, -0.02), (0.232, -0.02), (0.238, -0.012), (0.238, 0.02), (0.23, 0.03), (0.212, 0.03), (0.203, 0.02), (0.2, -0.02)], at, sides=72, angle=28, cap=False)
        turned(wheel, "steel", [(0, 0.0), (0.201, 0.0)], (at[0], at[1], at[2] - 0.012), sides=48, cap=False)
        joint = Joint(f"cradle{k // 3}", wheel, (at[0], at[1], at[2] + 0.04))

fork = model("fork")
shape = rounded(
    [(-0.055, -0.82), (-0.13, -0.95), (-0.075, -0.98), (0, -0.9), (0.075, -0.98), (0.13, -0.95), (0.055, -0.82), (0.05, -0.12), (0.2, 0.04), (0.62, 0.2), (0.66, 0.36), (0.55, 0.4), (0.12, 0.17), (0, 0.15), (-0.12, 0.17), (-0.55, 0.4), (-0.66, 0.36), (-0.62, 0.2), (-0.2, 0.04), (-0.05, -0.12)],
    [0.05, 0.02, 0.02, 0.05, 0.02, 0.02, 0.05, 0.1, 0.1, 0.05, 0.03, 0.03, 0.1, 0.12, 0.1, 0.03, 0.03, 0.05, 0.1, 0.1], 8)  # fmt: skip
plate(fork, "polish", shape, 0.06, round=0.016, segments=2)
turned(fork, "steel", [(0, -0.1), (0.075, -0.1), (0.075, 0.05), (0.06, 0.066), (0, 0.066)], sides=48)
jewel(fork, 0.05, (0, 0, 0.05))
for side in (-1, 1):  # The two ruby pallets that catch the teeth
    box(fork, "synth", (0.075, 0.27, 0.075), (side * 0.59, 0.4, 0.0), (0, 0, side * -14), round=0.008)
    screw(fork, "blue", 0.03, 0.018, (side * 0.36, 0.18, 0.03), slot=side * 40)

post = model("post")  # Banking pins and the cocks that hold the arbors
turned(post, "steel", [(0, 0), (0.05, 0), (0.05, 0.03), (0.03, 0.045), (0.03, 0.2), (0.022, 0.212), (0, 0.212)], sides=32)

bolt = model("bolt")  # A large blued screw let into the plate
turned(bolt, "polish", [(0.105, 0), (0.15, 0.0), (0.143, 0.012), (0.112, 0.004), (0.105, -0.01)], sides=64, cap=False)
screw(bolt, "blue", 0.1, 0.05, (0, 0, -0.018), slot=28)

ratchet = model("ratchet")  # The barrel's wheel, with a snailed top
gear(ratchet, "snail", 56, 1.3, 0.085, depth=0.075, spokes=0, round=0.012)
turned(ratchet, "polish", [(0.4, 0.035), (0.43, 0.05), (0.44, 0.05), (0.44, 0.03)], sides=96, angle=28, cap=False)
turned(ratchet, "black", [(0.27, 0.044), (0.4, 0.044)], sides=72, cap=False)
turned(ratchet, "polish", [(0.27, 0.03), (0.27, 0.075), (0.255, 0.088), (0, 0.088)], sides=72, angle=28, cap=False)
screw(ratchet, "blue", 0.19, 0.09, (0, 0, 0.088), slot=62)

cog = model("cog")  # A part on its way: a wheel with its arbor
gear(cog, "gold", 48, 0.17, 0.024, depth=0.014, spokes=5, spoke=0.02, hub=0.045, rim=0.022, round=0.004)
turned(cog, "steel", [(0, -0.03), (0.026, -0.03), (0.026, 0.03), (0.014, 0.04), (0.014, 0.12), (0.007, 0.13), (0, 0.13)], sides=28)

bearing = model("bearing")  # A large jewel in its setting, let into the plate
jewel(bearing, 0.15, (0, 0, -0.03), h=0.055)

if __name__ == "__main__":
    save(Path(sys.argv[sys.argv.index("--") + 1]) / "src/assets/lab/tiny-crew/models/calibre.bin")
