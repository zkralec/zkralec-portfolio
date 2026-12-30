/**
 * Ticket Triage, "next ticket". People write tickets the way they talk. The light reads all of it, and the
 * one useful sentence grows between the others. One ticket has nothing in it to go by, so it asks.
 */
import type { Stage } from '../director';
import { build, entry, light, wait, type Script } from '../light';
import {
  blockOf,
  endOf,
  extentOf,
  find,
  measure,
  block,
  piece,
  show,
  type Block,
  type Frame,
} from '../piece';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { within } from '../view';
import {
  createDesk,
  DIM,
  dotOf,
  HURRY,
  partsOf,
  sceneOf,
  type Scene,
} from './desk';

export function createNext(renderer: Renderer, stage: Stage) {
  const words = block('triage', 'words', 0.34);
  const button = find<HTMLButtonElement>('[data-next]');
  const more = blockOf(find('[data-next-line]'), 0.1);
  const status = find('[data-heard]');
  const scenes = [
    ...find('[data-tickets]').querySelectorAll<HTMLElement>('[data-scene]'),
  ].map(sceneOf);
  const made = piece(renderer, 'triage', [words, more]);
  const desk = createDesk(renderer, made);
  let scene = scenes[0];

  function enter(next: Scene) {
    scene = next;
    for (const each of scenes)
      each.element.toggleAttribute('data-on', each === scene);
    if (!scene.known) desk.learn(scene);
    desk.fresh(partsOf(scene));
    made.blocks = [words, more, ...partsOf(scene)];
    stage.learn(made);
  }
  const pairs = ({ list, last }: Scene) =>
    list.map((from, i): [Block, Block] => [from, last[i]]);

  function* tell(): Script {
    const { list, last, decided, team, asks } = scene;
    for (const each of [...list].reverse()) yield* build(each, HURRY);
    yield* desk.read(list, DIM, 5600);
    if (team && decided >= 0) {
      const others = pairs(scene).filter((_, i) => i !== decided);
      yield* desk.carry(list[decided], last[decided], others);
      yield* desk.run(() => within(entry(team.plan)));
      yield* build(team);
    } else if (asks) {
      // Nothing to go by. It has another look, to be sure.
      yield* wait(0.16);
      yield* desk.glance(list);
      yield* wait(0.24);
      yield* desk.shift(pairs(scene), () => within(entry(asks.plan)));
      yield* build(asks);
    }
  }
  /** All of it there, as it ends up. */
  function settle() {
    desk.clear();
    desk.fresh(partsOf(scene));
    scene.last.forEach((each, i) => desk.put(each, i === scene.decided));
    for (const each of [scene.team, scene.asks]) if (each) show(each);
  }

  button.addEventListener('click', () => {
    if (!stage.here(made) || made.state !== 'built') return;
    const before = partsOf(scene);
    desk.hold(before);
    enter(scenes[(scenes.indexOf(scene) + 1) % scenes.length]);
    const { element, team, asks } = scene;
    const says = [...element.querySelectorAll('[data-says]')]
      .map((each) => each.textContent?.trim())
      .join(' ');
    status.textContent = team
      ? `${says} That goes to ${team.element.textContent?.trim()}.`
      : `${says} It asks: ${asks?.element.textContent?.trim()}`;
    desk.leave(before);
    if (stage.still.matches) settle();
    else stage.perform(made, tell());
  });

  return Object.assign(made, {
    first: () => words.plan,
    extent: () => extentOf(made.blocks.map((each) => each.plan)),
    measure() {
      measure(renderer, words);
      measure(renderer, more);
      for (const each of scenes) each.known = false;
      const shown = made.state === 'built';
      if (!shown) enter(scene);
      else {
        desk.learn(scene);
        settle();
      }
    },
    *script(): Script {
      yield* build(words);
      yield* build(more, 1.8);
      yield* tell();
    },
    finish() {
      show(words);
      show(more);
      settle();
    },
    clear() {
      desk.clear();
      desk.fresh([words, more]);
      // However far someone got, it starts with the first one.
      if (scene === scenes[0]) desk.fresh(partsOf(scene));
      else enter(scenes[0]);
      status.textContent = '';
    },
    /** What the light was in the middle of is there when the visitor comes back. */
    keep() {
      if (made.state !== 'built') return false;
      settle();
      return true;
    },
    rest: (): Place => {
      const { team, asks } = scene;
      return team ? endOf(team) : asks ? dotOf(asks) : light;
    },
    /** It waits for the answer as the question mark's own dot. */
    lead: () =>
      scene.asks?.done && !stage.busy() ? dotOf(scene.asks) : undefined,
    tick(dt: number) {
      for (const each of made.blocks) if (each.done) each.clock += dt;
      desk.tick(dt);
      // The next one's letters, while there's nothing else to do.
      const { vx, vy } = light;
      if (made.state !== 'built' || stage.busy() || Math.hypot(vx, vy) > 8)
        return;
      const next = scenes[(scenes.indexOf(scene) + 1) % scenes.length];
      if (!next.known) desk.learn(next);
    },
    draw: (frame: Frame) => desk.draw(made.blocks, frame),
  });
}
