/**
 * Example tickets for the Ticket Triage set, and what the app says about each. The answers were made with the
 * rules in its public repository (github.com/zkralec/ticket-triage), not by hand; this page only replays
 * them. The wording of the rules and of the question is the app's own.
 */
export interface Team {
  name: string;
  /** Its name in two lines, for the board over its door. */
  board: [string, string];
  rule: string;
}

/** From left to right, as their doors are. */
export const TEAMS: readonly Team[] = [
  {
    name: 'Endpoint Support',
    board: ['Endpoint', 'Support'],
    rule: 'Endpoint Support owns VPN failures isolated to a managed device or client.',
  },
  {
    name: 'Network Operations',
    board: ['Network', 'Operations'],
    rule: 'Network Operations owns connectivity disruptions affecting multiple people on a shared network.',
  },
  {
    name: 'Identity & Access',
    board: ['Identity', '& Access'],
    rule: 'Identity & Access owns MFA enrollment failures after account resets.',
  },
];

export interface Check {
  /** The ticket's sentences. */
  text: string[];
  /** The teams whose rule matches, and the sentences that decided it. */
  matches: { team: number; by: number[] }[];
}
export interface Ticket extends Check {
  id: string;
  /** What it is called on its button. */
  name: string;
  summary: string;
  /** With two matches the app asks one question. The answer goes into the ticket, which is checked again. */
  question?: { text: string; yes: Check; no: Check };
}

const five =
  'Five employees on the same office Wi-Fi lose their VPN connection at the same time.';
const update =
  'So far, failures are limited to laptops that installed a recent VPN client update.';

export const TICKETS: readonly Ticket[] = [
  {
    id: 'office',
    name: 'Office VPN',
    summary: 'VPN disconnects every ten minutes',
    text: [five],
    matches: [{ team: 1, by: [0] }],
  },
  {
    id: 'laptop',
    name: 'One laptop',
    summary: 'VPN disconnects every ten minutes',
    text: [
      'My managed laptop started disconnecting after a VPN client update.',
      'Another managed laptop on the same Wi-Fi stays connected.',
    ],
    matches: [{ team: 0, by: [0, 1] }],
  },
  {
    id: 'mfa',
    name: 'MFA reset',
    summary: 'MFA enrollment fails after account reset',
    text: ['The MFA enrollment screen returns error MFA-403.'],
    matches: [{ team: 2, by: [0] }],
  },
  {
    id: 'mixed',
    name: 'Mixed signs',
    summary: 'VPN disconnects every ten minutes',
    text: [five, update],
    matches: [
      { team: 0, by: [1] },
      { team: 1, by: [0] },
    ],
    question: {
      text: 'Do devices without the VPN client update also disconnect on the same network?',
      yes: {
        text: [
          five,
          update,
          'Laptops without the VPN client update also disconnect on the same network.',
        ],
        matches: [{ team: 1, by: [0] }],
      },
      no: {
        text: [
          five,
          update,
          'Laptops without the VPN client update stay connected on the same Wi-Fi.',
        ],
        matches: [
          { team: 0, by: [1] },
          { team: 1, by: [0] },
        ],
      },
    },
  },
];
