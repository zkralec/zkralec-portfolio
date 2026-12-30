/** /lab/takes: which take of each piece is on the page, and flipping between them. */
import { createBay } from '../bay';
import { createCmmc } from '../cmmc';
import { direct, type Stage } from '../director';
import { find, type Piece } from '../piece';
import type { Renderer } from '../render';
import { createTriage } from '../triage';
import { createChessie } from './chessie';
import { createCross } from './cross';
import { createNext } from './next';
import { createNight } from './night';
import { createPeek } from './peek';
import { createPlays } from './plays';
import { createPush } from './push';
import { createSail } from './sail';

type Make = (renderer: Renderer, stage: Stage) => Piece;
const TAKES: Record<string, Record<string, Make>> = {
  triage: { now: createTriage, cross: createCross, next: createNext },
  cmmc: {
    now: createCmmc,
    push: createPush,
    peek: createPeek,
    night: createNight,
  },
  bay: {
    now: createBay,
    sail: createSail,
    chessie: createChessie,
    plays: createPlays,
  },
};
/** What's shown first: the ones I'd pick. */
const FIRST: Record<string, string> = {
  triage: 'next',
  cmmc: 'push',
  bay: 'chessie',
};

const bar = find<HTMLFormElement>('[data-bar]');
const hint = find('[data-hint]:is(p)');
const asked = new URLSearchParams(location.search);
const chosen: Record<string, string> = {};
for (const [piece, takes] of Object.entries(TAKES)) {
  const wanted = asked.get(piece) ?? '';
  chosen[piece] = wanted in takes ? wanted : FIRST[piece];
}

/** Puts the parts of the page there that a take has for itself, and marks it in the bar. */
function dress(piece: string) {
  const section = find(`[data-piece='${piece}']`);
  const take = chosen[piece];
  section.dataset.take = take;
  for (const part of section.querySelectorAll<HTMLElement>('[data-for]'))
    part.hidden = !part.dataset.for?.split(' ').includes(take);
  find<HTMLInputElement>(`[data-takes='${piece}'] [value='${take}']`).checked =
    true;
}
Object.keys(TAKES).forEach(dress);

void (async () => {
  let made: ((piece: string) => Piece) | undefined;
  const director = await direct(
    (renderer, stage) => {
      const kept = new Map<Make, Piece>();
      made = (piece) => {
        const make = TAKES[piece][chosen[piece]];
        const known = kept.get(make) ?? make(renderer, stage);
        kept.set(make, known);
        return known;
      };
      return Object.keys(TAKES).map(made);
    },
    { foot: bar },
  );
  if (!director || !made) return;
  const make = made;

  let shown = '';
  /** The bar is about the piece the light is at. */
  function show(piece: string) {
    if (piece !== shown)
      for (const group of bar.querySelectorAll<HTMLElement>('[data-takes]'))
        group.hidden = group.dataset.takes !== piece;
    shown = piece;
    hint.textContent =
      find(`[data-takes='${piece}'] :checked`).dataset.hint ?? '';
  }
  director.arrives(show);
  bar.hidden = false;

  bar.addEventListener('change', (event) => {
    const { name, value } = event.target as HTMLInputElement;
    if (!(name in TAKES)) return;
    chosen[name] = value;
    dress(name);
    director.recast(Object.keys(TAKES).map(make));
    director.replay(make(name));
    show(name);
    const address = new URL(location.href);
    address.searchParams.set(name, value);
    history.replaceState(null, '', address);
  });
  find('[data-again]').addEventListener('click', () => {
    director.replay(make(shown));
  });
})();
