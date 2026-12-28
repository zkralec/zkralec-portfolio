/**
 * Orange printing resin, wet or cured, on three's physical material.
 *
 * What the model file carries for every point (scripts/print/export.py) does the work here:
 * - how much resin lies behind it: thin parts let light through from behind and from the room on their far
 *   side, pale orange; thick parts hold it back and go deep red-orange;
 * - how open it is to the room, which darkens the throat and the leaf joints;
 * - what kind of part it is and where on that part, from which the veins of a blade and the grain of an
 *   anther are drawn as bumps: the same formulas that scripts/print/lily.py uses to move real points in the
 *   model that was sliced.
 *
 * The print grows by throwing away everything past `grown` millimetres from the build plate; faces seen
 * from inside through that cut are shaded as the flat cut itself. Layer lines follow the print's height
 * and fade out when they would be finer than the screen can show.
 */
import {
  DoubleSide,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  Vector2,
  Vector3,
  type IUniform,
  type Material,
} from 'three';

export interface ResinFacts {
  kinds: string[];
  veins: { tepal: number; sepal: number; leaf: number };
  /** Millimetres of resin that the thickness byte's 255 stands for. */
  thickest: number;
  /** Millimetres from the build plate to the lily's own z = 0. */
  lift: number;
  /** Height of the whole print. */
  height: number;
  pieces: { centre: [number, number, number] }[];
  flower: { origin: [number, number, number]; axis: [number, number, number] };
}

export interface ResinUniforms {
  /** Millimetres printed so far, from the plate. */
  uGrown: IUniform<number>;
  /** 0 wet from the vat, 1 washed and cured. */
  uCure: IUniform<number>;
  /** How bright the light under the vat is. */
  uFlash: IUniform<number>;
  /** 0 supports whole, 1 fallen. */
  uBreak: IUniform<number>;
  /** World height of the resin in the vat, where fallen supports sink. */
  uPool: IUniform<number>;
  /** 1 full strength, 0 unlit: fades the supports and raft out with the machine. */
  uGlow: IUniform<number>;
}

const PIECES = 24;
const FALL = 190;

const pieceVertex = /* glsl */ `
  #ifdef BREAKS
    int piece = int(tag.y * 255. + .5);
    pieceH = fract(float(piece) * .618034 + .37);
    pieceT = clamp((uBreak - pieceH * .5) / .5, 0., 1.);
    pieceCentre = uCentres[piece];
    float pieceAngle = pieceH * 40.;
    pieceTurn = turn(normalize(vec3(cos(pieceAngle), sin(pieceAngle), .3)), pieceT * pieceT * (1.2 + 2.5 * pieceH));
  #endif
`;

const vertexPars = /* glsl */ `
  attribute vec4 tag;
  varying vec4 vTag;
  varying vec2 vPartUv;
  varying float vPrintZ;
  varying float vWorldZ;
  varying vec3 vCutNormal;
  varying vec3 vAt;
  uniform float uLift;
  #ifdef BREAKS
    uniform float uBreak;
    uniform vec3 uCentres[${PIECES}];
    uniform vec2 uStem;
    float pieceH, pieceT;
    vec3 pieceCentre;
    mat3 pieceTurn;
    mat3 turn(vec3 a, float angle) {
      float s = sin(angle), c = cos(angle), t = 1. - c;
      return mat3(
        t * a.x * a.x + c, t * a.x * a.y + s * a.z, t * a.x * a.z - s * a.y,
        t * a.x * a.y - s * a.z, t * a.y * a.y + c, t * a.y * a.z + s * a.x,
        t * a.x * a.z + s * a.y, t * a.y * a.z - s * a.x, t * a.z * a.z + c);
    }
  #endif
`;

/** A support piece snaps off, tips over and falls. In the print's own frame +z points at the vat. */
const vertexMove = /* glsl */ `
  vTag = tag;
  vPartUv = uv;
  vPrintZ = position.z + uLift;
  vAt = position;
  #ifdef BREAKS
    transformed = pieceCentre + pieceTurn * (transformed - pieceCentre);
    vec2 away = pieceCentre.xy - uStem;
    transformed.xy += away / max(length(away), 1e-3) * pieceT * (12. + 20. * pieceH);
    transformed.z += pieceT * pieceT * ${FALL.toFixed(1)};
  #endif
`;

const fragmentPars = (facts: ResinFacts) => {
  const kind = (name: string) => `${facts.kinds.indexOf(name).toFixed(1)}`;
  return /* glsl */ `
  varying vec4 vTag;
  varying vec2 vPartUv;
  varying float vPrintZ;
  varying float vWorldZ;
  varying vec3 vCutNormal;
  varying vec3 vAt;
  uniform float uGrown, uCure, uFlash, uPool, uLayer, uGlow;
  uniform vec3 uVeins;

  float ease01(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
  bool isKind(float kind, float want) { return abs(kind - want) < .5; }

  // lily.py: veins()
  float ridges(vec2 uv, float count, float seed) {
    float wander = .16 * sin(6.2832 * (1.3 * uv.x + seed)) + .07 * sin(6.2832 * (3.1 * uv.x + 2.7 * seed));
    float ridge = .5 + .5 * cos(6.2832 * (uv.y * count + wander));
    float fine = .5 + .5 * cos(6.2832 * (uv.y * count * 3. + .5 + 2. * wander));
    // Finer than the screen: the fine veins go first, then the ridges.
    float width = fwidth(uv.y * count);
    return ridge * ridge * ridge * ridge * (1. - smoothstep(.25, .6, width))
      + .12 * fine * fine * fine * (1. - smoothstep(.08, .2, width));
  }

  float grain(vec3 p) {
    return sin(p.x * 9.1 + 2. * sin(p.y * 6.3)) * sin(p.y * 8.3 + 2. * sin(p.z * 7.1)) * sin(p.z * 9.7 + 2. * sin(p.x * 5.9));
  }

  /** Millimetres the surface stands out from the smooth model. */
  float relief() {
    float kind = floor(vTag.x * 255. + .5);
    bool petalIn = isKind(kind, ${kind('tepal_in')}), petalOut = isKind(kind, ${kind('tepal_out')});
    bool sepalIn = isKind(kind, ${kind('sepal_in')}), sepalOut = isKind(kind, ${kind('sepal_out')});
    bool leafIn = isKind(kind, ${kind('leaf_in')}), leafOut = isKind(kind, ${kind('leaf_out')});
    if (petalIn || petalOut || sepalIn || sepalOut || leafIn || leafOut) {
      float count = (petalIn || petalOut) ? uVeins.x : (sepalIn || sepalOut) ? uVeins.y : uVeins.z;
      float height = (leafIn || leafOut) ? .11 : .085;
      float side = abs(vPartUv.y * 2. - 1.);
      float fade = ease01((1. - side) * 6.) * ease01(vPartUv.x * 12.) * (1. - .45 * vPartUv.x);
      float sign = (petalIn || sepalIn || leafIn) ? -.7 : 1.;
      return ridges(vPartUv, count, vTag.y) * fade * height * sign;
    }
    if (isKind(kind, ${kind('anther')})) {
      float width = length(fwidth(vAt)) * 9.;
      return .035 * grain(vAt * 1.6) * (1. - smoothstep(.6, 1.6, width));
    }
    return 0.;
  }

  /** Layer lines: one per layer when the screen can show that, else every 2nd, 4th… */
  float layerLines(float z) {
    float level = max(0., log2(max(fwidth(z), 1e-5) * 5.5 / uLayer));
    float low = floor(level);
    float pitch = uLayer * exp2(low);
    float a = .5 + .5 * cos(6.2832 * z / pitch);
    float b = .5 + .5 * cos(3.1416 * z / pitch);
    return mix(a, b * 2., level - low) * pitch * .016;
  }

  vec3 bumped(vec3 n, vec3 at, float h) {
    vec3 sx = dFdx(at), sy = dFdy(at);
    vec3 r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1);
    vec3 slope = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - slope);
  }
`;
};

const fragmentColor = (facts: ResinFacts) => /* glsl */ `
  bool cut = !gl_FrontFacing;
  float thick = cut ? ${facts.thickest.toFixed(1)} : vTag.z * ${facts.thickest.toFixed(1)};
  // The rounded rim of a blade is measured across the whole blade; it is as thin as the margin beside it.
  if (isKind(floor(vTag.x * 255. + .5), ${facts.kinds.indexOf('tepal_rim').toFixed(1)})) thick = .3;
  float open = cut ? 1. : mix(.3, 1., vTag.w * vTag.w);
  // Thin resin looks pale, a thick body deep.
  diffuseColor.rgb = mix(vec3(1., .42, .05), vec3(.75, .14, .008), 1. - exp(-thick * .8)) * .42;
`;

const fragmentNormal = /* glsl */ `
  if (cut) {
    normal = normalize(vCutNormal);
    if (dot(normal, vViewPosition) < 0.) normal = -normal;
    nonPerturbedNormal = normal;
  } else {
    float near = 1. - smoothstep(.05, .22, length(dFdx(vViewPosition)));
    float height = relief() * mix(.4, .65, uCure) + layerLines(vPrintZ) * near * mix(.3, 1., uCure);
    normal = bumped(normal, -vViewPosition, height);
  }
`;

const fragmentLight = /* glsl */ `
  {
    // Light that reaches the eye through the resin: from the room behind this point and from each lamp
    // on its far side, less of it and redder the more resin is in the way.
    vec3 through = vec3(.97, .52 * mix(.8, 1., uCure), .07) * exp(-vec3(.09, .6, 1.2) * thick);
    vec3 behind = vec3(0.);
    #ifdef USE_ENVMAP
      behind += getIBLIrradiance(-geometryNormal) * RECIPROCAL_PI;
    #endif
    IncidentLight lamp;
    #if NUM_DIR_LIGHTS > 0
      for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
        getDirectionalLightInfo(directionalLights[i], lamp);
        float wrap = clamp((dot(-geometryNormal, lamp.direction) + .3) / 1.3, 0., 1.);
        float lobe = pow(clamp(dot(geometryViewDir, -normalize(lamp.direction + geometryNormal * .3)), 0., 1.), 5.);
        behind += lamp.color * (wrap * RECIPROCAL_PI + lobe * .35);
      }
    #endif
    #if NUM_POINT_LIGHTS > 0
      for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        getPointLightInfo(pointLights[i], geometryPosition, lamp);
        float wrap = clamp((dot(-geometryNormal, lamp.direction) + .3) / 1.3, 0., 1.);
        behind += lamp.color * wrap * RECIPROCAL_PI;
      }
    #endif
    totalEmissiveRadiance += through * behind * open * .46;
    reflectedLight.indirectDiffuse *= open;
    reflectedLight.indirectSpecular *= mix(1., open, .65);
    // The layer that is curing glows while the light is on.
    totalEmissiveRadiance += vec3(1., .3, .03) * uFlash * exp(-max(uGrown - vPrintZ, 0.) / 1.6) * .7;
  }
`;

export interface Resin {
  uniforms: ResinUniforms;
  /** The lily. */
  solid: MeshPhysicalMaterial;
  /** The raft it is printed on, which stays on the plate. */
  raft: MeshPhysicalMaterial;
  /** The supports, which break away piece by piece. */
  supports: MeshPhysicalMaterial;
  /** The same shapes for the shadow pass, so only what has been printed casts a shadow. */
  solidDepth: Material;
  supportsDepth: Material;
  /** Wet from the vat (0) to washed and cured (1). */
  cure(amount: number): void;
}

export function resin(facts: ResinFacts, layerHeight: number): Resin {
  const centres = Array.from({ length: PIECES }, (_, k) => {
    const piece = facts.pieces[k];
    return piece ? new Vector3(...piece.centre) : new Vector3();
  });
  const shared = {
    uGrown: { value: 0 },
    uCure: { value: 0 },
    uFlash: { value: 0 },
    uBreak: { value: 0 },
    uPool: { value: -1e6 },
    uLift: { value: facts.lift },
    uLayer: { value: layerHeight },
    uVeins: { value: new Vector3(facts.veins.tepal, facts.veins.sepal, facts.veins.leaf) }, // prettier-ignore
    uCentres: { value: centres },
    uStem: { value: new Vector2(facts.flower.origin[0] * 0.5, 0) },
  };

  const vertex = (source: string, normals: boolean) => {
    let out = source.replace(
      '#include <common>',
      `#include <common>\n${vertexPars}`,
    );
    out = normals
      ? out.replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>\n${pieceVertex}\n#ifdef BREAKS\nobjectNormal = pieceTurn * objectNormal;\n#endif`,
        )
      : out.replace('#include <begin_vertex>', `${pieceVertex}\n#include <begin_vertex>`); // prettier-ignore
    return out
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${vertexMove}`,
      ) // prettier-ignore
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>\nvWorldZ = (modelMatrix * vec4(transformed, 1.)).z;\nvCutNormal = normalize(normalMatrix * vec3(0., 0., 1.));`,
      );
  };
  const unprinted = /* glsl */ `
    if (vPrintZ > uGrown) discard;
    #ifdef BREAKS
      if (vWorldZ < uPool) discard;
    #endif
  `;

  const uGlow = { value: 1 };
  const make = (breaks: boolean, glow: IUniform<number>) => {
    const material = new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0,
      ior: 1.5,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      // The room's soft boxes would lay a white veil over every petal at full strength.
      envMapIntensity: 0.5,
      side: DoubleSide,
    });
    if (breaks) material.defines = { ...material.defines, BREAKS: '' };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, { uGlow: glow });
      shader.vertexShader = vertex(shader.vertexShader, true);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\n${fragmentPars(facts)}`,
        ) // prettier-ignore
        .replace(
          'vec4 diffuseColor = vec4( diffuse, opacity );',
          `${unprinted}\nvec4 diffuseColor = vec4( diffuse, opacity );`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>\n${fragmentColor(facts)}`,
        ) // prettier-ignore
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>\n${fragmentNormal}`,
        ) // prettier-ignore
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>\n${fragmentLight}`,
        ) // prettier-ignore
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight *= uGlow;\n#include <opaque_fragment>`,
        );
    };
    material.customProgramCacheKey = () => `resin-${breaks}`;
    return material;
  };

  const depth = (breaks: boolean) => {
    const material = new MeshDepthMaterial({ side: DoubleSide });
    if (breaks) material.defines = { BREAKS: '' };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared);
      shader.vertexShader = vertex(shader.vertexShader, false);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying float vPrintZ;\nvarying float vWorldZ;\nuniform float uGrown, uPool;`,
        )
        .replace('void main() {', `void main() {\n${unprinted}`);
    };
    material.customProgramCacheKey = () => `resin-depth-${breaks}`;
    return material;
  };

  const solid = make(false, { value: 1 });
  const raft = make(false, uGlow);
  const supports = make(true, uGlow);
  return {
    uniforms: { ...shared, uGlow },
    solid,
    raft,
    supports,
    solidDepth: depth(false),
    supportsDepth: depth(true),
    cure(amount) {
      shared.uCure.value = amount;
      for (const material of [solid, raft, supports]) {
        material.clearcoat = 1 - 0.35 * amount;
        material.clearcoatRoughness = 0.035 + 0.05 * amount;
        material.roughness = 0.2 + 0.08 * amount;
      }
    },
  };
}
