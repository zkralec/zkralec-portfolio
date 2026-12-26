import {
  BufferAttribute,
  BufferGeometry,
  Color,
  LinearFilter,
  Matrix4,
  Mesh,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import {
  eyeOn,
  sees,
  tabOf,
  type Design,
  type Eye,
  type Matrix,
} from '../../../lib/two-sided-lens';
import { digits, print } from './ink';
import {
  inkMaterial,
  lamp,
  paperGrain,
  side,
  wallMaterials,
  type Side,
} from './light';
import { makeLoop, type LoopState } from './loop';
import type { Label, Machine, Making, Palette } from './machine';
import { makePost, type PostState } from './post';
import { polar, TURN } from './shape';
import { makeSlab, type Slab } from './slab';
import { makeSorter, type SorterState } from './sorter';

/** Everything the scene needs to know to draw one frame. Lengths are design units. */
export interface Moment {
  /** The canvas's top left corner on the screen, from the middle of the place where slabs are held. */
  left: number;
  top: number;
  eye: Eye;
  /** How far behind the screen the wall is: less than 0. */
  wall: number;
  slabs: { matrix: Matrix; near: boolean; tab: number }[];
  loop: LoopState;
  sorter: SorterState;
  post: PostState;
}

const SHADE = 5;

export class View {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly shades = new Scene();
  private readonly camera = new PerspectiveCamera();
  private readonly small = new WebGLRenderTarget(1, 1, {
    format: RedFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  private readonly frame = new Matrix4();
  private readonly flip = new Matrix4();
  private readonly shift = new Matrix4();
  private wall!: ReturnType<typeof wallMaterials> & { meshes: Mesh[] };
  private slabs: Slab[] = [];
  private loop!: Machine<LoopState>;
  private sorter!: Machine<SorterState>;
  private post!: Machine<PostState>;
  private words: Mesh[] = [];
  private ink!: ShaderMaterial;
  private size = { width: 1, height: 1 };

  constructor(
    canvas: HTMLCanvasElement,
    readonly design: Design,
    private readonly palette: Palette,
    private readonly fonts: { slab: string },
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.sortObjects = false;
    this.renderer.autoClear = false;
  }

  async build() {
    const { design, palette, scene } = this;
    const grain = await paperGrain();
    const color = ([r, g, b]: number[]) =>
      new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
    this.ink = inkMaterial(color(palette.ink));
    const making = (): Making & { shared: Side } => ({
      design,
      palette,
      grain,
      shared: side(),
    });

    const [first, second, third] = [making(), making(), making()];
    this.loop = makeLoop(first);
    this.sorter = makeSorter(second);
    this.post = makePost(third);
    this.slabs = [
      makeSlab(first, first.shared, this.loop as Machine<never>),
      makeSlab(second, second.shared, this.sorter as Machine<never>),
      makeSlab(third, third.shared, this.post as Machine<never>),
    ];
    this.number(this.loop);
    this.words = this.slabs.map(({ group, machine }) => {
      scene.add(group);
      const words = new Mesh(
        new PlaneGeometry(design.width, design.height),
        this.ink.clone(),
      );
      words.position.z = design.reading + 0.4;
      words.visible = false;
      machine.group.add(words);
      return words;
    });

    const wall = wallMaterials(grain, color(palette.wall), color(palette.edge));
    wall.uniforms.uShade.value = this.small.texture;
    const meshes = [wall.wall, wall.shadow].map((material) => {
      const mesh = new Mesh(wall.geometry, material);
      mesh.scale.setScalar(9000);
      mesh.frustumCulled = false;
      return mesh;
    });
    scene.add(meshes[0]);
    this.shades.add(meshes[1]);
    this.wall = { ...wall, meshes };
    await Promise.all([
      this.renderer.compileAsync(scene, this.camera),
      this.renderer.compileAsync(this.shades, this.camera),
    ]);
  }

  /** Numbers on a wheel's faces. */
  private number({ faces }: Machine<never> | Machine<LoopState>) {
    if (!faces) return;
    const { mesh, ring, size, height, turned } = faces;
    const count = 6;
    const places = new Float32Array(count * 12);
    const uvs = new Float32Array(count * 8);
    const index: number[] = [];
    for (let k = 0; k < count; k++) {
      const [x, y] = polar(ring, ((k - 0.5) * TURN) / count);
      const upright = ((k + 0.5) * TURN) / count - turned;
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].forEach(([a, b], corner) => {
        const [c, s] = polar(size, upright);
        places.set(
          [x + a * c - b * s, y + a * s + b * c, height + 0.15],
          (k * 4 + corner) * 3,
        );
        uvs.set([(k + (a + 1) / 2) / count, (b + 1) / 2], (k * 4 + corner) * 2);
      });
      index.push(...[0, 1, 2, 0, 2, 3].map((i) => k * 4 + i));
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(places, 3));
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    const material = this.ink.clone();
    material.uniforms.uWords.value = digits(
      count,
      size * 2,
      size > 20 ? 2 : 4,
      this.fonts.slab,
    );
    mesh.add(new Mesh(geometry, material));
  }

  /** Prints what a side says on it, for the turn. */
  print(index: number, face: HTMLElement, scale: number) {
    const { uniforms } = this.words[index].material as ShaderMaterial;
    uniforms.uWords.value?.dispose();
    uniforms.uWords.value = print(face, scale);
    this.renderer.initTexture(uniforms.uWords.value);
  }

  resize(width: number, height: number, unit: number, ratio: number) {
    this.size = { width: width / unit, height: height / unit };
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(
      Math.round(width * ratio),
      Math.round(height * ratio),
      false,
    );
    const { width: w, height: h } = this.renderer.domElement;
    this.small.setSize(Math.ceil(w / SHADE), Math.ceil(h / SHADE));
    this.wall.uniforms.uSize.value.set(w, h);
  }

  /** Where the words on a slab's parts are, for an eye over its back. */
  labels(index: number, matrix: Matrix, eye: Eye): Record<string, Label> {
    const { machine } = this.slabs[index];
    const { thickness } = this.design;
    return machine.labels(eyeOn(matrix, eye, 'back', thickness));
  }

  /** `words` says for each slab whether its print is needed: the page's own text is there at rest. */
  draw(moment: Moment, words: boolean[]) {
    const { design, camera, renderer, scene, wall } = this;
    const { left, top, eye } = moment;
    const near = eye.distance * 0.3;
    const scale = near / eye.distance;
    camera.position.set(eye.x, eye.y, eye.distance);
    camera.projectionMatrix.makePerspective(
      (left - eye.x) * scale,
      (left + this.size.width - eye.x) * scale,
      (top - eye.y) * scale,
      (top - this.size.height - eye.y) * scale,
      near,
      eye.distance + 2400,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    if (moment.slabs[0].near) this.loop.set(moment.loop);
    if (moment.slabs[1].near) this.sorter.set(moment.sorter);
    if (moment.slabs[2].near) this.post.set(moment.post);
    this.slabs.forEach((slab, index) => {
      const { matrix, near, tab } = moment.slabs[index];
      this.pose(slab, matrix, near, tab, eye, words[index], index);
    });
    for (const { position } of wall.meshes) position.z = moment.wall;
    wall.uniforms.uView.value.set(
      Math.max(design.width + 112, this.size.width),
      design.height + 126,
    );

    renderer.setRenderTarget(this.small);
    renderer.render(this.shades, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
  }

  private pose(
    { group, front, back, tab, shown, machine }: Slab,
    matrix: Matrix,
    near: boolean,
    out: number,
    eye: Eye,
    words: boolean,
    index: number,
  ) {
    const { design, wall, frame, flip, shift } = this;
    const { thickness, height, width } = design;
    group.visible = near;
    const box = wall.uniforms.uHalf.value[index] as Vector3;
    box.set(near ? width / 2 : 0, height / 2, thickness / 2);
    if (!near) return;
    group.matrix.fromArray(matrix);
    group.matrixWorldNeedsUpdate = true;
    const inverse = wall.uniforms.uInverse.value[index] as Matrix4;
    inverse.copy(group.matrix).invert();

    // The board is lit in the frame of whichever side has the lamp in front of it.
    shift.makeTranslation(0, 0, -thickness / 2);
    flip.makeRotationY(Math.PI);
    back.uFrame.value.copy(shift).multiply(flip).multiply(inverse);
    back.uLamp.value.copy(lamp).applyMatrix4(back.uFrame.value);
    frame.copy(shift).multiply(inverse);
    front.uLamp.value.copy(lamp).applyMatrix4(frame);
    if (front.uLamp.value.z > -thickness / 2) front.uFrame.value.copy(frame);
    else {
      front.uFrame.value.copy(back.uFrame.value);
      front.uLamp.value.copy(back.uLamp.value);
    }

    tab.position.y = (1 - out) * tabOf(design).pulled;
    const rear = sees(matrix, eye, 'back', thickness);
    for (const { mesh, move } of shown) {
      mesh.visible = !rear;
      if (!rear) move?.(mesh);
    }
    for (const part of machine.group.children)
      part.visible = rear || machine.outside.includes(part as Mesh);
    this.words[index].visible = rear && words;
  }

  get lost() {
    return this.renderer.getContext().isContextLost();
  }

  /** The canvas goes away as well, so its context does, with every buffer and texture in it. */
  dispose() {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
