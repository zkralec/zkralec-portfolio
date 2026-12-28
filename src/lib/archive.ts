/**
 * The commit archive, compacted for the page and summed up per commit and repo, for
 * archive-form.ts to lay out. Each line a commit added or deleted is one particle, and each commit
 * is one star. A particle's randomness comes from a hash of (commit id, line index), so the same
 * data always gives the same picture.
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
}

export interface Repo {
  index: number;
  first: number;
  lines: number;
  commits: number;
}

export interface Archive {
  commits: Commit[];
  /** Repos that have commits, earliest first commit first. */
  repos: Repo[];
  lines: number;
}

const argmax = (values: number[]) =>
  values.reduce((best, value, i) => (value > values[best] ? i : best), 0);

export function fromRows(rows: Row[]): Archive {
  const repoFamilies = new Map<number, number[]>();
  const repos = new Map<number, Repo>();

  const commits = rows.map(
    ([seed, time, repo, added, deleted, isPrivate, ...perFamily]) => {
      const sums = repoFamilies.get(repo) ?? families.map(() => 0);
      perFamily.forEach((lines, i) => (sums[i] += lines));
      repoFamilies.set(repo, sums);

      const entry = repos.get(repo) ?? {
        index: repo,
        first: time,
        lines: 0,
        commits: 0,
      };
      entry.lines += added + deleted;
      entry.commits++;
      repos.set(repo, entry);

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
