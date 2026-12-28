/**
 * The shed on the quay, for the picture of the Ticket Triage set: one bay for every team, each with a door
 * that stays shut, a line of amber light over it, and two storeys of windows. The set is drawn twice, once
 * with every bay lit and once with all of them dark; the page shows each bay from one or the other.
 */
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Mesh,
  PointLight,
  RingGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { Paint } from '../kit';
import { GAUGE, PORTAL, SHED, TRACK, WIDE, type Site } from '../site';
import { block, facade, outside } from './night';

/** Rooms to a bay and storeys, and the measures of a room in ems (see `interior` in glsl.ts). */
const ROOMS = 6;
const [FIRST, WIDTH, TALL] = [0.0431, 0.1374, 0.1525];
const DOOR = 1.5;

/** Steel sheets with standing seams. */
const cladding = () =>
  outside({
    color: new Color(0.082, 0.099, 0.128),
    roughness: 0.46,
    paint: /* glsl */ `
      { float s = vWorld.x / .118, at = abs(fract(s) - .5), w = fwidth(s);
        diffuseColor.rgb *= .84 + .3 * fbm(vWorld * vec3(2.6, .9, 2.6)) + .1 * (hash1(vec2(floor(s), 3.)) - .5);
        diffuseColor.rgb *= 1. - .4 * (1. - smoothstep(.03, .05 + w, at)) * step(.5, vObjN.z); }`,
    bump: /* glsl */ `
      { float s = fract(vWorld.x / .118) - .5; float k = (1. - smoothstep(.02, .09, abs(s))) * sign(s) * step(.5, vObjN.z);
        normal = normalize(normal + (viewMatrix * vec4(k * .5, 0., 0., 0.)).xyz); }`,
  });

/** A door that folds up under the roof: five panels, each pressed with fine ribs. */
const folding = () =>
  outside({
    color: new Color(0.15, 0.178, 0.215),
    roughness: 0.4,
    paint: /* glsl */ `
      { float s = vWorld.y / ${(SHED.door / 5).toFixed(3)}, at = min(fract(s), 1. - fract(s)), w = fwidth(s);
        diffuseColor.rgb *= .82 + .32 * fbm(vWorld * vec3(3., 6., 3.));
        diffuseColor.rgb *= 1. - .62 * (1. - smoothstep(.02, .03 + w, at));
        diffuseColor.rgb *= mix(.62, 1., smoothstep(0., .22, vWorld.y)); }`,
    bump: /* glsl */ `
      { float s = vWorld.y / ${(SHED.door / 5).toFixed(3)}, at = fract(s) - .5;
        float k = smoothstep(.4, .48, abs(at)) * sign(at) * .8 + .16 * sin(vWorld.y * 150.) * step(abs(at), .4);
        normal = normalize(normal + (viewMatrix * vec4(0., k * .5, 0., 0.)).xyz); }`,
  });

/** Two storeys of rooms behind glass, six to a storey. The rooms themselves are a shader's work. */
function windows(em: number, material: Material): Mesh {
  const [x0, x1, y1] = [FIRST, FIRST + ROOMS * WIDTH, 2 * TALL];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([x0, 0, -0.02, x1, 0, -0.02, x1, y1, -0.02, x0, y1, -0.02], 3)); // prettier-ignore
  geometry.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); // prettier-ignore
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new Mesh(geometry, material);
  mesh.scale.setScalar(em);
  mesh.receiveShadow = true;
  return mesh;
}

export function shed(
  site: Site,
  paint: Paint,
  stone: Record<string, Material>,
  lit: boolean,
): Object3D[] {
  const { bays, em, house } = site;
  const { door, canopy, sill, head, sign, top } = SHED;
  const all: Object3D[] = [];
  const box = (
    [x0, y0, z0]: [number, number, number],
    [x1, y1, z1]: [number, number, number],
    material: Material,
    bevel = 0.008,
    cap = material,
  ) => {
    const mesh = block([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0, y1, [cap, material], bevel); // prettier-ignore
    all.push(mesh);
    return mesh;
  };
  const [frame, graphite, steel, tyre] = ['frame', 'graphite', 'steel', 'tyre'].map((name) => paint[name]!) as [Material, Material, Material, Material]; // prettier-ignore
  const wall = cladding();
  const leaf = folding();
  const line = paint[lit ? 'signal' : 'amber']!;
  const glass = facade(lit ? [1, 1, 1] : [0.018, 0.042, 0.12]);
  const [from, to] = [bays[0]!.from, bays.at(-1)!.to];

  box([from, 0, -3.2], [to, top - 0.02, -0.14], stone['dry']!, 0.004);
  box([from - 0.05, top - 0.05, -3.25], [to + 0.05, top + 0.03, 0.07], frame, 0.008, stone['bank']); // prettier-ignore
  for (const { from, to, middle } of bays) {
    const [left, right] = [middle - DOOR / 2, middle + DOOR / 2];
    const half = (ROOMS * WIDTH * em) / 2;
    // The wall around the door, and the posts between the bays.
    box([from, 0, -0.16], [left, sill, 0], wall, 0.002);
    box([right, 0, -0.16], [to, sill, 0], wall, 0.002);
    box([left, door, -0.16], [right, sill, 0], wall, 0.002);
    box([from, sill, -0.16], [middle - half, sign, 0.012], frame, 0.004);
    box([middle + half, sill, -0.16], [to, sign, 0.012], frame, 0.004);
    box([middle - half - 0.02, sill - 0.035, -0.1], [middle + half + 0.02, sill, 0.045], frame, 0.006); // prettier-ignore
    box([middle - half - 0.02, head, -0.1], [middle + half + 0.02, head + 0.03, 0.03], frame, 0.006); // prettier-ignore
    // The board for the team's name.
    box([from + 0.012, sign, -0.14], [to - 0.012, top - 0.03, 0.035], frame, 0.008); // prettier-ignore

    box([left, 0, -0.15], [right, door, -0.1], leaf, 0.002);
    for (const [x0, x1] of [[left - 0.045, left + 0.012], [right - 0.012, right + 0.045]] as const) box([x0, 0, -0.12], [x1, door + 0.045, 0.025], graphite, 0.006); // prettier-ignore
    box([left - 0.045, door - 0.012, -0.12], [right + 0.045, door + 0.045, 0.025], graphite, 0.006); // prettier-ignore
    for (const x of [left - 0.02, right + 0.02]) box([x - 0.036, 0.05, 0.02], [x + 0.036, 0.26, 0.075], tyre, 0.014); // prettier-ignore

    // A roof over the door, and the line that lights up along its edge.
    const [x0, x1] = [left - 0.16, right + 0.16];
    box([x0, canopy - 0.055, -0.02], [x1, canopy, 0.46], frame, 0.006);
    box([x0 + 0.02, canopy - 0.044, 0.45], [x1 - 0.02, canopy - 0.014, 0.468], line, 0.003); // prettier-ignore
    for (const x of [x0 + 0.05, x1 - 0.07]) box([x, canopy - 0.12, 0], [x + 0.02, canopy - 0.05, 0.36], graphite, 0.003); // prettier-ignore

    // It washes down the door and over the ground before it.
    if (lit)
      for (const x of [-0.6, 0, 0.6]) {
        const lamp = new PointLight(new Color(1, 0.58, 0.27), 0.62, 2.7, 1.6);
        lamp.position.set(middle + x, canopy - 0.12, 0.4);
        all.push(lamp);
      }

    const rooms = windows(em, glass);
    rooms.position.set(middle - half - FIRST * em, sill, -0.05 + 0.02 * em);
    all.push(rooms);

    // Before every door the track can turn, and runs up to it.
    const plate = new Mesh(new CylinderGeometry(0.47, 0.47, 0.02, 96), paint['deck']); // prettier-ignore
    plate.position.set(middle, -0.0065, TRACK);
    const gap = new Mesh(new RingGeometry(0.462, 0.482, 96), tyre);
    gap.rotation.x = -Math.PI / 2;
    gap.position.set(middle, 0.0042, TRACK);
    plate.receiveShadow = gap.receiveShadow = true;
    all.push(plate, gap);
    for (const side of [-1, 1]) {
      const x = middle + side * GAUGE;
      box([x - 0.014, -0.02, -0.1], [x + 0.014, 0.0055, TRACK + 0.43], steel, 0.001); // prettier-ignore
      box([x - side * 0.03 - 0.013, -0.02, -0.1], [x - side * 0.03 + 0.013, 0.0046, TRACK + 0.43], tyre, 0.001); // prettier-ignore
    }
  }
  const start = house === undefined ? -WIDE : house - PORTAL.deep;
  for (const side of [-1, 1]) {
    const z = TRACK + side * GAUGE;
    box([start, -0.02, z - 0.014], [WIDE, 0.006, z + 0.014], steel, 0.001);
    box([start, -0.02, z - side * 0.03 - 0.013], [WIDE, 0.005, z - side * 0.03 + 0.013], tyre, 0.001); // prettier-ignore
  }

  // Bollards along the water.
  const edge = site.quays[0]!.front - 0.17;
  for (const { from } of [...bays, { from: to }]) {
    const post = new Mesh(new CylinderGeometry(0.042, 0.052, 0.13, 40), graphite); // prettier-ignore
    post.position.set(from, 0.065, edge);
    const cap = new Mesh(new CylinderGeometry(0.066, 0.07, 0.03, 40), graphite);
    cap.position.set(from, 0.135, edge);
    for (const mesh of [post, cap]) {
      mesh.castShadow = mesh.receiveShadow = true;
      all.push(mesh);
    }
  }

  // The building that tickets come out of. The words stand on its front.
  if (house !== undefined) {
    const { back, front, top: low, deep } = PORTAL;
    const face = site.quays[0]!.front;
    const high = 7;
    const cast = stone['wall']!;
    box([-WIDE, site.layout.water - 1, front], [house, high, face + 0.03], cast, 0.006); // prettier-ignore
    box([-WIDE, 0, -3.3], [house, high, back], cast, 0.006);
    box([-WIDE, low, back - 0.01], [house, high, front + 0.01], cast, 0.006);
    box([-WIDE, 0, back - 0.01], [house - deep, low + 0.01, front + 0.01], cast, 0.006); // prettier-ignore
    for (const z of [back, front]) box([house - 0.05, 0, z - 0.022], [house + 0.02, low + 0.03, z + 0.022], graphite, 0.005); // prettier-ignore
    box([house - 0.05, low - 0.015, back], [house + 0.02, low + 0.03, front], graphite, 0.005); // prettier-ignore
    const lamp = new PointLight(new Color(1, 0.6, 0.3), 1.9, 2.1, 1.6);
    lamp.position.set(house - 0.5, low - 0.3, (back + front) / 2);
    all.push(lamp);
  }
  return all;
}
