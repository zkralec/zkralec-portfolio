/** /lab/light: the pieces the light builds, from the top of the page down. */
import { createArtata } from './artata';
import { createBay } from './bay/chessie';
import { createCmmc } from './cmmc/night';
import { direct } from './director';
import { build, light, wait, type Script } from './light';
import { block, find, piece } from './piece';
import { createSprint } from './sprint';
import { createTriage } from './triage/tickets';

void direct(
  (renderer, stage) => {
    const title = block('name', 'title', 1.36, { big: true });
    const line = block('name', 'line', 0.26, { from: 'right' });
    const name = Object.assign(piece(renderer, 'name', [title, line]), {
      *script(): Script {
        yield* wait(0.26);
        yield* build(title);
        light.vx = 900;
        yield* build(line);
      },
    });
    const ways = block('contact', 'all', 0.7);
    const contact = Object.assign(piece(renderer, 'contact', [ways]), {
      // The page ends with the light under the email.
      under: () => ways.letters?.ink.links[0],
    });
    return [
      name,
      createArtata(renderer),
      createCmmc(renderer, stage),
      createSprint(renderer, stage),
      createTriage(renderer, stage),
      createBay(renderer, stage),
      piece(renderer, 'experience', [block('experience', 'all', 0.8)]),
      piece(renderer, 'more', [block('more', 'all', 0.7)]),
      contact,
    ];
  },
  { menu: find('.menu') },
);
