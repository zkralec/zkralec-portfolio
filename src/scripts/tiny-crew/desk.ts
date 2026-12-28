/**
 * The desk beside the shed: which example ticket is being looked at, and what the page says about it. The
 * page has all of it in its HTML and shows the right part with CSS alone (tiny-crew.css), so it works
 * without any scene; with one, the answer appears once the crew has found it.
 */
import { TEAMS, TICKETS, type Check, type Ticket } from './tickets';

export class Desk {
  /** Another ticket, or the same one with an answer added to it. */
  onChange: (check: Check, answered: boolean) => void = () => undefined;
  private status: HTMLElement;

  constructor(private node: HTMLElement) {
    this.status = node.querySelector<HTMLElement>('[role="status"]')!;
    node.addEventListener('change', ({ target }) => {
      const { name } = target as HTMLInputElement;
      if (name === 'ticket') this.clear();
      this.done();
      this.onChange(this.check, name === 'answer');
    });
  }

  private value(name: string): string | undefined {
    return this.node.querySelector<HTMLInputElement>(`[name="${name}"]:checked`)?.value; // prettier-ignore
  }
  get ticket(): Ticket {
    return TICKETS.find(({ id }) => id === this.value('ticket')) ?? TICKETS[0]!;
  }
  /** The ticket as it reads now. */
  get check(): Check {
    const { question } = this.ticket;
    const answer = this.value('answer');
    if (question && answer) return answer === 'yes' ? question.yes : question.no; // prettier-ignore
    return this.ticket;
  }
  private get key(): string {
    const { id, question } = this.ticket;
    const answer = question && this.value('answer');
    return answer ? `${id}-${answer}` : id;
  }

  /** Takes the visitor's answer back. */
  clear(): void {
    this.node
      .querySelectorAll<HTMLInputElement>('[name="answer"]')
      .forEach((input) => (input.checked = false));
  }

  /** The crew is at it: what they do now, in place of the answer. */
  busy(title: string, text = ''): void {
    const { node } = this;
    node.dataset['checking'] = '';
    const [first, second] = node.querySelectorAll(`[data-key="${this.key}"] .progress > *`); // prettier-ignore
    if (first!.textContent !== title) first!.textContent = title;
    if (second!.textContent !== text) second!.textContent = text;
    if (this.status.textContent) this.status.textContent = '';
  }

  /** The answer is there. */
  done(): void {
    delete this.node.dataset['checking'];
  }

  /** And is read out. */
  tell(): void {
    this.done();
    const { ticket, check } = this;
    const [first, second] = check.matches;
    const team = TEAMS[first!.team]!;
    let text = `Recommended: ${team.name}. ${team.rule}`;
    if (second)
      text = check === ticket ? `Two rules match. ${ticket.question?.text ?? ''}` : 'Both rules still match, so no team is recommended. A person decides.'; // prettier-ignore
    if (this.status.textContent !== text) this.status.textContent = text;
  }
}
