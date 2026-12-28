/**
 * The page's entry. The page is complete without it: a picture of the set with its words beside it. Once
 * that has painted, the scene loads and takes over from the picture.
 */
import { Desk } from './desk';
import type { Name } from './layouts';

const asked = new URLSearchParams(location.search);
const pick = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;

const desk = new Desk(pick('.desk'));

async function start(): Promise<void> {
  const approve = pick<HTMLButtonElement>('[data-approve]');
  let early = false;
  const press = () => {
    early = true;
    pick('[data-status]').textContent = 'Approved. The crew is on its way.';
  };
  approve.addEventListener('click', press);
  await pick<HTMLImageElement>('[data-set="hero"] .poster img')
    .decode()
    .catch(() => undefined);
  await new Promise((done) => setTimeout(done, 60)); // Let it paint first
  const { Live } = await import('./play/live');
  const live = new Live(pick<HTMLButtonElement>('[data-pause]'), pick('.lab'), desk); // prettier-ignore
  approve.removeEventListener('click', press);
  await live.start(early);
  if (import.meta.env.DEV) Object.assign(window, { live }); // To look into it by hand
}

/** For the developer: the pictures of the empty set, and the poster with the crew in it. */
async function make(): Promise<void> {
  const name = (asked.get('bake') ?? asked.get('poster')) as Name;
  if (asked.has('bake')) {
    const { bake } = await import('./bake');
    Object.assign(window, { bake: (headline: boolean, ratio: number) => bake(name, headline, ratio) }); // prettier-ignore
    return;
  }
  const { open } = await import('./play/open');
  const canvas = document.createElement('canvas');
  const place = await open(canvas, name, true);
  place.begin();
  Object.assign(window, {
    place,
    poster: (ratio: number) => {
      place.frame({ ...place.site.layout.plate, scale: 1 }, ratio);
      place.draw();
      return canvas.toDataURL('image/png');
    },
  });
}

if (import.meta.env.DEV && (asked.has('bake') || asked.has('poster')))
  void make();
else if ('WebGL2RenderingContext' in window)
  start().catch((error: unknown) => {
    // The picture stays, and so does everything the page says.
    console.warn('The scene could not start.', error);
  });
