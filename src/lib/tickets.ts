/**
 * The tickets in Ticket Triage's piece of the page. They're made up, in people's own words, but what comes of
 * each is what ticket-triage's own rules make of it (scripts/tickets/tickets.test.ts runs them): its first
 * sentence is the summary, and all of them are the description.
 */
export interface Ticket {
  /** The opening words, where they can be swapped. The first sentence goes on from there. */
  who?: string;
  says: string[];
  /** Which sentence decided it, and the team it goes to. */
  decided?: number;
  team?: string;
  /** Or what's asked when nothing in it decides. */
  asks?: string;
}

const network = 'Are other users on the same network affected?';
const vpn = [
  'can’t connect to the VPN.',
  'Not to be dramatic.',
  'We are now talking to each other.',
];

/** Each ticket, or the ways its opening words can go. */
export const tickets: Ticket[][] = [
  [
    {
      who: 'Everyone on the office Wi-Fi',
      says: vpn,
      decided: 0,
      team: 'Network Operations',
    },
    {
      who: 'Only my managed laptop',
      says: vpn,
      decided: 0,
      team: 'Endpoint Support',
    },
    { who: 'My cat', says: vpn, asks: network },
  ],
  [
    {
      says: [
        'My managed laptop can’t connect after the VPN client update.',
        'My coworker’s works fine, which is honestly insulting.',
        'I didn’t touch anything.',
      ],
      decided: 0,
      team: 'Endpoint Support',
    },
  ],
  [
    {
      says: [
        'My VPN disconnects again.',
        'It knows what it did.',
        'Thanks, you’re the best!',
      ],
      asks: network,
    },
  ],
  [
    {
      says: [
        'I got a new phone.',
        'After my account reset, MFA enrollment keeps failing.',
        'It wants proof that I’m me.',
      ],
      decided: 1,
      team: 'Identity & Access',
    },
  ],
];

/** A ticket's sentences as they read. */
export const sentences = ({ who, says: [first, ...more] }: Ticket) => [
  who ? `${who} ${first}` : first,
  ...more,
];
