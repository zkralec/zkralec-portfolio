/**
 * Calibre: the page as a watch movement. The headline is black-polished like the hands of a dress watch
 * and stands on a bridge with Geneva stripes; below it, on the circular-grained plate, the crew works
 * around an escapement that lets one piece through each time the visitor approves.
 */
import {
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  Mesh,
  Path,
  PerspectiveCamera,
  Scene,
  Shape,
  ShapeGeometry,
  Vector3,
  type Object3D,
} from 'three';
import lettersUrl from '../../../assets/lab/tiny-crew/models/calibre-letters.bin?url';
import crewUrl from '../../../assets/lab/tiny-crew/models/calibre.bin?url';
import { finish } from '../finish';
import { Kit, type Paint } from '../kit';
import { ShiftLens } from '../lens';
import { facing, part, reach, wind } from '../pose';
import { deck, stand, type Stood } from '../set';
import { Mirror, Stage, type Grade } from '../stage';
import { studio } from '../studio';
import type { Draw } from './look';

const DEG = Math.PI / 180;
const PLATE = -0.62;
/** Crew size: a letter's capital height is 1.33. */
const SIZE = 0.8;
const SUN: [number, number, number] = [-0.62, 0.66, -0.42];

const room = studio({
  above: [0.16, 0.165, 0.175],
  horizon: [0.2, 0.2, 0.205],
  below: [0.3, 0.29, 0.27],
  front: [0.09, 0.09, 0.095],
  panels: [
    // A broad diffuser behind the set: the decks mirror its falling light.
    { at: [-0.38, 0.36, -0.86], size: [0.7, 0.42], color: [0.92, 0.91, 0.89], soft: 0.5 },
    { at: [-0.5, 0.78, -0.4], size: [0.34, 0.2], color: [5.2, 5.1, 4.9], soft: 0.03 },
    { at: [0.2, 0.96, 0.34], size: [0.5, 0.16], color: [2.6, 2.65, 2.75], soft: 0.03 },
    { at: [0.95, 0.3, -0.35], size: [0.07, 0.5], color: [5.5, 5.3, 5], soft: 0.02 },
    { at: [-0.98, 0.25, 0.25], size: [0.1, 0.5], color: [2.2, 2.3, 2.5], soft: 0.02 },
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

/** The headline's metal. Its faces are black lacquer polished flat, so they mirror what is before them. */
function letterPaint(front: Mirror): Paint {
  return {
    face: finish({
      color: new Color(0.006, 0.0065, 0.0075),
      roughness: 0.045,
      ior: 1.62,
      mirror: { texture: front.texture, blur: 5, fade: 0.24, strength: 0.6 },
    }),
    bevel: finish({
      color: new Color(0.86, 0.85, 0.83),
      metalness: 1,
      roughness: 0.07,
    }),
    side: finish({
      color: new Color(0.66, 0.66, 0.67),
      metalness: 0.75,
      roughness: 0.34,
      grain: 'grain = vec3(0., 0., 1.); brush = .6;',
      rough:
        'roughnessFactor += .12 * (vnoise(vec3(vObj.xy * 300., vObj.z * 5.)) - .5);',
    }),
  };
}

/** The decks: fine frosting above, circular graining below, satin on their edges. */
function floors(bridge: Mirror, plate: Mirror) {
  const silver = new Color(0.77, 0.765, 0.75);
  return {
    // Blasted with fine powder: matte, so that light and shadow lie on it, with a glint here and there.
    frosted: finish({
      color: new Color(0.66, 0.655, 0.64),
      metalness: 0.4,
      roughness: 0.58,
      paint: /* glsl */ `
        diffuseColor.rgb *= .965 + .05 * fbm(vWorld * 1.7) + .02 * vnoise(vWorld * 90.);
        // The key light is a lamp close by: it falls off to the right and towards the back.
        diffuseColor.rgb *= mix(.8, 1.06, exp(-dot((vWorld.xz - vec2(-3.4, -1.6)) * vec2(.12, .085), (vWorld.xz - vec2(-3.4, -1.6)) * vec2(.12, .085))));`,
      rough: 'roughnessFactor += .1 * (vnoise(vWorld * 42.) - .5);',
      bump: /* glsl */ `
        { float near = smoothstep(.05, .012, length(fwidth(vWorld.xz)));
          vec3 q = vWorld * 64.; vec2 g = vec2(vnoise(q), vnoise(q + 31.7)) - .5;
          normal = normalize(normal + (viewMatrix * vec4(g.x, 0., g.y, 0.)).xyz * mix(.05, .16, near)); }`,
      mirror: {
        texture: bridge.texture,
        blur: 150,
        fade: 2.4,
        strength: 0.75,
        most: 2,
      },
    }),
    perlage: finish({
      color: silver,
      metalness: 1,
      roughness: 0.4,
      pars: /* glsl */ `
        // Overlapping discs in rows, each ground over the last.
        vec4 disc(vec2 p) {
          const float S = .15, R = .142; vec2 best = vec2(0.); float order = -1e9;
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
        grain = normalize(vec3(-q.y, 0., q.x) + 1e-4); brush = .15 * smoothstep(.0, .25, q.z);`,
      bump: /* glsl */ `
        { vec4 q = disc(vWorld.xz); vec2 o = q.xy / max(length(q.xy), 1e-4);
          normal = normalize(normal + (viewMatrix * vec4(o.x, 0., o.y, 0.)).xyz * .012 * smoothstep(.93, 1., q.z)); }`,
      rough: /* glsl */ `
        { vec4 q = disc(vWorld.xz);
          roughnessFactor += .05 * (vnoise(vec3(q.z * 30., q.w, 0.)) - .5); }`,
      mirror: {
        texture: plate.texture,
        blur: 30,
        fade: 1.3,
        strength: 0.85,
        most: 1.1,
      },
    }),
    edge: finish({
      color: new Color(0.88, 0.87, 0.85),
      metalness: 1,
      roughness: 0.2,
    }),
    frost: finish({
      color: new Color(0.93, 0.915, 0.885),
      metalness: 0.1,
      roughness: 0.6,
      // Drawn along its length with fine paper: a satin that catches light towards the top.
      paint: /* glsl */ `
        { float line = vnoise(vec3(vWorld.x * 1.6, vWorld.y * 240., 0.)) * .6 + vnoise(vec3(vWorld.x * 7., vWorld.y * 110., 3.)) * .4;
          float base = vWorld.y > -.61 ? smoothstep(-.62, 0., vWorld.y) : smoothstep(-1.4, -.68, vWorld.y);
          diffuseColor.rgb *= (.95 + .1 * line) * mix(.88, 1.08, base); }`,
    }),
  };
}

const grade: Grade = {
  exposure: 1,
  contrast: 0.18,
  saturation: 1.04,
  low: new Color(0.96, 0.985, 1.04),
  high: new Color(1.01, 1, 0.98),
  vignette: 0.3,
  grain: 0.008,
  bloom: 0.05,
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
  scene.background = new Color(0.5, 0.48, 0.44);

  const floor = Math.max(...letters.map((letter) => letter.baseline));
  const lens = new ShiftLens({
    width,
    height,
    focal: 1500,
    axis: [width / 2 + 60, -220],
    floor,
    unit: 100,
  });
  const lines = [...new Set(letters.map((letter) => letter.line))].map(
    (line) => {
      const own = letters.filter((letter) => letter.line === line);
      return { own, z: lens.depth(own[0]!.baseline) };
    },
  );
  const up = new Vector3(0, 1, 0);
  const bridgeMirror = new Mirror(up, 0);
  const plateMirror = new Mirror(up, PLATE);
  const lineMirrors = lines.map(({ z }) => new Mirror(new Vector3(0, 0, 1), z));
  const paint = paints();
  const ground = floors(bridgeMirror, plateMirror);

  // The headline, except its full stop: that is the piece waiting at the gate.
  const standing: Stood[] = [];
  lines.forEach(({ own, z }, index) => {
    const { group, stood } = stand(
      letterKit,
      lens,
      own.filter(({ char }) => char !== '.'),
      letterPaint(lineMirrors[index]!),
      () => z,
    );
    scene.add(group);
    standing.push(...stood);
    lineMirrors[index]!.hide.push(group);
  });
  const close = view === 'gate';
  const edge = lens.depth(close ? 1100 : 818, PLATE);
  const decks = deck(
    [
      [-70, 0],
      [0.62, 0],
      [0.68, -0.06],
      [0.68, PLATE],
      [edge, PLATE],
      [edge + 0.06, PLATE - 0.06],
      [edge + 0.06, -2.6],
    ],
    [
      ground.frosted,
      ground.edge,
      ground.frost,
      ground.perlage,
      ground.edge,
      ground.frost,
    ],
  );
  scene.add(decks);
  for (const one of standing)
    if (one.letter.char === 'p')
      scene.add(...sink(decks.children[0] as Mesh, one, lens, paint));
  bridgeMirror.hide.push(decks.children[0]!);
  plateMirror.hide.push(decks.children[3]!);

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
  const on = (px: number, py: number, h = PLATE) => lens.ground(px, py, h);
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
    const reachOut = new Vector3(
      Math.sin(swing * DEG) * length,
      0,
      Math.cos(swing * DEG) * length,
    ).add(new Vector3(mast.position.x, 0, mast.position.z));
    reachOut.multiplyScalar(SIZE).applyAxisAngle(up, heading * DEG);
    robot.position.sub(reachOut).setY(PLATE);
    part(robot, 'loupe').rotation.x = tilt * DEG;
    return robot;
  };

  // The gate: an escape wheel that carries pieces, held by a pallet fork until the visitor approves.
  const K = 0.95;
  const gate = new Group();
  gate.position.copy(on(1072, close ? 790 : 684)).setY(PLATE + 0.15);
  const wheel = crew.make('escape', paint);
  wheel.scale.setScalar(K);
  // The cradle with the piece stands at this angle, seen from above: 180 is left, 270 the reader's side.
  // The fork lies on the reader's side too, one of its rubies against a tooth, and in the hero its lever
  // points at the button that will move it.
  wheel.rotation.y = ((close ? 270 : 240) + 8.4 - 144) * DEG;
  const fork = crew.make('fork', paint);
  const angle = (close ? 272.8 : 314.8) * DEG;
  fork.scale.setScalar(K);
  fork.position.set(1.57 * K * Math.cos(angle), 0, -1.57 * K * Math.sin(angle));
  fork.rotation.y = angle + 90 * DEG;
  gate.add(wheel, fork);
  scene.add(gate);
  gate.updateMatrixWorld(true);
  const cradle = part(wheel, 'cradle2').getWorldPosition(new Vector3());

  const add = (name: string, at: Vector3, scale = 1) => {
    const node = crew.make(name, paint);
    node.position.copy(at);
    node.scale.setScalar(scale);
    scene.add(node);
    return node;
  };
  const stop = add('stop', cradle);

  // Set into the plate and the bridge.
  put('ratchet', on(76, 706, PLATE + 0.05), 20, 1);

  const last = letters.find(({ char }) => char === '.');
  if (last) {
    const seat = put(
      'seat',
      lens.point(last.x + last.size * 0.085, last.baseline, 0).setY(0),
      0,
      1,
    );
    seat.position.z = -0.16;
  }

  const mirrors = [bridgeMirror, plateMirror];
  if (close) {
    // Both hold the piece over its cradle for a moment, before one lets go.
    const at = cradle.clone().add(new Vector3(0, 0.17, 0));
    stop.position.copy(at);
    stop.rotation.set(0.07, 0.6, -0.05);
    stop.updateMatrixWorld(true);
    const rim = (degrees: number, lift = 0) =>
      new Vector3(
        Math.sin(degrees * DEG) * 0.176,
        lift,
        Math.cos(degrees * DEG) * 0.176,
      ).add(at);
    const giver = put(
      'builder',
      at
        .clone()
        .add(new Vector3(-0.89, 0, 0.1))
        .setY(PLATE),
      97,
    );
    reach(giver, rim(-74, 0.004), { pitch: 104, hand: 0.25 });
    grip(giver, 0.035, 90);
    const taker = inspect(at.clone().add(new Vector3(0.1, 0, 0)), -98, -4, -10);
    reach(taker, rim(72, -0.012), { pitch: 106, hand: 0.25 });
    grip(taker, 0.035, 90);
    const target = at.clone().add(new Vector3(0, 0.1, 0.05));
    const camera = new PerspectiveCamera(25.5, width / height, 0.2, 90);
    camera.position.copy(target).add(new Vector3(0.36, 0.84, 3.68));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const away = camera.position.distanceTo(target);
    scene.add(...lamps(stage, [target.x, PLATE, target.z], 9));
    stage.draw({
      scene,
      camera,
      mirrors,
      focus: { from: away - 0.5, to: away + 0.3, near: 120, far: 64, most: 40 },
      grade,
      occlusion: { radius: 0.12, wide: 0.5, power: 1.2 },
    });
    return;
  }

  // The hero, from left to right: polishing, building, carrying, checking.
  const polisher = put('polisher', on(246, 724), -112);
  reach(polisher, on(186, 700, PLATE + 0.12), { pitch: 172, hand: 0.16 });

  const bench = add('bench', on(540, 690), SIZE);
  add('chaton', bench.position.clone().setY(PLATE + 0.2 * SIZE + 0.04));
  const wheelOn = add(
    'cog',
    bench.position.clone().add(new Vector3(0.03, 0.4, 0)),
  );
  wheelOn.rotation.set(0.1, 0.3, 0.16);
  const builder = put('builder', on(452, 694), 84);
  reach(builder, wheelOn.position.clone().add(new Vector3(-0.155, -0.02, 0)), {
    pitch: 108,
    hand: 0.25,
  });
  grip(builder, 0.13, 90);

  const carrier = put('carrier', on(716, 742), 74);
  const load = crew.make('cog', paint);
  load.position.set(0, 0.19, 0.06);
  load.rotation.set(0.04, 0.5, 0.05);
  carrier.add(load);

  const inspector = inspect(cradle.clone(), 112, 4, -8);
  reach(inspector, cradle.clone().add(new Vector3(-0.17, 0.02, 0.05)), {
    pitch: 122,
    hand: 0.25,
  });
  grip(inspector, 0.05, 90);

  const wiper = put('polisher', on(748, 492, 0), 186);
  reach(wiper, lens.point(696, 438, 0.02), { pitch: 92, hand: 0.16 });

  const setter = put('builder', on(1380, 484, 0), -84);
  reach(setter, on(1326, 474, 0.12), { pitch: 158, hand: 0.25 });
  grip(setter, 0.12, 30);

  // One works from the roof of the last letter.
  const roof = letters.filter(({ char }) => char === 'I').at(-1)!;
  const em = roof.size / 100;
  const top = lens.point(roof.x, roof.baseline, 0);
  const high = put(
    'polisher',
    new Vector3(top.x + 0.27 * em, 0.744 * em, -0.1 * em),
    24,
  );
  reach(high, new Vector3(top.x + 0.33 * em, 0.655 * em, 0.05), {
    pitch: 158,
    hand: 0.16,
  });

  scene.add(...lamps(stage, [0, 0, -1], 26));
  stage.draw({
    scene,
    camera: lens.camera,
    mirrors: [...mirrors, ...lineMirrors],
    focus: { from: 11.15, to: 22.5, near: 80, far: 80, most: 24 },
    grade,
    occlusion: { radius: 0.22, wide: 1.1, power: 1.2 },
  });
};

/**
 * A slot milled into the bridge for the tail of a p, long enough for the reader to see down to its end.
 * Its outline is drawn on the page and thrown onto the bridge, so it drops straight down from the letter.
 */
function sink(
  top: Mesh,
  { letter, z, em }: Stood,
  lens: ShiftLens,
  paint: Paint,
): Mesh[] {
  const { x, size, baseline } = letter;
  const deep = 0.19 * em;
  const outline = <T extends Path>(path: T, more = 0): T => {
    const [left, right] = [x + 0.014 * size - more, x + 0.201 * size + more];
    const back = lens.page(new Vector3(0, 0, z - 0.24 * em))[1] - more * 0.4;
    const front = baseline + 0.19 * size + more * 0.4;
    const [rx, ry] = [0.07 * size, 0.045 * size];
    const page: [number, number][] = [[left, back], [right, back]]; // prettier-ignore
    for (let k = 0; k <= 12; k++) page.push([right - rx + rx * Math.cos(k * 7.5 * DEG), front - ry + ry * Math.sin(k * 7.5 * DEG)]); // prettier-ignore
    for (let k = 12; k >= 0; k--) page.push([left + rx - rx * Math.cos(k * 7.5 * DEG), front - ry + ry * Math.sin(k * 7.5 * DEG)]); // prettier-ignore
    page.forEach(([px, py], k) => {
      const at = lens.ground(px, py);
      if (k) path.lineTo(at.x, -at.z);
      else path.moveTo(at.x, -at.z);
    });
    path.closePath();
    return path;
  };
  const sheet = new Shape();
  sheet.moveTo(-60, 70);
  sheet.lineTo(-60, -0.62);
  sheet.lineTo(60, -0.62);
  sheet.lineTo(60, 70);
  sheet.closePath();
  sheet.holes.push(outline(new Path(), 2.6));
  top.geometry.dispose();
  top.geometry = new ShapeGeometry(sheet).rotateX(-90 * DEG);
  const collar = outline(new Shape(), 3);
  collar.holes.push(outline(new Path()));
  const bevel = 0.009;
  const wall = new Mesh(new ExtrudeGeometry(collar, { depth: deep, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3 }).rotateX(-90 * DEG), paint['polish']); // prettier-ignore
  wall.position.y = 0.005 - deep - bevel;
  const floor = new Mesh(
    new ShapeGeometry(outline(new Shape())).rotateX(-90 * DEG),
    paint['steel'],
  );
  floor.position.y = -deep;
  for (const mesh of [wall, floor]) mesh.castShadow = mesh.receiveShadow = true;
  return [wall, floor];
}

/** One large soft key from behind on the left, and a weak fill from the reader's side. */
function lamps(stage: Stage, at: [number, number, number], span: number) {
  const key = stage.key({
    color: new Color(1, 0.97, 0.92),
    intensity: 3.1,
    from: SUN,
    at,
    span,
    soft: 0.1,
  });
  const fill = new DirectionalLight(new Color(0.96, 0.98, 1), 1.5);
  fill.position.set(8, 14, 30);
  return [key, key.target, fill];
}
