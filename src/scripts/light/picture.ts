/**
 * A picture on a project's page, which the light builds from the bottom up. A screenshot gets the project's
 * color, dark where the screen was light, with its small text the brightest there is. The project's own pictures
 * keep their colors, and where they're clear the page stays black.
 */
import { CURVE, FLOOR, GRAY, KNEE, LEFT } from '../../lib/lit';
import type { Build } from './light';
import { plan } from './path';
import { BOX_VERTEX, flat, UNEASE, type Color, type Renderer } from './render';
import type { Box } from './rest';
import { view } from './view';

/** How long the light takes to build one. */
const SECONDS = 1.9;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uShot;
uniform vec4 uBox;
uniform vec2 uLevels;  // what becomes black, and what white
uniform float uLight;  // 1: the screenshot is light, so dark and light trade places
uniform float uOwn;    // 1: it keeps its own colors
uniform float uFoot, uReach, uClock, uShine, uDim;
uniform int uCount;
uniform vec4 uPass[64];
uniform vec4 uSpots[3]; // what the light points out: left, top, right, bottom
uniform vec3 uKept;     // and how much of each stays as bright as it is while the rest dims
uniform vec3 uColor, uHot, uGround;
in vec2 vAt;
in vec2 vUv;
out vec4 color;
${UNEASE}
/** Between its pixels it stays sharp, where a plain mix would blur small text (Catmull-Rom, in five looks). */
vec4 shot(vec2 uv) {
  vec2 size = vec2(textureSize(uShot, 0));
  vec2 at = uv * size;
  vec2 mid = floor(at - .5) + .5;
  vec2 f = at - mid;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f));
  vec2 w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f));
  vec2 w3 = f * f * (-.5 + .5 * f);
  vec2 w = w1 + w2;
  vec2 a = (mid - 1.) / size, b = (mid + w2 / w) / size, c = (mid + 2.) / size;
  float up = w.x * w0.y, left = w0.x * w.y, here = w.x * w.y, right = w3.x * w.y, down = w.x * w3.y;
  vec4 sum = texture(uShot, vec2(b.x, a.y)) * up + texture(uShot, vec2(a.x, b.y)) * left
    + texture(uShot, b) * here + texture(uShot, vec2(c.x, b.y)) * right + texture(uShot, vec2(b.x, c.y)) * down;
  return clamp(sum / (up + left + here + right + down), 0., 1.);
}
void main() {
  int i = clamp(int((uFoot - vAt.y) / uReach), 0, uCount - 1);
  float old = since(uPass[i], uClock, vAt.x);
  if (old < 0.) discard;
  // What's clear is black in it already.
  vec4 real = shot(vUv);
  float value;
  vec3 c;
  if (uOwn > .5) {
    c = real.rgb;
    value = min(1., max(c.r, max(c.g, c.b)) * 1.5);
  } else {
    // Between two parts of a picture it's clear. The edge there is half clear, and not half dark.
    value = dot(real.rgb / max(real.a, .004), vec3(${GRAY.join(', ')}));
    value = mix(value, 1. - value, uLight);
    value = clamp((value - uLevels.x) / (uLevels.y - uLevels.x), 0., 1.);
    value = (${FLOOR} + ${1 - FLOOR} * pow(value, ${CURVE})) * real.a;
    c = mix(uColor * min(1., value / ${KNEE}), mix(vec3(1.), uColor, ${LEFT}), max(0., value - ${KNEE}) / ${1 - KNEE});
  }
  // Fresh from the light it's white-hot, the text most of all.
  float heat = exp(-old / .26);
  c = mix(c, uHot * (.16 * (1. - uOwn) * real.a + (.84 + .16 * uOwn) * value), smoothstep(.03, .7, heat));
  // One dark px in three.
  c = mix(c, uGround, .35 * step(fract((vAt.y - uBox.y) / 3.), .3333));
  float kept = 0.;
  for (int k = 0; k < 3; k++) {
    vec2 inside = step(uSpots[k].xy, vAt) * step(vAt, uSpots[k].zw);
    kept = max(kept, inside.x * inside.y * uKept[k]);
  }
  color = vec4(c * uShine * (1. - uDim * (1. - kept)), 1.);
}`;

const shaders = new WeakMap<Renderer, ReturnType<Renderer['program']>>();

/** What the light points out in a picture, while it's drawn. */
export interface Pointing {
  boxes: Box[];
  /** 0 to 1 for each: how much of it stays bright. */
  kept: number[];
  /** 0 to 1: how much darker the rest is. */
  dim: number;
}

export function createPicture(renderer: Renderer, frame: HTMLElement) {
  const { gl } = renderer;
  const image = frame.querySelector('img');
  if (!image) throw new Error('A frame needs a picture');
  const { shot, levels = '0 1' } = frame.dataset;
  const [low, high] = levels.split(' ').map(Number);
  const laid: Build = { clock: -1, done: false };
  let box: Box = { left: 0, right: 0, top: 0, bottom: 0 };
  let texture: WebGLTexture | null = null;
  /** Which picture is on the graphics card or on its way there, and at what size. */
  let wanted = '';
  let missing = false;

  /** Puts the picture on the graphics card. One that's shown smaller than it is gets resized first. */
  async function load() {
    if (!image?.complete || !image.currentSrc) return;
    const { naturalWidth, naturalHeight, currentSrc } = image;
    if (naturalWidth === 0) {
      // It didn't arrive. Its alt text shows instead.
      missing = true;
      frame.dataset.missing = '';
      return;
    }
    // It often arrives before the light knows where on the page it goes.
    const columns = Math.round(frame.offsetWidth * view.density);
    const rows = Math.round(frame.offsetHeight * view.density);
    const smaller = columns < naturalWidth;
    const key = `${currentSrc} ${smaller ? columns : 'whole'}`;
    if (columns < 1 || key === wanted) return;
    wanted = key;
    const picture = await createImageBitmap(image, {
      resizeWidth: smaller ? columns : naturalWidth,
      resizeHeight: smaller ? rows : naturalHeight,
      resizeQuality: 'high',
      premultiplyAlpha: 'premultiply',
    });
    if (key === wanted) {
      texture ??= gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        picture,
      );
      for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    }
    picture.close();
  }
  for (const event of ['load', 'error'])
    image.addEventListener(event, () => void load());

  return {
    laid,
    box: () => box,
    /** It's here, or it won't come. */
    ready: () => texture !== null || missing,
    missing: () => missing,
    shown: () => texture !== null && !missing,
    measure() {
      const place = frame.getBoundingClientRect();
      const snap = (value: number) =>
        Math.round(value * view.density) / view.density;
      box = {
        left: snap(place.left + scrollX),
        right: snap(place.right + scrollX),
        top: snap(place.top + scrollY),
        bottom: snap(place.bottom + scrollY),
      };
      laid.plan = plan(
        {
          top: box.top,
          bottom: box.bottom,
          ink: () => [box.left, box.right],
        },
        SECONDS,
      );
      void load();
    },
    draw(tone: Color, shine: number, points?: Pointing) {
      if (!texture || !laid.plan || laid.clock < 0) return;
      if (box.top > view.scroll + view.height || box.bottom < view.scroll)
        return;
      let shader = shaders.get(renderer);
      if (!shader)
        shaders.set(
          renderer,
          (shader = renderer.program(BOX_VERTEX, FRAGMENT)),
        );
      shader.use();
      const { at } = shader;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at('uShot'), 0);
      gl.uniform4f(
        at('uBox'),
        box.left,
        box.top,
        box.right - box.left,
        box.bottom - box.top,
      );
      gl.uniform2f(at('uLevels'), low, high);
      gl.uniform1f(at('uLight'), shot === 'light' ? 1 : 0);
      gl.uniform1f(at('uOwn'), shot ? 0 : 1);
      gl.uniform1f(at('uFoot'), laid.plan.foot);
      gl.uniform1f(at('uReach'), laid.plan.reach);
      gl.uniform1i(at('uCount'), laid.plan.passes.length);
      gl.uniform4fv(at('uPass'), flat(laid.plan.passes, 64));
      gl.uniform1f(at('uClock'), laid.clock);
      gl.uniform1f(at('uShine'), shine);
      const { boxes = [], kept = [], dim = 0 } = points ?? {};
      const places = new Float32Array(12);
      boxes.forEach(({ left, top, right, bottom }, i) =>
        places.set([left, top, right, bottom], i * 4),
      );
      gl.uniform4fv(at('uSpots'), places);
      gl.uniform3f(at('uKept'), kept[0] ?? 0, kept[1] ?? 0, kept[2] ?? 0);
      gl.uniform1f(at('uDim'), dim);
      gl.uniform3f(at('uColor'), ...tone);
      gl.uniform3f(at('uHot'), ...renderer.hot);
      gl.uniform3f(at('uGround'), ...renderer.ground());
      renderer.quad(at);
    },
  };
}
export type Picture = ReturnType<typeof createPicture>;
