/** What the page at /lab/two-sided says, apart from its code. */
import { getProfile, getWork } from './content';
import { DOT } from './two-sided-code';

/** The placeholders from the brief. */
export const LEAD =
  'Software developer working in AI agents, orchestration and automation.';

/** The invitation from the home page's contact section, by itself. */
export const INVITATION =
  'If your team needs someone who can troubleshoot the workflow and build the tools around it, let’s talk.';

export async function getTwoSided() {
  const { contactLinks, resume } = await getProfile();
  const triage = (await getWork()).find(({ id }) => id === 'ticket-triage')!;
  const [mail, github, linkedin] = contactLinks;
  return {
    mail,
    github,
    linkedin,
    resume: resume.href,
    dot: DOT,
    triage: { data: triage.data, href: `/work/${triage.id}/` },
  };
}
