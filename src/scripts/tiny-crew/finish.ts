/**
 * Surface finishes on three.js's physical material: GLSL that changes color, roughness, normal or grain
 * direction from the position on the object, plus what every material here needs: ambient occlusion that
 * darkens only indirect light, and the switch for drawing the floor's reflection.
 */
import {
  DataTexture,
  MeshPhysicalMaterial,
  Vector2,
  Vector4,
  type IUniform,
  type MeshPhysicalMaterialParameters,
} from 'three';

const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;

export const shared = {
  uOcclusion: { value: white } as IUniform,
  uSize: { value: new Vector2(1, 1) },
  uMirror: { value: 0 } as IUniform<number>,
  /** While a reflection is drawn: the mirror's normal and offset. Nothing behind it is drawn. */
  uPlane: { value: new Vector4() },
  /** What is in focus: from, to, and the blur gained before and behind that (see Focus in stage.ts). */
  uFocus: { value: new Vector4(0, 1e9, 0, 0) },
};

/** The blur of a point, in pixels, from its distance. */
export const blurOf = /* glsl */ `
float blurOf(float d) { return max(max((uFocus.x - d) / uFocus.x * uFocus.z, (d - uFocus.y) / d * uFocus.w), 0.); }
`;

export const noise = /* glsl */ `
float hash1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash1(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// Turned, so that the cells never line up with an object's edges.
const mat3 SPIN = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6);
float vnoise(vec3 p){
  p = SPIN * p;
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash1(i), hash1(i + vec3(1,0,0)), f.x), mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x), mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = SPIN * p * 2.03 + 17.1; a *= .5; } return s; }
// Round grains: how deep a point is inside one, 0 outside. \`few\` leaves some cells empty.
float grains(vec3 p, float few, float seed){
  vec3 i = floor(p); float best = 0.;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = i + vec3(x, y, z); float k = hash1(c + seed);
    if (k < few) continue;
    vec3 m = c + .5 + .7 * (vec3(hash1(c + seed + 3.1), hash1(c + seed + 5.7), hash1(c + seed + 9.3)) - .5);
    vec3 d = (p - m) * vec3(1., 1. + .5 * k, 1.); float r = mix(.16, .5, hash1(c + seed + 1.7));
    best = max(best, 1. - length(d) / r);
  }
  return best;
}
vec3 viewDir(vec3 world){ return normalize((viewMatrix * vec4(world, 0.)).xyz); }
`;

export interface Finish extends MeshPhysicalMaterialParameters {
  /** Declarations for the snippets below. In reach: vObj, vObjN (object space), vWorld, vFrame (object to world). */
  pars?: string;
  /** May change diffuseColor. */
  paint?: string;
  /** May change roughnessFactor and metalnessFactor. */
  rough?: string;
  /** May change normal (view space). */
  bump?: string;
  /** Sets vec3 grain, the direction of the brush lines in world space, and may set float brush, 0 to 1. */
  grain?: string;
  /** May change totalEmissiveRadiance. */
  glow?: string;
  /** Runs once all light is summed: may change reflectedLight. */
  light?: string;
  uniforms?: Record<string, IUniform>;
  extra?: number;
  /** The reflection this surface shows, and how quickly it blurs with distance, in CSS pixels per unit. */
  mirror?: {
    texture: IUniform;
    blur: number;
    strength?: number;
    fade?: number;
    /** The brightest a reflected point may be. */
    most?: number;
    /** How much longer than wide a blur is: about 1.5 on polish, 4 on rippled water seen from low down. */
    stretch?: number;
    /** How far a bump shifts the reflection, across and along, as a share of the picture. */
    bend?: [number, number];
    /** GLSL factor on the blur, such as one that depends on how wet a point is. */
    vary?: string;
  };
  /** Runs last: may change gl_FragColor. */
  end?: string;
  /** Leaves the ambient occlusion out, for glass and lamps. */
  bare?: boolean;
}

let count = 0;

export function finish(options: Finish): MeshPhysicalMaterial {
  const {
    pars = '',
    paint = '',
    rough = '',
    bump = '',
    grain = '',
    glow = '',
    light = '',
    end = '',
    uniforms = {},
    extra = 0,
    mirror,
    bare = false,
    ...rest
  } = options;
  const material = new MeshPhysicalMaterial({
    metalness: 0,
    ...rest,
    ...(grain && { anisotropy: rest.anisotropy ?? 0.7 }),
  });
  const id = `crew-${++count}`;
  material.customProgramCacheKey = () => id;
  material.onBeforeCompile = (shader) => {
    Object.assign(
      shader.uniforms,
      shared,
      uniforms,
      mirror && { uReflection: mirror.texture },
    );
    const varyings = `varying vec3 vObj; varying vec3 vObjN; varying vec3 vWorld; varying mat3 vFrame; ${extra ? `varying vec${extra} vExtra;` : ''}`;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${varyings}\n${extra ? `attribute vec${extra} extra;` : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = position; vObjN = normal; vFrame = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          vWorld = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;
        #else
          vWorld = (modelMatrix * vec4(position, 1.)).xyz;
        #endif
        ${extra ? 'vExtra = extra;' : ''}`,
      );
    const occlusion = bare
      ? ''
      : /* glsl */ `
      {
        float seen = uMirror > .5 ? 1. : texture2D(uOcclusion, gl_FragCoord.xy / uSize).r;
        reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(seen, material.diffuseContribution);
        float nv = saturate(dot(geometryNormal, geometryViewDir));
        float gloss = computeSpecularOcclusion(nv, seen, material.roughness);
        reflectedLight.indirectSpecular *= computeMultiBounceOcclusion(gloss, material.specularColorBlended);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= computeSpecularOcclusion(nv, seen, material.clearcoatRoughness);
        #endif
      }`;
    // What stands in front of the surface covers the room it reflects: sharp where they touch, blurred
    // further away. The reflection's alpha is the distance from the surface.
    const reflection = mirror
      ? /* glsl */ `
      if (uMirror < .5) {
        vec2 at = gl_FragCoord.xy / uSize; at.x = 1. - at.x;
        vec3 flatN = normalize((vec4(normal, 0.) * viewMatrix).xyz) - normalize((vec4(nonPerturbedNormal, 0.) * viewMatrix).xyz);
        float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853;
        float px = uSize.y / ${window.innerHeight.toFixed(1)};
        float far = 0., found = 0.;
        for (int i = 0; i < 12; i++) {
          float r = sqrt((float(i) + .5) / 12.), a = float(i) * 2.39996323 + turn;
          float d = textureLod(uReflection, at + vec2(cos(a), sin(a)) * r * 16. * px / uSize, 0.).a;
          if (d >= 0.) { far += d; found += 1.; }
        }
        // Further out as well, or a wide blur would be cut off where the search ends.
        if (found < .5) for (int i = 0; i < 24; i++) {
          float r = sqrt((float(i) + .5) / 24.), a = float(i) * 2.39996323 + turn;
          float d = textureLod(uReflection, at + vec2(cos(a), sin(a) * ${(mirror.stretch ?? 1.5).toFixed(3)}) * r * 64. * px / uSize, 0.).a;
          if (d >= 0.) { far += d; found += 1.; }
        }
        if (found > 0.) {
          float reach = clamp(far / found * ${mirror.blur.toFixed(2)} * (${mirror.vary ?? '1.'}), .35, 90.) * px;
          float lod = max(log2(reach / 5.), 0.);
          vec4 sum = vec4(0.);
          for (int i = 0; i < 72; i++) {
            float r = sqrt((float(i) + .5) / 72.), a = float(i) * 2.39996323 + turn;
            vec2 o = vec2(-cos(a), sin(a) * ${(mirror.stretch ?? 1.5).toFixed(3)}) * r * reach / uSize + vec2(-flatN.x, flatN.z) * vec2(${(mirror.bend ?? [0.02, 0.02]).map((v) => v.toFixed(4)).join(', ')});
            vec4 s = textureLod(uReflection, at + o, lod);
            float w = step(0., s.a) * exp(-max(s.a, 0.) * ${(mirror.fade ?? 0.25).toFixed(3)});
            sum += vec4(min(s.rgb, vec3(${(mirror.most ?? 12).toFixed(2)})), 1.) * w;
          }
          sum *= ${(mirror.strength ?? 1).toFixed(3)} / 72.;
          vec3 tint = EnvironmentBRDF(geometryNormal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness);
          reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(0.), min(sum.a, 1.)) + sum.rgb * tint;
        }
      }`
      : '';
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${varyings}
        uniform sampler2D uOcclusion; uniform vec2 uSize; uniform float uMirror; uniform vec4 uPlane; uniform vec4 uFocus;
        ${mirror ? 'uniform sampler2D uReflection;' : ''}`,
      )
      .replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>\n${noise}\n${blurOf}\n${pars}`,
      )
      .replace(
        '#include <color_fragment>',
        `if (uMirror > .5 && dot(vWorld, uPlane.xyz) < uPlane.w) discard;\n#include <color_fragment>\n${paint}`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>\n${rough}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>\n${bump}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n${glow}`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>\n${
          grain
            ? `{ vec3 grain = vec3(1., 0., 0.); float brush = material.anisotropy; ${grain}
              vec3 g = (viewMatrix * vec4(grain, 0.)).xyz; g = normalize(g - normal * dot(g, normal) + 1e-5);
              material.anisotropy = brush;
              material.alphaT = mix(pow2(material.roughness), 1., pow2(brush));
              material.anisotropyT = normalize(cross(g, normal)); material.anisotropyB = g; }`
            : ''
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        `${occlusion}\n${reflection}\n${light}`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `#include <opaque_fragment>
        ${end}
        if (uMirror > .5) gl_FragColor.a = dot(vWorld, uPlane.xyz) - uPlane.w;
        else {
          // Brights are packed so that the edges of lamps and windows average smoothly; alpha tells how much
          // of a pixel is in focus. passes.mark undoes the first and reads the second.
          gl_FragColor.rgb /= 1. + max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
          ${rest.transparent ? '' : 'gl_FragColor.a = step(blurOf(vViewPosition.z), .7);'}
        }`,
      );
  };
  return material;
}
