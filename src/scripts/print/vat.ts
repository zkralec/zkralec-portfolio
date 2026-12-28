/**
 * What happens in and under the vat: the pool of resin, which mirrors the print above it and glows where
 * the light comes up through it; the beam between the lamp and the vat's clear floor, shaped like the
 * layer being cured; the strands that stretch between the print and the pool as the plate peels away;
 * and the drops that fall back.
 *
 * The layer is the real one: a picture from PrusaSlicer's slicing of this lily (layers.ts).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  RedFormat,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  UnsignedByteType,
  Vector3,
  Vector4,
} from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { Layers } from './layers';
import type { MachineFacts } from './machine';

/** Height of the resin in the vat, millimetres over its floor. */
export const POOL = 6.5;
const STRANDS = 12;
const RINGS = 8;
const SIDES = 6;
const DROPS = 20;
const RIPPLES = 6;
/** Slowed down: real drops would cross the gap in three frames. */
const GRAVITY = 1500;

const poolVertex = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vMirror;
  varying vec3 vWorld;
  void main() {
    vMirror = textureMatrix * vec4(position, 1.);
    vWorld = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

const poolFragment = /* glsl */ `
  uniform sampler2D tDiffuse, tMask;
  uniform vec4 uMask;   // the lily's x and y at the picture's corner, then 1 / its size in millimetres
  uniform vec3 uRipples[${RIPPLES}];   // x, y, when it began
  uniform float uFlash, uTime, uDim;
  varying vec4 vMirror;
  varying vec3 vWorld;
  #include <common>
  void main() {
    // The surface: a slow swell and the rings that drops leave.
    vec2 slope = .012 * vec2(sin(vWorld.x * .19 + uTime * .7), cos(vWorld.y * .23 - uTime * .55));
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec2 d = vWorld.xy - uRipples[i].xy;
      float far = length(d), age = uTime - uRipples[i].z;
      float front = age * 55. - far;
      float ring = sin(front * .85) * exp(-age * 1.5) * smoothstep(0., 5., front) / (1. + far * .1);
      slope += d / max(far, .01) * ring * .16 * step(0., age);
    }
    vec3 n = normalize(vec3(-slope, 1.));
    vec3 v = normalize(cameraPosition - vWorld);
    float fresnel = .04 + .96 * pow(1. - max(dot(n, v), 0.), 5.);

    vec4 at = vMirror;
    at.xy += slope * at.w * .5;
    vec3 mirror = texture2DProj(tDiffuse, at).rgb;

    // The lit layer on the floor, seen through the resin, and its glow spreading in it.
    vec2 uv = (vec2(vWorld.x, -vWorld.y) - uMask.xy) * uMask.zw + slope * .4;
    float inside = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.);
    float lit = textureLod(tMask, uv, 1.5).r * inside;
    float halo = textureLod(tMask, clamp(uv, 0., 1.), 4.5).r + .6 * textureLod(tMask, clamp(uv, 0., 1.), 6.5).r;
    vec3 body = vec3(.05, .011, .0012);
    // Some of the light scatters through the whole pool.
    vec3 glow = (vec3(1., .36, .05) * (lit * 2.4 + halo * 3.2 + .1) + vec3(1., .8, .55) * lit * lit * 1.2) * uFlash;
    gl_FragColor = vec4((mix(body + glow, mirror, fresnel)) * uDim, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const beamVertex = /* glsl */ `
  attribute float level;
  varying vec2 vUv;
  varying float vLevel;
  void main() {
    vUv = uv;
    vLevel = level;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

const beamFragment = /* glsl */ `
  uniform sampler2D tMask;
  uniform float uFlash, uDim;
  varying vec2 vUv;
  varying float vLevel;
  void main() {
    // Out of focus near the lens, sharp at the floor.
    float lit = textureLod(tMask, vUv, 4.5 - 3.5 * vLevel).r;
    gl_FragColor = vec4(vec3(.72, .8, 1.) * lit * uFlash * uDim * .07, 1.);
    #include <colorspace_fragment>
  }
`;

function rounded(width: number, height: number, radius: number): Shape {
  const [x, y] = [width / 2, height / 2];
  return new Shape()
    .moveTo(-x + radius, -y)
    .lineTo(x - radius, -y)
    .absarc(x - radius, -y + radius, radius, -Math.PI / 2, 0, false)
    .lineTo(x, y - radius)
    .absarc(x - radius, y - radius, radius, 0, Math.PI / 2, false)
    .lineTo(-x + radius, y)
    .absarc(-x + radius, y - radius, radius, Math.PI / 2, Math.PI, false)
    .lineTo(-x, -y + radius)
    .absarc(-x + radius, -y + radius, radius, Math.PI, Math.PI * 1.5, false);
}

/** A number between 0 and 1 that is always the same for the same two inputs. */
const hash = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export interface VatState {
  /** World height of the lowest printed layer. */
  cut: number;
  /** Which dip of the plate this is; strands differ from one to the next. */
  cycle: number;
  flash: number;
  dim: number;
  /** Seconds, or a fixed number when nothing may move on its own. */
  time: number;
  /** Whether strands are drawn (only while printing). */
  strands: boolean;
}

export interface Vat {
  group: Group;
  /** Shows a layer of the sliced print. */
  layer(index: number): void;
  update(state: VatState): void;
  /** Lets a drop fall from a point of the print, given in world millimetres. */
  drip(x: number, y: number, z: number, now: number): void;
  /** Moves drops along. `plateMoved` is how far the plate went since the last call. */
  fall(now: number, plateMoved: number): void;
  clear(): void;
  /** Size of the mirror's picture in pixels. */
  resize(width: number, height: number): void;
}

export function vat(layers: Layers, facts: MachineFacts): Vat {
  const group = new Group();
  const { width, height, pixel, origin } = layers.facts;

  const pixels = new Uint8Array(width * height);
  const mask = new DataTexture(pixels, width, height, RedFormat, UnsignedByteType); // prettier-ignore
  mask.unpackAlignment = 1;
  mask.minFilter = LinearMipmapLinearFilter;
  mask.magFilter = LinearFilter;
  mask.generateMipmaps = true;
  let shown = -1;
  let blobs: { x: number; y: number; size: number }[] = [];

  // ---- the pool -------------------------------------------------------------------------------
  const pool = new Reflector(
    new ShapeGeometry(rounded(facts.vat.inner[0], facts.vat.inner[1], 9), 8),
    {
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.02,
      multisample: 0,
      shader: {
        name: 'ResinPool',
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null },
          tMask: { value: null },
          uMask: { value: new Vector4() },
          uRipples: { value: [] },
          uFlash: { value: 0 },
          uTime: { value: 0 },
          uDim: { value: 1 },
        },
        vertexShader: poolVertex,
        fragmentShader: poolFragment,
      },
    },
  );
  pool.position.z = POOL;
  const poolUniforms = (pool.material as ShaderMaterial).uniforms;
  const ripples = Array.from(
    { length: RIPPLES },
    () => new Vector3(0, 0, -100),
  );
  let nextRipple = 0;
  poolUniforms.tMask!.value = mask;
  poolUniforms.uMask!.value = new Vector4(origin[0], origin[1], 1 / (width * pixel), 1 / (height * pixel)); // prettier-ignore
  poolUniforms.uRipples!.value = ripples;
  group.add(pool);

  // ---- the beam under the floor ---------------------------------------------------------------
  const SLICES = 18;
  const beamGeometry = new BufferGeometry();
  {
    const position: number[] = [];
    const uv: number[] = [];
    const level: number[] = [];
    const index: number[] = [];
    const [x0, x1] = [origin[0], origin[0] + width * pixel];
    const [y0, y1] = [-origin[1], -(origin[1] + height * pixel)];
    for (let k = 0; k < SLICES; k++) {
      const t = (k + 0.5) / SLICES;
      const z = facts.lens.top + (-0.6 - facts.lens.top) * t;
      const s = 0.2 + 0.8 * t;
      position.push(x0 * s, y0 * s, z, x1 * s, y0 * s, z, x1 * s, y1 * s, z, x0 * s, y1 * s, z); // prettier-ignore
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      level.push(t, t, t, t);
      index.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
    }
    beamGeometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3)); // prettier-ignore
    beamGeometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); // prettier-ignore
    beamGeometry.setAttribute('level', new BufferAttribute(new Float32Array(level), 1)); // prettier-ignore
    beamGeometry.setIndex(index);
  }
  const beamMaterial = new ShaderMaterial({
    uniforms: { tMask: { value: mask }, uFlash: { value: 0 }, uDim: { value: 1 } }, // prettier-ignore
    vertexShader: beamVertex,
    fragmentShader: beamFragment,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: 2,
  });
  const beam = new Mesh(beamGeometry, beamMaterial);
  beam.renderOrder = 2;
  group.add(beam);

  // ---- strands and drops ----------------------------------------------------------------------
  const wet = new MeshPhysicalMaterial({
    color: new Color(0.62, 0.24, 0.025),
    roughness: 0.1,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    emissive: new Color(1, 0.3, 0.04),
    emissiveIntensity: 0.22,
  });
  const perStrand = 2 * RINGS * SIDES;
  const strandPosition = new Float32Array(STRANDS * perStrand * 3);
  const strandNormal = new Float32Array(STRANDS * perStrand * 3);
  const strandIndex: number[] = [];
  for (let half = 0; half < STRANDS * 2; half++)
    for (let r = 0; r < RINGS - 1; r++)
      for (let s = 0; s < SIDES; s++) {
        const a = half * RINGS * SIDES + r * SIDES + s;
        const b = half * RINGS * SIDES + r * SIDES + ((s + 1) % SIDES);
        strandIndex.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
  const strandGeometry = new BufferGeometry();
  const positionAttribute = new BufferAttribute(strandPosition, 3).setUsage(DynamicDrawUsage); // prettier-ignore
  strandGeometry.setAttribute('position', positionAttribute);
  strandGeometry.setAttribute('normal', new BufferAttribute(strandNormal, 3));
  strandGeometry.setIndex(strandIndex);
  for (let k = 0; k < STRANDS * perStrand; k++) {
    const a = ((k % SIDES) / SIDES) * 2 * Math.PI;
    strandNormal.set([Math.cos(a), Math.sin(a), 0], k * 3);
  }
  const strands = new Mesh(strandGeometry, wet);
  strands.frustumCulled = false;
  strands.castShadow = true;
  group.add(strands);

  const drops = new InstancedMesh(new IcosahedronGeometry(1, 2), wet, DROPS);
  drops.frustumCulled = false;
  drops.count = 0;
  group.add(drops);
  /** Each drop hangs from the print for a moment, swelling, then lets go. */
  const falling: { x: number; y: number; z: number; born: number; size: number; hang: number }[] = []; // prettier-ignore
  const matrix = new Matrix4();

  function drawStrands({ cut, cycle, strands: on }: VatState): void {
    const gap = cut - POOL;
    strands.visible = on && gap > 0.05 && blobs.length > 0;
    if (!strands.visible) return;
    for (let k = 0; k < STRANDS; k++) {
      const blob = blobs[k];
      // How far this one stretches before it snaps, and how thick it starts.
      const reach = 4 + 7.5 * hash(k + 1, cycle + 1);
      const stretch = gap / reach;
      const base = blob
        ? Math.min(0.85, 0.25 + Math.sqrt(blob.size) * 0.035)
        : 0;
      const neck = Math.max(0, 1 - stretch) ** 1.2;
      const gone = Math.min(1, Math.max(0, (stretch - 1) / 0.4));
      const length = (gap / 2) * (stretch < 1 ? 1 : (1 - gone) ** 2);
      for (let half = 0; half < 2; half++) {
        const from = half ? POOL : cut;
        const direction = half ? 1 : -1;
        for (let r = 0; r < RINGS; r++) {
          const h = r / (RINGS - 1);
          const thin = stretch < 1 ? neck + (1 - neck) * (1 - h) ** 2 : (1 - h) ** 1.5 * (1 - gone); // prettier-ignore
          // It widens where it meets the print and where it meets the pool.
          const radius =
            base * (thin * 0.75 + (half ? 1.6 : 0.7) * (1 - h) ** 6);
          for (let s = 0; s < SIDES; s++) {
            const a = (s / SIDES) * 2 * Math.PI;
            const at = ((k * 2 + half) * RINGS * SIDES + r * SIDES + s) * 3;
            strandPosition[at] = (blob?.x ?? 0) + Math.cos(a) * radius;
            strandPosition[at + 1] = -(blob?.y ?? 0) + Math.sin(a) * radius;
            strandPosition[at + 2] = from + direction * length * h;
          }
        }
      }
    }
    positionAttribute.needsUpdate = true;
  }

  return {
    group,
    layer(index) {
      if (index === shown) return;
      shown = index;
      layers.draw(index, pixels);
      mask.needsUpdate = true;
      blobs = layers.blobs(index).slice(0, STRANDS);
    },
    update(state) {
      poolUniforms.uFlash!.value = state.flash;
      poolUniforms.uTime!.value = state.time;
      poolUniforms.uDim!.value = state.dim;
      beamMaterial.uniforms.uFlash!.value = state.flash;
      beamMaterial.uniforms.uDim!.value = state.dim;
      beam.visible = state.flash > 0.002 && state.dim > 0;
      wet.emissiveIntensity = (0.22 + 0.9 * state.flash) * state.dim;
      drawStrands(state);
    },
    drip(x, y, z, now) {
      if (falling.length >= DROPS) return;
      falling.push({ x, y, z, born: now, size: 0.45 + 0.4 * Math.random(), hang: 0.25 + 0.5 * Math.random() }); // prettier-ignore
    },
    fall(now, plateMoved) {
      let count = 0;
      for (let k = falling.length - 1; k >= 0; k--) {
        const drop = falling[k]!;
        const age = now - drop.born;
        let z: number;
        let size = drop.size;
        if (age < drop.hang) {
          // Still on the print: it goes where the print goes.
          drop.z += plateMoved;
          z = drop.z - size * 0.6;
          size *= 0.35 + 0.65 * (age / drop.hang);
        } else {
          const t = age - drop.hang;
          z = drop.z - size * 0.6 - 0.5 * GRAVITY * t * t;
        }
        if (z <= POOL) {
          ripples[nextRipple]!.set(drop.x, drop.y, now);
          nextRipple = (nextRipple + 1) % RIPPLES;
          falling.splice(k, 1);
          continue;
        }
        // A falling drop is a little longer than wide.
        matrix.makeScale(size, size, size * (age < drop.hang ? 1.25 : 1.5));
        matrix.setPosition(drop.x, drop.y, z);
        drops.setMatrixAt(count++, matrix);
      }
      drops.count = count;
      drops.instanceMatrix.needsUpdate = true;
    },
    clear() {
      falling.length = 0;
      drops.count = 0;
      for (const ripple of ripples) ripple.z = -100;
    },
    resize(w, h) {
      pool.getRenderTarget().setSize(w, h);
    },
  };
}
