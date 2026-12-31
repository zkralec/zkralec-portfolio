// The case studies as the content folder has them, so a new one is tested without editing tests.
import { readdirSync, readFileSync } from 'node:fs';
import { statsFor, type StatsDataset } from '../src/lib/work';

interface CaseStudy {
  slug: string;
  order: number;
  /** `repos` from the frontmatter: public "owner/name" refs or private labels. */
  repos: string[];
}

const folder = 'src/content/work';

function read(file: string): CaseStudy {
  const text = readFileSync(`${folder}/${file}`, 'utf8');
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
  const order = Number(/^order:\s*(\d+)/m.exec(frontmatter)?.[1]);
  // Block lists only ("repos:" then "  - name" lines): the form the case studies use.
  const block = /^repos:\n((?:\s+- .+\n?)*)/m.exec(frontmatter)?.[1] ?? '';
  const repos = [...block.matchAll(/- (.+)/g)].map(([, ref]) => ref.trim());
  if (!Number.isFinite(order)) throw new Error(`${file} has no order`);
  return { slug: file.replace(/\.mdx$/, ''), order, repos };
}

export const caseStudyData: CaseStudy[] = readdirSync(folder)
  .filter((file) => file.endsWith('.mdx'))
  .map(read)
  .sort((a, b) => a.order - b.order);

export const caseStudies = caseStudyData.map(({ slug }) => slug);

/** What the commit dataset has on one, if its repos are in there. */
export function statsOf(slug: string) {
  const { repos } = caseStudyData.find((each) => each.slug === slug)!;
  return statsFor(
    repos,
    JSON.parse(readFileSync('src/data/commits.json', 'utf8')) as StatsDataset,
  );
}
