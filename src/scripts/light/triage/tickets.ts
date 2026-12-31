/**
 * Ticket Triage. People write tickets the way they talk. The light reads all of it, the one sentence that
 * decides it grows between the others, and the light runs on to a team's name. One ticket has nothing in it
 * to go by, so it asks. The first ticket's opening words can be swapped, and then it thinks again.
 */
import type { Stage } from '../director';
import { build, entry, light, wait, type Script } from '../light';
import {
  block,
  blockOf,
  endOf,
  extentOf,
  find,
  measure,
  piece,
  show,
  wipe,
  type Block,
  type Frame,
} from '../piece';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { within } from '../view';
import { createVoice } from '../voice';
import { createDesk, dotOf, HURRY, partsOf, sceneOf, type Scene } from './desk';

export function createTriage(renderer: Renderer, stage: Stage) {
  const words = block('triage', 'words', 0.34);
  const line = find('[data-next-line]');
  const button = find<HTMLButtonElement>('[data-next]');
  const more = blockOf(line, 0.1);
  const voice = createVoice('[data-heard]', stage);
  const scenes = [
    ...find('[data-tickets]').querySelectorAll<HTMLElement>('[data-scene]'),
  ].map(sceneOf);
  let scene = scenes[0];
  const blocks = () => [words, more, ...partsOf(scene)];
  const made = piece(renderer, 'triage', blocks());
  const desk = createDesk(renderer, made);

  /** The next one: the same ticket with other opening words, or another ticket. */
  const numberOf = ({ element }: Scene) => element.dataset.scene;
  const waysOf = (one: Scene) =>
    scenes.filter((each) => numberOf(each) === numberOf(one));
  const after = <T>(list: T[], one: T) =>
    list[(list.indexOf(one) + 1) % list.length];
  const nextWay = () => after(waysOf(scene), scene);
  const nextTicket = () => {
    const ways = waysOf(scene);
    return after(scenes, ways[ways.length - 1]);
  };

  function enter(next: Scene) {
    const had = scene.who?.button;
    const focused = had !== undefined && had === document.activeElement;
    scene = next;
    scene.element.toggleAttribute('data-on', true);
    // Someone with a keyboard is still on the words, whatever they are now.
    if (focused) scene.who?.button.focus({ preventScroll: true });
    for (const each of scenes)
      each.element.toggleAttribute('data-on', each === scene);
    if (!scene.known) desk.learn(scene);
    desk.fresh(partsOf(scene));
    made.blocks = blocks();
    stage.learn(made);
  }
  const pairs = (from: Block[], to: Block[]) =>
    from.map((each, i): [Block, Block] => [each, to[i]]);

  /** The answer: a team, or a question when there's nothing to go by. It has another look first, to be sure. */
  function* answer(read: Block[]): Script {
    const { last, team, asks } = scene;
    if (team) {
      yield* desk.run(() => within(entry(team.plan)));
      yield* build(team);
    } else if (asks) {
      yield* wait(0.16);
      yield* desk.glance(read);
      yield* wait(0.24);
      yield* desk.shift(pairs(read, last), () => within(entry(asks.plan)));
      yield* build(asks);
    }
  }
  function* tell(): Script {
    const { list, last, decided } = scene;
    for (const each of [...list].reverse()) yield* build(each, HURRY);
    yield* desk.read(list);
    if (decided >= 0)
      yield* desk.carry(
        [list[decided], last[decided]],
        pairs(list, last).filter((_, i) => i !== decided),
      );
    yield* answer(list);
  }
  /** The same ticket with other opening words. */
  function* again(): Script {
    const { who, decided } = scene;
    if (!who) return;
    const { large } = who;
    yield* desk.write(large[0], who.words);
    yield* desk.read(large);
    // They've cooled, and are part of the sentence now.
    wipe(who.words);
    if (decided >= 0) desk.put(large[decided], true, true);
    yield* answer(large);
  }
  /** All of it there, as it ends up. */
  function settle() {
    desk.clear();
    desk.fresh(partsOf(scene));
    scene.last.forEach((each, i) => desk.put(each, i === scene.decided));
    for (const each of [scene.team, scene.asks]) if (each) show(each);
  }

  const textOf = (each?: Element) =>
    each?.textContent?.replace(/\s+/g, ' ').trim();
  function say() {
    const { element, team, asks } = scene;
    const says = [...element.querySelectorAll('[data-says]')]
      .map(textOf)
      .join(' ');
    voice.say(
      team
        ? `${says} ${textOf(team.element)}.`
        : `${says} It asks: ${textOf(asks?.element)}`,
    );
  }
  const ready = () => stage.here(made) && made.state === 'built';

  function turnTo(next: Scene, swaps: boolean) {
    const before = scene;
    const old = partsOf(before);
    // The rest of the ticket, if it's there, makes room for what's new.
    const [stays] = swaps
      ? [before.last, before.who?.large ?? []].filter((some) =>
          some.slice(1).every(({ clock }) => clock >= 0),
        )
      : [];
    desk.hold(old);
    enter(next);
    say();
    if (stage.still.matches) {
      settle();
      return;
    }
    const rest = scene.who?.large.slice(1);
    if (stays && rest) desk.slide(pairs(stays.slice(1), rest));
    desk.leave(old);
    stage.perform(made, stays && rest ? again() : tell());
  }
  button.addEventListener('click', ({ detail }) => {
    voice.after(detail === 0);
    if (ready()) turnTo(nextTicket(), false);
  });
  for (const { who } of scenes) {
    if (!who) continue;
    who.button.disabled = false;
    who.button.setAttribute('aria-label', `${textOf(who.button)}, swap`);
    who.button.addEventListener('click', ({ detail }) => {
      voice.after(detail === 0);
      if (ready()) turnTo(nextWay(), true);
    });
  }
  line.hidden = false;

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
      voice.hush();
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
    /** It comes back to the words that can be swapped, and waits there as their underline. */
    under() {
      const { who, last, team } = scene;
      if (!who || !team) return;
      return last[0].letters?.ink.links.find(
        ({ element }) => element === who.button,
      );
    },
    /** It waits for the answer as the question mark's own dot. */
    lead: () =>
      scene.asks?.done && !stage.busy() ? dotOf(scene.asks) : undefined,
    tick(dt: number) {
      for (const each of made.blocks) if (each.done) each.clock += dt;
      desk.tick(dt);
      voice.tick(dt);
      // The next ones' letters, while there's nothing else to do.
      if (made.state !== 'built' || stage.busy()) return;
      if (Math.hypot(light.vx, light.vy) > 8) return;
      const next = [nextWay(), nextTicket()].find(({ known }) => !known);
      if (next) desk.learn(next);
    },
    draw: (frame: Frame) => desk.draw(made.blocks, frame),
  });
}
