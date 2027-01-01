// Builds a fixture repo with known commits, reads it the way build.ts reads GitHub (a bare,
// blobless clone over file://) and checks author merging, exclusions and private redaction.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { config as realConfig, type Config } from './config.ts';
import { buildDataset, serialize } from './dataset.ts';
import {
  collectRepo,
  parseLog,
  readRepoList,
  type RepoEntry,
  type RepoInput,
} from './git.ts';

const ME = { name: 'zkralec', email: 'me@example.com' };
const ME_NOREPLY = {
  name: 'Zachary Kralec',
  email: '123+me@users.noreply.github.com',
};
const MY_LAPTOP = { name: 'Zachary Kralec', email: 'zack@laptop.local' };
const SOMEONE = { name: 'Someone Else', email: 'someone@example.com' };
const AGENT = { name: 'Claude', email: 'noreply@anthropic.com' };
const BOT = {
  name: 'dependabot[bot]',
  email: '49699333+dependabot[bot]@users.noreply.github.com',
};

// The real exclusions and languages; only the identities are the fixture's.
const config: Config = {
  ...realConfig,
  emails: [ME.email, ME_NOREPLY.email],
  names: ['zkralec', 'Zachary Kralec'],
  ownAccounts: ['me'],
  labeledPrivate: [],
};

const lines = (count: number, tag: string, from = 0) =>
  Array.from({ length: count }, (_, i) => `${tag} ${from + i}\n`).join('');

let work: string;
let fixture: string;
let cache: string;
const subjects: string[] = [];
let shas: string[] = [];

function makeFixture() {
  const env = (who: { name: string; email: string }, date: string) => ({
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
    GIT_COMMITTER_DATE: date,
  });
  const git = (args: string[], who = ME, date = '2024-01-01T00:00:00Z') =>
    execFileSync('git', args, {
      cwd: fixture,
      env: env(who, date),
      encoding: 'utf8',
    });
  const write = (files: Record<string, string | Buffer>) => {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(fixture, file)), { recursive: true });
      writeFileSync(path.join(fixture, file), content);
    }
  };
  const commit = (
    who: { name: string; email: string },
    date: string,
    message: string,
    files: Record<string, string | Buffer>,
  ) => {
    write(files);
    git(['add', '-A'], who, date);
    git(['commit', '--quiet', '--no-gpg-sign', '-m', message], who, date);
    subjects.push(message.split('\n')[0]);
  };

  git(['init', '--quiet', '-b', 'main']);
  // Lets the blobless clone and its lazy fetches work over file://, as they do with GitHub.
  git(['config', 'uploadpack.allowFilter', 'true']);
  git(['config', 'uploadpack.allowAnySHA1InWant', 'true']);

  commit(ME, '2024-03-01T12:00:00Z', 'Add the app', {
    'src/app.ts': lines(10, 'app'),
    'README.md': lines(3, 'readme'),
    'package.json': lines(5, 'pkg'),
    'package-lock.json': lines(100, 'lock'),
    'node_modules/left-pad/index.js': lines(50, 'pad'),
    'assets/logo.png': Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0x0d, 0, 1, 2, 3,
    ]),
    'test/fixtures/sample.json': lines(20, 'fixture'),
  });
  commit(ME_NOREPLY, '2024-06-15T12:00:00Z', 'Tune the app', {
    'src/app.ts': 'app zero\n' + lines(9, 'app', 1) + 'app 10\n',
    'venv/lib/site.py': lines(30, 'venv'),
    'venv/pyvenv.cfg': lines(3, 'cfg'),
    // My own code, kept in venv/ the way the early scrapers did.
    'venv/scraper.py': lines(5, 'scraper'),
    'dist/bundle.js': lines(40, 'bundle'),
    '.claude/skills/skill.md': lines(7, 'skill'),
    'artifacts/run.json': lines(9, 'run'),
  });
  commit(SOMEONE, '2025-01-10T12:00:00Z', "Someone else's work", {
    'src/other.ts': lines(15, 'other'),
  });
  commit(AGENT, '2025-02-01T12:00:00Z', 'Agent change', {
    'src/agent.py': lines(6, 'agent'),
  });
  commit(BOT, '2025-02-02T12:00:00Z', 'Bump dependencies', {
    'package-lock.json': lines(100, 'lock') + lines(4, 'bump'),
  });
  commit(ME, '2025-03-01T12:00:00Z', 'Update the lockfile', {
    'package-lock.json':
      'lock a\nlock b\n' +
      lines(98, 'lock', 2) +
      lines(4, 'bump') +
      'lock 100\n',
  });
  git(['mv', 'src/app.ts', 'src/main.ts']);
  commit(ME, '2025-04-01T12:00:00Z', 'Rename the app', {
    'src/main.ts': 'app zero\n' + lines(9, 'app', 1) + 'app 10\napp 11\n',
  });

  // Merged through a merge commit: the feature commit counts, the merge doesn't.
  git(['switch', '--quiet', '-c', 'feature']);
  commit(ME, '2025-05-01T12:00:00Z', 'Add a feature', {
    'src/feature.ts': lines(4, 'feature'),
  });
  git(['switch', '--quiet', 'main']);
  git(
    [
      'merge',
      '--quiet',
      '--no-ff',
      '--no-gpg-sign',
      '-m',
      'Merge feature',
      'feature',
    ],
    ME,
    '2025-05-02T12:00:00Z',
  );

  // Never reaches the default branch, so it hasn't shipped.
  git(['switch', '--quiet', '-c', 'unshipped']);
  commit(ME, '2025-05-10T12:00:00Z', 'Unshipped work', {
    'src/unshipped.ts': lines(8, 'wip'),
  });
  git(['switch', '--quiet', 'main']);

  commit(MY_LAPTOP, '2025-06-01T12:00:00Z', 'Commit from an unlisted email', {
    'src/laptop.ts': lines(2, 'laptop'),
  });
  commit(
    ME,
    '2025-07-01T12:00:00Z',
    'Fix “quotes” and the subject line\nwhich wraps\n\nBody text.',
    {
      'src/main.ts':
        'app zero\n' + lines(9, 'app', 1) + 'app 10\napp 11\napp 12\n',
    },
  );

  shas = git(['rev-list', '--all']).trim().split('\n');
}

const entry = (repo: string, isPrivate = false): RepoEntry => ({
  repo,
  ...(isPrivate ? { private: true } : {}),
  url: `file://${fixture}`,
});

const read = (repo: RepoEntry) =>
  collectRepo(repo, config, cache, 'unused-token');

before(() => {
  work = mkdtempSync(path.join(tmpdir(), 'commits-test-'));
  fixture = path.join(work, 'fixture');
  cache = path.join(work, 'cache');
  mkdirSync(fixture);
  makeFixture();
});

after(() => rmSync(work, { recursive: true, force: true }));

describe('a public repo I own', () => {
  let input: RepoInput;
  let result: ReturnType<typeof buildDataset>;
  before(async () => {
    input = await read(entry('me/fixture'));
    result = buildDataset([input], config);
  });

  test('counts my commits under both names and emails, my agent, and nobody else', () => {
    assert.deepEqual(
      result.dataset.commits.map((commit) => commit.message),
      [
        'Add the app',
        'Tune the app',
        'Agent change',
        'Update the lockfile',
        'Rename the app',
        'Add a feature',
        'Fix “quotes” and the subject line',
      ],
    );
    assert.equal(result.report.repos[0].agentCommits, 1);
    // Someone else, the bot and the unlisted email.
    assert.equal(result.report.otherAuthorCommits, 3);
  });

  test('flags my name with an email that is not in the config', () => {
    assert.deepEqual(result.report.unlistedEmails, [
      { repo: 0, name: MY_LAPTOP.name, email: MY_LAPTOP.email, commits: 1 },
    ]);
  });

  test('counts only lines that survive the exclusions, renames as their changes', () => {
    const counts = result.dataset.commits.map(({ added, deleted, langs }) => ({
      added,
      deleted,
      langs,
    }));
    assert.deepEqual(counts, [
      { added: 18, deleted: 0, langs: { ts: 10, md: 3, config: 5 } },
      { added: 7, deleted: 1, langs: { ts: 2, py: 5 } },
      { added: 6, deleted: 0, langs: { py: 6 } },
      // A lockfile-only commit stays a star with no particles.
      { added: 0, deleted: 0, langs: {} },
      { added: 1, deleted: 0, langs: { ts: 1 } },
      { added: 4, deleted: 0, langs: { ts: 4 } },
      { added: 1, deleted: 0, langs: { ts: 1 } },
    ]);
    assert.deepEqual(result.dataset.totals, {
      commits: 7,
      added: 37,
      deleted: 1,
      particles: 38,
    });
  });

  test('reports what each exclusion rule removed', () => {
    const removed = Object.fromEntries(
      [...result.report.exclusions].filter(([, tally]) => tally.files > 0),
    );
    assert.deepEqual(removed, {
      vendored: { files: 3, added: 83, deleted: 0 },
      'agent tooling': { files: 1, added: 7, deleted: 0 },
      'artifacts/': { files: 1, added: 9, deleted: 0 },
      'build output': { files: 1, added: 40, deleted: 0 },
      lockfiles: { files: 2, added: 103, deleted: 2 },
      'images, media, fonts, binaries': { files: 1, added: 0, deleted: 0 },
      'data files and fixtures': { files: 1, added: 20, deleted: 0 },
    });
  });

  test('keeps public ids, names and first lines, oldest first, by year', () => {
    const { dataset, report } = result;
    assert.deepEqual(dataset.repos, [{ name: 'me/fixture' }]);
    for (const commit of dataset.commits) {
      assert.match(commit.id, /^[0-9a-f]{12}$/);
      assert.ok(shas.some((sha) => sha.startsWith(commit.id)));
      assert.equal(commit.private, undefined);
    }
    const times = dataset.commits.map((commit) => commit.time);
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b),
    );
    assert.deepEqual(Object.fromEntries(report.years), {
      2024: { commits: 2, added: 25, deleted: 1 },
      2025: { commits: 5, added: 12, deleted: 0 },
    });
  });

  test('serializes the same bytes every time', () => {
    assert.equal(
      serialize(result.dataset),
      serialize(buildDataset([input], config).dataset),
    );
    assert.deepEqual(JSON.parse(serialize(result.dataset)), result.dataset);
  });
});

test("an agent's commits don't count in someone else's repo", async () => {
  const { dataset } = buildDataset(
    [await read(entry('someone/fixture'))],
    config,
  );
  assert.equal(dataset.totals.commits, 6);
  assert.ok(
    !dataset.commits.some((commit) => commit.message === 'Agent change'),
  );
});

describe('a private repo', () => {
  let input: RepoInput;
  before(async () => {
    input = await read(entry('me/secret-fixture', true));
  });

  test('keeps counts and times but no name, message or hash', () => {
    const { dataset } = buildDataset([input], config, 'salt-one-0123456789');
    const json = serialize(dataset);
    assert.deepEqual(dataset.repos, [{ private: true }]);
    assert.deepEqual(dataset.totals, {
      commits: 7,
      added: 37,
      deleted: 1,
      particles: 38,
    });
    for (const commit of dataset.commits) {
      assert.equal(commit.private, true);
      assert.equal('message' in commit, false);
    }
    assert.ok(!json.includes('secret-fixture'));
    for (const subject of subjects) assert.ok(!json.includes(subject), subject);
    for (const sha of shas) assert.ok(!json.includes(sha.slice(0, 7)), sha);
  });

  test('salts the ids: stable for one salt, different for another', () => {
    const ids = (salt: string) =>
      buildDataset([input], config, salt).dataset.commits.map((c) => c.id);
    const first = input.commits.find(
      (commit) => commit.subject === 'Add the app',
    )!;
    const expected = createHmac('sha256', 'salt-one-0123456789')
      .update(first.sha)
      .digest('hex')
      .slice(0, 12);
    assert.equal(ids('salt-one-0123456789')[0], expected);
    assert.deepEqual(ids('salt-one-0123456789'), ids('salt-one-0123456789'));
    assert.notDeepEqual(ids('salt-one-0123456789'), ids('salt-two-0123456789'));
  });

  test('refuses to run without a salt', () => {
    assert.throws(() => buildDataset([input], config), /COMMITS_SALT/);
  });

  test('carries a label only when config.labeledPrivate names the repo', async () => {
    const other = await read(entry('me/other-fixture', true));
    const labeled = { ...config, labeledPrivate: ['Secret-Fixture'] };
    const { dataset } = buildDataset(
      [input, other],
      labeled,
      'salt-one-0123456789',
    );
    assert.deepEqual(dataset.repos, [
      { private: true, label: 'secret-fixture' },
      { private: true },
    ]);
    // Still no messages or hashes, and the unlabeled repo's name never appears.
    const json = serialize(dataset);
    assert.ok(dataset.commits.every((commit) => !('message' in commit)));
    assert.ok(!json.includes('other-fixture'));
  });

  test('fails when a labeled name matches no private repo', () => {
    const renamed = { ...config, labeledPrivate: ['renamed'] };
    assert.throws(
      () => buildDataset([input], renamed, 'salt-one-0123456789'),
      /labeledPrivate lists "renamed"/,
    );
  });

  test('a commit in a public and a private repo is kept as public', async () => {
    const publicInput = await read(entry('me/fixture'));
    const { dataset, report } = buildDataset(
      [input, publicInput],
      config,
      'salt-one-0123456789',
    );
    assert.equal(dataset.totals.commits, 7);
    assert.ok(
      dataset.commits.every((commit) => commit.repo === 1 && commit.message),
    );
    assert.equal(report.duplicates, 7);
  });
});

test('parseLog survives separators inside a message', () => {
  const sha = 'a'.repeat(40);
  const out = `\x1e${sha}\x1fMe\x1fme@example.com\x1f1700000000\x1fOdd \x1e subject\n\nBody \x1f\n\0\n3\t1\tsrc/a b.ts\0`;
  assert.deepEqual(parseLog(out), [
    {
      sha,
      authorName: 'Me',
      authorEmail: 'me@example.com',
      time: 1700000000,
      subject: 'Odd \x1e subject',
      files: [{ path: 'src/a b.ts', added: 3, deleted: 1, binary: false }],
    },
  ]);
});

describe('readRepoList', () => {
  test('lists public repos, then private ones from the secret', () => {
    assert.deepEqual(readRepoList('["a/b", "c/d"]', ' me/x,me/y.z\nme/w '), [
      { repo: 'a/b' },
      { repo: 'c/d' },
      { repo: 'me/x', private: true },
      { repo: 'me/y.z', private: true },
      { repo: 'me/w', private: true },
    ]);
    assert.deepEqual(readRepoList('["a/b"]', ''), [{ repo: 'a/b' }]);
  });

  test('rejects malformed lists without quoting the private one', () => {
    assert.throws(
      () => readRepoList('[{"repo":"a/b"}]', ''),
      /array of "owner\/name" strings/,
    );
    assert.throws(() => readRepoList('["nope"]', ''), /"nope" isn't/);
    assert.throws(() => readRepoList('["a/b", "A/B"]', ''), /twice/);
    for (const privateList of [
      'me/secret,nope',
      'me/secret me/SECRET',
      'a/b',
    ]) {
      assert.throws(
        () => readRepoList('["a/b"]', privateList),
        (error: Error) =>
          /COMMITS_PRIVATE_REPOS/.test(error.message) &&
          !/secret|nope/i.test(error.message),
      );
    }
  });
});
