/** Draws /lab/tiny-crew: picks the look, measures the headline and hands both to its scene. */
import { measure } from './page';
import { calibre } from './looks/calibre';
import { night } from './looks/night';
import type { Draw } from './looks/look';

const looks: Record<string, Draw> = { calibre, night };

async function start(): Promise<void> {
  const root = document.documentElement;
  const canvas = document.querySelector('canvas');
  const draw = looks[root.dataset['look'] ?? ''];
  if (!canvas || !draw) return;
  await document.fonts.ready;
  const page = measure(root.dataset['view'] === 'gate' ? 'gate' : 'hero');
  await draw(canvas, page);
  root.dataset['drawn'] = '';
}

start().catch((error: unknown) => {
  // The page is complete without the scene.
  console.error(error);
  document.documentElement.dataset['failed'] = String(error);
});
