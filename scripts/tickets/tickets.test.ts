// The tickets on the page go where Ticket Triage would really send them. issue-triage.js is its own file,
// unchanged: src/frontend/issue-triage.js in zkralec/ticket-triage, at 2e3554a. It gets a pretend Jira.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sentences, tickets } from '../../src/lib/tickets.ts';
import { loadIssueTriage } from './issue-triage.js';

interface Verdict {
  status: string;
  team?: string;
  evidence?: string;
  question?: string;
}

const judge = (summary: string, description: string) =>
  new Promise<Verdict>((done) => {
    const issue = { fields: { summary, description } };
    loadIssueTriage(
      'IT-1',
      async () => ({ ok: true, json: async () => issue }),
      (verdict: Verdict) => {
        if (verdict.status !== 'loading') done(verdict);
      },
    );
  });

for (const ticket of tickets.flat()) {
  const says = sentences(ticket);
  const { decided, team, asks } = ticket;
  test(`“${says[0]}” ${team ? `goes to ${team}` : `asks “${asks}”`}`, async () => {
    const verdict = await judge(says[0], says.join(' '));
    assert.equal(verdict.team, team);
    assert.equal(verdict.question, asks);
    // The sentence it quotes is the one the light picks out.
    if (decided !== undefined)
      assert.equal(verdict.evidence?.trim(), says[decided]);
  });
}

test('the first ticket is about the VPN, whoever can’t connect', () => {
  const [ways, ...others] = tickets;
  assert.deepEqual(
    ways.map(({ who, team, asks }) => [who, team ?? asks]),
    [
      ['Everyone on the office Wi-Fi', 'Network Operations'],
      ['Only my managed laptop', 'Endpoint Support'],
      ['My cat', 'Are other users on the same network affected?'],
    ],
  );
  assert.equal(others.length, 3);
});
