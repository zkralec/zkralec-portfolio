// Starts /lab/ribbon. As on the home page the archive and its worker aren't fetched until the poster
// has painted, and not at all under reduced motion or without WebGL2.
//
// The lab shares no code with the home page's hero, because the bundler would move whatever they share
// into files of its own and the home page would have to fetch those too. So the player is part of this
// script, and the poster's crops come from the page.
import { ribbon } from './player';

const page = document.querySelector<HTMLElement>('[data-ribbon-page]')!;
const buttons = page.querySelectorAll<HTMLElement>('[data-pause]');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

if ('WebGL2RenderingContext' in window) {
  await page
    .querySelector<HTMLImageElement>('.comp-poster img')!
    .decode()
    .catch(() => {});
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  if (reduced.matches)
    await new Promise((resolve) =>
      reduced.addEventListener('change', resolve, { once: true }),
    );
  await document.fonts.ready;
  const running = ribbon({
    page,
    archive: '/hero-archive.json',
    crops: JSON.parse(page.dataset.crops!),
    repos: JSON.parse(page.dataset.repos!),
    onChange({ paused }) {
      for (const button of buttons)
        button.textContent = paused ? 'Play motion' : 'Pause motion';
    },
  });
  for (const button of buttons)
    button.addEventListener('click', running.togglePause);
}
