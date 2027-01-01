// Turns what git.ts read into the dataset behind the particle scene: one record per commit (a
// star), with its line counts (its particles). The client derives each particle from
// (commit id, line index), so the file holds no per-line rows.
import { createHmac } from 'node:crypto';
import path from 'node:path';
import type { Config } from './config.ts';
import type { RepoInput } from './git.ts';

export interface DatasetRepo {
  /** owner/name; absent for a private repo. */
  name?: string;
  private?: true;
  /** A private repo with a case study: its name without the owner (config.labeledPrivate). */
  label?: string;
}

export interface DatasetCommit {
  /** 12 hex characters: the commit hash's prefix, or for a private repo a salted hash of it. */
  id: string;
  /** Author date, Unix seconds. */
  time: number;
  /** Index into repos. */
  repo: number;
  private?: true;
  /** Lines counted after exclusions. added + deleted is the commit's particle count. */
  added: number;
  deleted: number;
  /** Lines added per language id (see languages); zero counts left out. */
  langs: Record<string, number>;
  /** The message's first line; public repos only. */
  message?: string;
}

export interface Dataset {
  schema: 1;
  languages: Record<string, string>;
  repos: DatasetRepo[];
  totals: {
    commits: number;
    added: number;
    deleted: number;
    particles: number;
  };
  /** Oldest first. */
  commits: DatasetCommit[];
}

export interface Tally {
  commits: number;
  added: number;
  deleted: number;
}

export interface Report {
  repos: (Tally & { name: string; private: boolean; agentCommits: number })[];
  years: Map<number, Tally>;
  /** Lines added per language id. */
  languages: Map<string, number>;
  /** Per exclusion rule: file changes, and lines added and deleted, that it removed. */
  exclusions: Map<string, { files: number; added: number; deleted: number }>;
  /** Default-branch commits by anyone not counted (bots, collaborators, unlisted emails). */
  otherAuthorCommits: number;
  /** Commits already counted from an earlier repo (a public one before a private one). */
  duplicates: number;
  /** One of my names with an email that isn't in config: probably mine, add the email. */
  unlistedEmails: {
    repo: number;
    name: string;
    email: string;
    commits: number;
  }[];
}

const OTHER = 'other';

function languageLookup(config: Config) {
  const byExtension = new Map<string, string>();
  const byFilename = new Map<string, string>();
  let dotfiles: string | undefined;
  for (const [id, language] of Object.entries(config.languages)) {
    for (const ext of language.extensions) byExtension.set(ext, id);
    for (const name of language.filenames ?? []) byFilename.set(name, id);
    if (language.dotfiles) dotfiles = id;
  }
  return (filePath: string) => {
    const base = path.posix.basename(filePath);
    const ext = path.posix.extname(base).toLowerCase();
    return (
      byFilename.get(base) ??
      (ext
        ? byExtension.get(ext)
        : base.startsWith('.')
          ? dotfiles
          : undefined) ??
      OTHER
    );
  };
}

const lower = (list: string[]) =>
  new Set(list.map((item) => item.toLowerCase()));

/**
 * Each input's label: its repo name when it's private and config.labeledPrivate lists it. A run
 * that reads private repos fails when a listed name matches none of them, so a renamed repo
 * can't quietly lose its case study's counts. A run without private repos (--public-only) skips
 * the check.
 */
function privateLabels(inputs: RepoInput[], config: Config) {
  const wanted = lower(config.labeledPrivate);
  const labels = inputs.map(({ entry }) => {
    const name = entry.repo.split('/')[1].toLowerCase();
    return entry.private && wanted.has(name) ? name : undefined;
  });
  if (inputs.some(({ entry }) => entry.private))
    for (const name of wanted)
      if (!labels.includes(name))
        throw new Error(
          `config.labeledPrivate lists "${name}", but no repo in COMMITS_PRIVATE_REPOS has that name.`,
        );
  return labels;
}

export function buildDataset(
  inputs: RepoInput[],
  config: Config,
  salt?: string,
): { dataset: Dataset; report: Report } {
  if (inputs.some((input) => input.entry.private) && !salt)
    throw new Error('COMMITS_SALT is needed to hash private commits.');
  const labelOf = privateLabels(inputs, config);

  const emails = lower(config.emails);
  const agentEmails = lower(config.agentEmails);
  const names = lower(config.names);
  const ownAccounts = lower(config.ownAccounts);
  const languageOf = languageLookup(config);
  const languageIds = [...Object.keys(config.languages), OTHER];

  const report: Report = {
    repos: inputs.map(({ entry }) => ({
      name: entry.repo,
      private: Boolean(entry.private),
      commits: 0,
      added: 0,
      deleted: 0,
      agentCommits: 0,
    })),
    years: new Map(),
    languages: new Map(),
    exclusions: new Map(
      config.exclusions.map((rule) => [
        rule.name,
        { files: 0, added: 0, deleted: 0 },
      ]),
    ),
    otherAuthorCommits: 0,
    duplicates: 0,
    unlistedEmails: [],
  };

  const commits: DatasetCommit[] = [];
  const seen = new Set<string>();
  // Public repos go first, so a commit in both a public and a private repo is kept as public.
  const order = inputs
    .map((_, i) => i)
    .sort(
      (a, b) =>
        Number(!!inputs[a].entry.private) - Number(!!inputs[b].entry.private),
    );

  for (const repo of order) {
    const { entry, authors, commits: raw } = inputs[repo];
    const isOwn = ownAccounts.has(entry.repo.split('/')[0].toLowerCase());
    const counts = (email: string) =>
      emails.has(email) || (isOwn && agentEmails.has(email));

    for (const author of authors) {
      const email = author.email.toLowerCase();
      if (counts(email)) continue;
      report.otherAuthorCommits += author.commits;
      if (names.has(author.name.toLowerCase()) && !agentEmails.has(email))
        report.unlistedEmails.push({
          repo,
          name: author.name,
          email: author.email,
          commits: author.commits,
        });
    }

    const tally = report.repos[repo];
    for (const commit of raw) {
      const email = commit.authorEmail.toLowerCase();
      if (!counts(email)) continue;
      if (seen.has(commit.sha)) {
        report.duplicates++;
        continue;
      }
      seen.add(commit.sha);

      let added = 0;
      let deleted = 0;
      const langs = new Map<string, number>();
      for (const file of commit.files) {
        const rule = config.exclusions.find(({ test }) => test.test(file.path));
        if (rule) {
          const removed = report.exclusions.get(rule.name)!;
          removed.files++;
          removed.added += file.added;
          removed.deleted += file.deleted;
          continue;
        }
        added += file.added;
        deleted += file.deleted;
        if (file.added) {
          const id = languageOf(file.path);
          langs.set(id, (langs.get(id) ?? 0) + file.added);
          report.languages.set(
            id,
            (report.languages.get(id) ?? 0) + file.added,
          );
        }
      }

      const record: DatasetCommit = {
        id: entry.private
          ? createHmac('sha256', salt!)
              .update(commit.sha)
              .digest('hex')
              .slice(0, 12)
          : commit.sha.slice(0, 12),
        time: commit.time,
        repo,
        ...(entry.private ? { private: true as const } : {}),
        added,
        deleted,
        langs: Object.fromEntries(
          languageIds
            .filter((id) => langs.has(id))
            .map((id) => [id, langs.get(id)!]),
        ),
        ...(entry.private ? {} : { message: commit.subject }),
      };
      commits.push(record);

      tally.commits++;
      tally.added += added;
      tally.deleted += deleted;
      if (agentEmails.has(email) && !emails.has(email)) tally.agentCommits++;
      const year = new Date(commit.time * 1000).getUTCFullYear();
      const byYear = report.years.get(year) ?? {
        commits: 0,
        added: 0,
        deleted: 0,
      };
      byYear.commits++;
      byYear.added += added;
      byYear.deleted += deleted;
      report.years.set(year, byYear);
    }
  }

  commits.sort(
    (a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const ids = new Set(commits.map((commit) => commit.id));
  if (ids.size !== commits.length)
    throw new Error('Two commits share an id; lengthen the ids.');

  const added = commits.reduce((sum, commit) => sum + commit.added, 0);
  const deleted = commits.reduce((sum, commit) => sum + commit.deleted, 0);
  const dataset: Dataset = {
    schema: 1,
    languages: Object.fromEntries(
      languageIds.map((id) => [
        id,
        id === OTHER ? 'Other' : config.languages[id].name,
      ]),
    ),
    repos: inputs.map(({ entry }, i) =>
      entry.private
        ? { private: true, ...(labelOf[i] ? { label: labelOf[i] } : {}) }
        : { name: entry.repo },
    ),
    totals: {
      commits: commits.length,
      added,
      deleted,
      particles: added + deleted,
    },
    commits,
  };
  return { dataset, report };
}

/** Stable JSON with one commit per line, so a weekly update is a small diff. */
export function serialize(dataset: Dataset): string {
  const { commits, repos, ...head } = dataset;
  const lines = (items: unknown[]) =>
    items.map((item) => `    ${JSON.stringify(item)}`).join(',\n');
  const fields = Object.entries(head).map(
    ([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  return [
    '{',
    `${fields.join(',\n')},`,
    `  "repos": [\n${lines(repos)}\n  ],`,
    `  "commits": [\n${lines(commits)}\n  ]`,
    '}',
    '',
  ].join('\n');
}

const number = (n: number) => n.toLocaleString('en-US');

function table(header: string[], rows: (string | number)[][]): string {
  const cells = [
    header,
    ...rows.map((row) =>
      row.map((cell) => (typeof cell === 'number' ? number(cell) : cell)),
    ),
  ];
  const widths = header.map((_, col) =>
    Math.max(...cells.map((row) => row[col].length)),
  );
  return cells
    .map((row) =>
      row
        .map((cell, col) =>
          col === 0 ? cell.padEnd(widths[col]) : cell.padStart(widths[col]),
        )
        .join('  '),
    )
    .join('\n');
}

/**
 * The summary build.ts prints. Private repos appear as "private #n": CI logs of a public repo are
 * public. revealPrivate (local runs only) adds their names.
 */
export function formatSummary(
  dataset: Dataset,
  report: Report,
  options: { revealPrivate?: boolean; bytes: number; gzipBytes: number },
): string {
  let privateCount = 0;
  // A labeled repo's name is public already (config.labeledPrivate), so the summary shows it.
  const labels = report.repos.map((repo, i) =>
    repo.private
      ? `private #${++privateCount}${options.revealPrivate || dataset.repos[i].label ? ` (${repo.name})` : ''}`
      : repo.name,
  );
  const repoRows = report.repos
    .map((repo, i) => ({ ...repo, label: labels[i] }))
    .sort((a, b) => b.added + b.deleted - (a.added + a.deleted))
    .map((repo) => [
      repo.label,
      repo.commits,
      repo.agentCommits || '',
      repo.added,
      repo.deleted,
      repo.added + repo.deleted,
    ]);
  const { totals } = dataset;
  const yearRows = [...report.years.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, t]) => [
      String(year),
      t.commits,
      t.added,
      t.deleted,
      t.added + t.deleted,
    ]);
  const languageRows = [...report.languages.entries()]
    .sort(([, a], [, b]) => b - a)
    .map(([id, lines]) => [dataset.languages[id], lines]);
  const exclusionRows = [...report.exclusions.entries()].map(([rule, t]) => [
    rule,
    t.files,
    t.added,
    t.deleted,
  ]);

  const out = [
    'Per repo',
    table(
      ['repo', 'commits', 'by agent', '+lines', '-lines', 'particles'],
      [
        ...repoRows,
        [
          'total',
          totals.commits,
          '',
          totals.added,
          totals.deleted,
          totals.particles,
        ],
      ],
    ),
    '',
    'Per year (author date, UTC)',
    table(['year', 'commits', '+lines', '-lines', 'particles'], yearRows),
    '',
    'Lines added per language',
    table(['language', '+lines'], languageRows),
    '',
    'Removed by each exclusion rule (in my commits)',
    table(['rule', 'file changes', '+lines', '-lines'], exclusionRows),
    '',
    `Commits: ${number(totals.commits)}. Particles: ${number(totals.particles)} (${number(totals.added)} added + ${number(totals.deleted)} deleted lines).`,
    `Skipped: ${number(report.otherAuthorCommits)} commits by other authors, ${number(report.duplicates)} duplicates.`,
    `Output: ${number(options.bytes)} bytes, ${number(options.gzipBytes)} gzipped.`,
  ];
  for (const { repo, name, email, commits } of report.unlistedEmails) {
    const where =
      report.repos[repo].private && !options.revealPrivate
        ? labels[repo]
        : `${labels[repo]}, ${email}`;
    out.push(
      `Check: ${number(commits)} commits by "${name}" with an email not in config.emails (${where}).`,
    );
  }
  return out.join('\n');
}
