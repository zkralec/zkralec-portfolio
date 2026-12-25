// The Chesapeake Bay's shoreline, out of the US Census Bureau's cartographic boundary file of the states,
// 1:500,000 (public domain): https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_500k.zip
//
//   node scripts/direction/shore.ts <folder with the unzipped file>
//
// The states' outlines in it follow the water's edge. An edge that two states share is a land border, or a
// river too narrow to be water here, so it isn't shore. What faces the Atlantic isn't the bay's.
// Writes scripts/direction/chesapeake.json: lines of longitudes and latitudes, in degrees.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'cb_2023_us_state_500k';
const folder = process.argv[2];
if (!folder)
  throw new Error('Which folder has the unzipped cb_2023_us_state_500k?');
const shapes = readFileSync(join(folder, `${NAME}.shp`));
const table = readFileSync(join(folder, `${NAME}.dbf`));

type Point = [number, number];

/** The postal codes of the states, in the file's order. */
function codes() {
  const [count, first, size] = [
    table.readUInt32LE(4),
    table.readUInt16LE(8),
    table.readUInt16LE(10),
  ];
  let start = 1;
  for (let at = 32; table[at] !== 0x0d; at += 32) {
    const name = table.toString('latin1', at, at + 11).replace(/\0.*/s, '');
    if (name === 'STUSPS')
      return Array.from({ length: count }, (_, i) =>
        table
          .toString('latin1', first + i * size + start)
          .slice(0, table[at + 16]),
      );
    start += table[at + 16];
  }
  throw new Error('The table has no STUSPS.');
}

const wanted = new Map<string, Point[][]>();
const names = codes();
for (let at = 100, i = 0; at < shapes.length; i++) {
  const body = at + 8;
  if (['MD', 'VA', 'DE', 'DC'].includes(names[i])) {
    const [parts, points] = [
      shapes.readInt32LE(body + 36),
      shapes.readInt32LE(body + 40),
    ];
    const from = body + 44 + 4 * parts;
    const starts = Array.from({ length: parts }, (_, k) =>
      shapes.readInt32LE(body + 44 + 4 * k),
    );
    wanted.set(
      names[i],
      starts.map((start, k) =>
        Array.from({ length: (starts[k + 1] ?? points) - start }, (_, p) => [
          shapes.readDoubleLE(from + 16 * (start + p)),
          shapes.readDoubleLE(from + 16 * (start + p) + 8),
        ]),
      ),
    );
  }
  at = body + shapes.readInt32BE(at + 4) * 2;
}

const key = (a: Point, b: Point) =>
  [a, b]
    .map((p) => p.map((v) => v.toFixed(5)).join())
    .sort()
    .join(';');
const owners = new Map<string, Set<string>>();
for (const [state, rings] of wanted)
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const edge = key(ring[i - 1], ring[i]);
      owners.set(edge, (owners.get(edge) ?? new Set()).add(state));
    }

/** On the bay or one of its rivers. The rest of the two states' shores is the Atlantic's. */
const onTheBay = ([x, y]: Point) =>
  x > -77.45 &&
  y > 36.8 &&
  y < 39.7 &&
  // East of Cape Charles and south of Cape Henry it's the ocean.
  !(x > -75.97 && y < 37.12) &&
  !(x > -75.99 && y < 36.93) &&
  !(x > -75.9 + (y - 37.12) * 0.42 && y < 38.05) &&
  !(x > -75.5) &&
  // And this the Delaware's.
  !(x > -75.8 && y > 39.35);

const lines: Point[][] = [];
for (const [state, rings] of wanted) {
  // Only their edges are needed of the other two: DC is upriver, and Delaware is on the next bay.
  if (state === 'DC' || state === 'DE') continue;
  for (const ring of rings) {
    let line: Point[] = [];
    const end = () => {
      if (line.length > 1) lines.push(line);
      line = [];
    };
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = [ring[i - 1], ring[i]];
      const shore = owners.get(key(a, b))!.size === 1;
      if (!shore || !onTheBay(a) || !onTheBay(b)) {
        end();
        continue;
      }
      if (!line.length) line.push(a);
      line.push(b);
    }
    // A ring can start in the middle of a shore.
    const first = lines.find(
      (each) =>
        line.length &&
        each[0][0] === line.at(-1)![0] &&
        each[0][1] === line.at(-1)![1],
    );
    if (first && first !== line) first.unshift(...line.slice(0, -1));
    else end();
  }
}

/** To about 100 m, without the points that makes the same. */
const round = (value: number) => Math.round(value * 1e3) / 1e3;
const short = lines
  .map((line) =>
    line
      .map((point) => point.map(round))
      .filter(
        (point, i, all) => !i || point.some((v, k) => v !== all[i - 1][k]),
      ),
  )
  .filter((line) => line.length > 6);
const out = new URL('./chesapeake.json', import.meta.url);
writeFileSync(
  out,
  `${JSON.stringify({
    source:
      'US Census Bureau, cartographic boundary file cb_2023_us_state_500k, public domain. By scripts/direction/shore.ts.',
    lines: short,
  })}\n`,
);
const km = lines.reduce(
  (sum, line) =>
    sum +
    line
      .slice(1)
      .reduce(
        (length, [x, y], i) =>
          length +
          Math.hypot(
            (x - line[i][0]) * 111.32 * Math.cos((y * Math.PI) / 180),
            (y - line[i][1]) * 110.57,
          ),
        0,
      ),
  0,
);
console.log(
  `${lines.length} lines, ${lines.reduce((n, l) => n + l.length, 0)} points, ${Math.round(km)} km of shore`,
);
