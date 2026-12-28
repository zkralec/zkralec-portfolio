"""
What the crew carries tickets with, for the shed below the headline: a small rail wagon and a crate with a
paper label. Built from the same parts as the crew, and saved in a file of its own.

    Blender -b --python scripts/tiny-crew/cart.py -- <repo root>
"""

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).parent))
from crew import bar, bolts, box, cylinder, model, plate, rect, save  # noqa: E402

GAUGE = 0.09  # Half the way between the rails: shed.ts lays them for a crew of a given size
DECK = 0.1

wagon = model("wagon")
plate(wagon, "deck", rect(0.37, 0.27, r=0.02), 0.014, at=(0, 0, DECK - 0.007), round=0.003)
for y in (-1, 1):
    box(wagon, "paint", (0.35, 0.014, 0.038), (0, y * 0.121, 0.068), round=0.004, segments=1)
    bar(wagon, "graphite", (-0.165, y * 0.05, 0.072), (0.165, y * 0.05, 0.072), 0.02)
    for x in (-1, 1):
        # Wheels with a flange on the inside
        cylinder(wagon, "steel", 0.033, 0.018, (x * 0.112, y * GAUGE, 0.037), axis="y", round=0.003, sides=44)
        cylinder(wagon, "graphite", 0.039, 0.007, (x * 0.112, y * (GAUGE - 0.011), 0.037), axis="y", round=0, sides=44)
        cylinder(wagon, "paint", 0.012, 0.008, (x * 0.112, y * (GAUGE + 0.012), 0.037), axis="y", round=0, sides=24)
        box(wagon, "graphite", (0.04, 0.012, 0.03), (x * 0.112, y * 0.108, 0.056), round=0.004, segments=1)
for x in (-1, 1):
    box(wagon, "graphite", (0.016, 0.26, 0.034), (x * 0.178, 0, 0.07), round=0.004, segments=1)
    for y in (-1, 1):
        cylinder(wagon, "steel", 0.013, 0.02, (x * 0.194, y * 0.075, 0.07), axis="x", round=0.003, sides=30)
    bar(wagon, "graphite", (x * 0.155, -0.112, DECK + 0.006), (x * 0.155, 0.112, DECK + 0.006), 0.012)
# The bar it is pushed by, at the end its crew walks behind
for y in (-1, 1):
    bar(wagon, "paint", (-0.168, y * 0.1, 0.08), (-0.206, y * 0.1, 0.235), 0.014, round=0.003)
cylinder(wagon, "steel", 0.0085, 0.225, (-0.207, 0, 0.235), axis="y", round=0.003, sides=26)
bolts(wagon, [(x * 0.168, y * 0.118, DECK) for x in (-1, 1) for y in (-1, 1)], r=0.007, h=0.004)

W, D, H = 0.29, 0.23, 0.215
crate = model("crate")
box(crate, "crate", (W, D, H - 0.034), (0, 0, (H - 0.034) / 2 + 0.006), round=0.006, segments=2)
box(crate, "crate", (W + 0.008, D + 0.008, 0.028), (0, 0, H - 0.014), round=0.006, segments=2)
for x in (-1, 1):
    box(crate, "graphite", (0.016, D + 0.014, H + 0.002), (x * 0.108, 0, H / 2 + 0.003), round=0.003, segments=1)
    # Where a suction cup finds hold
    cylinder(crate, "steel", 0.036, 0.004, (x * (W / 2 + 0.001), 0, 0.105), axis="x", round=0, sides=40)
    for y in (-1, 1):
        box(crate, "graphite", (0.03, 0.03, 0.03), (x * (W / 2 - 0.012), y * (D / 2 - 0.012), 0.016), round=0.004, segments=1)
        box(crate, "graphite", (0.026, 0.026, 0.02), (x * (W / 2 - 0.01), y * (D / 2 - 0.01), H - 0.012), round=0.004, segments=1)
box(crate, "steel", (0.05, 0.01, 0.022), (0, -D / 2 - 0.006, H - 0.024), round=0.002, segments=1)
# Its label: a name, and a few lines too small to read
front = -D / 2 - 0.0015
box(crate, "label", (0.142, 0.003, 0.108), (0, front, 0.098), round=0)
box(crate, "paint", (0.142, 0.0034, 0.02), (0, front - 0.0004, 0.142), round=0)
for k, (wide, z, high) in enumerate(((0.1, 0.121, 0.0085), (0.116, 0.103, 0.0045), (0.108, 0.092, 0.0045), (0.114, 0.081, 0.0045), (0.062, 0.07, 0.0045))):
    box(crate, "graphite", (wide, 0.0034, high), ((wide - 0.12) / 2, front - 0.0004, z), round=0)
# And one on its lid, for whoever stands behind it
top = H + 0.0015
box(crate, "label", (0.15, 0.116, 0.003), (0, 0.012, top), round=0)
box(crate, "paint", (0.15, 0.02, 0.0034), (0, 0.06, top + 0.0004), round=0)
for wide, y, high in ((0.11, 0.036, 0.0085), (0.126, 0.018, 0.0045), (0.118, 0.005, 0.0045), (0.124, -0.008, 0.0045), (0.07, -0.021, 0.0045)):
    box(crate, "graphite", (wide, high, 0.0034), ((0.128 - wide) / 2, y, top + 0.0004), round=0)

if __name__ == "__main__":
    save([wagon, crate], Path(sys.argv[sys.argv.index("--") + 1]) / "src/assets/lab/tiny-crew/models/cart.bin")
