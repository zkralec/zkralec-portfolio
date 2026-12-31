/** The light's pages: the home page and the projects' own. */
import { getWork, type Work } from './content';

/** Where the light's home page is. It's "/" once it goes live. */
export const LIGHT_HOME = '/lab/light/';

/** The projects with a page of their own, in the home page's order. */
const PROJECTS = [
  'artata',
  'cmmc-audit',
  'ticket-triage',
  'chesapeake-community-connect',
] as const;
export type Project = (typeof PROJECTS)[number];

/** A project and the two next to it. From the last the way leads on to the first. */
export async function getProject(slug: Project) {
  const work = await getWork();
  const at = (i: number): Work => {
    const id = PROJECTS.at(i % PROJECTS.length);
    const entry = work.find((each) => each.id === id);
    if (!entry) throw new Error(`src/content/work has no "${id}"`);
    return entry;
  };
  const i = PROJECTS.indexOf(slug);
  return { entry: at(i), previous: at(i - 1), next: at(i + 1) };
}

/** A text's sentences. Where there's room each of them gets a line. */
export const sentencesOf = (text: string) => text.split(/(?<=\.) /);
