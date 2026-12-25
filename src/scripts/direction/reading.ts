// The readout beside the light on the Instrument's chart: the commit the light has just passed. It reads
// the page's own markup for how it looks and only fills in the words, then rides along with the light.
import type { Path } from '../../lib/direction-path';
import type { Layout } from '../../lib/direction-scenes';
import {
  dateOnPaper,
  headingAt,
  mix,
  placeAt,
  smooth,
  type Stops,
} from '../../lib/direction-chart';
import { mostLight, type Quiet } from './measure';

/** /lab/direction/readings.json. A row is a commit: when, repo, lines added and deleted, language. */
export interface ReadingsFile {
  names: (string | null)[];
  languages: string[];
  rows: number[][];
}

const day = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
const number = new Intl.NumberFormat('en-US');

/** The words for a commit. */
export function wordsFor({ names, languages, rows }: ReadingsFile, at: number) {
  const [time, repo, added, deleted, language] = rows[at];
  const lines = [
    `${number.format(added)} added`,
    `${number.format(deleted)} removed`,
  ].join(', ');
  return {
    date: day.format(time * 1000),
    name: names[repo] ?? 'Private repository',
    lines,
    language: languages[language] ?? '',
  };
}

/** Pixels between the paper and the readout. */
const GAP = 28;
/** And under the first stretch, on a phone and on anything wider: the years are in between. As in instrument.astro. */
const BELOW = [58, 81];
/** Over how many pixels it goes from waiting there to following the light. */
const SOFT = 40;

export interface Light {
  path: Path;
  stops: Stops;
  /** Shares of the archive's time at the ends of its stretches, and that time's first and last second. */
  time: number[];
  span: [number, number];
  /** Where on the path the light is, and what of the page is on the screen. */
  s: number;
  scroll: number;
  layout: Layout;
}

export function createReading(stage: HTMLElement) {
  const element = stage.querySelector<HTMLElement>('[data-reading]');
  if (!element) return undefined;
  const slot = (name: string) =>
    element.querySelector<HTMLElement>(`[data-${name}]`)!;
  const slots = {
    date: slot('date'),
    name: slot('name'),
    lines: slot('lines'),
    language: slot('language'),
  };
  let file: ReadingsFile | undefined;
  let shown = NaN;
  let size = { width: 0, height: 0 };
  let light = 0;
  void fetch(element.dataset.url!)
    .then((response) => (response.ok ? response.json() : undefined))
    .then((read) => (file = read));

  const write = (at: number) => {
    if (!file || at === shown) return;
    shown = at;
    for (const [name, value] of Object.entries(wordsFor(file, at)))
      slots[name as keyof typeof slots].textContent = value;
    size = { width: element.offsetWidth, height: element.offsetHeight };
    light ||= mostLight(element);
  };

  return {
    /** Fills in the readout and moves it to the light. Returns where on the screen it is to be read. */
    show({
      path,
      stops,
      time,
      span,
      s,
      scroll,
      layout,
    }: Light): Quiet[] | undefined {
      const { width, view, places } = layout;
      if (!file) return undefined;
      const share = dateOnPaper(stops, { time }, s);
      const now = span[0] + share * (span[1] - span[0]);
      let [low, high] = [0, file.rows.length];
      while (low < high) {
        const k = (low + high) >> 1;
        if (file.rows[k][0] <= now) low = k + 1;
        else high = k;
      }
      write(Math.max(0, low - 1));

      const { x, y, half } = placeAt(path, s);
      const turned = smooth(headingAt(path, s) / (Math.PI / 2));
      // Under the paper while it runs across, beside it once it runs down.
      const beside = {
        x: x - half - GAP - size.width,
        y: y - scroll - size.height / 2,
      };
      const { model, slot, staff, index } = places;
      const floor = Math.max(y + half, staff.y + staff.height);
      const under = { x, y: floor + BELOW[width < 768 ? 0 : 1] - scroll };
      const home = { x: slot.x, y: slot.y - scroll };
      const at = { x: 0, y: 0 };
      let there = 1;
      const small = width < 768;
      if (small) {
        // On a phone there's no room beside it. It rests under the years, docks above the controls until
        // its place in Artata's chapter comes up to it, and goes on with that.
        const dock = Math.min(view - size.height - 76, home.y);
        at.x = home.x;
        at.y = mix(under.y, dock, turned);
      } else {
        // In Artata's chapter the light is on the flower, so the readout joins the text next to it. It
        // goes out here and comes up there: on a way between the two it would cross that text.
        const joins = (1.25 * view - home.y) / (0.35 * view);
        const joined = joins > 0.5;
        // It never rises to the years: it waits below them until the light has come down to it.
        const lowest = staff.y + staff.height + BELOW[1] - scroll;
        const beyond = mix(under.y, beside.y, turned) - lowest;
        const down = lowest + (beyond + Math.hypot(beyond, SOFT)) / 2;
        at.x = joined ? home.x : mix(under.x, beside.x, turned);
        at.y = joined ? home.y : mix(under.y, down, turned);
        // And it is gone before the flower gets to where it was.
        const flower = model.y + 0.08 * model.height - scroll;
        // As the page opens, the light passes over the chapters first. The readout waits beside them.
        const past = (x - index.x - index.width) / GAP;
        there = joined
          ? smooth(2 * joins - 1)
          : Math.min(
              smooth(past - 0.5),
              smooth(1 - 2 * joins),
              smooth((flower - at.y - size.height) / 90),
            );
      }
      element.style.opacity = there.toFixed(3);
      element.dataset.docked = String(
        small && turned > 0.5 && home.y > at.y + 1,
      );
      element.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      return [{ box: { ...at, ...size }, fixed: true, light, shown: there }];
    },
  };
}
export type Reading = ReturnType<typeof createReading>;
