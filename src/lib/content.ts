import { getCollection, getEntry, type CollectionEntry } from 'astro:content';

export type Profile = CollectionEntry<'profile'>['data'];
export type Role = CollectionEntry<'experience'>['data'];

export type Work = CollectionEntry<'work'>;
/** What a project's page says before its full story, and a screenshot in that. */
type Short = Work['data']['short'];
export type Shot = Short['shots'][number];
/** A picture that the project made itself. */
export type Picture = Short['pictures'][number];
export type OtherWork = CollectionEntry<'otherWork'>['data'];

const byOrder = (
  a: { data: { order: number } },
  b: { data: { order: number } },
) => a.data.order - b.data.order;

export async function getProfile(): Promise<Profile> {
  const entry = await getEntry('profile', 'main');
  if (!entry)
    throw new Error('src/content/profile.yaml needs an entry with id "main"');
  return entry.data;
}

/** The projects with a page of their own, in the order that sitemap.xml has them. */
export async function getWork(): Promise<Work[]> {
  return (await getCollection('work')).sort(byOrder);
}

export async function getOtherWork(): Promise<OtherWork[]> {
  return (await getCollection('otherWork'))
    .sort(byOrder)
    .map((entry) => entry.data);
}

export async function getExperience(): Promise<Role[]> {
  return (await getCollection('experience'))
    .sort(byOrder)
    .map((entry) => entry.data);
}
