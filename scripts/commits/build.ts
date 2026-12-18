// Builds src/data/commits.json, the dataset behind the particle scene: every commit I've shipped
// is a star and every line it changed is a particle. .github/workflows/commit-dataset.yml runs it
// every week.
//
//   npm run commits                      reads every repo, writes the dataset
//   npm run commits -- --reveal-private  also names private repos in the summary (never in CI)
//   npm run commits -- --public-only     skips the private repos; don't commit what it writes
//
// Public repos are listed in repos.json. The private ones, the token and the salt are secrets,
// set in .env locally and as Actions secrets in CI:
//   COMMITS_PRIVATE_REPOS  "owner/name" entries, separated by commas or whitespace
//   GITHUB_TOKEN           fine-grained, read-only Contents access to those repos
//   COMMITS_SALT           a long random string for the private ids; changing it reshuffles them
// Clones are cached in node_modules/.cache/commits.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { config } from './config.ts';
import { buildDataset, formatSummary, serialize } from './dataset.ts';
import {
  collectRepo,
  readRepoList,
  type RepoEntry,
  type RepoInput,
} from './git.ts';

const root = path.resolve(import.meta.dirname, '../..');
const { values: args } = parseArgs({
  options: {
    'reveal-private': { type: 'boolean', default: false },
    'public-only': { type: 'boolean', default: false },
    out: { type: 'string', default: path.join(root, 'src/data/commits.json') },
    cache: {
      type: 'string',
      default: path.join(root, 'node_modules/.cache/commits'),
    },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const privateList = args['public-only']
  ? ''
  : (process.env.COMMITS_PRIVATE_REPOS ?? '');
const token = process.env.GITHUB_TOKEN || undefined;
const salt = process.env.COMMITS_SALT || undefined;
// Without the private list the dataset would quietly lose most of its particles.
if (!args['public-only']) {
  const missing = [
    !privateList.trim() && 'COMMITS_PRIVATE_REPOS',
    !token && 'GITHUB_TOKEN',
    !salt && 'COMMITS_SALT',
  ].filter(Boolean);
  if (missing.length)
    fail(
      `Set ${missing.join(', ')} (see build.ts), or pass --public-only for a dataset without private repos.`,
    );
  if (salt!.length < 16)
    fail('COMMITS_SALT is too short: use at least 16 random characters.');
}

const repos = readRepoList(
  readFileSync(path.join(import.meta.dirname, 'repos.json'), 'utf8'),
  privateList,
);

/** Reads a few repos at a time; git spends most of its time waiting on the network. */
async function collectAll(
  entries: RepoEntry[],
  concurrency = 6,
): Promise<RepoInput[]> {
  const results: RepoInput[] = new Array(entries.length);
  let next = 0;
  let privateCount = 0;
  const labels = entries.map((entry) =>
    entry.private ? `private #${++privateCount}` : entry.repo,
  );
  const worker = async () => {
    while (next < entries.length) {
      const i = next++;
      try {
        results[i] = await collectRepo(entries[i], config, args.cache, token);
      } catch (error) {
        // git's message can quote the URL or the clone's path: name a private repo by its label.
        let message = (error as Error).message;
        if (entries[i].private) {
          const [owner, name] = entries[i].repo.split('/');
          message = message.replace(
            new RegExp(`${owner}(/|__)${name}`.replaceAll('.', '\\.'), 'gi'),
            labels[i],
          );
        }
        // eslint-disable-next-line preserve-caught-error -- Node would print the cause, unredacted.
        throw new Error(`${labels[i]}: ${message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

const started = performance.now();
console.log(`Reading ${repos.length} repos...`);
const inputs = await collectAll(repos);
const { dataset, report } = buildDataset(inputs, config, salt);
const json = serialize(dataset);
mkdirSync(path.dirname(args.out), { recursive: true });
writeFileSync(args.out, json);

const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(`Wrote ${path.relative(root, args.out)} in ${seconds} s.\n`);
console.log(
  formatSummary(dataset, report, {
    revealPrivate: args['reveal-private'],
    bytes: Buffer.byteLength(json),
    gzipBytes: gzipSync(json).byteLength,
  }),
);
