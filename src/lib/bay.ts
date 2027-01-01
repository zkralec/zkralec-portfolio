/**
 * The Chesapeake Bay's real shoreline as one SVG path, made when the page is built. The data is the US
 * Census Bureau's cartographic boundary file at 1:500,000 (public domain), cut to the Bay.
 */
import shore from '../assets/light/chesapeake.json' with { type: 'json' };

type Point = [x: number, y: number];

/** Units from the northern end to the southern one. */
const TALL = 1000;
/** A bend smaller than this isn't worth its bytes: a third of a pixel on a large screen. */
const FINEST = 0.4;
/** Islands smaller than this across would be specks. */
const SMALLEST = 2.4;

const all = shore.lines.flat() as Point[];
const west = Math.min(...all.map(([lon]) => lon));
const east = Math.max(...all.map(([lon]) => lon));
const south = Math.min(...all.map(([, lat]) => lat));
const north = Math.max(...all.map(([, lat]) => lat));
const scale = TALL / (north - south);
/** A degree of longitude is shorter than one of latitude, by this much in the middle of the Bay. */
const narrow = Math.cos((((north + south) / 2) * Math.PI) / 180);
const project = ([lon, lat]: Point): Point => [
  (lon - west) * narrow * scale,
  (north - lat) * scale,
];

const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const isRing = (line: Point[]) => same(line[0], line[line.length - 1]);

/** The parts of the shore that aren't islands, end to end from Cape Charles round to Cape Henry. */
function mainland(lines: Point[][]) {
  const parts = lines.filter((line) => !isRing(line));
  const starts = (line: Point[]) =>
    !parts.some((other) => same(other[other.length - 1], line[0]));
  let part = parts.find(starts);
  const joined: Point[] = [];
  while (part) {
    joined.push(...(joined.length ? part.slice(1) : part));
    const end = joined[joined.length - 1];
    part = parts.find((line) => same(line[0], end));
  }
  return joined;
}

/** Leaves out the points a line hardly bends at (Douglas and Peucker). */
function simplify(line: Point[], finest: number): Point[] {
  const [ax, ay] = line[0];
  const [bx, by] = line[line.length - 1];
  const long = Math.hypot(bx - ax, by - ay);
  let far = 0;
  let at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const [x, y] = line[i];
    const off = long
      ? Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long
      : Math.hypot(x - ax, y - ay);
    if (off > far) [far, at] = [off, i];
  }
  if (far <= finest) return [line[0], line[line.length - 1]];
  return [
    ...simplify(line.slice(0, at + 1), finest).slice(0, -1),
    ...simplify(line.slice(at), finest),
  ];
}

/** Steps from point to point on a grid of half units, so the numbers stay short. */
function draw(line: Point[], ring: boolean) {
  const spots = line.map(([x, y]) => [Math.round(x * 2), Math.round(y * 2)]);
  let path = `M${spots[0].join(' ')}l`;
  let step = '';
  for (let i = 1; i < spots.length - (ring ? 1 : 0); i++) {
    const [dx, dy] = [0, 1].map((k) => spots[i][k] - spots[i - 1][k]);
    if (dx === 0 && dy === 0) continue;
    step += `${dx < 0 || !step ? '' : ' '}${dx}${dy < 0 ? '' : ' '}${dy}`;
  }
  path += step;
  return ring ? `${path}z` : path;
}

const lines = shore.lines as Point[][];
const coast = simplify(mainland(lines).map(project), FINEST);
const islands = lines
  .filter(isRing)
  .map((line) => simplify(line.map(project), FINEST))
  .filter((line) => {
    const wide =
      Math.max(...line.map(([x]) => x)) - Math.min(...line.map(([x]) => x));
    const tall =
      Math.max(...line.map(([, y]) => y)) - Math.min(...line.map(([, y]) => y));
    return line.length > 3 && Math.max(wide, tall) > SMALLEST;
  });

const [charles, henry] = [coast[0], coast[coast.length - 1]].map(([x, y]) => [
  Math.round(x * 2),
  Math.round(y * 2),
]) as [Point, Point];
const width = Math.ceil((east - west) * narrow * scale * 2);

export const bay = {
  /** In half units, as the path is. */
  width,
  height: TALL * 2,
  /** Where a real place is on the drawing. */
  at: (lon: number, lat: number): Point => {
    const [x, y] = project([lon, lat]);
    return [Math.round(x * 2), Math.round(y * 2)];
  },
  /**
   * The coast, which stays open at the Bay's mouth, and then the islands. Filled by the even-odd rule it's
   * the water; stroked, it's the shoreline.
   */
  path: [draw(coast, false), ...islands.map((line) => draw(line, true))].join(
    '',
  ),
  /** Where the Bay meets the ocean: Cape Charles and Cape Henry. */
  mouth: [charles, henry],
  /** The ocean just outside, which the water fades out in: a fan from the mouth, and how far it reaches. */
  ocean: {
    path: `M${charles.join(' ')}L${width} ${charles[1] - 150} ${width} ${TALL * 2 + 60} ${henry.join(' ')}z`,
    x: Math.round((charles[0] + henry[0]) / 2),
    y: Math.round((charles[1] + henry[1]) / 2),
    reach: width - charles[0],
  },
};
