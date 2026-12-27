/**
 * Calibre: the page as a watch movement. The headline is black-polished like the hands of a dress watch and
 * stands on a warm, frosted bridge. The bridge is cut out around an escapement; in the opening the crew
 * works on the piece it will let through when the visitor approves.
 */
import {
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  Mesh,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import lettersUrl from '../../../assets/lab/tiny-crew/models/calibre-letters.bin?url';
import crewUrl from '../../../assets/lab/tiny-crew/models/calibre.bin?url';
import { finish } from '../finish';
import { Kit, type Paint } from '../kit';
import { ShiftLens } from '../lens';
import { facing, part, reach, wind } from '../pose';
import { stand, type Stood } from '../set';
import { Mirror, Stage, type Grade } from '../stage';
import { studio } from '../studio';
import type { Draw } from './look';

const DEG = Math.PI / 180;
/** The plate the crew stands on. The bridge's top is y = 0. */
const PLATE = -0.98;
const THICK = 0.42;
const BEVEL = 0.05;
/** Size of the crew and of the escapement. */
const SIZE = 1.08;
const K = 1.34;
const SUN: [number, number, number] = [-0.62, 0.66, -0.42];

const room = studio({
  above: [0.1, 0.095, 0.09],
  horizon: [0.2, 0.165, 0.125],
  below: [0.3, 0.25, 0.19],
  front: [0.05, 0.045, 0.04],
  panels: [
    // A broad diffuser behind the set: the decks mirror its falling light.
    { at: [-0.45, 0.34, -0.83], size: [0.6, 0.36], color: [1.25, 1.08, 0.86], soft: 0.5 },
    { at: [-0.5, 0.78, -0.4], size: [0.34, 0.2], color: [5.6, 5.1, 4.4], soft: 0.03 },
    { at: [0.2, 0.96, 0.34], size: [0.5, 0.16], color: [2.2, 2.15, 2.1], soft: 0.03 },
    { at: [0.95, 0.3, -0.35], size: [0.07, 0.5], color: [5.2, 4.6, 3.8], soft: 0.02 },
    { at: [-0.98, 0.25, 0.25], size: [0.1, 0.5], color: [1.7, 1.85, 2.1], soft: 0.02 },
  ],
}); // prettier-ignore

/** Metals and stones for the parts, by the names the model file uses. */
function paints(): Paint {
  const silver = new Color(0.78, 0.772, 0.755); // Rhodium: whiter than steel, faintly warm
  // Tops are grained, edges are bevelled and polished, as on a bridge finished by hand.
  const bevelled = 'float top = smoothstep(.93, .985, abs(vObjN.y));';
  const along = (axis: string, amount: number) =>
    `${bevelled} grain = vFrame * ${axis}; brush = ${amount} * top;`;
  const around = (amount: number) =>
    `${bevelled} grain = vFrame * vec3(-vObj.z, 0., vObj.x); brush = ${amount} * top;`;
  const stone = (depth: number, radius: number) =>
    finish({
      color: new Color(0.012, 0, 0.001),
      roughness: 0.03,
      ior: 1.76,
      // Looks through the polished top to the setting behind it. Red is what is left of the light on
      // the way; the dome gathers the key light on the side that faces away from it.
      glow: /* glsl */ `
        {
          mat3 toObject = transpose(vFrame);
          vec3 eye = normalize(toObject * (transpose(mat3(viewMatrix)) * normalize(vViewPosition)));
          vec3 ray = refract(-eye, normalize(vObjN), 1. / 1.76);
          const float R = ${radius.toFixed(4)}, H = ${depth.toFixed(4)};
          float base = (vObj.y + H) / max(-ray.y, .02);
          float a = dot(ray.xz, ray.xz), b = dot(vObj.xz, ray.xz), c = dot(vObj.xz, vObj.xz) - R * R;
          float wall = (-b + sqrt(max(b * b - a * c, 0.))) / max(a, 1e-4);
          float way = max(min(base, wall), 0.);
          vec3 hit = vObj + ray * way;
          vec3 sun = normalize(toObject * ${`vec3(${SUN.join(', ')})`});
          vec3 focus = vec3(-sun.x * R * 1.05, -H * .2, -sun.z * R * 1.05);
          float d = length((hit - focus) / vec3(R, R * .7, R));
          vec2 rim = (vObj.xz - focus.xz) / R;
          float gathered = exp(-d * d * 4.) + .12 * exp(-dot(rim, rim) * 1.6);
          vec3 seen = exp(-vec3(.22, 4.6, 3.7) * (way / R + .3));
          float setting = .5 + .5 * smoothstep(-H, H, hit.y);
          totalEmissiveRadiance += seen * (.2 * setting + 3. * gathered);
        }`,
    });
  return {
    steel: finish({
      color: new Color(0.6, 0.605, 0.615),
      metalness: 1,
      roughness: 0.2,
    }),
    bridge: finish({
      color: silver,
      metalness: 1,
      roughness: 0.32,
      grain: along('vec3(0., 0., 1.)', 0.6),
      rough: `${bevelled} roughnessFactor = mix(.09, roughnessFactor + .12 * (vnoise(vec3(vObj.x * 460., vObj.y * 460., vObj.z * 12.)) - .5), top);`,
    }),
    polish: finish({
      color: new Color(0.82, 0.81, 0.79),
      metalness: 1,
      roughness: 0.07,
    }),
    gold: finish({
      color: new Color(0.93, 0.66, 0.42),
      metalness: 1,
      roughness: 0.15,
    }),
    gilt: finish({
      color: new Color(0.95, 0.735, 0.45),
      metalness: 1,
      roughness: 0.27,
      grain: around(0.5),
      rough: `${bevelled} roughnessFactor = mix(.08, roughnessFactor + .05 * (vnoise(vec3(length(vObj.xz) * 640., 0., 0.)) - .5), top);`,
    }),
    snail: finish({
      color: silver,
      metalness: 1,
      roughness: 0.36,
      grain: around(0.8),
      rough: `${bevelled} roughnessFactor = mix(.1, roughnessFactor + .1 * (vnoise(vec3(length(vObj.xz) * 260. + atan(vObj.z, vObj.x) * 1.2, 0., 0.)) - .5), top);`,
    }),
    blue: finish({
      color: new Color(0.012, 0.032, 0.15),
      metalness: 1,
      roughness: 0.12,
      clearcoat: 0.5,
      clearcoatRoughness: 0.05,
    }),
    ruby: stone(0.012, 0.03),
    // Synthetic ruby for the pallets and castors: too thick to see through, lit from inside.
    synth: finish({
      color: new Color(0.1, 0.002, 0.006),
      roughness: 0.04,
      ior: 1.76,
      glow: `{ float rim = 1. - saturate(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += vec3(.2, .002, .008) * (.2 + 1.3 * rim * rim); }`,
    }),
    gem: stone(0.05, 0.12),
    black: finish({ color: 0x101214, metalness: 0.2, roughness: 0.38 }),
    felt: finish({
      color: 0xe9e4da,
      roughness: 1,
      sheen: 0.7,
      sheenRoughness: 0.5,
      paint: 'diffuseColor.rgb *= .86 + .2 * vnoise(vObj * 300.);',
    }),
    glass: Object.assign(
      finish({
        color: 0xffffff,
        roughness: 0.02,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        bare: true,
      }),
      { userData: { ghost: true } },
    ),
  };
}

/**
 * The headline's metal: steel polished black, as the best hands are, with a gilt edge as thin as a hair.
 */
function letterPaint(front: Mirror): Paint {
  const black = new Color(0.0065, 0.0065, 0.007);
  return {
    face: finish({
      color: black,
      roughness: 0.05,
      ior: 1.62,
      mirror: { texture: front.texture, blur: 5, fade: 0.24, strength: 0.6 },
      // Black polish still shows the lit bridge at its foot.
      glow: 'totalEmissiveRadiance += vec3(.012, .0095, .007) * exp(-max(vWorld.y, 0.) * 1.5);',
    }),
    bevel: finish({
      color: new Color(0.74, 0.6, 0.43),
      metalness: 1,
      roughness: 0.14,
    }),
    side: finish({
      color: new Color(0.062, 0.055, 0.048),
      metalness: 0.9,
      roughness: 0.32,
      grain: 'grain = vec3(0., 0., 1.); brush = .5;',
    }),
  };
}

/** The bridge, frosted and gilt, with a polished bevel; the plate below it, circular-grained. */
function floors(bridge: Mirror, plate: Mirror) {
  return {
    // German silver, blasted with fine powder: matte, so that light and shadow lie on it.
    frosted: finish({
      color: new Color(0.8, 0.715, 0.595),
      metalness: 0.7,
      roughness: 0.5,
      pars: 'float gStripe;',
      paint: /* glsl */ `
        // Geneva stripes, drawn so lightly that text stays easy to read on them.
        gStripe = fract(dot(vWorld.xz, vec2(.8, .6)) / .62);
        diffuseColor.rgb *= .97 + .02 * vnoise(vWorld * 70.);
        diffuseColor.rgb *= mix(.93, 1.03, smoothstep(0., .97, gStripe) * smoothstep(1., .97, gStripe));
        // The key light is a lamp close by: it falls off to the right and towards the back.
        { vec2 d = (vWorld.xz - vec2(-3.6, 1.2)) * vec2(.105, .12); diffuseColor.rgb *= mix(.6, 1.04, exp(-dot(d, d))); }`,
      rough: 'roughnessFactor += .1 * (vnoise(vWorld * 34.) - .5);',
      bump: /* glsl */ `
        { float near = smoothstep(.05, .012, length(fwidth(vWorld.xz)));
          vec3 q = vWorld * 52.; vec2 g = vec2(vnoise(q), vnoise(q + 31.7)) - .5;
          normal = normalize(normal + (viewMatrix * vec4(g.x, 0., g.y, 0.)).xyz * mix(.04, .13, near)); }`,
      mirror: {
        texture: bridge.texture,
        blur: 110,
        fade: 1.5,
        strength: 0.8,
        most: 2,
      },
    }),
    perlage: finish({
      color: new Color(0.74, 0.715, 0.67),
      metalness: 1,
      roughness: 0.38,
      pars: /* glsl */ `
        // Overlapping discs in rows, each ground over the last.
        vec4 disc(vec2 p) {
          const float S = .27, R = .255; vec2 best = vec2(0.); float order = -1e9;
          vec2 cell = floor(p / S);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 c = cell + vec2(x, y); vec2 m = (c + .5 + (hash2(c) - .5) * .05) * S;
            float o = c.y * 64. + c.x;
            if (length(p - m) < R && o > order) { order = o; best = p - m; }
          }
          return vec4(best, length(best) / R, order);
        }`,
      grain: /* glsl */ `
        vec4 q = disc(vWorld.xz);
        grain = normalize(vec3(-q.y, 0., q.x) + 1e-4); brush = .12 * smoothstep(.0, .25, q.z);`,
      bump: /* glsl */ `
        { vec4 q = disc(vWorld.xz); vec2 o = q.xy / max(length(q.xy), 1e-4);
          normal = normalize(normal + (viewMatrix * vec4(o.x, 0., o.y, 0.)).xyz * .012 * smoothstep(.93, 1., q.z)); }`,
      rough: /* glsl */ `
        { vec4 q = disc(vWorld.xz);
          roughnessFactor += .05 * (vnoise(vec3(q.z * 30., q.w, 0.)) - .5); }`,
      mirror: {
        texture: plate.texture,
        blur: 22,
        fade: 0.9,
        strength: 0.9,
        most: 1.4,
      },
    }),
    // Its bevel is polished, its flank drawn with fine paper.
    edge: finish({
      color: new Color(0.93, 0.76, 0.54),
      metalness: 1,
      roughness: 0.09,
      rough:
        'roughnessFactor = mix(.34, roughnessFactor, smoothstep(.2, .5, vObjN.y)) + .1 * (vnoise(vec3(vWorld.xz * 3., vWorld.y * 160.)) - .5) * step(vObjN.y, .2);',
    }),
  };
}

const grade: Grade = {
  exposure: 1,
  contrast: 0.26,
  saturation: 1.05,
  low: new Color(0.97, 0.985, 1.03),
  high: new Color(1.015, 1, 0.97),
  vignette: 0.24,
  grain: 0.008,
  bloom: 0.06,
};

export const calibre: Draw = async (canvas, page) => {
  const [letterKit, crew] = await Promise.all([
    Kit.load(lettersUrl),
    Kit.load(crewUrl),
  ]);
  const { width, height, ratio, letters, view } = page;
  const stage = new Stage(canvas, width, height, ratio);
  const scene = new Scene();
  scene.environment = stage.surround(room);
  scene.background = new Color(0.3, 0.24, 0.17);

  const floor = Math.max(...letters.map((letter) => letter.baseline));
  const lens = new ShiftLens({ width, height, focal: 1200, axis: [790, 6], floor, unit: 100 }); // prettier-ignore
  const em = letters[0]!.size / 100;
  const up = new Vector3(0, 1, 0);
  const bridgeMirror = new Mirror(up, 0);
  const plateMirror = new Mirror(up, PLATE);
  const lineMirror = new Mirror(new Vector3(0, 0, 1), 0);
  const paint = paints();
  const ground = floors(bridgeMirror, plateMirror);

  // The headline, except its full stop: that is the piece waiting at the gate.
  const last = letters.find(({ char }) => char === '.')!;
  const { group, stood } = stand(
    letterKit,
    lens,
    letters.filter((letter) => letter !== last),
    letterPaint(lineMirror),
    () => 0,
  );
  // As flat as the markers of a dial, not deep blocks.
  for (const { node } of stood) node.scale.z *= 0.62;
  scene.add(group);
  lineMirror.hide.push(group);

  // The gate: an escape wheel that carries pieces, held by a pallet fork until the visitor approves.
  const gate = new Group();
  gate.position.copy(lens.ground(1040, 650, PLATE)).setY(PLATE + 0.15 * K);
  const wheel = crew.make('escape', paint);
  wheel.scale.setScalar(K);
  // Seen from above, 180 is left and 270 the reader's side. The cradle with the piece is right before the
  // reader. The fork holds the wheel from the left; its lever runs under the bridge, towards the button.
  wheel.rotation.y = (270 + 8.4 - 144) * DEG;
  const fork = crew.make('fork', paint);
  const angle = 200.8 * DEG;
  fork.scale.setScalar(K);
  fork.position.set(1.57 * K * Math.cos(angle), 0, -1.57 * K * Math.sin(angle));
  fork.rotation.y = angle + 90 * DEG;
  gate.add(wheel, fork);
  scene.add(gate);
  gate.updateMatrixWorld(true);
  const cradle = part(wheel, 'cradle2').getWorldPosition(new Vector3());

  // The bridge: one plate, cut out around the wheel. The crew works in the opening, a level below.
  const { x: cx, z: cz } = gate.position;
  const clear = 1.235 * K + 0.34;
  const outline: [number, number][] = [[-70, -70], [70, -70], [70, cz - clear]]; // prettier-ignore
  for (let k = 0; k <= 180; k++) {
    const turn = (90 + k / 2) * DEG;
    outline.push([cx + Math.cos(turn) * clear, cz - Math.sin(turn) * clear]);
  }
  outline.push([cx - clear, 11], [-70, 11]);
  const bridge = plate(outline, ground.frosted, ground.edge);
  scene.add(bridge);
  for (const one of stood)
    if (one.letter.char in TAILS)
      scene.add(...sink(bridge, outline, one, lens, paint));
  const base = new Mesh(new PlaneGeometry(140, 60), ground.perlage);
  base.rotation.x = -90 * DEG;
  base.position.set(0, PLATE, -16);
  base.receiveShadow = true;
  scene.add(base);
  bridgeMirror.hide.push(bridge);
  plateMirror.hide.push(base);

  let seed = 7;
  const put = (
    name: string,
    at: Vector3,
    heading: number,
    scale = SIZE,
  ): Object3D => {
    const node = crew.make(name, paint);
    node.position.copy(at);
    node.scale.setScalar(scale);
    facing(node, heading);
    wind(node, (seed += 31));
    scene.add(node);
    return node;
  };
  /** Opens a robot's tweezers by an angle; `roll` turns them about their own axis. */
  const grip = (robot: Object3D, open: number, roll = 0) => {
    part(robot, 'roll').rotation.y = roll * DEG;
    part(robot, 'tipL').rotation.z = open;
    part(robot, 'tipR').rotation.z = -open;
  };
  /** Places an inspector so that its magnifier hangs over a point. */
  const inspect = (
    target: Vector3,
    heading: number,
    swing: number,
    tilt = 0,
  ) => {
    const robot = put('inspector', target, heading);
    const mast = part(robot, 'mast');
    mast.rotation.y = swing * DEG;
    const length = part(robot, 'boom').userData['length'] as number;
    const out = new Vector3(
      Math.sin(swing * DEG) * length,
      0,
      Math.cos(swing * DEG) * length,
    ).add(new Vector3(mast.position.x, 0, mast.position.z));
    out.multiplyScalar(SIZE).applyAxisAngle(up, heading * DEG);
    robot.position.sub(out).setY(PLATE);
    part(robot, 'loupe').rotation.x = tilt * DEG;
    return robot;
  };

  // The piece hangs between two robots over its cradle: one has built it, the other is checking it.
  const k = SIZE / 0.8;
  const stop = put('stop', cradle.clone().add(new Vector3(0, 0.17 * k, 0)), 0, K); // prettier-ignore
  stop.rotation.set(0.07, 0.6, -0.05);
  const rim = (degrees: number, lift = 0) =>
    new Vector3(
      Math.sin(degrees * DEG) * 0.176 * K,
      lift,
      Math.cos(degrees * DEG) * 0.176 * K,
    ).add(stop.position);
  const giver = put('builder', stop.position.clone().add(new Vector3(-0.89 * k, 0, 0.1 * k)).setY(PLATE), 97); // prettier-ignore
  reach(giver, rim(-74, 0.004), { pitch: 104, hand: 0.25 });
  grip(giver, 0.035, 90);
  const taker = inspect(stop.position.clone().add(new Vector3(0.1 * k, 0, 0)), -98, -4, -10); // prettier-ignore
  reach(taker, rim(72, -0.012), { pitch: 106, hand: 0.25 });
  grip(taker, 0.035, 90);

  // The empty seat at the end of the sentence, and the hand that will take the piece there.
  const seat = put('seat', lens.point(last.x + last.size * 0.1, last.baseline, -0.1 * em).setY(0), 0, 0.5 * em); // prettier-ignore
  const setter = put('builder', seat.position.clone().add(new Vector3(0.36 * em, 0, 0.06 * em)), -96, 0.34 * em); // prettier-ignore
  reach(setter, seat.position.clone().add(new Vector3(0.05 * em, 0.05 * em, 0)), { pitch: 150, hand: 0.25 }); // prettier-ignore
  grip(setter, 0.12, 30);

  scene.add(...lamps(stage, [0, 0, 1], 24));
  const mirrors = [bridgeMirror, plateMirror, lineMirror];
  if (view === 'gate') {
    const target = stop.position.clone().add(new Vector3(0, 0.1, 0.05).multiplyScalar(k)); // prettier-ignore
    const camera = new PerspectiveCamera(25.5, width / height, 0.2, 90);
    camera.position.copy(target).add(new Vector3(0.36, 0.84, 3.68).multiplyScalar(k)); // prettier-ignore
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const away = camera.position.distanceTo(target);
    stage.draw({
      scene,
      camera,
      mirrors,
      focus: { from: away - 0.5 * k, to: away + 0.3 * k, near: 120, far: 64, most: 40 }, // prettier-ignore
      grade,
      occlusion: { radius: 0.12 * k, wide: 0.5 * k, power: 1.2 },
    });
    return;
  }
  stage.draw({
    scene,
    camera: lens.camera,
    mirrors,
    focus: { from: lens.distance - stop.position.z - 1.1, to: lens.distance + 0.7, near: 80, far: 60, most: 26 }, // prettier-ignore
    grade,
    occlusion: { radius: 0.2, wide: 1, power: 1.2 },
  });
};

/** A thick plate over a footprint in x and z, its top at y = 0, with a wide bevel. */
function plate(
  outline: [number, number][],
  top: Material,
  edge: Material,
  hole?: Path,
): Mesh {
  const shape = new Shape();
  outline.forEach(([x, z], k) =>
    k ? shape.lineTo(x, -z) : shape.moveTo(x, -z),
  );
  if (hole) shape.holes.push(hole);
  const geometry = new ExtrudeGeometry(shape, {
    depth: THICK - BEVEL * 2,
    bevelSize: BEVEL,
    bevelThickness: BEVEL,
    bevelOffset: -BEVEL,
    bevelSegments: 1,
  });
  geometry.rotateX(-90 * DEG).translate(0, BEVEL - THICK, 0);
  const mesh = new Mesh(geometry, [top, edge]);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** The part of a letter that hangs below its line: left, right and bottom, in ems. */
const TAILS: Record<string, [number, number, number]> = {
  p: [0.014, 0.201, 0.19],
  y: [0.022, 0.346, 0.19],
};

/**
 * A slot milled into the bridge for the tail of a letter, long enough for the reader to see down to its
 * end. Its outline is drawn on the page and thrown onto the bridge, so it drops straight down.
 */
function sink(
  bridge: Mesh,
  around: [number, number][],
  { letter, em }: Stood,
  lens: ShiftLens,
  paint: Paint,
): Mesh[] {
  const { x, size, baseline, char } = letter;
  const [from, to, below] = TAILS[char]!;
  const deep = below * em;
  const outline = <T extends Path>(path: T, more = 0): T => {
    const [left, right] = [x + from * size - more, x + to * size + more];
    const back = lens.page(new Vector3(0, 0, -0.17 * em))[1] - more * 0.4;
    const front = baseline + below * size + more * 0.4;
    const [rx, ry] = [0.07 * size, 0.045 * size];
    const points: [number, number][] = [[left, back], [right, back]]; // prettier-ignore
    for (let k = 0; k <= 12; k++) points.push([right - rx + rx * Math.cos(k * 7.5 * DEG), front - ry + ry * Math.sin(k * 7.5 * DEG)]); // prettier-ignore
    for (let k = 12; k >= 0; k--) points.push([left + rx - rx * Math.cos(k * 7.5 * DEG), front - ry + ry * Math.sin(k * 7.5 * DEG)]); // prettier-ignore
    points.forEach(([px, py], k) => {
      const at = lens.ground(px, py);
      if (k) path.lineTo(at.x, -at.z);
      else path.moveTo(at.x, -at.z);
    });
    path.closePath();
    return path;
  };
  const [top, edge] = bridge.material as [Material, Material];
  const cut = plate(around, top, edge, outline(new Path(), 2.6));
  bridge.geometry.dispose();
  bridge.geometry = cut.geometry;
  const collar = outline(new Shape(), 3);
  collar.holes.push(outline(new Path()));
  const bevel = 0.012;
  const wall = new Mesh(new ExtrudeGeometry(collar, { depth: deep, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3 }).rotateX(-90 * DEG), paint['gilt']); // prettier-ignore
  wall.position.y = 0.006 - deep - bevel;
  const floor = new Mesh(
    new ShapeGeometry(outline(new Shape())).rotateX(-90 * DEG),
    paint['black'],
  );
  floor.position.y = -deep;
  for (const mesh of [wall, floor]) mesh.castShadow = mesh.receiveShadow = true;
  return [wall, floor];
}

/** One large soft key from behind on the left, low and warm, and a weak cool fill from the reader's side. */
function lamps(stage: Stage, at: [number, number, number], span: number) {
  const key = stage.key({
    color: new Color(1, 0.9, 0.76),
    intensity: 4,
    from: SUN,
    at,
    span,
    soft: 0.075,
  });
  const fill = new DirectionalLight(new Color(0.86, 0.93, 1), 0.7);
  fill.position.set(8, 14, 30);
  return [key, key.target, fill];
}
