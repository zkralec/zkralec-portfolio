/** What the three pages at /lab/direction say. The words are the site's own, from src/content. */
import bay from '../assets/lab/direction/chesapeake.avif';
import field from '../assets/lab/direction/cmmc.avif';
import lanes from '../assets/lab/direction/ticket-triage.avif';
import { getProfile, getWork } from './content';
import { typeset } from './typeset';
import { statsFor } from './work';

/** The placeholders from the brief. */
export const HEADLINE = 'I build and ship software with AI.';
export const LEAD =
  'Software developer working in AI agents, orchestration and automation.';

/** The still chapters: a picture each (scripts/direction/sketches.ts), and what a particle in it is. */
const stills = {
  triage: {
    picture: lanes,
    alt: 'A stream of mixed colors that sorts itself into three lanes, one color each.',
    stands:
      'Every stroke stands for one ticket, and its color for the team it goes to. The tickets are made up.',
  },
  cmmc: {
    picture: field,
    alt: 'A field of points in rows. A thread runs through those already checked, up to the one being checked now.',
    stands:
      'Every point stands for one computer, checked one after the other. It is made up: no company data is shown.',
  },
  chesapeake: {
    picture: bay,
    alt: 'The shoreline of the Chesapeake Bay and its rivers, seen from the south, drawn in points of light.',
    stands:
      "Every point is a line I added or removed in this project. The shoreline is the bay's own, from public maps of the US Census Bureau.",
  },
};

interface ContactLink {
  label: string;
  value: string;
  href: string;
  /** For a file: the name it is saved under. */
  download?: string;
}

export async function getStudy() {
  const profile = await getProfile();
  const work = await getWork();
  const chapter = (id: string, name: string, anchor: string, how = name) => {
    const { data } = work.find((entry) => entry.id === id)!;
    const stats = statsFor(data.repos);
    return {
      ...data,
      id,
      name,
      anchor,
      href: `/work/${id}/`,
      /** The link to its case study. */
      how: `How ${how} works`,
      period:
        data.period ??
        (stats ? { start: stats.first, end: stats.last } : undefined),
    };
  };
  const still = (
    place: keyof typeof stills,
    ...of: Parameters<typeof chapter>
  ) => ({
    ...chapter(...of),
    ...stills[place],
    stands: typeset(stills[place].stands),
    place,
  });
  const artata = chapter('artata', 'Artata', 'artata');
  const sketches = [
    still('triage', 'ticket-triage', 'Ticket Triage', 'ticket-triage'),
    still('cmmc', 'cmmc-audit', 'CMMC', 'cmmc', 'the CMMC audit program'),
    still(
      'chesapeake',
      'chesapeake-community-connect',
      'Chesapeake',
      'chesapeake',
      'Chesapeake Community Connect',
    ),
  ];
  const [mail, ...rest]: ContactLink[] = profile.contactLinks;
  const { href } = profile.resume;
  // As in components/ui/ResumeLink.astro.
  const resume = href && {
    label: 'Resume',
    value: 'Download the PDF',
    href,
    download: 'Zachary-Kralec-Resume.pdf',
  };
  const links = resume ? [...rest, resume] : rest;
  return {
    artata,
    sketches,
    chapters: [artata, ...sketches],
    /** Artata's stack, as much of it as fits a line. */
    builtWith: artata.stack.slice(0, 3).join(', '),
    intro: profile.hero.description,
    mail,
    links,
  };
}
export type Study = Awaited<ReturnType<typeof getStudy>>;
