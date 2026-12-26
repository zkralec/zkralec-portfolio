/**
 * The code on the backs at /lab/two-sided. All of it is real and from my public repositories, and every
 * link goes to the commit it was read at.
 */

export const DOT = 'https://github.com/zkralec/personal-dot';

/** Every line that moves a task from one status to the next, as of commit 15c2610 of personal-dot. */
export const steps = [
  {
    name: 'Queued',
    code: 'status=TaskStatus.QUEUED,',
    file: 'main.py',
    line: 120,
  },
  {
    name: 'Running',
    code: 'task.status = TaskStatus.RUNNING',
    file: 'jobs.py',
    line: 266,
  },
  {
    name: 'Waiting for approval',
    code: 'task.status = TaskStatus.WAITING_FOR_APPROVAL',
    file: 'jobs.py',
    line: 359,
  },
  {
    name: 'Queued again',
    code: 'task.status = TaskStatus.QUEUED',
    file: 'tool_routes.py',
    line: 160,
  },
  {
    name: 'Running',
    code: 'task.status = TaskStatus.RUNNING',
    file: 'jobs.py',
    line: 266,
  },
  {
    name: 'Succeeded',
    code: 'task.status = TaskStatus.SUCCEEDED',
    file: 'jobs.py',
    line: 380,
  },
].map((step) => ({
  ...step,
  href: `${DOT}/blob/15c2610/src/personal_dot/${step.file}#L${step.line}`,
}));

const TRIAGE = 'https://github.com/zkralec/ticket-triage';

/**
 * How Ticket Triage decides, lines 233 to 243 of src/frontend/issue-triage.js as of commit d949a2e. The
 * strip on the back lies on the group of lines that the ticket has got to. A phone has no room for two of
 * the lines, so `short` has them with an ellipsis.
 */
export const decision = {
  href: `${TRIAGE}/blob/d949a2e/src/frontend/issue-triage.js#L233-L243`,
  short: {
    'competingEvidence:': '…',
    'question:': 'question: askAboutConflict(…),',
  },
  groups: [
    {
      answer: 'reading',
      code: 'const matches = [network, endpoint, identity].filter(Boolean);',
    },
    {
      answer: 'more',
      code: `if (matches.length > 1) {
  return {
    status: 'conflict',
    competingEvidence: matches.map(({ team, evidence }) => ({ team, evidence })),
    question: askAboutConflict(network, endpoint, identity, canUseClientUpdate),
  };
}`,
    },
    {
      answer: 'one',
      code: `if (matches.length === 1) {
  return { status: 'recommended', ...matches[0] };
}`,
    },
  ],
};

const SITE = 'https://github.com/zkralec/zkralec-portfolio/blob';

/** The code behind Contact: this page's own link, and the lines of the profile that it gets its address from. */
export const letter = [
  {
    name: 'The link',
    file: 'Contact.astro',
    path: 'src/components/two-sided/Contact.astro',
    href: `${SITE}/lab/two-sided/src/components/two-sided/Contact.astro`,
    code: '<a href={mail.href}>{mail.value}</a>',
  },
  {
    name: 'The address',
    file: 'profile.yaml',
    path: 'src/content/profile.yaml',
    href: `${SITE}/ea5ea0c/src/content/profile.yaml#L16-L18`,
    code: `- label: Email
  value: zkralec@icloud.com
  href: mailto:zkralec@icloud.com`,
  },
];

/** The three rules in the order the code asks them, by the names it has for them. */
export const teams = [
  { rule: 'network', name: 'Network Operations' },
  { rule: 'endpoint', name: 'Endpoint Support' },
  { rule: 'identity', name: 'Identity & Access' },
];
