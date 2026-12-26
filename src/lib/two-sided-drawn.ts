/**
 * What the HTML of /lab/two-sided needs to look like its scene without having it: the numbers for the slab
 * that CSS draws, the pictures of the machines that lie on it, and the places of the words on their parts.
 */
import type { ImageMetadata } from 'astro';
import stills from '../assets/lab/two-sided/stills.json';
import { eyeAt, tall, wide, type Design, type Side } from './two-sided-lens';
import { planOf, underWindow } from './two-sided-sorter';
import { drawnSlab, tabOn, type Edges, type Place } from './two-sided-still';

/** Where the slabs are wide. The stylesheet has the same line. */
export const WIDE = '(min-width: 962px) and (min-height: 622px)';

/** The pictures and the places in them are of a slab this high; on a taller one they go down as one. */
const layouts = [
  ['t', tall(590)],
  ['w', wide],
] as const satisfies [string, Design][];
const SIDES: Side[] = ['front', 'back'];

const files = import.meta.glob<{ default: ImageMetadata }>(
  '../assets/lab/two-sided/stills/*.avif',
  { eager: true },
);

const px = (value: number) => +value.toFixed(2);
const declare = (values: Record<string, number>) =>
  Object.entries(values)
    .map(([name, value]) => `--${name}:${px(value)}`)
    .join(';');
const edges = (name: string, { l, t, r, b }: Edges) => ({
  [`${name}-l`]: l,
  [`${name}-t`]: t,
  [`${name}-r`]: r,
  [`${name}-b`]: b,
});

/** Custom properties, in units of the drawing, for both sides and both layouts. */
export function drawnStyles(): string {
  const [onTall, onWide] = layouts.map(([, design]) =>
    SIDES.map((side) => {
      const { near, far, tab, under, cast, soft } = drawnSlab(design, side);
      const { x, y, scale } = tabOn(design, side);
      const down = ({ t, ...rest }: Edges) => ({
        ...rest,
        t: t - design.height,
      });
      const face = declare({
        ...edges('near', near),
        ...edges('far', far),
        ...edges('tab', down(tab)),
        ...edges('under', down(under)),
        ...edges('cast', cast),
        soft,
      });
      return `.${side}{${face}}[data-side=${side}] .tab{${declare({ x, y, s: scale })}}`;
    }).join(''),
  );
  return `${onTall}@media ${WIDE}{${onWide}}`;
}

type Spot = Place & { under: boolean };
const labels = stills.labels as Record<string, Record<string, Spot>>;

/** Where a word on a part is, for its style, and if other parts lie on it. */
export function onPart(name: string) {
  const spots = layouts.map(([key]) => [key, labels[key][name]] as const);
  return {
    style: spots
      .map(([key, { x, y, scale }]) =>
        declare({ [`${key}x`]: x, [`${key}y`]: y, [`${key}s`]: scale }),
      )
      .join(';'),
    'data-under': spots.every(([, { under }]) => under) ? '' : undefined,
  };
}

/** The words in the window of Ticket Triage's front: they are a little under it. */
export const inWindow = () =>
  layouts
    .map(([key, design]) => {
      const { scale, across, down } = underWindow(
        planOf(design),
        design,
        eyeAt(design, 0),
      );
      return declare({
        [`${key}x`]: across,
        [`${key}y`]: down,
        [`${key}s`]: scale,
      });
    })
    .join(';');

/** The picture of one side in both layouts. */
export function pictureOf(name: string) {
  const places = stills.places as Record<string, number[]>;
  const [onTall, onWide] = layouts.map(([key]) => ({
    key,
    image: files[`../assets/lab/two-sided/stills/${name}-${key}.avif`].default,
  }));
  const style = [onTall, onWide]
    .map(({ key }) => {
      const [x, y, w, h] = places[`${name}-${key}`];
      return declare({
        [`${key}x`]: x,
        [`${key}y`]: y,
        [`${key}w`]: w,
        [`${key}h`]: h,
      });
    })
    .join(';');
  return { style, tall: onTall.image, wide: onWide.image };
}
