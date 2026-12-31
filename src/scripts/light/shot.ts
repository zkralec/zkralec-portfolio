/**
 * A screenshot of a project. The light builds it from the bottom up in the project's color, dark where the
 * screen was light, with its small text the brightest there is. Where the light goes over it after that, the
 * original shows in a soft circle around it: under the mouse, or for as long as a finger holds still on it.
 */
import { CURVE, FLOOR, GRAY, KNEE, LEFT } from '../../lib/lit';
import type { Stage } from './director';
import { build, light, type Build, type Script } from './light';
import { plan } from './path';
import {
  block,
  does,
  extentOf,
  find,
  piece,
  show,
  wipe,
  type Frame,
} from './piece';
import { BOX_VERTEX, flat, UNEASE, type Renderer } from './render';
import type { Box, Place } from './rest';
import { view } from './view';

/** How long the light takes to build one. */
const SECONDS = 1.9;
/** How far around the light the original shows: this many px, or this share of the picture's width if that's less. */
const AROUND = 150;
const SHARE = 0.3;
/** How bright the original is. */
const BRIGHT = 0.8;
/** A finger that stays this long wants to see it. Until then it may be scrolling. */
const HOLDS = 0.11;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uShot;
uniform vec4 uBox;
uniform vec2 uLevels;  // what becomes black, and what white
uniform float uLight;  // 1: the screenshot is light, so dark and light trade places
uniform float uFoot, uReach, uClock, uShine, uAround;
uniform int uCount;
uniform vec4 uPass[64];
uniform vec3 uColor, uHot, uGround, uAt;
in vec2 vAt;
in vec2 vUv;
out vec4 color;
${UNEASE}
/** Between its pixels it stays sharp, where a plain mix would blur small text (Catmull-Rom, in five looks). */
vec3 shot(vec2 uv) {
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
  vec4 sum = vec4(texture(uShot, vec2(b.x, a.y)).rgb, 1.) * w.x * w0.y
    + vec4(texture(uShot, vec2(a.x, b.y)).rgb, 1.) * w0.x * w.y
    + vec4(texture(uShot, b).rgb, 1.) * w.x * w.y
    + vec4(texture(uShot, vec2(c.x, b.y)).rgb, 1.) * w3.x * w.y
    + vec4(texture(uShot, vec2(b.x, c.y)).rgb, 1.) * w.x * w3.y;
  return clamp(sum.rgb / sum.a, 0., 1.);
}
void main() {
  int i = clamp(int((uFoot - vAt.y) / uReach), 0, uCount - 1);
  float old = since(uPass[i], uClock, vAt.x);
  if (old < 0.) discard;
  vec3 real = shot(vUv);
  float value = dot(real, vec3(${GRAY.join(', ')}));
  value = mix(value, 1. - value, uLight);
  value = clamp((value - uLevels.x) / (uLevels.y - uLevels.x), 0., 1.);
  value = ${FLOOR} + ${1 - FLOOR} * pow(value, ${CURVE});
  vec3 c = mix(uColor * min(1., value / ${KNEE}), mix(vec3(1.), uColor, ${LEFT}), max(0., value - ${KNEE}) / ${1 - KNEE});
  // Fresh from the light it's white-hot, the text most of all.
  float heat = exp(-old / .26);
  c = mix(c, uHot * (.16 + .84 * value), smoothstep(.03, .7, heat));
  // One dark px in three.
  c = mix(c, uGround, .35 * step(fract((vAt.y - uBox.y) / 3.), .3333));
  // Around the light it's the original.
  if (uAround > 1.) {
    float open = 1. - smoothstep(uAround * .62, uAround, distance(vAt, uAt.xy));
    c = mix(c, real * ${BRIGHT}, open);
  }
  color = vec4(c * uShine, 1.);
}`;

const shaders = new WeakMap<Renderer, ReturnType<Renderer['program']>>();

export function createShot(renderer: Renderer, stage: Stage, name: string) {
  const { gl } = renderer;
  const words = block(name, 'words', 0.36);
  const made = piece(renderer, name, [words]);
  const plain = { ...made };
  const frame = find(`[data-piece='${name}'] [data-shot]`);
  const image = find<HTMLImageElement>(`[data-piece='${name}'] img`);
  const [low, high] = (frame.dataset.levels ?? '0 1').split(' ').map(Number);
  const laid: Build = { clock: -1, done: false };
  let box: Box = { left: 0, right: 0, top: 0, bottom: 0 };
  let texture: WebGLTexture | null = null;
  /** Which picture is on the graphics card or on its way there, and at what size. */
  let wanted = '';
  let missing = false;

  /** Someone's mouse is on it, or a finger, and for how long. */
  let over = false;
  let held = -1;
  const at: Place = { x: 0, y: 0 };
  let around = 0;

  /** Puts the picture on the graphics card. One that's shown smaller than it is gets resized first. */
  async function load() {
    if (!image.complete || !image.currentSrc) return;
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
    const picture = await createImageBitmap(
      image,
      smaller
        ? { resizeWidth: columns, resizeHeight: rows, resizeQuality: 'high' }
        : { resizeWidth: naturalWidth, resizeHeight: naturalHeight },
    );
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

  const follow = (event: PointerEvent) => {
    at.x = event.clientX;
    at.y = event.clientY;
  };
  frame.addEventListener('pointerenter', (event) => {
    follow(event);
    over = event.pointerType === 'mouse';
  });
  frame.addEventListener('pointermove', follow);
  frame.addEventListener('pointerdown', (event) => {
    follow(event);
    if (event.pointerType !== 'mouse') held = 0;
  });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave'] as const)
    frame.addEventListener(event, ({ pointerType }) => {
      held = -1;
      if (event === 'pointerleave' || pointerType !== 'mouse') over = false;
    });

  return Object.assign(made, {
    extent: () => extentOf([words.plan, laid.plan]),
    ready: () => texture !== null || missing,
    asks: () => over,
    measure() {
      plain.measure();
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
    *script(): Script {
      yield* plain.script();
      yield* build(laid);
    },
    /** At its corner. */
    rest: (): Place => ({
      x: box.right,
      y: box.bottom + (box.bottom - box.top) * 0.03,
    }),
    lead: () =>
      over ? { x: at.x + scrollX, y: at.y + view.scroll } : undefined,
    finish() {
      plain.finish();
      show(laid);
    },
    clear() {
      plain.clear();
      wipe(laid);
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      if (laid.done) laid.clock += dt;
      if (held >= 0) {
        held += dt;
        over ||= held > HOLDS;
      }
      const shows = over && made.state === 'built';
      does(frame, shows ? 'shows the original' : 'rests');
      const wants = shows
        ? Math.min(AROUND, (box.right - box.left) * SHARE)
        : 0;
      around +=
        (wants - around) * (stage.still.matches ? 1 : 1 - Math.exp(-dt * 9));
    },
    draw(look: Frame) {
      plain.draw(look);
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
      gl.uniform1f(at('uLight'), frame.dataset.shot === 'light' ? 1 : 0);
      gl.uniform1f(at('uFoot'), laid.plan.foot);
      gl.uniform1f(at('uReach'), laid.plan.reach);
      gl.uniform1i(at('uCount'), laid.plan.passes.length);
      gl.uniform4fv(at('uPass'), flat(laid.plan.passes, 64));
      gl.uniform1f(at('uClock'), laid.clock);
      gl.uniform1f(at('uShine'), made.shine);
      gl.uniform1f(at('uAround'), around);
      gl.uniform3f(at('uColor'), ...made.color);
      gl.uniform3f(at('uHot'), ...renderer.hot);
      gl.uniform3f(at('uGround'), ...renderer.ground());
      gl.uniform3f(at('uAt'), light.x, light.y, 0);
      renderer.quad(at);
    },
  });
}
