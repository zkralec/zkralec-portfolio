/** The hero: the approval, and which headline it is. */
import type { Name } from '../layouts';
import type { Hero } from './hero';
import { Screen, type Settings } from './screen';
import type { Phase } from './show';

const STATUS: Record<Phase, string> = {
  checking: 'The crew is checking it.',
  waiting: 'It waits for you.',
  moving: 'On its way to the headline.',
  done: 'Done. It’s in place.',
};

export class HeroScreen extends Screen<Hero> {
  private headline: 'when' | 'work' = 'when';
  private button: HTMLButtonElement;
  private status: HTMLElement;

  constructor(area: HTMLElement, settings: Settings) {
    super(area, settings);
    this.button = area.querySelector<HTMLButtonElement>('[data-approve]')!;
    this.status = area.querySelector<HTMLElement>('[data-status]')!;
  }

  protected get name(): Name {
    return `${this.headline}-${this.tall.matches ? 'tall' : 'wide'}`;
  }

  protected ready(hero: Hero): void {
    hero.show.onPhase = () => this.say();
    this.say();
  }

  override async start(): Promise<void> {
    await super.start();
    this.button.addEventListener('click', () => this.approve(), { signal: this.stop.signal }); // prettier-ignore
  }

  /** The other headline. */
  write(headline: 'when' | 'work'): void {
    this.headline = headline;
    this.change(true, () => {
      document.documentElement.dataset['headline'] = headline;
    });
  }

  approve(): void {
    const { place, player } = this;
    const { show } = place;
    if (show.phase === 'done') {
      this.again();
      return;
    }
    if (show.approved) return;
    // Without motion it is before and after, with a fade between.
    if (player.paused) this.fade(() => place.skip('done'));
    else show.approve();
    this.say();
  }

  override again(): void {
    super.again();
    this.say();
  }

  private say(): void {
    const { place, status, button } = this;
    const { phase, approved } = place.show;
    const early = approved && phase === 'checking';
    const text = early ? 'Approved. They finish the check first.' : STATUS[phase]; // prettier-ignore
    if (status.textContent !== text) status.textContent = text;
    const busy = phase === 'moving' || early;
    button.textContent = busy ? 'Approved' : phase === 'done' ? 'Replay again' : 'Replay the approval'; // prettier-ignore
    button.setAttribute('aria-disabled', String(busy));
  }
}
