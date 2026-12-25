// /lab/direction/readings.json: what the Instrument direction's readout shows for each commit. A private
// repo has no name here, only "Private repository" on the page; Artata's is the one that may be named.
import type { APIRoute } from 'astro';
import dataset from '../../../data/commits.json';
import type { ArchiveDataset } from '../../../lib/archive';
import type { ReadingsFile } from '../../../scripts/direction/reading';

const languages: Record<string, string> = dataset.languages;

export const GET: APIRoute = () => {
  const names = dataset.repos.map((repo) =>
    'private' in repo
      ? 'label' in repo && repo.label === 'artata'
        ? 'Artata'
        : null
      : repo.name!.split('/')[1],
  );
  const kinds = Object.keys(languages);
  // A commit that changed no counted line leaves no mark on the chart, so there's nothing to read.
  const changed = (dataset as ArchiveDataset).commits.filter(
    ({ added, deleted }) => added + deleted > 0,
  );
  const rows = changed.map((commit) => {
    const [main] = Object.entries(commit.langs).sort(
      ([, a = 0], [, b = 0]) => b - a,
    );
    return [
      commit.time,
      commit.repo,
      commit.added,
      commit.deleted,
      main ? kinds.indexOf(main[0]) : -1,
    ];
  });
  return Response.json({
    names,
    languages: Object.values(languages),
    rows,
  } satisfies ReadingsFile);
};
