/** The canvas: which part of the page it shows, how finely, and the two passes of every frame. */
import {
  Color,
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Object3D,
  OrthographicCamera,
  Scene,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { SKY } from '../glsl';
import type { Site } from '../site';
import type { Light } from './paint';

export interface Window {
  /** The part of the page to show, in the design's pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** CSS pixels to one of the design's. */
  scale: number;
}

export class View {
  readonly renderer: WebGLRenderer;
  /** What the reader sees, and what the light sees. */
  readonly scene = new Scene();
  readonly casters = new Scene();
  /** Everything with a place of its own. It is not drawn; its joints are (see paint.ts). */
  readonly world = new Object3D();
  ratio = 1;
  window: Window = { x: 0, y: 0, width: 1, height: 1, scale: 1 };
  private shadow: WebGLRenderTarget;
  private sun = new OrthographicCamera();

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly site: Site,
    readonly light: Light,
    /** Width and height of the shadow's picture, and what it covers: middle and half its size. */
    { map, middle, half }: { map: [number, number]; middle: [number, number, number]; half: [number, number] }, // prettier-ignore
    keep = false,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true, // Kept for reflections in the water; the finished picture is opaque
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: keep,
    });
    this.renderer.outputColorSpace = LinearSRGBColorSpace; // The materials write finished colors
    this.renderer.setClearColor(new Color(0), 0);
    this.scene.matrixWorldAutoUpdate = this.casters.matrixWorldAutoUpdate = false; // prettier-ignore
    const depth = new DepthTexture(...map, UnsignedIntType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    this.shadow = new WebGLRenderTarget(...map, { depthTexture: depth });
    const { sun } = this;
    const at = new Vector3(...middle);
    sun.position.set(...SKY).normalize().multiplyScalar(16).add(at); // prettier-ignore
    sun.lookAt(at);
    [sun.left, sun.right, sun.bottom, sun.top] = [-half[0], half[0], -half[1], half[1]]; // prettier-ignore
    sun.near = 2;
    sun.far = 30;
    sun.updateProjectionMatrix();
    sun.updateMatrixWorld();
    const { uniforms } = light;
    uniforms.uSun.value = new Matrix4().multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse); // prettier-ignore
    uniforms.uShadow.value = depth;
    uniforms.uTexel.value = new Vector2(1 / map[0], 1 / map[1]);
    uniforms.uWater.value = site.layout.water;
    const { plate, width, height, baselines, size, terraces } = site.layout;
    uniforms.uPlate.value.set(plate.x, plate.y, plate.width, plate.height);
    uniforms.uFrame.value.set(width, height);
    uniforms.uFold.value = baselines.length > 1 ? baselines[0]! + size * (terraces ? 0.195 : 0.12) : 0; // prettier-ignore
  }

  /** `window` in the design's pixels; `ratio` canvas pixels to a CSS pixel. */
  frame(window: Window, ratio: number): void {
    this.window = window;
    this.ratio = ratio;
    const { renderer, site, light } = this;
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.width * window.scale, window.height * window.scale, false); // prettier-ignore
    site.lens.crop(window);
    const { width, height } = this.canvas;
    light.uniforms.uPage.value.set(window.x, window.y, window.width / width, height); // prettier-ignore
  }

  /** Builds the shaders without holding up the page. */
  async prepare(): Promise<void> {
    const { renderer, scene, casters, site, sun } = this;
    await Promise.all([
      renderer.compileAsync(casters, sun),
      renderer.compileAsync(scene, site.lens.camera),
    ]);
  }

  render(): void {
    const { renderer, scene, casters, site, sun } = this;
    renderer.setRenderTarget(this.shadow);
    renderer.render(casters, sun);
    renderer.setRenderTarget(null);
    renderer.render(scene, site.lens.camera);
  }

  /** Where a place in the scene is on the canvas, in the design's pixels. */
  page(at: Vector3, out = new Vector2()): Vector2 {
    const { lens, layout } = this.site;
    const s = lens.scale(at.z);
    const { x, y } = lens.camera.position;
    return out.set(layout.axis[0] + (at.x - x) * s, layout.axis[1] + (y - at.y) * s); // prettier-ignore
  }

  dispose(): void {
    this.shadow.depthTexture?.dispose();
    this.shadow.dispose();
    for (const scene of [this.scene, this.casters])
      scene.traverse((object) => {
        const { geometry, material } = object as { geometry?: { dispose(): void }; material?: { dispose(): void } }; // prettier-ignore
        geometry?.dispose();
        material?.dispose();
      });
    this.renderer.dispose();
  }
}
