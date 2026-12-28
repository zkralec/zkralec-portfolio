/** Ticket Triage: hands the crew the ticket on the desk, and tells the desk what they found. */
import type { Desk } from '../desk';
import type { Name } from '../layouts';
import { TEAMS } from '../tickets';
import { Screen, type Settings } from './screen';
import type { Triage } from './triage';

/** They start once this much of the shed is in view. */
const ENOUGH = 0.45;

export class TriageScreen extends Screen<Triage> {
  private boards: HTMLElement[];
  private seen = false;
  /** The visitor's answer is being read. */
  private answered = false;
  /** Somebody watches, so what they find is worth reading out. */
  private watched = false;

  constructor(
    area: HTMLElement,
    settings: Settings,
    private desk: Desk,
  ) {
    super(area, settings);
    this.boards = [...area.querySelectorAll<HTMLElement>('.boards li')];
  }

  protected get name(): Name {
    return this.tall.matches ? 'triage-tall' : 'triage-wide';
  }

  private get matches(): number[] {
    return this.desk.check.matches.map(({ team }) => team);
  }

  protected ready(triage: Triage): void {
    triage.serve(this.matches);
    triage.onChange = () => this.say();
    if (this.seen) triage.welcome();
    this.say();
  }

  override async start(): Promise<void> {
    await super.start();
    const { desk, stop } = this;
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.at(-1)?.isIntersecting) return;
        watch.disconnect();
        this.seen = this.watched = true;
        this.place.welcome();
      },
      { threshold: ENOUGH },
    );
    watch.observe(this.box);
    stop.signal.addEventListener('abort', () => watch.disconnect());
    desk.onChange = (_, answered) => {
      const { place, player } = this;
      this.answered = answered;
      this.watched = true;
      this.ask(null);
      // Without motion it is before and after, with a fade between.
      if (player.paused) this.fade(() => place.show(this.matches));
      else if (answered)
        place.amend(this.matches, desk.ticket.matches.map(({ team }) => team)); // prettier-ignore
      else place.serve(this.matches);
    };
  }

  override end(): void {
    super.end();
    this.desk.onChange = () => undefined;
    this.desk.tell();
  }

  override again(): void {
    this.desk.clear();
    this.answered = false;
    this.place.serve(this.matches);
    super.again();
  }

  private say(): void {
    const { desk, boards, place } = this;
    const { phase, said } = place;
    boards.forEach((board, k) => board.toggleAttribute('data-lit', !!said[k]));
    if (phase === 'settled') {
      if (this.watched) desk.tell();
      else desk.done();
      return;
    }
    const k = said.indexOf(null);
    if (this.answered) desk.busy('Both teams read it again');
    else if (phase === 'fetching')
      desk.busy('The crew is fetching this ticket');
    else if (k < 0) desk.busy('All three rules are checked');
    else desk.busy(`Checking rule ${k + 1} of 3`, TEAMS[k]!.rule);
  }
}
