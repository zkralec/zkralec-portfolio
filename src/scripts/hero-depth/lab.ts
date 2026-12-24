// /lab/hero-depth: the player, a bar to switch versions and replay, and the hero's own pause button.
//
// This study shares no code with the home page's hero, because the bundler would move whatever they
// share into files of its own and the home page would have to fetch those too. So the player is part
// of this script (on the home page it's fetched after the poster has painted), and the poster's crops
// come from the page. What's heavy, the archive and the worker, still waits for the poster.
import { versions, type VersionName } from '../../lib/hero-depth';
import { heroDepth } from './player';

const composition = document.querySelector<HTMLElement>('#top .comp')!;
const controls = document.querySelector<HTMLFormElement>('[data-controls]')!;
const pauseButton = composition.querySelector<HTMLElement>('[data-pause]')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const chosen = () => new FormData(controls).get('version') as VersionName;

const asked = new URLSearchParams(location.search).get('version');
if (asked && Object.hasOwn(versions, asked))
  controls.querySelector<HTMLInputElement>(`[value="${asked}"]`)!.checked =
    true;

// As on the home page: no archive is fetched until the poster has painted, or under reduced motion.
if ('WebGL2RenderingContext' in window) {
  await composition
    .querySelector('img')!
    .decode()
    .catch(() => {});
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  if (reduced.matches)
    await new Promise((resolve) =>
      reduced.addEventListener('change', resolve, { once: true }),
    );
  const depth = heroDepth({
    composition,
    archive: '/hero-archive.json',
    crops: JSON.parse(controls.dataset.crops!),
    version: chosen,
    onChange({ moving, paused }) {
      controls.inert = !moving;
      pauseButton.textContent = paused ? 'Play motion' : 'Pause motion';
    },
  });
  controls.addEventListener('change', () => {
    // The address keeps the choice, so it can be opened on another device.
    const url = new URL(location.href);
    url.searchParams.set('version', chosen());
    history.replaceState(history.state, '', url);
    depth.switchVersion();
  });
  controls.addEventListener('submit', (event) => {
    event.preventDefault();
    depth.replay();
  });
  pauseButton.addEventListener('click', depth.togglePause);
}

export {};
