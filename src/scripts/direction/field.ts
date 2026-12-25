// Draws /lab/direction with WebGL2, in three steps a frame. Every particle adds its light to a canvas of
// plain numbers: what is in focus at full size, what isn't at a quarter of it, where a large soft blur
// costs next to nothing. That light is halved again and again and added back up, which is the glow. The
// last step turns light into color (shaders.ts).
import { PLAIT, type Path } from '../../lib/direction-path';
import {
  FORM_STRIDE,
  STRIDE,
  type FieldData,
  type ParticleSet,
} from './messages';
import {
  downFragment,
  finishFragment,
  fullVertex,
  strokeFragment,
  strokeVertex,
  upFragment,
  type Variant,
} from './shaders';

type Values = number | readonly number[] | Float32Array;
/** Uniforms by name. A matrix has nine values. */
export type Uniforms = Record<string, Values>;

/** A heading whose letters are part of the scene. */
export interface Letters {
  /** Left, top, width and height on the page, in CSS pixels. */
  box: [number, number, number, number];
  /** White letters on nothing. */
  picture: HTMLCanvasElement;
}

const NOWHERE: Letters['box'] = [0, -1e6, 1, 1];

export interface Look {
  /** Everything a frame needs to know, for the strokes and for the last step. */
  strokes: Uniforms;
  finish: Uniforms;
  /** Nothing is out of focus: skip that step. */
  allSharp?: boolean;
  chart?: boolean;
}

export interface Field {
  setPath(path: Path): void;
  setModel(form: ArrayBuffer | undefined): void;
  setLetters(letters: Letters[]): void;
  /** CSS pixels, canvas pixels per CSS pixel, and the share of all lines to draw. */
  fit(width: number, height: number, ratio: number, detail: number): void;
  draw(look: Look): void;
  dispose(): void;
}

class Program {
  readonly program: WebGLProgram;
  private readonly gl: WebGL2RenderingContext;
  private readonly places = new Map<
    string,
    { at: WebGLUniformLocation; type: number } | undefined
  >();

  constructor(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    this.gl = gl;
    const program = gl.createProgram();
    this.program = program;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
  }

  /** Throws if it didn't compile. Asked only once everything has been started, so nothing waits twice. */
  check() {
    const { gl, program } = this;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const [log] = (gl.getAttachedShaders(program) ?? [])
        .map((shader) => gl.getShaderInfoLog(shader))
        .filter(Boolean);
      throw new Error(`Shader: ${log ?? gl.getProgramInfoLog(program)}`);
    }
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const { name, type } = gl.getActiveUniform(program, i)!;
      this.places.set(name.replace('[0]', ''), {
        at: gl.getUniformLocation(program, name)!,
        type,
      });
    }
  }

  use(uniforms: Uniforms) {
    this.gl.useProgram(this.program);
    this.set(uniforms);
  }

  set(uniforms: Uniforms) {
    const { gl } = this;
    for (const [name, value] of Object.entries(uniforms)) {
      const place = this.places.get(name);
      if (!place) continue;
      const list = typeof value === 'number' ? [value] : value;
      const { at, type } = place;
      if (type === gl.FLOAT) gl.uniform1fv(at, list);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, list);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, list);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, list);
      else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(at, false, list);
      else gl.uniform1iv(at, list);
    }
  }
}

interface Target {
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
  width: number;
  height: number;
}

/** How many times the light is halved for the glow. */
const LEVELS = 6;
/** The coarse canvas for what is out of focus is this many times smaller. */
const COARSE = 4;
/** What each level of the glow counts for, from the finest. */
const SHARES = [0.55, 0.75, 0.9, 1, 1.1, 1.1];

/** Throws if the browser won't give the canvas what it needs. */
export function createField(
  canvas: HTMLCanvasElement,
  data: FieldData,
  kind: Omit<Variant, 'threads'>,
): Field {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('No WebGL2');
  // Light is added up in half floats.
  if (
    !gl.getExtension('EXT_color_buffer_float') &&
    !gl.getExtension('EXT_color_buffer_half_float')
  )
    throw new Error('No float canvas');
  const variant = { ...kind, threads: data.threads.length };
  const strokes = new Program(
    gl,
    strokeVertex(variant),
    strokeFragment(variant),
  );
  const down = new Program(gl, fullVertex, downFragment);
  const up = new Program(gl, fullVertex, upFragment);
  const finish = new Program(gl, fullVertex, finishFragment(variant));
  for (const program of [strokes, down, up, finish]) program.check();

  const buffers: WebGLBuffer[] = [];
  const attributes = (
    stride: number,
    list: [number, number, number, boolean?][],
  ) => {
    let at = 0;
    for (const [location, size, type, plain] of list) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, type, !plain, stride, at);
      at += size * (type === gl.UNSIGNED_BYTE ? 1 : 2);
    }
  };
  const buffer = (values: ArrayBuffer) => {
    const made = gl.createBuffer();
    buffers.push(made);
    gl.bindBuffer(gl.ARRAY_BUFFER, made);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    return made;
  };
  const upload = (set: ParticleSet) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    buffer(set.data);
    attributes(STRIDE, [
      [0, 1, gl.UNSIGNED_SHORT],
      [1, 1, gl.SHORT],
      [2, 2, gl.UNSIGNED_SHORT],
      [3, 4, gl.UNSIGNED_BYTE],
      [4, 2, gl.UNSIGNED_BYTE],
    ]);
    return { array, count: set.count };
  };
  const sets = {
    lines: upload(data.lines),
    stars: upload(data.stars),
    pens: upload(data.pens),
    model: upload(data.model),
  };
  let formed: WebGLBuffer | undefined;
  const nothing = gl.createVertexArray();

  const texture = (filter: number) => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, filter],
      [gl.TEXTURE_MAG_FILTER, filter],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    return made;
  };
  const route = texture(gl.NEAREST);
  /** The letters of a heading, or an empty picture somewhere far off the page. */
  const word = (picture?: HTMLCanvasElement, box = NOWHERE) => {
    const made = texture(gl.LINEAR);
    const as = [gl.RED, gl.UNSIGNED_BYTE] as const;
    if (picture) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ...as, picture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    } else
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, ...as, new Uint8Array(1));
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    return { texture: made, box };
  };
  let words = [word(), word()];
  /** The two headings nearest to a stretch of the page. */
  const nearest = (top: number, height: number) => {
    const away = ({ box }: (typeof words)[0]) =>
      Math.max(0, box[1] - top - height, top - box[1] - box[3]);
    return [...words].sort((a, b) => away(a) - away(b)).slice(0, 2);
  };

  let targets:
    | { sharp: Target; soft: Target; halves: Target[]; sums: Target[] }
    | undefined;
  const target = (width: number, height: number): Target => {
    const made = texture(gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      made,
      0,
    );
    return { texture: made, frame, width, height };
  };
  const release = () => {
    if (!targets) return;
    for (const { texture: each, frame } of [
      targets.sharp,
      targets.soft,
      ...targets.halves,
      ...targets.sums,
    ]) {
      gl.deleteTexture(each);
      gl.deleteFramebuffer(frame);
    }
    targets = undefined;
  };
  const into = (to?: Target) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null);
    gl.viewport(0, 0, to?.width ?? canvas.width, to?.height ?? canvas.height);
  };
  const read = (unit: number, from: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, from);
  };
  const full = () => {
    gl.bindVertexArray(nothing);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  let size = { width: 1, height: 1, ratio: 1, detail: 1 };
  let routed = false;
  gl.clearColor(0, 0, 0, 0);
  gl.blendFunc(gl.ONE, gl.ONE);

  return {
    setPath(path) {
      const { count, step, points, sides } = path;
      const { half, ease, braid, turned, gain, water } = path;
      const texels = new Float32Array(count * 16);
      for (let i = 0; i < count; i++) {
        texels.set(points.subarray(i * 3, i * 3 + 3), i * 4);
        texels[i * 4 + 3] = half[i];
        texels.set(sides.subarray(i * 3, i * 3 + 3), (count + i) * 4);
        texels[(count + i) * 4 + 3] = ease[i];
        texels.set([braid[i], turned[i], gain[i], 0], (2 * count + i) * 4);
        if (water)
          texels.set([water.down[i], water.along[i]], (3 * count + i) * 4);
      }
      read(0, route);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        count,
        4,
        0,
        gl.RGBA,
        gl.FLOAT,
        texels,
      );
      strokes.use({
        track: [step, count - 1, path.unit, path.usual * PLAIT],
        leaves: path.leaves,
        every: water?.every ?? 1,
      });
      routed = true;
    },

    setModel(form) {
      gl.bindVertexArray(sets.model.array);
      if (formed) gl.deleteBuffer(formed);
      formed = undefined;
      for (const location of [5, 6]) gl.disableVertexAttribArray(location);
      if (!form) return;
      formed = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, formed);
      gl.bufferData(gl.ARRAY_BUFFER, form, gl.STATIC_DRAW);
      attributes(FORM_STRIDE, [
        [5, 3, gl.SHORT],
        [6, 2, gl.UNSIGNED_BYTE],
      ]);
    },

    setLetters(letters) {
      for (const { texture: each } of words) gl.deleteTexture(each);
      gl.activeTexture(gl.TEXTURE0);
      words = letters.map(({ picture, box }) => word(picture, box));
      while (words.length < 2) words.push(word());
    },

    fit(width, height, ratio, detail) {
      size = { width, height, ratio, detail };
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (canvas.width === w && canvas.height === h && targets) return;
      canvas.width = w;
      canvas.height = h;
      release();
      const by = (n: number) =>
        target(Math.max(1, Math.round(w / n)), Math.max(1, Math.round(h / n)));
      targets = {
        sharp: by(1),
        soft: by(COARSE),
        halves: Array.from({ length: LEVELS }, (_, i) => by(2 ** (i + 1))),
        sums: Array.from({ length: LEVELS - 1 }, (_, i) => by(2 ** (i + 1))),
      };
    },

    draw(look) {
      if (!targets || !routed) return;
      const { sharp, soft, halves, sums } = targets;
      const { width, height, ratio, detail } = size;

      const top = (look.finish.page as number[])[0];
      const near = nearest(top, height);
      const wordsAt = near.flatMap(({ box }) => box);

      // The light itself.
      strokes.use({
        ...look.strokes,
        screen: [width, height],
        route: 0,
        words: [1, 2],
        wordsAt,
      });
      read(0, route);
      near.forEach(({ texture: each }, i) => read(1 + i, each));
      gl.enable(gl.BLEND);
      const some = (
        set: { array: WebGLVertexArrayObject; count: number },
        part: number,
        share = detail,
      ) => {
        gl.bindVertexArray(set.array);
        strokes.set({ part });
        gl.drawArrays(gl.POINTS, 0, Math.ceil(set.count * share));
      };
      for (const [layer, to] of [sharp, soft].entries()) {
        into(to);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (layer && look.allSharp) continue;
        const scale = layer ? ratio / COARSE : ratio;
        strokes.set({ layer, ratio: scale, page: [top, scale, height] });
        for (const mirror of kind.water ? [1, 0] : [0]) {
          strokes.set({ mirror });
          // Half the lines do for a reflection, and a quarter where it's soft: the shader makes up for it.
          const share = mirror ? detail / (layer ? 4 : 2) : detail;
          some(sets.lines, 0, share);
          some(sets.model, 2, share);
          some(sets.stars, 1, 1);
          if (kind.chart) some(sets.pens, 3, 1);
        }
      }
      gl.disable(gl.BLEND);

      // The glow: half the size again and again, then back up.
      let from = sharp;
      halves.forEach((to, i) => {
        into(to);
        down.use({ from: 0, texel: [1 / from.width, 1 / from.height] });
        read(0, from.texture);
        full();
        if (2 ** (i + 1) === COARSE && !look.allSharp) {
          // What is out of focus joins here.
          gl.enable(gl.BLEND);
          down.set({ texel: [0, 0] });
          read(0, soft.texture);
          full();
          gl.disable(gl.BLEND);
        }
        from = to;
      });
      for (let i = sums.length - 1; i >= 1; i--) {
        const to = sums[i];
        into(to);
        up.use({
          from: 0,
          level: 1,
          texel: [1 / from.width, 1 / from.height],
          shares: [SHARES[i], i === sums.length - 1 ? SHARES[i + 1] : 1],
        });
        read(0, from.texture);
        read(1, halves[i].texture);
        full();
        from = to;
      }

      into();
      finish.use({
        ...look.finish,
        sharp: 0,
        soft: 1,
        halo: 2,
        words: [3, 4],
        wordsAt,
      });
      read(0, sharp.texture);
      read(1, soft.texture);
      read(2, from.texture);
      near.forEach(({ texture: each }, i) => read(3 + i, each));
      full();
    },

    dispose() {
      release();
      for (const each of buffers) gl.deleteBuffer(each);
      if (formed) gl.deleteBuffer(formed);
      for (const each of [route, ...words.map(({ texture: made }) => made)])
        gl.deleteTexture(each);
      for (const { array } of Object.values(sets)) gl.deleteVertexArray(array);
      gl.deleteVertexArray(nothing);
      for (const { program } of [strokes, down, up, finish])
        gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
