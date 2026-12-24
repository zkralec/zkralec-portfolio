// /lab/hero-motion: the hero's player with a bar to switch load-ins, replay and pause.
import { loadIns, type LoadInName } from '../../lib/hero-motion';
import { heroMotion } from './player';

const composition = document.querySelector<HTMLElement>('.comp[data-view]')!;
const controls = document.querySelector<HTMLFormElement>('[data-controls]')!;
const pauseButton = controls.querySelector<HTMLButtonElement>('[data-pause]')!;
const chosen = () => new FormData(controls).get('load') as LoadInName;

/** Keeps the choice in the address, and in the links to the other compositions. */
function remember(name: LoadInName) {
  const url = new URL(location.href);
  url.searchParams.set('load', name);
  history.replaceState(history.state, '', url);
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    'nav a[href^="/lab/hero-motion"]',
  ))
    link.setAttribute('href', link.pathname + url.search);
}

const asked = new URLSearchParams(location.search).get('load');
if (asked && asked in loadIns) {
  controls.querySelector<HTMLInputElement>(`[value="${asked}"]`)!.checked =
    true;
  remember(asked as LoadInName);
}

// The poster is what visitors wait for, so nothing competes with its download.
await composition
  .querySelector('img')!
  .decode()
  .catch(() => {});

const motion = heroMotion({
  composition,
  archive: controls.dataset.archive!,
  loadIn: chosen,
  onChange({ moving, paused }) {
    controls.inert = !moving;
    pauseButton.textContent = paused ? 'Play' : 'Pause';
  },
});
controls.addEventListener('change', () => {
  remember(chosen());
  motion.replay();
});
controls.addEventListener('submit', (event) => {
  event.preventDefault();
  motion.replay();
});
pauseButton.addEventListener('click', motion.togglePause);
