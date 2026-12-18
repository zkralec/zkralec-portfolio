// Reads repos with git, never the GitHub API: numstat gives exact per-file counts and there are no
// rate limits. Each repo is a bare, blobless clone; git fetches file contents only for the commits
// it diffs.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { devNull } from 'node:os';
import path from 'node:path';
import type { Config } from './config.ts';

export interface RepoEntry {
  /** owner/name on GitHub. */
  repo: string;
  /** Leaves out the name and messages and salts the ids. Read with GITHUB_TOKEN. */
  private?: boolean;
  /** Clone from here instead of GitHub. The tests point it at a fixture repo. */
  url?: string;
}

export interface FileChange {
  /** After a rename, the new path. */
  path: string;
  added: number;
  deleted: number;
  binary: boolean;
}

export interface RawCommit {
  sha: string;
  authorName: string;
  authorEmail: string;
  /** Author date, Unix seconds. */
  time: number;
  /** The message's first line. */
  subject: string;
  files: FileChange[];
}

export interface AuthorCount {
  name: string;
  email: string;
  commits: number;
}

export interface RepoInput {
  entry: RepoEntry;
  /** Every author on the default branch, merges left out. */
  authors: AuthorCount[];
  /** Commits by my emails (and agents' in my own repos), with numstat. */
  commits: RawCommit[];
}

/** Each clone's default branch is fetched into this ref; it's the only history read. */
const SHIPPED = 'refs/commits-dataset/shipped';
const RS = '\x1e';
const US = '\x1f';

/**
 * The repos to read, in dataset order. Public ones come from repos.json, which ships with the
 * site. Private ones come from COMMITS_PRIVATE_REPOS (a secret: "owner/name" entries separated
 * by commas or whitespace), so neither the repo nor the dataset's order of anonymous repos names
 * them. Errors about the private list never quote it: CI logs are public.
 */
export function readRepoList(json: string, privateList: string): RepoEntry[] {
  const listed: unknown = JSON.parse(json);
  if (
    !Array.isArray(listed) ||
    !listed.every((repo) => typeof repo === 'string')
  )
    throw new Error('repos.json must be an array of "owner/name" strings.');
  const entries: RepoEntry[] = [
    ...listed.map((repo: string) => ({ repo })),
    ...privateList
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((repo) => ({ repo, private: true })),
  ];
  const seen = new Set<string>();
  for (const { repo, private: isPrivate } of entries) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
      throw new Error(
        isPrivate
          ? 'COMMITS_PRIVATE_REPOS has an entry that isn\'t "owner/name".'
          : `repos.json: "${repo}" isn't "owner/name".`,
      );
    if (seen.has(repo.toLowerCase()))
      throw new Error(
        isPrivate
          ? 'COMMITS_PRIVATE_REPOS repeats a repo, or lists one that repos.json lists.'
          : `repos.json lists ${repo} twice.`,
      );
    seen.add(repo.toLowerCase());
  }
  return entries;
}

/**
 * Runs git without the user's or the system's git config, so credential helpers, mailmaps and
 * diff settings can't change the result. A token goes in through GIT_CONFIG_* variables: it's
 * never an argument (visible in the process list) or part of a URL (saved in the clone).
 */
function gitEnv(token?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  };
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = 'http.https://github.com/.extraHeader';
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${basic}`;
  }
  return env;
}

function git(args: string[], token?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      env: gitEnv(token),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve(Buffer.concat(out).toString('utf8'));
      let message = Buffer.concat(err).toString('utf8').trim();
      if (token) message = message.replaceAll(token, '***');
      reject(
        new Error(
          `git ${args.find((a) => !a.startsWith('-'))} exited ${code}: ${message}`,
        ),
      );
    });
  });
}

/** Clones the repo into the cache, or updates the cached clone, and returns its git dir. */
async function sync(
  entry: RepoEntry,
  cacheDir: string,
  token?: string,
): Promise<string> {
  const gitDir = path.join(cacheDir, `${entry.repo.replace('/', '__')}.git`);
  const url = entry.url ?? `https://github.com/${entry.repo}.git`;
  if (!existsSync(gitDir)) {
    mkdirSync(cacheDir, { recursive: true });
    const clone = [
      'clone',
      '--quiet',
      '--bare',
      '--filter=blob:none',
      '--single-branch',
    ];
    await git([...clone, '--no-tags', url, gitDir], token);
  } else {
    await git(['--git-dir', gitDir, 'remote', 'set-url', 'origin', url]);
  }
  // HEAD on the remote is its default branch: what has shipped.
  await git(
    [
      '--git-dir',
      gitDir,
      'fetch',
      '--quiet',
      '--no-tags',
      'origin',
      `+HEAD:${SHIPPED}`,
    ],
    token,
  );
  return gitDir;
}

async function readAuthors(gitDir: string): Promise<AuthorCount[]> {
  const out = await git([
    '--git-dir',
    gitDir,
    'log',
    SHIPPED,
    '--no-merges',
    '--no-mailmap',
    `--format=%an${US}%ae`,
  ]);
  const counts = new Map<string, AuthorCount>();
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [name, email] = line.split(US);
    const author = counts.get(line) ?? { name, email, commits: 0 };
    author.commits++;
    counts.set(line, author);
  }
  return [...counts.values()];
}

async function readCommits(
  gitDir: string,
  emails: string[],
  token?: string,
): Promise<RawCommit[]> {
  const out = await git(
    [
      '--git-dir',
      gitDir,
      'log',
      SHIPPED,
      '--no-merges',
      '--no-mailmap',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '-M',
      '--numstat',
      '-z',
      `--format=${RS}%H${US}%an${US}%ae${US}%at${US}%B`,
      // Narrows the log to my commits so git fetches no one else's files. dataset.ts checks the
      // email exactly; --author only matches a substring of "Name <email>".
      '--fixed-strings',
      '--regexp-ignore-case',
      ...emails.map((email) => `--author=${email}`),
    ],
    token,
  );
  return parseLog(out);
}

const isRecordStart = (piece: string) => {
  const end = piece.indexOf(US);
  return end >= 40 && /^[0-9a-f]+$/.test(piece.slice(0, end));
};

/** Parses `git log -z --numstat` written with readCommits' format. */
export function parseLog(out: string): RawCommit[] {
  // A message could contain the record separator, so a record starts only where a hash follows.
  const records: string[] = [];
  for (const piece of out.split(RS).slice(1)) {
    if (isRecordStart(piece) || !records.length) records.push(piece);
    else records[records.length - 1] += RS + piece;
  }
  return records.map((record) => {
    const headerEnd = record.indexOf('\0');
    const header = headerEnd === -1 ? record : record.slice(0, headerEnd);
    const [sha, authorName, authorEmail, time, ...message] = header.split(US);
    return {
      sha,
      authorName,
      authorEmail,
      time: Number(time),
      subject: message.join(US).trim().split('\n')[0].trim(),
      files: headerEnd === -1 ? [] : parseNumstat(record.slice(headerEnd + 1)),
    };
  });
}

function parseNumstat(text: string): FileChange[] {
  const tokens = text.replace(/^\n/, '').split('\0');
  const files: FileChange[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!tokens[i]) continue;
    const match = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(tokens[i]);
    if (!match)
      throw new Error(`Unexpected numstat entry: ${JSON.stringify(tokens[i])}`);
    let filePath = match[3];
    // A rename leaves the path empty; the old and new paths follow as their own entries.
    if (filePath === '') {
      filePath = tokens[i + 2];
      i += 2;
    }
    const binary = match[1] === '-';
    files.push({
      path: filePath,
      added: binary ? 0 : Number(match[1]),
      deleted: binary ? 0 : Number(match[2]),
      binary,
    });
  }
  return files;
}

/**
 * Reads one repo's default branch. A public repo is read without the token, so a private repo
 * listed as public fails here instead of publishing its name and messages.
 */
export async function collectRepo(
  entry: RepoEntry,
  config: Config,
  cacheDir: string,
  token?: string,
): Promise<RepoInput> {
  if (entry.private && !token)
    throw new Error('GITHUB_TOKEN is needed to read private repos.');
  const auth = entry.private ? token : undefined;
  const gitDir = await sync(entry, cacheDir, auth);
  const owner = entry.repo.split('/')[0].toLowerCase();
  const own = config.ownAccounts.some(
    (account) => account.toLowerCase() === owner,
  );
  const emails = [...config.emails, ...(own ? config.agentEmails : [])];
  const [authors, commits] = await Promise.all([
    readAuthors(gitDir),
    readCommits(gitDir, emails, auth),
  ]);
  return { entry, authors, commits };
}
