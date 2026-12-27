import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decision, letter, steps } from './two-sided-code.ts';
import {
  cssMatrix,
  eyeAt,
  sees,
  sheetMatrix,
  slabAt,
  tall,
  turnedTo,
  wallAt,
  wide,
} from './two-sided-lens.ts';
import {
  intoOf,
  postingAt,
  postOf,
  postTime,
  swingOf,
  wayOf,
} from './two-sided-letter.ts';
import {
  catchOut,
  heldBack,
  isApproved,
  knock,
  KNOCKED,
  press,
  runLoop,
  startLoop,
  stepsAt,
  stop,
  WAITING,
  type Loop,
} from './two-sided-loop.ts';
import { Follower, Heavy } from './two-sided-motion.ts';
import { placeAt, scrollFor, startsOf } from './two-sided-scroll.ts';
import {
  parted,
  pinAt,
  planOf,
  sortingAt,
  sortTime,
  stuckAt,
  tickets,
} from './two-sided-sorter.ts';

const near = (a: number, b: number, off = 1e-6) =>
  assert.ok(Math.abs(a - b) <= off, `${a} is not ${b}`);

/** Where a CSS matrix puts a point of a sheet, in px from its own corner. */
const puts = (m: number[], x: number, y: number) => {
  const w = m[3] * x + m[7] * y + m[15];
  return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
};

test('text on both sides lies flat on the screen at rest', () => {
  for (const design of [wide, tall(590)])
    for (const [turned, side] of [
      [0, 'front'],
      [1, 'back'],
    ] as const) {
      const matrix = sheetMatrix(
        design,
        slabAt(design, 0, { turned }),
        eyeAt(design, turned),
        1.13,
        0,
        {
          side,
          left: 40,
          top: 90,
          height: side === 'back' ? design.reading : 0,
        },
      );
      assert.equal(cssMatrix(matrix), 'none');
    }
});

test('the hidden side shows only after the slab is edge-on to the eye', () => {
  for (const design of [wide, tall(590)])
    for (const lead of [1, -1]) {
      let changes = 0;
      let front = true;
      for (let turned = 0; turned <= 1; turned += 0.002) {
        const slab = slabAt(design, 0, { turned, lead });
        const eye = eyeAt(design, turned);
        const [a, b] = (['front', 'back'] as const).map((side) =>
          sees(slab, eye, side, design.thickness),
        );
        assert.ok(!(a && b), `both sides at ${turned}`);
        if (a !== front) changes++;
        front = a;
      }
      assert.equal(changes, 1);
    }
});

test('a turning slab stays behind the screen and in front of the wall', () => {
  for (const design of [wide, tall(590), tall(770)])
    for (let turned = 0; turned <= 1; turned += 0.01) {
      const slab = slabAt(design, 0, { turned });
      const wall = wallAt(design, turned);
      for (const x of [-1, 1])
        for (const z of [-1, 1]) {
          const depth =
            (slab[2] * x * design.width) / 2 +
            (slab[10] * z * design.thickness) / 2 +
            slab[14];
          assert.ok(depth < 48, `${depth} in front of the screen at ${turned}`);
          assert.ok(depth > wall, `${depth} is in the wall at ${turned}`);
        }
    }
});

test('a corner stays under the hand that drags it', () => {
  for (const design of [wide, tall(590)])
    for (const lead of [1, -1]) {
      const corner = (lead * design.width) / 2;
      let last = 0;
      for (let share = 0; share <= 1; share += 0.01) {
        const hand = corner * (1 - 2 * share) * 0.93;
        const turned = turnedTo(design, corner, hand, lead);
        assert.ok(turned >= last, `${turned} after ${last}`);
        last = turned;
        const matrix = sheetMatrix(
          design,
          slabAt(design, 0, { turned, lead }),
          eyeAt(design, turned),
          1,
          0,
          { side: 'front', left: 0, top: 0, height: -design.thickness / 2 },
        );
        const [x] = puts(matrix, design.width / 2 + corner, 0);
        if (turned > 0.001 && turned < 0.999)
          near(x - design.width / 2, hand, 0.01);
      }
      assert.ok(last > 0.8);
    }
});

test('the wall moves with the page and waits while a slab is held', () => {
  const stops = { lead: 40, step: 800, holds: [600, 900, 400] };
  assert.deepEqual(startsOf(stops), [40, 1440, 3140]);
  assert.equal(placeAt(stops, 0).travel, -40);
  assert.equal(placeAt(stops, 40).travel, 0);
  assert.equal(placeAt(stops, 640).travel, 0);
  assert.equal(placeAt(stops, 1040).travel, 400);
  assert.equal(placeAt(stops, 1440).travel, 800);
  assert.equal(placeAt(stops, 2340).travel, 800);
  assert.equal(placeAt(stops, 3140).travel, 1600);
  assert.deepEqual(placeAt(stops, 1890).held, [1, 0.5, 0]);
  assert.deepEqual(placeAt(stops, 1040).arrived, [1, 0.5, 0]);
});

test('what the keyboard gets to is on the screen, also on a slab taller than that', () => {
  const stops = { lead: 0, step: 800, holds: [600, 900, 400] };
  const screen = 700;
  const seen = (index: number, y: number, top: number, bottom: number) => {
    const to = scrollFor(stops, index, y, { top, bottom, screen });
    const { travel } = placeAt(stops, to);
    const down = index * stops.step - travel;
    assert.ok(top + down >= 0 && bottom + down <= screen, `${to}`);
    return to;
  };
  // From above to where its hold starts, from below to where it ends, and nowhere while it is held.
  assert.equal(seen(1, 0, 100, 140), 1400);
  assert.equal(seen(1, 5000, 100, 140), 2300);
  assert.equal(seen(1, 1800, 100, 140), 1800);
  assert.ok(seen(1, 1800, -300, -260) < 1400);
  assert.ok(seen(1, 1800, 720, 760) > 2300);
});

test('half a turn of the driver moves the wheel by one step and holds it between two', () => {
  for (let step = 0; step < 5; step++) {
    near(stepsAt(step), step);
    near(stepsAt(step + 0.16), step);
    near(stepsAt(step + 0.5), step + 0.5);
    near(stepsAt(step + 0.84), step + 1);
  }
  let last = -1;
  for (let turns = 0; turns <= 5; turns += 0.003) {
    assert.ok(stepsAt(turns) >= last - 1e-9);
    last = stepsAt(turns);
  }
});

test('scrolling alone takes a task to the third step and never past it', () => {
  near(heldBack(0), 0);
  for (let held = 0; held <= 1; held += 0.01) {
    const { halfTurns } = runLoop(startLoop(), held, 1);
    assert.ok(stepsAt(halfTurns) <= WAITING + 0.01);
  }
  near(stepsAt(heldBack(1)), WAITING, 0.01);
  near(catchOut(WAITING), 0);
  near(catchOut(WAITING + 0.3), stop.deep.depth);
});

/** Lets it run at one place of the page until it rests. */
function runOn(loop: Loop, held: number) {
  let next = runLoop(loop, held, 0);
  let seconds = 0;
  for (; next.loop.ran !== undefined && seconds < 10; seconds += 1 / 60)
    next = runLoop(next.loop, held, 1 / 60);
  return { ...next, seconds };
}

test('approving runs the task to its end, and scrolling back runs it backwards', () => {
  const { loop, halfTurns, seconds } = runOn(
    press(startLoop(), 0.9, heldBack(0.9)),
    0.9,
  );
  near(halfTurns, 5);
  assert.ok(seconds > 2.5 && seconds < 4.5, `${seconds} s`);
  assert.ok(isApproved(loop));
  near(runLoop(loop, 0.45, 0).halfTurns, 2.5);
  const start = runLoop(loop, 0, 0);
  assert.ok(!isApproved(start.loop));
  near(start.halfTurns, 0);
});

test('before the third step a press takes the task there, and only the next one approves it', () => {
  for (const held of [0, 0.02, 0.2, 0.6]) {
    let { loop, halfTurns } = runOn(
      press(startLoop(), held, heldBack(held)),
      held,
    );
    near(halfTurns, WAITING);
    assert.ok(!isApproved(loop));
    // It has been sent there, and waits, however long it takes.
    near(runLoop(loop, held, 5).halfTurns, WAITING);
    // Scrolling on goes on from there, without a jump.
    for (let on = held, last = halfTurns, of = loop; on <= 1; on += 0.01) {
      const next = runLoop(of, on, 1 / 60);
      assert.ok(Math.abs(next.halfTurns - last) < 0.02, `a jump at ${on}`);
      [last, of] = [next.halfTurns, next.loop];
    }
    ({ loop, halfTurns } = runOn(press(loop, held, halfTurns), held));
    near(halfTurns, 5);
    assert.ok(isApproved(loop));
  }
  // On its way there it does not take a second press for a yes.
  const going = runLoop(press(startLoop(), 0, 0), 0, 0.5);
  assert.equal(press(going.loop, 0, going.halfTurns), going.loop);
});

test('approved at the start it stays so there, until the reader has been away', () => {
  const waits = runOn(press(startLoop(), 0, 0), 0);
  let { loop } = runOn(press(waits.loop, 0, waits.halfTurns), 0);
  near(runLoop(loop, 0, 1).halfTurns, 5);
  for (let held = 0; held <= 1; held += 0.01) {
    const next = runLoop(loop, held, 1 / 60);
    near(next.halfTurns, 5);
    loop = next.loop;
  }
  for (let held = 1, last = 5; held > 0; held -= 0.01) {
    const next = runLoop(loop, held, 1 / 60);
    assert.ok(next.halfTurns <= last + 1e-9 && last - next.halfTurns < 0.12);
    [loop, last] = [next.loop, next.halfTurns];
  }
  assert.ok(!isApproved(runLoop(loop, 0, 0).loop));
});

test('letting the catch back in returns a task to the third step, wherever the page is', () => {
  for (const [sentAt, held] of [
    [0.9, 0.9],
    [0.9, 0.5],
    [0.9, 0.2],
    [0.4, 0.4],
    [0, 0],
  ]) {
    // Approved, and then scrolled back a little.
    let { loop, halfTurns } = runOn({ sent: 'to-end', since: sentAt }, held);
    loop = press(loop, held, halfTurns);
    assert.ok(!isApproved(loop));
    for (let seconds = 0; seconds < 5; seconds += 1 / 60) {
      const next = runLoop(loop, held, 1 / 60);
      // It goes there at its own pace, from wherever it was.
      assert.ok(Math.abs(next.halfTurns - halfTurns) < 0.02);
      ({ loop, halfTurns } = next);
    }
    near(stepsAt(halfTurns), WAITING, 0.01);
    assert.equal(loop.ran, undefined);
    // The next press is a yes again.
    assert.ok(isApproved(press(loop, held, halfTurns)));
  }
});

test('the catch knocks twice while a task waits, and then keeps still', () => {
  let [knocks, last] = [0, 0];
  for (let seconds = 0; seconds < 10; seconds += 1 / 60) {
    const now = knock(seconds);
    // It never comes far enough out of its notch to let the wheel go.
    assert.ok(now < stop.deep.depth * 0.6);
    if (now > 0 && last === 0) knocks++;
    if (seconds > KNOCKED) assert.equal(now, 0);
    last = now;
  }
  assert.equal(knocks, 2);
});

test('followers arrive, do not pass their target and come to rest', () => {
  for (const follower of [new Follower(0, 0.15), new Heavy(0, 0.3)]) {
    follower.target = 1;
    let last = 0;
    for (let frame = 0; frame < 400; frame++) {
      follower.step(1 / 60);
      assert.ok(follower.value >= last - 1e-9 && follower.value <= 1 + 1e-9);
      last = follower.value;
    }
    assert.ok(follower.settled);
    near(follower.value, 1);
  }
});

test('a ticket with one match goes to its team, and one with two goes nowhere', () => {
  for (const design of [wide, tall(590), tall(740)]) {
    const plan = planOf(design);
    const end = sortingAt(plan, tickets.length);
    tickets.forEach(({ rules }, i) => {
      const [across, along] = end.tickets[i].at;
      if (rules.length > 1) {
        near(across, 0);
        near(along, stuckAt(plan));
        assert.ok(along < plan.reach / 2, `${along} is too far`);
      } else {
        near(across, (rules[0] - 1) * plan.pitch, 0.01);
        near(along, plan.travel, 0.01);
        // It is in the pocket, and its end still shows.
        const mouth = plan.far - plan.pocket[1] / 2;
        assert.ok(along + plan.ticket[1] / 2 < plan.far + plan.pocket[1] / 2);
        assert.ok(along - plan.ticket[1] / 2 < mouth - 8);
      }
    });
    assert.equal(end.asks, 1);
    assert.deepEqual(end.taken, [0, 0, 0]);
  }
});

test('a ticket stays on its pin, and a pin comes up only where there is a hole', () => {
  for (const design of [wide, tall(590)]) {
    const plan = planOf(design);
    let last = sortingAt(plan, 0);
    for (let time = 0; time <= tickets.length; time += 0.002) {
      const now = sortingAt(plan, time);
      const index = Math.min(tickets.length - 1, Math.floor(time));
      now.up.forEach((up, rule) => {
        if (up < 0.5) return;
        const { at, turn } = now.tickets.find(
          (_, i) =>
            tickets[i].rules.includes(rule) && Math.abs(time - i - 0.75) < 0.3,
        )!;
        const pin = pinAt(plan, rule, now.bar);
        const hole = [(rule - 1) * plan.apart, plan.reach];
        const off = Math.hypot(
          at[0] + hole[0] * Math.cos(turn) - hole[1] * Math.sin(turn) - pin[0],
          at[1] + hole[0] * Math.sin(turn) + hole[1] * Math.cos(turn) - pin[1],
        );
        assert.ok(off < plan.stud * 0.75, `${off} off its pin at ${time}`);
      });
      if (now.up.some((up) => up > 0.01))
        now.up.forEach((up, rule) =>
          assert.ok(
            up < 0.01 ||
              tickets[index].rules.includes(rule) ||
              time - index < 0.03,
          ),
        );
      // Nothing jumps, so scrolling back runs all of it backwards.
      now.tickets.forEach(({ at }, i) =>
        assert.ok(
          Math.hypot(
            at[0] - last.tickets[i].at[0],
            at[1] - last.tickets[i].at[1],
          ) < 6,
        ),
      );
      now.taken.forEach((share, i) =>
        assert.ok(Math.abs(share - last.taken[i]) < 0.03),
      );
      last = now;
    }
  }
});

test('the slots part softly, and a ticket is over its pocket before it is in it', () => {
  for (const design of [wide, tall(590)]) {
    const plan = planOf(design);
    near(parted(plan, 0).by, 0);
    near(parted(plan, plan.travel).by, plan.pitch);
    const mouth = plan.far - plan.pocket[1] / 2 - plan.ticket[1] / 2;
    const room = (plan.pocket[0] - plan.ticket[0]) / 2;
    assert.ok(plan.pitch - parted(plan, mouth).by < room + 6);
    for (let along = 0; along < plan.travel; along += 0.5) {
      const { by, slope } = parted(plan, along);
      near(parted(plan, along + 0.01).by, by + slope * 0.01, 1e-3);
    }
  }
});

test('the first ticket has its team when the slab is there, and the last its question before it goes', () => {
  near(sortTime(0, 0), 0);
  for (const design of [wide, tall(590)]) {
    const { taken, answer, about } = sortingAt(planOf(design), sortTime(1, 0));
    assert.deepEqual([answer, about], ['one', 0]);
    near(taken[tickets[0].rules[0]], 1);
  }
  near(sortTime(1, 0.94), tickets.length);
  near(sortTime(1, 1), tickets.length);
});

const posts = [wide, tall(590), tall(768)].map(postOf);
const moments = Array.from({ length: 1001 }, (_, i) => i / 1000);

test('a letter comes out on the back only after it has gone into the front', () => {
  for (const post of posts) {
    const { letter, through, out, window, home } = post;
    for (const time of moments) {
      const { front, back } = postingAt(post, time);
      const gone = Math.max(0, front + letter.height / 2 - intoOf(post));
      const come = Math.max(0, back + letter.height / 2 - out);
      near(come, Math.max(0, gone - through));
    }
    const [first, last] = [postingAt(post, 0), postingAt(post, 1)];
    near(first.front, window.y);
    near(last.back, home);
    assert.ok(last.front - letter.height / 2 > intoOf(post));
    // There is a moment when all of it can be read, or nearly.
    const clear = post.box.top - out;
    assert.ok(clear > letter.height * 0.88, `${clear}`);
  }
});

test('the pins of the belt stay in the holes of the letter', () => {
  for (const post of posts) {
    const { belt, letter, pitch } = post;
    for (const length of [belt.bottom - belt.top, Math.PI * belt.radius])
      near(length / pitch, Math.round(length / pitch));
    for (const time of moments) {
      const { back, belt: on } = postingAt(post, time);
      const hole = back - letter.height / 2 + pitch / 2;
      const apart = (hole - belt.top) / pitch - on;
      near(apart, Math.round(apart));
    }
  }
});

test('the flag is behind the edge until the letter is in the box, and out past it then', () => {
  for (const post of posts) {
    const { flag, sinks } = post;
    const swing = swingOf(post);
    for (const time of moments) {
      const now = postingAt(post, time);
      if (wayOf(post) * (1 - time) > sinks) near(now.flag, 0);
      assert.ok(now.flag >= -1e-9 && now.flag <= swing + 1e-9);
    }
    near(postingAt(post, 1).flag, swing);
    // It hangs down first, so it reaches as far to the left as the angle has gone past that.
    assert.ok(flag.x + flag.length * Math.cos(Math.PI / 2 + swing) < -12);
  }
  near(postTime(0), 0);
  near(postTime(1), 1);
});

test('the code on the backs is code: Contact shows this page, and every link names its lines', async () => {
  for (const { path, code, href } of letter) {
    const file = await readFile(
      new URL(`../../${path}`, import.meta.url),
      'utf8',
    );
    const shown = code.split('\n').map((line) => line.trim());
    assert.ok(
      file
        .split('\n')
        .map((line) => line.trim())
        .join('\n')
        .includes(shown.join('\n')),
      `${path} has no ${code}`,
    );
    assert.ok(href.includes(`${path}#L`));
  }
  for (const { href } of [...steps, decision, ...letter])
    // A commit, so the lines stay what they are.
    assert.match(
      href,
      /^https:\/\/github\.com\/zkralec\/[\w-]+\/blob\/[0-9a-f]{7,40}\//,
    );
});
