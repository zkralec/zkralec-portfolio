// Starts a direction at /lab/direction. The archive, its worker and the canvas aren't fetched until the
// poster has painted, and not at all under reduced motion or without WebGL2.
//
// The lab shares no code with the home page's hero, because the bundler would move whatever they share
// into files of its own and the home page would have to fetch those too.
import type {
  DirectionName,
  ModelName,
  SpeedName,
} from '../../lib/direction-scenes';
import { play, type Choice } from './player';

const stage = document.querySelector<HTMLElement>('[data-direction]')!;
const pause = stage.querySelector<HTMLElement>('[data-pause]')!;
const form = stage.querySelector<HTMLFormElement>('[data-choices]')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// What the lab shows is in the address, so a link opens the same thing: ?model=galaxy&speed=calm. The
// links to the other directions take it along.
const asked = new URLSearchParams(location.search);
for (const input of form.querySelectorAll('input'))
  if (asked.get(input.name) === input.value) input.checked = true;
const choice = (): Choice => {
  const chosen = new FormData(form);
  return {
    model: chosen.get('model') as ModelName,
    speed: chosen.get('speed') as SpeedName,
  };
};
const keep = () => {
  const query = `?${new URLSearchParams([...new FormData(form)] as [string, string][])}`;
  for (const link of stage.querySelectorAll<HTMLAnchorElement>(
    '[data-directions] a',
  ))
    link.search = query;
  return query;
};
if (location.search) keep();
form.addEventListener('change', () =>
  history.replaceState(history.state, '', keep() + location.hash),
);

if ('WebGL2RenderingContext' in window) {
  await Promise.all(
    [...stage.querySelectorAll<HTMLImageElement>('[data-poster] img')].map(
      (image) => image.decode().catch(() => {}),
    ),
  );
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  if (reduced.matches)
    await new Promise((resolve) =>
      reduced.addEventListener('change', resolve, { once: true }),
    );
  await document.fonts.ready;
  const running = play({
    stage,
    direction: stage.dataset.direction as DirectionName,
    archive: '/hero-archive.json',
    models: JSON.parse(stage.dataset.models!),
    repo: Number(stage.dataset.repo),
    choice: choice(),
    onChange({ paused }) {
      pause.textContent = paused ? 'Play motion' : 'Pause motion';
    },
  });
  pause.addEventListener('click', running.togglePause);
  form.addEventListener('change', () => running.choose(choice()));
}
