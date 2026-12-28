/**
 * /lab/print: one lily, printed in resin as the page scrolls.
 *
 * The scene is fixed behind the page and reads how far the page has scrolled; it never touches the
 * scroll itself. timeline.ts turns that position into what the printer is doing, so scrolling back
 * unprints the lily. Only small things run on the clock: drops, ripples, the idle sway of the finished
 * flower. With reduced motion none of those run, the page does not scroll through the print at all, and
 * two buttons step through still frames of it instead.
 *
 * Millimetres, z up, the middle of the vat's floor at the origin; the printer's front faces -y.
 */
import {
  BackSide,
  CircleGeometry,
  Color,
  CustomToneMapping,
  DirectionalLight,
  Fog,
  Group,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Quaternion,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import layersUrl from '../../assets/lab/print/layers.bin?url';
import layerFactsUrl from '../../assets/lab/print/layers.json?url';
import liteUrl from '../../assets/lab/print/lily-lite.bin?url';
import lilyUrl from '../../assets/lab/print/lily.bin?url';
import machineUrl from '../../assets/lab/print/machine.bin?url';
import { Layers, type LayerFacts } from './layers';
import { machine, shaded, type MachineFacts } from './machine';
import { loadPack, unzip } from './pack';
import { resin, type ResinFacts } from './resin';
import { ACTS, CYCLES, PARK, STOPS, ease, moment } from './timeline';
import { POOL, vat } from './vat';

const BACKGROUND = 0x07080a;
const TABLE = -108;
/** Canvas pixels per CSS pixel, from best to cheapest. The scene steps down when frames come late. */
const RATIOS = [1.5, 1.25, 1, 0.8];
const FOV = 26;

/** The middle of the plant in its own frame, which it turns about. */
const MIDDLE = new Vector3(5, -1, 50);
/** Where that middle rests when the lily is shown off, in front of the printer. */
const SHOWN = new Vector3(2, -190, 92);

interface Shot {
  at: number;
  target: [number, number, number];
  /** Degrees round from the front, and up from level. */
  around: number;
  up: number;
  /** Millimetres that must fit in the frame. */
  wide: number;
  tall: number;
}

const SHOTS: Shot[] = [
  { at: 0, target: [0, 25, 86], around: -28, up: 10, wide: 370, tall: 500 },
  { at: ACTS.approach, target: [0, 0, 46], around: -22, up: 13, wide: 300, tall: 215 }, // prettier-ignore
  { at: 0.38, target: [0, 0, 56], around: 4, up: 12, wide: 300, tall: 225 },
  { at: ACTS.print, target: [0, 0, 66], around: 24, up: 10, wide: 300, tall: 245 }, // prettier-ignore
  { at: ACTS.rise, target: [4, 0, 78], around: 32, up: 6, wide: 235, tall: 235 }, // prettier-ignore
  { at: ACTS.breakaway, target: [4, 0, 72], around: 38, up: 6, wide: 225, tall: 225 }, // prettier-ignore
  { at: ACTS.turn, target: [SHOWN.x, SHOWN.y, SHOWN.z - 3], around: 54, up: 17, wide: 114, tall: 112 }, // prettier-ignore
  { at: 1, target: [SHOWN.x, SHOWN.y, SHOWN.z - 3], around: 48, up: 15, wide: 108, tall: 106 }, // prettier-ignore
];

// Bright orange has to stay orange, and a dark cold grey has to stay grey. This is the Khronos neutral
// curve (colours are left alone until they near white, then roll off) without its black offset, which
// turns a faintly blue shadow into a strongly blue one.
ShaderChunk.tonemapping_pars_fragment =
  ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
    color *= toneMappingExposure;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < .76) return color;
    float rolled = 1. - .0576 / (peak + .24 - .76);
    color *= rolled / peak;
    return mix(color, vec3(rolled), 1. - 1. / (.04 * (peak - rolled) + 1.));
  }`,
  );

/** The room as one dome: dark and cold, with a few soft boxes for the resin and the metal to mirror. */
function room(): Scene {
  const panels: {
    at: [number, number, number];
    size: [number, number];
    color: [number, number, number];
    soft?: number;
  }[] = [
    { at: [-0.25, -0.45, 0.85], size: [0.62, 0.36], color: [6.0, 6.3, 6.9] },
    // A dim wall of light in front, so upright black faces are not lost.
    { at: [-0.5, -1, 0.25], size: [0.9, 0.5], color: [0.32, 0.34, 0.37], soft: 0.3 }, // prettier-ignore
    { at: [0.85, 0.45, 0.3], size: [0.1, 0.7], color: [5.2, 5.5, 6.0] },
    { at: [-0.95, 0.2, 0.32], size: [0.26, 0.42], color: [1.5, 1.65, 1.9], soft: 0.08 }, // prettier-ignore
    { at: [0.3, -1, 0.02], size: [0.7, 0.1], color: [0.5, 0.53, 0.58], soft: 0.1 }, // prettier-ignore
    { at: [0.1, 0.9, 0.5], size: [0.3, 0.22], color: [3.2, 3.4, 3.8], soft: 0.1 }, // prettier-ignore
  ];
  const vec = (values: number[]) =>
    `vec${values.length}(${values.map((v) => v.toFixed(4)).join(', ')})`;
  const boxes = panels
    .map(({ at, size, color, soft = 0.05 }) => {
      const c = new Vector3(...at).normalize();
      const u = new Vector3(0, 0, 1).cross(c).normalize();
      const v = c.clone().cross(u);
      return `{ float d = dot(n, ${vec(c.toArray())});
        if (d > 0.) { vec2 p = vec2(dot(n, ${vec(u.toArray())}), dot(n, ${vec(v.toArray())})) / d;
          vec2 q = smoothstep(${vec(size)} + ${soft.toFixed(3)}, ${vec(size)} - ${soft.toFixed(3)}, abs(p));
          c = mix(c, ${vec(color)}, q.x * q.y); } }`;
    })
    .join('\n');
  const scene = new Scene();
  scene.add(
    new Mesh(
      new SphereGeometry(40, 64, 32),
      new ShaderMaterial({
        side: BackSide,
        vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying vec3 vDir; void main() {
          vec3 n = normalize(vDir);
          vec3 c = mix(vec3(.018, .021, .027), vec3(.008, .009, .012), smoothstep(0., .8, n.z));
          c = mix(c, vec3(.004, .0045, .005), smoothstep(.02, -.1, n.z));
          ${boxes}
          gl_FragColor = vec4(c, 1.);
        }`,
      }),
    ),
  );
  return scene;
}

async function start(root: HTMLElement): Promise<void> {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-print-canvas]')!;
  const readLayer = root.querySelector<HTMLElement>('[data-print-layer]')!;
  const readHeight = root.querySelector<HTMLElement>('[data-print-height]')!;
  const turnInput = root.querySelector<HTMLInputElement>('[data-print-turn]')!;
  const stepButtons = root.querySelectorAll<HTMLButtonElement>('[data-print-step]'); // prettier-ignore
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 820px), (pointer: coarse)').matches;

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = CustomToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const [lilyPack, machinePack, layerFacts, layerBytes] = await Promise.all([
    loadPack<ResinFacts>(small ? liteUrl : lilyUrl),
    loadPack<MachineFacts>(machineUrl),
    fetch(layerFactsUrl).then((r) => r.json() as Promise<LayerFacts>),
    unzip(layersUrl),
  ]);
  const layers = new Layers(layerFacts, new Uint8Array(layerBytes));
  const facts = lilyPack.facts;
  const { total, layerHeight } = layerFacts;

  // ---- scene ----------------------------------------------------------------------------------
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.fog = new Fog(BACKGROUND, 1300, 2600);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room(), 0.015).texture;
  pmrem.dispose();

  const camera = new PerspectiveCamera(FOV, 1, 20, 4000);
  camera.up.set(0, 0, 1);

  const key = new DirectionalLight(0xeef2ff, 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.5;
  key.shadow.radius = 3;
  key.shadow.camera.near = 100;
  key.shadow.camera.far = 1700;
  const keyFrom = new Vector3(-0.42, -0.55, 0.72).normalize();
  const back = new DirectionalLight(0xe8eeff, 3.4);
  const backFrom = new Vector3(0.42, 0.8, 0.42).normalize();
  // The lamp under the vat, as the room sees it: its light has come through orange resin.
  const under = new PointLight(new Color(1, 0.6, 0.3), 0, 0, 2);
  under.position.set(0, 0, 3);
  scene.add(key, key.target, back, back.target, under);

  const dim = { value: 1 };
  const printer = machine(machinePack, dim);
  const table = new Mesh(
    new CircleGeometry(2600, 64),
    // Matt, so the lamps leave no glare on it: only the printer's soft shadow.
    shaded(new MeshLambertMaterial({ color: 0x121315 }), dim),
  );
  table.position.z = TABLE;
  table.receiveShadow = true;
  const pool = vat(layers, printer.facts);
  scene.add(printer.root, table, pool.group);

  const material = resin(facts, layerHeight);
  material.uniforms.uPool.value = POOL;
  const part = (
    name: string,
    surface: typeof material.solid,
    depth: typeof material.solidDepth,
  ) => {
    // prettier-ignore
    const mesh = new Mesh(lilyPack.meshes.get(name), surface);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  };
  /** The lily, and what it is printed on. Both hang from the plate; the lily later leaves. */
  const holder = new Group().add(part('lily', material.solid, material.solidDepth)); // prettier-ignore
  const scaffold = new Group().add(
    part('raft', material.raft, material.solidDepth),
    part('supports', material.supports, material.supportsDepth),
  );
  scene.add(holder, scaffold);
  const hanging = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI); // prettier-ignore

  // ---- state ----------------------------------------------------------------------------------
  let stop = STOPS.length - 1;
  let level = small ? 1 : 0;
  let last = 0;
  let lastPlate = PARK;
  let lastCycles = 0;
  let calm = 0;
  let flash = 0;
  let yaw = 0;
  let yawTarget = 0;
  let turned = false;
  let sway = 1;
  let queued = false;
  let counted = 0;
  let late = 0;
  let settled = 0;
  let shownLayer = '';
  let shownHeight = '';
  const upright = new Quaternion();
  const spot = new Vector3();
  const offset = new Vector3();
  const zAxis = new Vector3(0, 0, 1);

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, RATIOS[level]!));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const scale = renderer.getPixelRatio() * (small ? 0.4 : 0.5);
    pool.resize(Math.round(width * scale), Math.round(height * scale));
    root.dataset.printRatio = String(renderer.getPixelRatio());
  }

  function look(p: number): void {
    let k = 0;
    while (k < SHOTS.length - 2 && p > SHOTS[k + 1]!.at) k++;
    const [a, b] = [SHOTS[k]!, SHOTS[k + 1]!];
    const t = ease((p - a.at) / (b.at - a.at));
    const mix = (from: number, to: number) => from + (to - from) * t;
    const around = (mix(a.around, b.around) * Math.PI) / 180;
    const up = (mix(a.up, b.up) * Math.PI) / 180;
    const half = Math.tan((FOV * Math.PI) / 360);
    // On a tall screen the width decides. The lily can then come closer, and everything sits a little
    // lower, clear of the words at the top.
    const tall = camera.aspect < 1;
    const near = tall ? 1 - 0.2 * ease((p - ACTS.breakaway) / (ACTS.turn - ACTS.breakaway)) : 1; // prettier-ignore
    const far = Math.max(
      mix(a.tall, b.tall) / 2 / half,
      (mix(a.wide, b.wide) * near) / 2 / (half * camera.aspect),
    );
    spot.set(mix(a.target[0], b.target[0]), mix(a.target[1], b.target[1]), mix(a.target[2], b.target[2])); // prettier-ignore
    if (tall) spot.z += 0.14 * far * half;
    camera.position.set(
      spot.x + far * Math.sin(around) * Math.cos(up),
      spot.y - far * Math.cos(around) * Math.cos(up),
      spot.z + far * Math.sin(up),
    );
    camera.lookAt(spot);
  }

  function frame(now: number): void {
    queued = false;
    const time = now / 1000;
    const still = reduced.matches;
    const dt = last ? Math.min(0.05, time - last) : 0;
    last = time;

    const reach = document.documentElement.scrollHeight - innerHeight;
    const p = still ? STOPS[stop]! : reach > 0 ? Math.min(1, Math.max(0, scrollY / reach)) : 1; // prettier-ignore

    // Dips of the plate per second. Past a few, they would flicker: show the steady rise instead.
    const cycles = ((p - ACTS.approach) / (ACTS.print - ACTS.approach)) * CYCLES; // prettier-ignore
    const rate = dt ? Math.abs(cycles - lastCycles) / dt : 0;
    lastCycles = cycles;
    const hurry = ease((rate - 2.2) / 3.3);
    calm = still ? 0 : hurry > calm ? hurry : calm + (hurry - calm) * (1 - Math.exp(-dt / 0.3)); // prettier-ignore
    const m = moment(p, facts.height, calm);
    flash = still ? m.flash : flash + (m.flash - flash) * (1 - Math.exp(-dt / 0.06)); // prettier-ignore

    // The printer.
    const fade = 1 - ease(m.turn / 0.55);
    dim.value = fade;
    printer.plate(m.plate);
    printer.root.visible = table.visible = pool.group.visible = scaffold.visible = fade > 0; // prettier-ignore
    printer.lens.emissiveIntensity = flash * 6;
    under.intensity = flash * fade * 20000;

    // The print.
    const layer = Math.min(total, Math.round(m.grown / layerHeight));
    pool.layer(layers.nearest(Math.max(0, layer - 1)));
    material.uniforms.uGrown.value = m.grown >= facts.height ? 1e6 : m.grown > 0 ? m.grown : -1; // prettier-ignore
    material.uniforms.uFlash.value = flash * fade;
    material.uniforms.uBreak.value = m.breakaway;
    material.uniforms.uGlow.value = fade;
    material.cure(m.cure);
    scaffold.position.set(0, 0, m.plate);
    scaffold.quaternion.copy(hanging);
    scaffold.children[0]!.position.z = scaffold.children[1]!.position.z = facts.lift; // prettier-ignore

    // The lily: hanging from the plate, then turned upright about its own middle and brought forward.
    if (!turned && !still) sway = 1;
    else sway += (0 - sway) * (1 - Math.exp(-dt / 0.6));
    const drift = still ? 0 : 0.2 * Math.sin(time * 0.33) * sway * m.turn;
    yaw = still ? yawTarget : yaw + (yawTarget - yaw) * (1 - Math.exp(-dt / 0.09)); // prettier-ignore
    upright.setFromAxisAngle(zAxis, (yaw + drift) * m.turn);
    holder.quaternion.slerpQuaternions(hanging, upright, m.turn);
    // Its middle, hanging: the plate's face, less the lift, less the middle's own height.
    spot.set(MIDDLE.x, -MIDDLE.y, m.plate - facts.lift - MIDDLE.z).lerp(SHOWN, m.turn); // prettier-ignore
    spot.y -= 46 * Math.sin(Math.PI * m.turn) * (1 - m.turn);
    holder.position.copy(spot).sub(offset.copy(MIDDLE).applyQuaternion(holder.quaternion)); // prettier-ignore

    // Light: the shadow's frame closes in on the lily as it takes the stage.
    const frameSize = 270 + (64 - 270) * m.turn;
    spot.set(0, 20, 60).lerp(SHOWN, m.turn);
    for (const [light, from] of [
      [key, keyFrom],
      [back, backFrom],
    ] as const) {
      // prettier-ignore
      light.target.position.copy(spot);
      light.position.copy(spot).addScaledVector(from, 800);
    }
    const shade = key.shadow.camera;
    if (shade.right !== frameSize) {
      shade.left = shade.bottom = -frameSize;
      shade.right = shade.top = frameSize;
      shade.updateProjectionMatrix();
    }

    // Strands while the plate peels away; drops while the print is wet and clear of the pool.
    const cut = m.plate - m.grown;
    const printing = p > ACTS.approach && p < ACTS.print;
    pool.update({ cut, cycle: m.cycle, flash: flash * fade, dim: fade, time: still ? 0 : time, strands: printing && calm < 0.6 }); // prettier-ignore
    if (still) pool.clear();
    else {
      const picture = printing
        ? layers.nearest(layer)
        : layerFacts.layers.length - 1 - Math.floor(Math.random() * 40);
      const blobs = layers.blobs(picture);
      const wet = printing
        ? cut - POOL > 3 && calm < 0.4 ? 3.5 : 0 // prettier-ignore
        : p >= ACTS.print && m.turn === 0 ? 2.6 * (1 - 0.8 * m.breakaway) : 0; // prettier-ignore
      if (blobs.length && Math.random() < wet * dt) {
        const blob = blobs[Math.floor(Math.random() * Math.min(blobs.length, 12))]!; // prettier-ignore
        const z = printing ? cut : m.plate - layerFacts.layers[picture]!.layer * layerHeight; // prettier-ignore
        pool.drip(blob.x, -blob.y, z, time);
      }
      pool.fall(time, m.plate - lastPlate);
    }
    lastPlate = m.plate;

    look(p);
    renderer.render(scene, camera);

    // The readout: the real print's layer and height.
    const layerText = String(layer).padStart(4, '0');
    const heightText = (layer * layerHeight).toFixed(2);
    if (layerText !== shownLayer)
      readLayer.textContent = shownLayer = layerText;
    if (heightText !== shownHeight) readHeight.textContent = shownHeight = heightText; // prettier-ignore
    const stage = m.turn > 0.9 ? 'lily' : p < ACTS.approach ? 'idle' : p < ACTS.print ? 'print' : 'lift'; // prettier-ignore
    if (root.dataset.printStage !== stage) root.dataset.printStage = stage;

    // Frames that come late for a second lower the resolution one step, for good.
    if (!still && dt > 0 && time > settled) {
      counted++;
      if (dt > 1 / 48) late++;
      if (counted >= 90) {
        if (late > 30 && level < RATIOS.length - 1) {
          level++;
          resize();
          settled = time + 1;
        }
        counted = late = 0;
      }
    }
    if (!still) draw();
  }

  function draw(): void {
    if (queued || document.hidden) return;
    queued = true;
    requestAnimationFrame(frame);
  }

  // ---- input ----------------------------------------------------------------------------------
  // Drag to turn the finished lily. Sideways only: up and down still scroll the page.
  let dragging: number | null = null;
  let dragX = 0;
  canvas.addEventListener('pointerdown', (event) => {
    if (root.dataset.printStage !== 'lily' || !event.isPrimary) return;
    dragging = event.pointerId;
    dragX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
    root.dataset.printDragging = '';
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== dragging) return;
    yawTarget += (event.clientX - dragX) * 0.008;
    dragX = event.clientX;
    turned = true;
    turnInput.value = String(Math.round(((((yawTarget * 180) / Math.PI + 180) % 360) + 360) % 360) - 180); // prettier-ignore
    draw();
  });
  for (const type of ['pointerup', 'pointercancel'] as const)
    canvas.addEventListener(type, (event) => {
      if (event.pointerId !== dragging) return;
      dragging = null;
      delete root.dataset.printDragging;
    });
  // The same from the keyboard.
  turnInput.addEventListener('input', () => {
    yawTarget = (Number(turnInput.value) * Math.PI) / 180;
    turned = true;
    draw();
  });
  // Stepping through the print, for readers who asked for no motion.
  const showStop = () => {
    stepButtons.forEach((button) => {
      const to = stop + Number(button.dataset.printStep);
      button.disabled = to < 0 || to >= STOPS.length;
    });
    draw();
  };
  stepButtons.forEach((button) =>
    button.addEventListener('click', () => {
      stop = Math.max(0, Math.min(STOPS.length - 1, stop + Number(button.dataset.printStep))); // prettier-ignore
      showStop();
    }),
  );
  reduced.addEventListener('change', () => {
    last = 0;
    showStop();
  });
  document.addEventListener('visibilitychange', () => {
    last = 0;
    draw();
  });
  addEventListener('scroll', draw, { passive: true });
  new ResizeObserver(() => {
    resize();
    draw();
  }).observe(canvas);

  resize();
  look(0);
  await renderer.compileAsync(scene, camera);
  settled = performance.now() / 1000 + 1.5;
  showStop();
  frame(performance.now());
  root.dataset.printReady = '';
}

const root = document.querySelector<HTMLElement>('[data-print]');
if (root)
  start(root).catch((error: unknown) => {
    // No WebGL 2, or a file that did not arrive: the picture of the finished lily stays.
    console.warn(error);
    root.dataset.printFailed = '';
  });
