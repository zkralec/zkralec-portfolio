/**
 * Ticket Triage, "cross it out". The visitor can take away the sentence that decided it, and the light has to
 * think again with what's left. It ends up elsewhere, or it can't tell and asks, exactly as the real rules do.
 */
import type { Stage } from '../director';
import { build, entry, goTo, light, wait, type Script } from '../light';
import {
  block,
  endOf,
  extentOf,
  find,
  measure,
  piece,
  show,
  type Block,
  type Frame,
} from '../piece';
import type { Renderer } from '../render';
import type { Place } from '../rest';
import { view, within } from '../view';
import { createDesk, dotOf, HURRY, partsOf, sceneOf, type Scene } from './desk';

/** Named after the sentences that are left. */
type Left = 'abc' | 'ab' | 'a' | 'b' | 'none';

export function createCross(renderer: Renderer, stage: Stage) {
  const words = block('triage', 'words', 0.34);
  const status = find('[data-heard]');
  const home = find('[data-cases]');
  const scenes = Object.fromEntries(
    [...home.querySelectorAll<HTMLElement>('[data-scene]')].map((element) => [
      element.dataset.scene,
      sceneOf(element),
    ]),
  ) as Record<Left, Scene>;
  const all = Object.values(scenes);
  const made = piece(renderer, 'triage', [words]);
  const desk = createDesk(renderer, made);
  let left: Left = 'abc';
  const scene = () => scenes[left];

  function enter(next: Left) {
    left = next;
    for (const each of all)
      each.element.toggleAttribute('data-on', each === scene());
    if (!scene().known) desk.learn(scene());
    desk.fresh(partsOf(scene()));
    made.blocks = [words, ...partsOf(scene())];
    stage.learn(made);
  }

  // ------------------------------------------------------------------------------------ What it does
  /** On to the team's name, and then what the visitor can do about it. */
  function* deliver(): Script {
    const { team, acts } = scene();
    if (team) {
      yield* desk.run(() => within(entry(team.plan)));
      yield* build(team);
    }
    for (const each of acts) yield* build(each, 1.9);
  }
  /** All three, as the ticket comes in. */
  function* open(): Script {
    const { list, last, decided } = scenes.abc;
    for (const each of [...list].reverse()) yield* build(each, HURRY);
    yield* desk.read(list);
    yield* desk.carry(list[decided], last[decided]);
    desk.fresh(list);
    yield* deliver();
  }
  /** The two that are left pull to different teams. It goes from one to the other, and can't tell. */
  function* waver(): Script {
    const { sides, leans, asks, acts } = scenes.ab;
    for (const each of [...sides].reverse()) yield* build(each, HURRY);
    for (const [i, side] of sides.entries()) {
      yield* desk.read([side], 1, 8200);
      yield* desk.run(() => within(entry(leans[i].plan)), 10, 2.6);
      yield* build(leans[i], 2.4);
    }
    // To the one, to the other, and back, less far each time.
    const [a, b] = leans.map(endOf);
    const far = Math.hypot(a.x - b.x, a.y - b.y);
    for (const [goal, short] of [
      [a, 0.06],
      [b, 0.12],
      [a, 0.3],
    ] as const)
      yield* goTo(() => within(goal), far * short, 0.95);
    if (!asks) return;
    yield* wait(0.14);
    yield* build(asks, 1.3);
    const [first, second, answer] = acts;
    for (const each of [answer, second, first]) yield* build(each, 1.9);
  }
  /** The one that's left decides. */
  function* settleOn(from: Block): Script {
    const { last } = scene();
    yield* goTo(() => within(endOf(from)), 14, HURRY);
    yield* desk.carry(from, last[0]);
    yield* deliver();
  }
  /** Nothing left. It looks where the sentences were, and asks. */
  function* search(): Script {
    const { asks, acts } = scenes.none;
    if (!asks?.plan) return;
    const { x, y } = light;
    const wide = Math.min(260, view.width * 0.26);
    for (const [dx, dy] of [
      [-0.9, -0.12],
      [0.35, 0.1],
      [-0.4, 0.2],
    ])
      yield* goTo(
        () => within({ x: x + dx * wide, y: y + dy * wide }, 20, 20),
        24,
        0.5,
      );
    yield* wait(0.12);
    yield* build(asks);
    for (const each of acts) yield* build(each, 1.9);
  }
  /** An answer is one more sentence, and it's enough. */
  function* answered(): Script {
    const { last, decided } = scene();
    yield* build(last[decided], 1.8);
    yield* desk.read([last[decided]], 1, 5200);
    yield* deliver();
  }

  // --------------------------------------------------------------------------- What the visitor does
  function tell() {
    const { team, last, decided, asks } = scene();
    const text = (each?: Block) => each?.element.textContent?.trim() ?? '';
    status.textContent = team
      ? `${text(last[decided])} ${text(team)}.`
      : `It can’t tell, so it asks: ${text(asks)}`;
  }
  /** Goes on to another scene. `then` says how, and what of this one is in its way. */
  function on(next: Left, byKey: boolean, then: () => Script) {
    const before = partsOf(scene());
    desk.hold(before);
    enter(next);
    tell();
    if (byKey)
      scene().acts[0]?.element.querySelector('button')?.focus({
        preventScroll: true,
      });
    if (stage.still.matches) settle();
    else stage.perform(made, then());
  }
  function cross(out: 'a' | 'b' | 'c', byKey: boolean) {
    const from = scene();
    const before = partsOf(from);
    if (left === 'ab') {
      const [gone, stays] =
        out === 'a' ? from.sides : [...from.sides].reverse();
      on(out === 'a' ? 'b' : 'a', byKey, function* () {
        yield* desk.strike(gone);
        desk.leave(before.filter((each) => each !== stays));
        yield* settleOn(stays);
      });
    } else
      on(left === 'abc' ? 'ab' : 'none', byKey, function* () {
        yield* desk.strike(from.last[from.decided]);
        yield* wait(0.1);
        desk.leave(before);
        yield* left === 'ab' ? waver() : search();
      });
  }
  home.addEventListener('click', (event) => {
    if (!stage.here(made) || made.state !== 'built') return;
    const target = event.target as Element;
    const byKey = event.detail === 0;
    // The sentence itself will do as well.
    const out = target.closest<HTMLElement>('[data-cross]')?.dataset.cross;
    const before = partsOf(scene());
    if (out) cross(out as 'a' | 'b' | 'c', byKey);
    else if (target.closest('[data-answer]'))
      on(left === 'ab' ? 'abc' : 'a', byKey, function* () {
        desk.leave(before);
        yield* answered();
      });
    else if (target.closest('[data-back]'))
      on('abc', byKey, function* () {
        desk.leave(before);
        yield* open();
      });
  });

  /** All of it there, as it ends up. */
  function settle() {
    desk.clear();
    desk.fresh(partsOf(scene()));
    const { last, decided, sides, leans, team, asks, acts } = scene();
    if (decided >= 0) desk.put(last[decided], true);
    for (const each of sides) desk.put(each, true);
    for (const each of [leans, team ?? [], asks ?? [], acts].flat()) show(each);
  }

  return Object.assign(made, {
    first: () => words.plan,
    extent: () => extentOf(made.blocks.map((each) => each.plan)),
    measure() {
      measure(renderer, words);
      for (const each of all) each.known = false;
      if (made.state !== 'built') enter(left);
      else {
        desk.learn(scene());
        settle();
      }
    },
    *script(): Script {
      yield* build(words);
      light.vx = -1500;
      yield* open();
    },
    finish() {
      show(words);
      settle();
    },
    /** From the start again: the whole ticket. */
    clear() {
      desk.clear();
      desk.fresh([words, ...partsOf(scene())]);
      if (left !== 'abc') enter('abc');
    },
    keep() {
      if (made.state !== 'built') return false;
      settle();
      return true;
    },
    rest: (): Place => {
      const { asks, acts, team } = scene();
      if (asks) return dotOf(asks);
      const last = acts.at(-1) ?? team;
      return last ? endOf(last) : light;
    },
    /** It waits for the answer as the question mark's own dot. */
    lead: () => {
      const { asks } = scene();
      return asks?.done && !stage.busy() ? dotOf(asks) : undefined;
    },
    tick(dt: number) {
      for (const each of made.blocks) if (each.done) each.clock += dt;
      desk.tick(dt);
      // The other scenes' letters, one scene at a time, while there's nothing else to do.
      const { vx, vy } = light;
      if (made.state !== 'built' || stage.busy() || Math.hypot(vx, vy) > 8)
        return;
      const next = all.find(({ known }) => !known);
      if (next) desk.learn(next);
    },
    draw: (frame: Frame) => {
      const { leans } = scenes.ab;
      // Whichever of the two names the light is near is the likelier one just then.
      desk.draw(made.blocks, frame, (each) => {
        if (!stage.busy() || !leans.includes(each)) return 0;
        const { x, y } = endOf(each);
        return (
          0.7 * Math.exp(-(((light.x - x) ** 2 + (light.y - y) ** 2) / 5200))
        );
      });
    },
  });
}
