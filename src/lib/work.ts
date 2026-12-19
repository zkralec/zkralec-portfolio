/**
 * Per-project counts from src/data/commits.json, so no commit or line count is ever typed into
 * content. A project names its repos in its content (`repos`): "owner/name" for a public repo,
 * or the label of a private one that config.labeledPrivate in scripts/commits/config.ts names.
 */
import dataset from '../data/commits.json' with { type: 'json' };

/** The part of the dataset this module reads (scripts/commits/dataset.ts has all of it). */
export interface StatsDataset {
  repos: { name?: string; private?: boolean; label?: string }[];
  commits: { time: number; repo: number; added: number; deleted: number }[];
}

export interface RepoStats {
  commits: number;
  added: number;
  deleted: number;
  /** First and last commit months, YYYY-MM in UTC, for <DateText>. */
  first: string;
  last: string;
}

const yearMonth = (time: number) =>
  new Date(time * 1000).toISOString().slice(0, 7);

/**
 * Sums the commits of every repo in `refs`. A public name the dataset doesn't list is a typo and
 * fails the build. A private label the dataset doesn't carry yet (it arrives with the next
 * `npm run commits`) leaves the project without counts. Returns undefined when nothing matched.
 */
export function statsFor(
  refs: string[],
  data: StatsDataset = dataset as StatsDataset,
): RepoStats | undefined {
  if (refs.length === 0) return undefined;
  const indexes = new Set<number>();
  for (const ref of refs) {
    const isName = ref.includes('/');
    const index = data.repos.findIndex((repo) =>
      isName ? repo.name === ref : repo.label === ref,
    );
    if (index >= 0) indexes.add(index);
    else if (isName)
      throw new Error(
        `${ref} isn't in src/data/commits.json: add it to scripts/commits/repos.json and run npm run commits.`,
      );
  }
  const commits = data.commits.filter((commit) => indexes.has(commit.repo));
  if (commits.length === 0) return undefined;
  const times = commits.map((commit) => commit.time);
  return {
    commits: commits.length,
    added: commits.reduce((sum, commit) => sum + commit.added, 0),
    deleted: commits.reduce((sum, commit) => sum + commit.deleted, 0),
    first: yearMonth(Math.min(...times)),
    last: yearMonth(Math.max(...times)),
  };
}

/** A count as the site prints it: 1,234. */
export const formatCount = (value: number) =>
  new Intl.NumberFormat('en-US').format(value);

/** Where a project's repo lives on GitHub, for public names only. */
export function repoUrl(ref: string): string | undefined {
  return ref.includes('/') ? `https://github.com/${ref}` : undefined;
}
