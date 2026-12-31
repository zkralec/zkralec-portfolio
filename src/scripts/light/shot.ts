/**
 * A picture as a piece of a project's page. The light builds it, and then points out what matters in it. The one
 * at the top of a page has the title in it too, which the light writes first.
 */
import type { Stage } from './director';
import { build, entry, light, steer, type Script } from './light';
import { createPicture } from './picture';
import { blockOf, extentOf, piece, show, wipe, type Frame } from './piece';
import type { Renderer } from './render';
import type { Place } from './rest';
import { createSpots } from './spots';
import { within } from './view';

/** How long the light takes to write the title. */
const TITLE = 0.36;

export function createShot(renderer: Renderer, stage: Stage, name: string) {
  const made = piece(renderer, name, []);
  const { element } = made;
  const title = element.querySelector<HTMLElement>('[data-ink]');
  if (title) made.blocks.push(blockOf(title, TITLE));
  const plain = { ...made };
  const frame = element.querySelector<HTMLElement>('.frame');
  if (!frame) throw new Error(`"${name}" has no picture`);
  const picture = createPicture(renderer, frame);
  const { laid } = picture;
  const spots = element.querySelector('.mark')
    ? createSpots(renderer, stage, made, element)
    : undefined;

  return Object.assign(made, {
    first: () => plain.first() ?? laid.plan,
    extent: () => extentOf([plain.first(), laid.plan]),
    // The title doesn't have to wait for the picture.
    ready: () => title !== null || picture.ready(),
    asks: () => spots?.asks() ?? false,
    measure() {
      plain.measure();
      picture.measure();
      spots?.measure(picture.box());
    },
    *script(): Script {
      yield* plain.script();
      while (!picture.ready()) steer(within(entry(laid.plan)), yield);
      if (picture.missing()) return;
      yield* build(laid);
      if (spots) yield* spots.point();
    },
    /** Where it points, or else at the end of the last line. */
    rest: (): Place => spots?.rest() ?? made.texts.at(-1)?.end ?? light,
    finish() {
      plain.finish();
      show(laid);
      spots?.complete();
    },
    clear() {
      plain.clear();
      wipe(laid);
      spots?.clear();
    },
    /** The light has left while it drew a line. That's there when the visitor comes back. */
    keep() {
      if (!laid.done) return false;
      spots?.complete();
      return true;
    },
    tick(dt: number, now: number) {
      plain.tick(dt, now);
      if (laid.done) laid.clock += dt;
      spots?.tick(dt);
    },
    draw(look: Frame) {
      plain.draw(look);
      picture.draw(made.color, made.shine, spots?.pointing());
      // With reduced motion everything is finished at once, but a picture still has to arrive.
      if (picture.shown()) spots?.draw(made.color, made.shine);
    },
  });
}
