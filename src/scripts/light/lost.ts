/** The page for an address without one. The light writes what it says, and rests under the way home. */
import { direct } from './director';
import { block, find, piece } from './piece';

void direct(
  (renderer) => {
    const way = block('lost', 'way', 0.24);
    const lost = piece(renderer, 'lost', [
      block('lost', 'title', 1.2, { big: true }),
      block('lost', 'line', 0.26, { from: 'right' }),
      way,
    ]);
    return [Object.assign(lost, { under: () => way.letters?.ink.links[0] })];
  },
  { menu: find('.menu') },
);
