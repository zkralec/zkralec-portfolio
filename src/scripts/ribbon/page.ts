// Starts /lab/ribbon. As on the home page the archive and its worker aren't fetched until the poster
// has painted, and not at all under reduced motion or without WebGL2.
//
// The lab shares no code with the home page's hero, because the bundler would move whatever they share
// into files of its own and the home page would have to fetch those too. So the player is part of this
// script, and the poster's crops come from the page.
import { styles, type StyleName } from '../../lib/ribbon-styles';
import { ribbon, type Look } from './player';

const page = document.querySelector<HTMLElement>('[data-ribbon-page]')!;
const buttons = page.querySelectorAll<HTMLElement>('[data-pause]');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// What the lab shows is in the address, so a link opens the same thing: ?style=braid&private&lily
const lab = page.querySelector<HTMLElement>('[data-lab]')!;
const form = lab.querySelector('form')!;
const asked = new URLSearchParams(location.search);
for (const input of form.querySelectorAll('input'))
  if (input.type === 'checkbox') input.checked = asked.has(input.name);
  else if (asked.has(input.name))
    input.checked = asked.get(input.name) === input.value;
const look = (): Look => {
  const chosen = new FormData(form);
  const name = (chosen.get('style') ?? 'mix') as StyleName;
  lab.querySelector('[data-chosen]')!.textContent = styles[name].name;
  return {
    style: styles[name].amounts,
    asides: chosen.has('private'),
    lily: chosen.has('lily'),
  };
};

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
    lily: { url: page.dataset.lily!, slot: 'artata' },
    look: look(),
    onChange({ paused }) {
      for (const button of buttons)
        button.textContent = paused ? 'Play motion' : 'Pause motion';
    },
  });
  for (const button of buttons)
    button.addEventListener('click', running.togglePause);
  form.addEventListener('change', () => {
    running.choose(look());
    const query = [...new FormData(form)]
      .map(([name, value]) => (value === 'on' ? name : `${name}=${value}`))
      .join('&');
    history.replaceState(history.state, '', `?${query}${location.hash}`);
  });
}
