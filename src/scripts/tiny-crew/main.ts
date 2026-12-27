/**
 * The page's entry. The page is complete without it: a picture of the set with its words beside it. Once
 * that has painted, the scene loads and takes over from the picture.
 */
import type { Name } from './layouts';

const asked = new URLSearchParams(location.search);
const pick = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;

async function start(): Promise<void> {
  const approve = pick<HTMLButtonElement>('[data-approve]');
  const status = pick('[data-status]');
  let early = false;
  const press = () => {
    early = true;
    status.textContent = 'Approved. The crew is on its way.';
  };
  approve.addEventListener('click', press);
  const poster = pick<HTMLImageElement>('.poster img');
  await poster.decode().catch(() => undefined);
  await new Promise((done) => setTimeout(done, 60)); // Let it paint first
  const { Live } = await import('./play/live');
  approve.removeEventListener('click', press);
  const live = new Live(
    {
      area: pick('[data-set="hero"]'),
      box: pick('[data-set="hero"] .stage'),
      canvas: pick('[data-set="hero"] .scene'),
      ghost: pick('[data-set="hero"] .ghost'),
      approve,
      status,
      word: pick('[data-set="hero"] .word'),
      pause: pick('[data-pause]'),
      lab: pick('.lab'),
    },
    early,
  );
  await live.start();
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
  const [{ Hero }, { load }] = await Promise.all([import('./play/hero'), import('./play/assets')]); // prettier-ignore
  const canvas = document.createElement('canvas');
  const hero = new Hero(canvas, name, await load(name), true);
  Object.assign(window, {
    hero,
    poster: (ratio: number) => {
      hero.frame({ ...hero.site.layout.plate, scale: 1 }, ratio);
      hero.draw();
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
