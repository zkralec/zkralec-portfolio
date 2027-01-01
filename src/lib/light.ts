import { getWork } from './content';

/** A project with a page of its own, and the two next to it. From the last the way leads on to the first. */
export async function getProject(slug: string) {
  const work = await getWork();
  const i = work.findIndex(({ id }) => id === slug);
  if (i < 0) throw new Error(`src/content/work has no "${slug}"`);
  return {
    entry: work[i],
    previous: work.at(i - 1) ?? work[i],
    next: work[(i + 1) % work.length],
  };
}

/** A text's sentences. Where there's room each of them gets a line. */
export const sentencesOf = (text: string) => text.split(/(?<=\.) /);
