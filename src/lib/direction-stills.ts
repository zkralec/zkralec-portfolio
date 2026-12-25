/**
 * The pictures scripts/direction/stills.ts takes of the three directions at /lab/direction: a first
 * screen for each shape of screen, and Artata's models. Which file is for what, and where on the page it
 * goes.
 */
import type { ImageMetadata } from 'astro';
import places from '../assets/lab/direction/stills.json';
import { mediaFor, walls } from './direction-wall';

const files = import.meta.glob<{ default: ImageMetadata }>(
  '../assets/lab/direction/stills/*.avif',
  { eager: true },
);

/** A picture and the screens it's for: the first one that matches, and the last for all others. */
export interface Still {
  name: string;
  media?: string;
}
export const pictureOf = ({ name }: Still) =>
  files[`../assets/lab/direction/stills/${name}.avif`].default;

export const posters = {
  colossal: walls
    .map((wall) => ({ name: `colossal-${wall.name}`, media: mediaFor(wall) }))
    .reverse(),
  instrument: [
    { name: 'instrument-wide', media: '(min-width: 48rem)' },
    { name: 'instrument-phone' },
  ],
  exposure: [
    { name: 'exposure-wide', media: '(min-aspect-ratio: 7/4)' },
    { name: 'exposure-laptop', media: '(min-aspect-ratio: 1/1)' },
    { name: 'exposure-portrait', media: '(min-aspect-ratio: 5/8)' },
    { name: 'exposure-phone' },
  ],
} satisfies Record<string, Still[]>;

/** Where each lies over the box it was measured by, as custom properties of that box. */
export const placeStyle = (selector: string, stills: Still[]) =>
  [...stills]
    .reverse()
    .map(({ name, media }) => {
      const { left, top, width } = places[name as keyof typeof places];
      const percent = (share: number) => `${(100 * share).toFixed(2)}%`;
      const rule = `${selector}{--still-left:${percent(left)};--still-top:${percent(top)};--still-width:${percent(width)}}`;
      return media ? `@media ${media}{${rule}}` : rule;
    })
    .join('\n');
