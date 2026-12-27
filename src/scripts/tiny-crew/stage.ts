/**
 * Draws a scene the way a camera with a wide aperture sees a small model: one soft key light whose
 * shadows blur with distance, ambient occlusion, the floor's reflection, depth of field, a little bloom
 * and a film curve. Every step runs once per frame; nothing is accumulated over several frames.
 */
import {
  BasicShadowMap,
  BufferGeometry,
  Camera,
  Color,
  DepthTexture,
  DirectionalLight,
  Float32BufferAttribute,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshNormalMaterial,
  NoToneMapping,
  Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type IUniform,
  type Material,
  type Texture,
} from 'three';
import { blurOf, shared } from './finish';

const spread = /* glsl */ `
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec2 vogel(int i, float n, float phi){ float r = sqrt((float(i) + .5) / n); float a = float(i) * 2.39996323 + phi; return vec2(cos(a), sin(a)) * r; }
`;

// Percentage-closer soft shadows in place of three.js's hard-edged ones: find what blocks the light, then
// blur by how far away it is. shadowRadius is the blur, in shadow map widths, per unit of depth.
const chunk = ShaderChunk.shadowmap_pars_fragment;
const hard = chunk.lastIndexOf('float getShadow(');
const hardEnd = chunk.search(
  /#endif\s+#if NUM_SUN_LIGHT_SHADOWS > 0\s+float getSunShadow/,
);
if (hard < 0 || hardEnd < hard)
  throw new Error('three.js moved its shadow code');
ShaderChunk.shadowmap_pars_fragment =
  chunk.slice(0, hard) +
  /* glsl */ `
  ${spread}
  float getShadow(sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord) {
    vec3 p = shadowCoord.xyz / shadowCoord.w;
    vec3 dx = dFdx(p), dy = dFdy(p);
    float det = dx.x * dy.y - dx.y * dy.x;
    vec2 slope = abs(det) > 1e-12 ? vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det : vec2(0.);
    slope = clamp(slope, -1.2, 1.2);
    p.z += shadowBias;
    if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. || p.z > 1.) return 1.;
    float phi = ign(gl_FragCoord.xy) * 6.2831853;
    float reach = shadowRadius * .09, sum = 0., found = 0.;
    // Dense near the middle, and only what lies inside the light's cone counts, so thin parts close by
    // are never missed.
    for (int i = 0; i < 96; i++) {
      float r = (float(i) + .5) / 96.;
      vec2 o = vogel(i, 96., phi) * sqrt(r) * reach;
      float d = textureLod(shadowMap, p.xy + o, 0.).r, gap = p.z + dot(o, slope) - d;
      if (gap > length(o) * .06 && length(o) < gap * shadowRadius * 1.5 + 2.5 / shadowMapSize.x) {
        float w = 1. / (r + .02); sum += d * w; found += w;
      }
    }
    if (found <= 0.) return 1.;
    float blur = clamp((p.z - sum / found) * shadowRadius, 1.6 / shadowMapSize.x, reach);
    float lit = 0.;
    for (int i = 0; i < 72; i++) {
      vec2 o = vogel(i, 72., phi) * blur;
      lit += step(p.z + dot(o, slope) - length(o) * .06, textureLod(shadowMap, p.xy + o, 0.).r);
    }
    return mix(1., lit / 72., shadowIntensity);
  }
  ` +
  chunk.slice(hardEnd);

const triangle = new BufferGeometry();
triangle.setAttribute(
  'position',
  new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
);
const still = new Camera();

class Pass {
  readonly material: ShaderMaterial;
  private scene = new Scene();

  constructor(
    fragmentShader: string,
    readonly uniforms: Record<string, IUniform>,
  ) {
    this.material = new ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: `varying vec2 vUv;\n${spread}\n${fragmentShader}`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new Mesh(triangle, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  draw(renderer: WebGLRenderer, target: WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, still);
  }
}

export interface Focus {
  /** Distances from the camera between which everything is sharp. */
  from: number;
  to: number;
  /** Blur, in CSS pixels, gained per unit of relative distance before and behind that. */
  near: number;
  far: number;
  /** The largest blur, in CSS pixels. */
  most: number;
}
export interface Grade {
  exposure: number;
  contrast: number;
  saturation: number;
  /** Multiplied into the shadows and the highlights. */
  low: Color;
  high: Color;
  vignette: number;
  grain: number;
  bloom: number;
}
export interface Look {
  scene: Scene;
  camera: PerspectiveCamera;
  focus: Focus;
  grade: Grade;
  /** Flat surfaces that mirror the scene. */
  mirrors?: Mirror[];
  occlusion: { radius: number; wide: number; power: number };
  /** Where the page is in the picture, for the vignette: x, y from the bottom left, width and height, 0 to 1. */
  page?: [number, number, number, number];
}

/** A flat surface that shows the scene: everything in front of it is drawn once more from behind it. */
export class Mirror {
  readonly texture: IUniform<Texture | null> = { value: null };
  /** Left out of the reflection: the surface itself, and whatever stands behind it. */
  hide: Object3D[] = [];

  constructor(
    readonly normal: Vector3,
    readonly offset: number,
  ) {}
}

const LEVELS = 6;

export class Stage {
  readonly renderer: WebGLRenderer;
  private normals = new MeshNormalMaterial();
  private pre: WebGLRenderTarget;
  private main: WebGLRenderTarget;
  private marked: WebGLRenderTarget;
  private blurred: WebGLRenderTarget;
  private ao: WebGLRenderTarget;
  private aoSmooth: WebGLRenderTarget;
  private reflections = new Map<Mirror, WebGLRenderTarget>();
  private down: WebGLRenderTarget[] = [];
  private up: WebGLRenderTarget[] = [];
  private size = new Vector2();

  constructor(
    canvas: HTMLCanvasElement,
    readonly width: number,
    readonly height: number,
    readonly ratio: number,
  ) {
    const renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer = renderer;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = BasicShadowMap;
    renderer.setClearColor(0x000000, 1);
    renderer.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    const hdr = { type: HalfFloatType, depthBuffer: false };
    const depth = () => new DepthTexture(w, h, UnsignedIntType);
    this.pre = new WebGLRenderTarget(w, h, {
      type: HalfFloatType,
      depthTexture: depth(),
    });
    this.main = new WebGLRenderTarget(w, h, {
      type: HalfFloatType,
      samples: 4,
      depthTexture: depth(),
    });
    this.marked = new WebGLRenderTarget(w, h, hdr);
    this.blurred = new WebGLRenderTarget(w, h, hdr);
    this.ao = new WebGLRenderTarget(w, h, { depthBuffer: false });
    this.aoSmooth = new WebGLRenderTarget(w, h, { depthBuffer: false });
    for (let i = 1; i <= LEVELS; i++) {
      const wide = Math.max(1, w >> i);
      const tall = Math.max(1, h >> i);
      this.down.push(new WebGLRenderTarget(wide, tall, hdr));
      this.up.push(new WebGLRenderTarget(wide, tall, hdr));
    }
    shared.uSize.value.set(w, h);
  }

  /** Light from everywhere, taken from a small scene of glowing panels. */
  surround(build: (scene: Scene) => void, blur = 0): Texture {
    const scene = new Scene();
    build(scene);
    const generator = new PMREMGenerator(this.renderer);
    const { texture } = generator.fromScene(scene, blur, 0.1, 100, {
      size: 512,
    });
    generator.dispose();
    return texture;
  }

  /** A key light with a shadow map around a point: `soft` is the sine of the light's half angle. */
  key(options: {
    color: Color;
    intensity: number;
    from: [number, number, number];
    at: [number, number, number];
    span: number;
    soft: number;
    map?: number;
  }): DirectionalLight {
    const { color, intensity, from, at, span, soft, map = 4096 } = options;
    const light = new DirectionalLight(color, intensity);
    light.position.fromArray(from).normalize().multiplyScalar(60);
    light.position.x += at[0];
    light.position.y += at[1];
    light.position.z += at[2];
    light.target.position.fromArray(at);
    light.target.updateMatrixWorld();
    light.castShadow = true;
    const { shadow } = light;
    shadow.camera.left = shadow.camera.bottom = -span / 2;
    shadow.camera.right = shadow.camera.top = span / 2;
    shadow.camera.near = 20;
    shadow.camera.far = 100;
    shadow.camera.updateProjectionMatrix();
    shadow.mapSize.set(map, map);
    shadow.radius = (soft * 80) / span;
    shadow.bias = -0.00008;
    shadow.normalBias = 0.012;
    return light;
  }

  draw(look: Look): void {
    const { renderer, size } = this;
    const { scene, camera, focus, grade, mirrors = [], occlusion } = look;
    const { page = [0, 0, 1, 1] } = look;
    scene.updateMatrixWorld();
    const ghosts: Object3D[] = [];
    scene.traverse((object) => {
      if (!(object instanceof Mesh) || !object.visible) return;
      const materials: Material[] = [object.material].flat();
      if (materials.some((one) => one.transparent || one.userData['ghost']))
        ghosts.push(object);
    });

    // Depth and normals of everything solid.
    ghosts.forEach((ghost) => (ghost.visible = false));
    const { background } = scene;
    scene.background = null;
    scene.overrideMaterial = this.normals;
    const shadows = renderer.shadowMap.enabled;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.pre);
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    scene.background = background;
    ghosts.forEach((ghost) => (ghost.visible = true));
    renderer.shadowMap.enabled = shadows;

    // How much of its surroundings each point sees, close by and further out.
    const occlude = passes.occlude;
    Object.assign(occlude.uniforms, {
      tDepth: { value: this.pre.depthTexture },
      tNormal: { value: this.pre.texture },
    });
    occlude.uniforms['tDepth']!.value = this.pre.depthTexture;
    occlude.uniforms['tNormal']!.value = this.pre.texture;
    occlude.uniforms['uProjection']!.value = camera.projectionMatrix;
    occlude.uniforms['uInverse']!.value = camera.projectionMatrixInverse;
    occlude.uniforms['uSize']!.value = size;
    occlude.uniforms['uRadius']!.value = [occlusion.radius, occlusion.wide];
    occlude.uniforms['uPower']!.value = occlusion.power;
    occlude.draw(renderer, this.ao);
    const smooth = passes.smooth;
    smooth.uniforms['tAo']!.value = this.ao.texture;
    smooth.uniforms['tDepth']!.value = this.pre.depthTexture;
    smooth.uniforms['uInverse']!.value = camera.projectionMatrixInverse;
    smooth.uniforms['uSize']!.value = size;
    smooth.uniforms['uRatio']!.value = this.ratio;
    smooth.draw(renderer, this.aoSmooth);
    shared.uOcclusion.value = this.aoSmooth.texture;

    renderer.shadowMap.autoUpdate = true;
    for (const mirror of mirrors) this.reflect(scene, camera, mirror);

    const { near, far, from, to, most } = focus;
    shared.uFocus.value.set(from, to, near * this.ratio, far * this.ratio);
    renderer.setRenderTarget(this.main);
    renderer.render(scene, camera);

    for (const [pass, source, target] of [
      [passes.mark, this.main, this.marked],
      [passes.bokeh, this.marked, this.blurred],
    ] as const) {
      pass.uniforms['tColor']!.value = source.texture;
      pass.uniforms['tDepth']!.value = this.main.depthTexture;
      pass.uniforms['uInverse']!.value = camera.projectionMatrixInverse;
      pass.uniforms['uSize']!.value = size;
      pass.uniforms['uFocus']!.value = shared.uFocus.value;
      pass.uniforms['uMost']!.value = most * this.ratio;
      pass.draw(renderer, target);
    }

    passes.settle.uniforms['tColor']!.value = this.blurred.texture;
    passes.settle.uniforms['uSize']!.value = size;
    passes.settle.draw(renderer, this.marked);

    let source = this.marked;
    for (const target of this.down) {
      passes.halve.uniforms['tColor']!.value = source.texture;
      passes.halve.uniforms['uTexel']!.value = new Vector2(
        1 / source.width,
        1 / source.height,
      );
      passes.halve.draw(renderer, target);
      source = target;
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      passes.widen.uniforms['tSmall']!.value = source.texture;
      passes.widen.uniforms['tColor']!.value = this.down[i]!.texture;
      passes.widen.uniforms['uTexel']!.value = new Vector2(
        1 / source.width,
        1 / source.height,
      );
      passes.widen.draw(renderer, this.up[i]!);
      source = this.up[i]!;
    }

    const { uniforms } = passes.develop;
    uniforms['tColor']!.value = this.marked.texture;
    uniforms['tBloom']!.value = source.texture;
    uniforms['uSize']!.value = size;
    uniforms['uExposure']!.value = grade.exposure;
    uniforms['uContrast']!.value = grade.contrast;
    uniforms['uSaturation']!.value = grade.saturation;
    uniforms['uLow']!.value = grade.low;
    uniforms['uHigh']!.value = grade.high;
    uniforms['uVignette']!.value = grade.vignette;
    uniforms['uGrain']!.value = grade.grain;
    uniforms['uBloom']!.value = grade.bloom;
    uniforms['uPage']!.value = page;
    passes.develop.draw(renderer, null);
  }

  /** The scene seen in a flat surface: the camera mirrored behind it, its picture flipped left to right. */
  private reflect(
    scene: Scene,
    camera: PerspectiveCamera,
    mirror: Mirror,
  ): void {
    const { renderer, size } = this;
    let target = this.reflections.get(mirror);
    if (!target) {
      target = new WebGLRenderTarget(size.x, size.y, {
        type: HalfFloatType,
        generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
      });
      this.reflections.set(mirror, target);
    }
    const { normal: n, offset } = mirror;
    const across = new Matrix4().set(
      1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 2 * offset * n.x,
      -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 2 * offset * n.y,
      -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, 2 * offset * n.z,
      0, 0, 0, 1,
    ); // prettier-ignore
    const flip = new Matrix4().makeScale(-1, 1, 1);
    const behind = new PerspectiveCamera();
    behind.near = camera.near;
    behind.far = camera.far;
    behind.matrixAutoUpdate = false;
    behind.matrix.copy(across).multiply(camera.matrixWorld).multiply(flip);
    behind.updateMatrixWorld(true);
    behind.projectionMatrix
      .copy(flip)
      .multiply(camera.projectionMatrix)
      .multiply(flip);
    behind.projectionMatrixInverse.copy(behind.projectionMatrix).invert();
    const hidden = mirror.hide.filter((object) => object.visible);
    hidden.forEach((object) => (object.visible = false));
    const { background } = scene;
    // Where nothing is hit the surface keeps showing the room: alpha -1 marks those pixels.
    scene.background = null;
    renderer.setClearColor(0x000000, -1);
    shared.uMirror.value = 1;
    shared.uPlane.value.set(n.x, n.y, n.z, offset);
    renderer.setRenderTarget(target);
    renderer.render(scene, behind);
    shared.uMirror.value = 0;
    renderer.setClearColor(0x000000, 1);
    scene.background = background;
    hidden.forEach((object) => (object.visible = true));
    mirror.texture.value = target.texture;
  }
}

const depthAt = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uInverse; uniform vec2 uSize;
vec3 placeAt(vec2 uv) { vec4 p = uInverse * vec4(vec3(uv, textureLod(tDepth, uv, 0.).r) * 2. - 1., 1.); return p.xyz / p.w; }
`;

const lensAt = /* glsl */ `
${depthAt}
uniform sampler2D tColor; uniform vec4 uFocus; uniform float uMost;
${blurOf}
`;
const lensUniforms = () => ({
  tColor: { value: null },
  tDepth: { value: null },
  uInverse: { value: null },
  uSize: { value: null },
  uFocus: { value: null },
  uMost: { value: 0 },
});

const passes = {
  // Ground truth ambient occlusion (Jimenez et al. 2016), at two radii.
  occlude: new Pass(
    /* glsl */ `
    ${depthAt}
    uniform sampler2D tNormal; uniform mat4 uProjection; uniform float uRadius[2]; uniform float uPower;
    const float PI = 3.14159265;
    float arc(float x) { return acos(clamp(x, -1., 1.)); }
    float visible(vec3 P, vec3 N, float radius, float turn, float shift) {
      vec3 V = normalize(-P);
      float reach = radius * uProjection[1][1] * .5 * uSize.y / -P.z;
      if (reach < 1.5) return 1.;
      reach = min(reach, uSize.y * .35);
      float seen = 0.;
      const int SLICES = 6; const int STEPS = 10;
      for (int s = 0; s < SLICES; s++) {
        float phi = (float(s) + turn) * PI / float(SLICES);
        vec3 D = vec3(cos(phi), sin(phi), 0.);
        vec3 ortho = D - dot(D, V) * V;
        vec3 axis = normalize(cross(D, V));
        vec3 flatN = N - axis * dot(N, axis);
        float len = length(flatN) + 1e-5;
        float n = sign(dot(ortho, flatN)) * arc(dot(flatN, V) / len);
        float low0 = cos(n + PI * .5), low1 = cos(n - PI * .5);
        float h0 = low0, h1 = low1;
        for (int i = 0; i < STEPS; i++) {
          float t = (float(i) + shift) / float(STEPS); t = t * t + 1. / reach;
          vec2 o = D.xy * t * reach / uSize;
          vec3 a = placeAt(vUv + o) - P, b = placeAt(vUv - o) - P;
          float la = length(a), lb = length(b);
          float wa = clamp(1. - (la - radius * .45) / (radius * .55), 0., 1.);
          float wb = clamp(1. - (lb - radius * .45) / (radius * .55), 0., 1.);
          h0 = max(h0, mix(low0, dot(a, V) / la, wa));
          h1 = max(h1, mix(low1, dot(b, V) / lb, wb));
        }
        float a0 = n + clamp(-arc(h1) - n, -PI * .5, PI * .5);
        float a1 = n + clamp(arc(h0) - n, -PI * .5, PI * .5);
        float c = cos(n), si = sin(n);
        seen += len * ((c + 2. * a0 * si - cos(2. * a0 - n)) + (c + 2. * a1 * si - cos(2. * a1 - n))) * .25;
      }
      return clamp(seen / float(SLICES), 0., 1.);
    }
    void main() {
      float d = textureLod(tDepth, vUv, 0.).r;
      if (d >= 1.) { gl_FragColor = vec4(1.); return; }
      vec3 P = placeAt(vUv);
      vec3 N = normalize(textureLod(tNormal, vUv, 0.).xyz * 2. - 1.);
      P += N * .0012 * -P.z;
      float turn = ign(gl_FragCoord.xy), shift = ign(gl_FragCoord.yx + 37.);
      float near = visible(P, N, uRadius[0], turn, shift), wide = visible(P, N, uRadius[1], fract(turn + .37), fract(shift + .61));
      gl_FragColor = vec4(vec3(pow(near * mix(wide, 1., .25), uPower)), 1.);
    }`,
    {
      tDepth: { value: null },
      tNormal: { value: null },
      uProjection: { value: null },
      uInverse: { value: null },
      uSize: { value: null },
      uRadius: { value: null },
      uPower: { value: 1 },
    },
  ),
  smooth: new Pass(
    /* glsl */ `
    ${depthAt}
    uniform sampler2D tAo; uniform float uRatio;
    void main() {
      float z = placeAt(vUv).z, sum = textureLod(tAo, vUv, 0.).r, weight = 1.;
      float phi = ign(gl_FragCoord.xy) * 6.2831853;
      for (int i = 0; i < 24; i++) {
        vec2 uv = vUv + vogel(i, 24., phi) * 3. * uRatio / uSize;
        float w = exp(-abs(placeAt(uv).z - z) * 60. / abs(z) * 8.);
        sum += textureLod(tAo, uv, 0.).r * w; weight += w;
      }
      gl_FragColor = vec4(vec3(sum / weight), 1.);
    }`,
    {
      tAo: { value: null },
      tDepth: { value: null },
      uInverse: { value: null },
      uSize: { value: null },
      uRatio: { value: 1 },
    },
  ),
  // Unpacks the picture. Alpha becomes 2 where all of a pixel is in focus, 1 where none of it is, and half
  // the share in focus where a sharp edge is mixed into the blurred ground behind it.
  mark: new Pass(
    /* glsl */ `
    ${lensAt}
    void main() {
      vec4 s = textureLod(tColor, vUv, 0.);
      vec3 color = s.rgb / max(1. - max(s.r, max(s.g, s.b)), .004);
      float kind = s.a > .9 ? 2. : 1.;
      if (s.a > .22 && s.a < .9) {
        float closest = 1e9;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) closest = min(closest, -placeAt(vUv + vec2(x, y) / uSize).z);
        if (blurOf(closest) < .7) kind = s.a * .5;
      }
      gl_FragColor = vec4(color, kind);
    }`,
    lensUniforms(),
  ),
  // Depth of field by gathering along a spiral (after Dennis Gustafsson).
  bokeh: new Pass(
    /* glsl */ `
    ${lensAt}
    void main() {
      vec4 here = textureLod(tColor, vUv, 0.);
      float depth = -placeAt(vUv).z, own = min(blurOf(depth), uMost), total = 1., cover = 0.;
      vec3 color = here.rgb, front = vec3(0.);
      if (here.a < .5) {
        // An edge: keep the share of it that is in focus, and put blurred ground behind it.
        cover = here.a * 2.;
        vec3 low = vec3(1e3), high = vec3(0.); vec4 behind = vec4(0.);
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec2 o = vec2(x, y); vec4 s = textureLod(tColor, vUv + o / uSize, 0.);
          if (s.a > 1.5 && dot(o, o) < 5.) { low = min(low, s.rgb); high = max(high, s.rgb); }
          else if (s.a > .5 && s.a < 1.5) behind += vec4(s.rgb, 1.) / (.5 + dot(o, o));
        }
        vec3 back = behind.w > 0. ? behind.rgb / behind.w : here.rgb;
        front = max((here.rgb - (1. - cover) * back) / cover, 0.);
        if (high.r + high.g + high.b > 0.) front = clamp(front, low, high);
        color = back * .1; total = .1; depth = 1e6; own = uMost;
      }
      // Each step of the spiral covers a little more area than the last: dense where blurs are small.
      float radius = .5, angle = ign(gl_FragCoord.xy) * 6.2831853;
      for (int i = 0; i < 2600; i++) {
        if (radius > uMost) break;
        vec2 uv = vUv + vec2(cos(angle), sin(angle)) * radius / uSize;
        vec4 s = textureLod(tColor, uv, 0.);
        float d = -placeAt(uv).z, blur = min(blurOf(d), uMost);
        if (d > depth) blur = min(blur, own * 2.);
        float area = 1.2 + .1 * radius + .004 * radius * radius;
        color += mix(color / total * area, min(s.rgb, vec3(40.)) * area, smoothstep(radius - .7, radius + .7, blur) * step(.5, s.a));
        total += area;
        radius += area / (6.2831853 * radius); angle += 2.39996323;
      }
      gl_FragColor = vec4(mix(color / total, front, cover), cover > 0. || here.a > 1.5 ? 0. : own);
    }`,
    lensUniforms(),
  ),
  // Every pixel turned its spiral another way: neighbours together make an even disc.
  settle: new Pass(
    /* glsl */ `
    uniform sampler2D tColor; uniform vec2 uSize;
    void main() {
      vec4 here = textureLod(tColor, vUv, 0.); vec4 sum = vec4(0.);
      if (here.a > 3.) for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
        vec4 s = textureLod(tColor, vUv + vec2(x, y) / uSize, 0.);
        sum += vec4(s.rgb, 1.) * step(3., s.a);
      }
      gl_FragColor = vec4(sum.w > 0. ? sum.rgb / sum.w : here.rgb, 1.);
    }`,
    { tColor: { value: null }, uSize: { value: null } },
  ),
  halve: new Pass(
    /* glsl */ `
    uniform sampler2D tColor; uniform vec2 uTexel;
    void main() {
      vec3 s = vec3(0.);
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
        s += min(texture2D(tColor, vUv + vec2(x, y) * uTexel).rgb, vec3(30.)) * w;
      }
      gl_FragColor = vec4(s / 16., 1.);
    }`,
    { tColor: { value: null }, uTexel: { value: null } },
  ),
  widen: new Pass(
    /* glsl */ `
    uniform sampler2D tSmall; uniform sampler2D tColor; uniform vec2 uTexel;
    void main() {
      vec3 s = vec3(0.);
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
        s += texture2D(tSmall, vUv + vec2(x, y) * uTexel).rgb * w;
      }
      gl_FragColor = vec4(mix(texture2D(tColor, vUv).rgb, s / 16., .62), 1.);
    }`,
    {
      tSmall: { value: null },
      tColor: { value: null },
      uTexel: { value: null },
    },
  ),
  develop: new Pass(
    /* glsl */ `
    uniform sampler2D tColor; uniform sampler2D tBloom; uniform vec2 uSize;
    uniform float uExposure, uContrast, uSaturation, uVignette, uGrain, uBloom; uniform vec3 uLow, uHigh;
    uniform vec4 uPage;
    // Khronos PBR Neutral: keeps hues, compresses only the brightest part.
    vec3 neutral(vec3 c) {
      const float start = .8 - .04, desat = .15;
      float x = min(c.r, min(c.g, c.b)), offset = x < .08 ? x - 6.25 * x * x : .04;
      c -= offset;
      float peak = max(c.r, max(c.g, c.b));
      if (peak < start) return c;
      float d = 1. - start, next = 1. - d * d / (peak + d - start);
      c *= next / peak;
      return mix(c, vec3(next), 1. - 1. / (desat * (peak - next) + 1.));
    }
    void main() {
      vec3 c = mix(texture2D(tColor, vUv).rgb, texture2D(tBloom, vUv).rgb, uBloom) * uExposure;
      vec2 q = (vUv - uPage.xy) / uPage.zw - .5; float wide = uSize.x * uPage.z / (uSize.y * uPage.w);
      q *= vec2(wide, 1.) / max(wide, 1.);
      c *= 1. - uVignette * smoothstep(.12, .62, length(q) );
      c = neutral(c);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, uSaturation);
      c *= mix(uLow, uHigh, smoothstep(0., .7, l));
      c = clamp(c, 0., 1.);
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
      c = mix(c, c * c * (3. - 2. * c), uContrast);
      float g = ign(gl_FragCoord.xy * 1.37 + 11.) + ign(gl_FragCoord.yx * 1.71 + 5.) - 1.;
      gl_FragColor = vec4(c + g * uGrain, 1.);
    }`,
    {
      tColor: { value: null },
      tBloom: { value: null },
      uSize: { value: null },
      uExposure: { value: 1 },
      uContrast: { value: 0 },
      uSaturation: { value: 1 },
      uLow: { value: null },
      uHigh: { value: null },
      uVignette: { value: 0 },
      uGrain: { value: 0 },
      uBloom: { value: 0 },
      uPage: { value: null },
    },
  ),
};
