import { getCollection, getEntry, type CollectionEntry } from 'astro:content';

export type Profile = CollectionEntry<'profile'>['data'];
export type Role = CollectionEntry<'experience'>['data'];
export type SkillGroup = CollectionEntry<'techStack'>['data'];

export type Project = CollectionEntry<'projects'>;
export type ProjectKind = Project['data']['kind'];
export type ProjectOf<K extends ProjectKind> = Project & {
  data: Extract<Project['data'], { kind: K }>;
};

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

export async function getProjects<K extends ProjectKind>(kind: K) {
  const entries = await getCollection(
    'projects',
    (entry): entry is ProjectOf<K> => entry.data.kind === kind,
  );
  return entries.sort(byOrder);
}

export async function getExperience(): Promise<Role[]> {
  return (await getCollection('experience'))
    .sort(byOrder)
    .map((entry) => entry.data);
}

export async function getTechStack(): Promise<SkillGroup[]> {
  return (await getCollection('techStack'))
    .sort(byOrder)
    .map((entry) => entry.data);
}
