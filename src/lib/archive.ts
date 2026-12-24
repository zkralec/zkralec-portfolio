/**
 * The commit archive as particles, for the layout study at /lab/archive. Each line a commit added
 * or deleted is one particle, and each commit is one star. A particle's randomness comes from a
 * hash of (commit id, line index), so the same data always gives the same picture: the build
 * measures it, and the browser draws it.
 */

/** The part of src/data/commits.json this module reads (scripts/commits/dataset.ts has it all). */
export interface ArchiveDataset {
  commits: {
    id: string;
    time: number;
    repo: number;
    private?: boolean;
    added: number;
    deleted: number;
    /** Lines added per language id; JSON imports type the missing ones as undefined. */
    langs: Record<string, number | undefined>;
  }[];
}

/**
 * Language families on the copper-to-ice ramp: warm for scripts and back ends, cream for prose
 * and config, cool for the web. One family per ramp stop, so five colors stay distinct at 1 px.
 */
export const families = [
  {
    stop: 0,
    name: 'Scripts and back end',
    languages: ['py', 'sh', 'sql', 'c'],
  },
  { stop: 25, name: 'Apps and games', languages: ['swift', 'luau'] },
  { stop: 50, name: 'Docs and config', languages: ['md', 'config', 'other'] },
  { stop: 75, name: 'Markup and style', languages: ['html', 'css', 'astro'] },
  { stop: 100, name: 'Web code', languages: ['ts', 'js', 'glsl'] },
] as const;

const DOCS = 2;
const familyOf = new Map<string, number>(
  families.flatMap((family, index) =>
    family.languages.map((id) => [id, index] as const),
  ),
);

/** A commit, compacted for the page: [seed, time, repo, added, deleted, private, ...lines per family]. */
export type Row = number[];

/** One row per commit, oldest first. The page inlines these, so the browser gets no messages. */
export function toRows(dataset: ArchiveDataset): Row[] {
  return dataset.commits.map((commit) => {
    const perFamily = families.map(() => 0);
    for (const [id, lines] of Object.entries(commit.langs))
      perFamily[familyOf.get(id) ?? DOCS] += lines ?? 0;
    return [
      parseInt(commit.id.slice(0, 8), 16) >>> 0,
      commit.time,
      commit.repo,
      commit.added,
      commit.deleted,
      commit.private ? 1 : 0,
      ...perFamily,
    ];
  });
}

export interface Commit {
  seed: number;
  time: number;
  repo: number;
  added: number;
  deleted: number;
  /** added + deleted: the commit's particles. */
  lines: number;
  private: boolean;
  /** Lines added per family. */
  perFamily: number[];
  /** The family it added most to (its repo's, if it only deleted): its star and deleted lines. */
  family: number;
  /** UTC year of the commit. */
  year: number;
  /** Seconds its lines trail behind it: since its repo's previous commit, 1 day to 2 weeks. */
  trail: number;
}

export interface Repo {
  index: number;
  private: boolean;
  first: number;
  lines: number;
  commits: number;
}

export interface Archive {
  commits: Commit[];
  /** Repos that have commits, earliest first commit first. */
  repos: Repo[];
  lines: number;
  firstYear: number;
  lastYear: number;
  /** The repo with the most lines. */
  largest: Repo;
}

const DAY = 86_400;
const argmax = (values: number[]) =>
  values.reduce((best, value, i) => (value > values[best] ? i : best), 0);

export function fromRows(rows: Row[]): Archive {
  const repoFamilies = new Map<number, number[]>();
  const repos = new Map<number, Repo>();
  const lastTime = new Map<number, number>();

  const commits = rows.map(
    ([seed, time, repo, added, deleted, isPrivate, ...perFamily]) => {
      const sums = repoFamilies.get(repo) ?? families.map(() => 0);
      perFamily.forEach((lines, i) => (sums[i] += lines));
      repoFamilies.set(repo, sums);

      const entry = repos.get(repo) ?? {
        index: repo,
        private: isPrivate === 1,
        first: time,
        lines: 0,
        commits: 0,
      };
      entry.lines += added + deleted;
      entry.commits++;
      repos.set(repo, entry);

      const previous = lastTime.get(repo);
      lastTime.set(repo, time);
      const trail = Math.min(
        14 * DAY,
        Math.max(DAY, previous === undefined ? Infinity : time - previous),
      );
      return {
        seed,
        time,
        repo,
        added,
        deleted,
        lines: added + deleted,
        private: isPrivate === 1,
        perFamily,
        family: -1,
        year: new Date(time * 1000).getUTCFullYear(),
        trail,
      } satisfies Commit;
    },
  );
  for (const commit of commits)
    commit.family = commit.added
      ? argmax(commit.perFamily)
      : argmax(repoFamilies.get(commit.repo)!);

  const ordered = [...repos.values()].sort(
    (a, b) => a.first - b.first || a.index - b.index,
  );
  return {
    commits,
    repos: ordered,
    lines: commits.reduce((sum, commit) => sum + commit.lines, 0),
    firstYear: commits[0].year,
    lastYear: commits.at(-1)!.year,
    largest: ordered.reduce((a, b) => (b.lines > a.lines ? b : a)),
  };
}

// ----------------------------------------------------------------------------------- Particles

function hash(x: number) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
/** A uniform number in [0, 1) for line `line` of the commit with `seed`; `k` picks the stream. */
export const random = (seed: number, line: number, k: number) =>
  hash(seed ^ hash(line * 3 + k + 1)) / 4294967296;

export interface Particles {
  count: number;
  /** Index into archive.commits, per line. */
  commit: Uint16Array;
  family: Uint8Array;
  /** 0 to 1: how far back along its commit's trail (or its slot, on a ring) the line sits. */
  along: Float32Array;
  /** -1 to 1, peaked at 0: where across its band the line sits. */
  across: Float32Array;
}

/** Every line, in commit order. Added lines take their file's family, deleted ones the commit's. */
export function makeParticles(archive: Archive): Particles {
  const count = archive.lines;
  const particles: Particles = {
    count,
    commit: new Uint16Array(count),
    family: new Uint8Array(count),
    along: new Float32Array(count),
    across: new Float32Array(count),
  };
  let p = 0;
  archive.commits.forEach((commit, c) => {
    let family = 0;
    let familyEnd = commit.perFamily[0];
    for (let line = 0; line < commit.lines; line++, p++) {
      if (line < commit.added) {
        while (line >= familyEnd) familyEnd += commit.perFamily[++family];
        particles.family[p] = family;
      } else particles.family[p] = commit.family;
      particles.commit[p] = c;
      particles.along[p] = random(commit.seed, line, 0);
      particles.across[p] =
        random(commit.seed, line, 1) + random(commit.seed, line, 2) - 1;
    }
  });
  return particles;
}

// ------------------------------------------------------------------------------------- Layouts

/** Positions in the unit disc (radius 1, y pointing down), x and y interleaved. */
export interface Layout {
  lines: Float32Array;
  stars: Float32Array;
}

export type LayoutName = 'linear' | 'months' | 'rings';

const TAU = Math.PI * 2;
const yearStart = (year: number) => Date.UTC(year, 0, 1) / 1000;

/** Clockwise from 12 o'clock. */
function place(out: Float32Array, k: number, radius: number, turn: number) {
  out[k] = radius * Math.sin(turn * TAU);
  out[k + 1] = -radius * Math.cos(turn * TAU);
}

/** An Archimedean spiral of one turn per year, from the center outward. */
function spiral(archive: Archive) {
  const turns = archive.lastYear - archive.firstYear + 1;
  const inner = 0.14;
  const outer = 0.86;
  const pitch = (outer - inner) / turns;
  return {
    turns,
    start: yearStart(archive.firstYear),
    end: yearStart(archive.lastYear + 1),
    /** Half the band each turn's particles spread across. */
    half: pitch * 0.38,
    radius: (f: number) => inner + (outer - inner) * f,
    pitch,
  };
}

function spiralLayout(
  archive: Archive,
  particles: Particles,
  /** Time in seconds to the curve's parameter, 0 at the center to 1 at the rim. */
  toCurve: (time: number) => number,
): Layout {
  const s = spiral(archive);
  const lines = new Float32Array(particles.count * 2);
  for (let p = 0; p < particles.count; p++) {
    const commit = archive.commits[particles.commit[p]];
    const f = toCurve(commit.time - particles.along[p] * commit.trail);
    place(
      lines,
      p * 2,
      s.radius(f) + particles.across[p] * s.half,
      f * s.turns,
    );
  }
  const stars = new Float32Array(archive.commits.length * 2);
  archive.commits.forEach((commit, c) => {
    const f = toCurve(commit.time);
    place(stars, c * 2, s.radius(f), f * s.turns);
  });
  return { lines, stars };
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Angle is the date: one turn per calendar year, so a day's share of the curve grows outward. */
export function linearLayout(archive: Archive, particles: Particles): Layout {
  const { start, end } = spiral(archive);
  return spiralLayout(archive, particles, (time) =>
    clamp01((time - start) / (end - start)),
  );
}

/** The same curve, cut into equal lengths, one per calendar month. */
export function monthsLayout(archive: Archive, particles: Particles): Layout {
  const s = spiral(archive);
  // Arc length along the curve, sampled finely, to turn a length back into the parameter.
  const samples = 4096;
  const arc = new Float64Array(samples + 1);
  const slope = (s.radius(1) - s.radius(0)) / (TAU * s.turns);
  for (let i = 1; i <= samples; i++) {
    const r = s.radius((i - 0.5) / samples);
    arc[i] = arc[i - 1] + Math.hypot(r, slope) * ((TAU * s.turns) / samples);
  }
  const total = arc[samples];
  const toParameter = (share: number) => {
    const target = share * total;
    let lo = 0;
    let hi = samples;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arc[mid] < target) lo = mid;
      else hi = mid;
    }
    const span = arc[hi] - arc[lo] || 1;
    return (lo + (target - arc[lo]) / span) / samples;
  };

  const months = s.turns * 12;
  const bounds = Array.from(
    { length: months + 1 },
    (_, m) => Date.UTC(archive.firstYear, m, 1) / 1000,
  );
  return spiralLayout(archive, particles, (time) => {
    if (time <= bounds[0]) return 0;
    if (time >= bounds[months]) return 1;
    let m = 0;
    while (bounds[m + 1] <= time) m++;
    const within = (time - bounds[m]) / (bounds[m + 1] - bounds[m]);
    return toParameter((m + within) / months);
  });
}

/** Ring geometry: one ring per repo, the earliest first commit innermost. */
export function rings(archive: Archive) {
  const inner = 0.14;
  const outer = 0.97;
  const pitch = (outer - inner) / archive.repos.length;
  return {
    pitch,
    half: pitch * 0.4,
    radius: (ring: number) => inner + (ring + 0.5) * pitch,
  };
}

/**
 * Each ring runs clockwise from 12 o'clock through its repo's history, every line taking an equal
 * share of the ring; a commit's star sits where its lines end.
 */
export function ringsLayout(archive: Archive, particles: Particles): Layout {
  const geometry = rings(archive);
  const ringOf = new Map(archive.repos.map((repo, ring) => [repo.index, ring]));
  const lineCount = new Map(
    archive.repos.map((repo) => [repo.index, repo.lines]),
  );
  const done = new Map<number, number>();
  const lines = new Float32Array(particles.count * 2);
  const stars = new Float32Array(archive.commits.length * 2);
  let p = 0;
  archive.commits.forEach((commit, c) => {
    const ring = ringOf.get(commit.repo)!;
    const total = lineCount.get(commit.repo)!;
    const before = done.get(commit.repo) ?? 0;
    const radius = geometry.radius(ring);
    for (let line = 0; line < commit.lines; line++, p++)
      place(
        lines,
        p * 2,
        radius + particles.across[p] * geometry.half,
        (before + line + particles.along[p]) / total,
      );
    done.set(commit.repo, before + commit.lines);
    place(stars, c * 2, radius, (before + commit.lines) / total);
  });
  return { lines, stars };
}

export const layouts: Record<
  LayoutName,
  (archive: Archive, particles: Particles) => Layout
> = {
  linear: linearLayout,
  months: monthsLayout,
  rings: ringsLayout,
};

/** A star's diameter, from the smallest (a line's size) to the largest, by its lines on a log scale. */
export function starScale(archive: Archive) {
  const most = Math.log1p(Math.max(...archive.commits.map((c) => c.lines)));
  return (commit: Commit) => Math.log1p(commit.lines) / most;
}

// ------------------------------------------------------------------------------------- Measure

export interface Measurement {
  /** Share of lit pixels that hold a line from the latest year. */
  latestRoom: number;
  /** Lines per lit pixel in the latest year, over the same before it. */
  latestDensity: number;
  /** Share of lit pixels that hold a line from the largest repo. */
  largestRoom: number;
  /** Share of all lines on a saturated pixel. */
  saturated: number;
  /** Share of stars on a saturated pixel. */
  starsLost: number;
}

/**
 * Rasterizes a layout at `size` px, one pixel per line, as the canvas draws it at 1x. A pixel hit
 * `saturatedAt` times or more is saturated: it shows nearly the full color, so a star there no
 * longer stands out.
 */
export function measure(
  archive: Archive,
  particles: Particles,
  layout: Layout,
  size: number,
  saturatedAt: number,
): Measurement {
  const half = size / 2;
  const pixelOf = (x: number, y: number) => {
    const px = Math.min(size - 1, Math.max(0, Math.floor(half + x * half)));
    const py = Math.min(size - 1, Math.max(0, Math.floor(half + y * half)));
    return py * size + px;
  };
  const hits = new Uint32Array(size * size);
  const latest = new Uint8Array(size * size);
  const earlier = new Uint8Array(size * size);
  const largest = new Uint8Array(size * size);
  const pixels = new Uint32Array(particles.count);
  let latestLines = 0;
  for (let p = 0; p < particles.count; p++) {
    const pixel = pixelOf(layout.lines[p * 2], layout.lines[p * 2 + 1]);
    pixels[p] = pixel;
    hits[pixel]++;
    const commit = archive.commits[particles.commit[p]];
    if (commit.year === archive.lastYear) {
      latest[pixel] = 1;
      latestLines++;
    } else earlier[pixel] = 1;
    if (commit.repo === archive.largest.index) largest[pixel] = 1;
  }
  let lit = 0;
  let litLatest = 0;
  let litEarlier = 0;
  let litLargest = 0;
  for (let i = 0; i < hits.length; i++) {
    if (!hits[i]) continue;
    lit++;
    litLatest += latest[i];
    litEarlier += earlier[i];
    litLargest += largest[i];
  }
  let saturated = 0;
  for (let p = 0; p < particles.count; p++)
    if (hits[pixels[p]] >= saturatedAt) saturated++;
  let starsLost = 0;
  archive.commits.forEach((_, c) => {
    if (
      hits[pixelOf(layout.stars[c * 2], layout.stars[c * 2 + 1])] >= saturatedAt
    )
      starsLost++;
  });
  return {
    latestRoom: litLatest / lit,
    latestDensity:
      latestLines / litLatest / ((particles.count - latestLines) / litEarlier),
    largestRoom: litLargest / lit,
    saturated: saturated / particles.count,
    starsLost: starsLost / archive.commits.length,
  };
}
