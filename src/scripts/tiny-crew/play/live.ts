/** The page once it moves: its sets, each of which starts when it is near, and the controls they share. */
import type { Desk } from '../desk';
import { HelloScreen } from './hello-screen';
import { HeroScreen } from './hero-screen';
import type { Screen, Settings } from './screen';
import { TriageScreen } from './triage-screen';

const PACE: Record<string, number> = { calm: 0.68, normal: 1, lively: 1.5 };
/** A set is loaded when it is less than this far away, in heights of the window. */
const NEAR = '90%';

export class Live {
  readonly hero: HeroScreen;
  readonly screens: Screen[];
  /** The set that fills most of the window: the lab panel is about this one. */
  current: Screen;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private settings: Settings = {
    paused: this.calm.matches,
    pace: 1,
    more: false,
  };
  private started: Set<Screen>;
  private knock: HTMLButtonElement;

  constructor(
    private pause: HTMLButtonElement,
    private lab: HTMLElement,
    desk: Desk,
  ) {
    const area = (name: string) =>
      document.querySelector<HTMLElement>(`[data-set="${name}"]`)!;
    const { settings } = this;
    this.hero = new HeroScreen(area('hero'), settings);
    this.screens = [
      this.hero,
      new TriageScreen(area('triage'), settings, desk),
      new HelloScreen(area('hello'), settings),
    ];
    this.current = this.hero;
    this.started = new Set();
    this.knock = lab.querySelector<HTMLButtonElement>('[data-act="knock"]')!;
  }

  /** `early`: the visitor approved before anything could move. */
  async start(early: boolean): Promise<void> {
    const { hero, screens, settings } = this;
    await this.begin(hero);
    if (early) hero.approve();
    this.wire();
    this.hold(settings.paused);
    document.documentElement.dataset['live'] = '';
    this.follow();
    for (const screen of screens) {
      if (screen === hero) continue;
      const near = new IntersectionObserver(
        (entries) => {
          // While the page is busy several of them wait, and only the last one is still true.
          if (!entries.at(-1)?.isIntersecting) return;
          near.disconnect();
          this.begin(screen).catch((error: unknown) => {
            // Its picture stays
            console.warn('A scene could not start.', error);
            screen.end();
          });
        },
        { rootMargin: `${NEAR} 0px` },
      );
      near.observe(screen.area);
    }
  }

  private async begin(screen: Screen): Promise<void> {
    screen.onFrame = () => {
      if (screen === this.current) this.rate();
    };
    screen.onEnd = () => {
      this.started.delete(screen);
      this.show();
    };
    await screen.start();
    this.started.add(screen);
    this.show();
  }

  /** Which set is in view? */
  private follow(): void {
    const heights = new Map<Element, number>();
    const watch = new IntersectionObserver(
      (entries) => {
        for (const { target, intersectionRect } of entries) heights.set(target, intersectionRect.height); // prettier-ignore
        const [first, ...others] = this.screens;
        const height = ({ area }: Screen) => heights.get(area) ?? 0;
        const most = others.reduce((a, b) => (height(b) > height(a) ? b : a), first!); // prettier-ignore
        if (most === this.current) return;
        this.current = most;
        this.show();
      },
      { threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1] },
    );
    for (const { area } of this.screens) watch.observe(area);
  }

  // Controls

  private hold(paused: boolean): void {
    this.settings.paused = paused;
    for (const { player } of this.started) player.paused = paused;
    this.pause.textContent = paused ? 'Play' : 'Pause';
  }

  private wire(): void {
    const { lab, pause, calm, settings } = this;
    pause.addEventListener('click', () => this.hold(!settings.paused));
    calm.addEventListener('change', () => this.hold(calm.matches));
    lab.addEventListener('change', ({ target }) => {
      const { name, value } = target as HTMLInputElement;
      if (name === 'pace') {
        settings.pace = PACE[value] ?? 1;
        for (const { place } of this.started) place.crew.pace = settings.pace;
      }
      if (name === 'headline') this.hero.write(value === 'work' ? 'work' : 'when'); // prettier-ignore
      if (name === 'crew') {
        settings.more = value === 'more';
        for (const screen of this.started) if (screen.soft) screen.again();
      }
    });
    lab.addEventListener('click', ({ target }) => {
      const button = (target as HTMLElement).closest('button');
      const { current } = this;
      if (!button || !this.started.has(current)) return;
      const act = button.dataset['act'];
      if (act === 'reset') current.again();
      if (act === 'knock') current.knock();
      if (act === 'ask') current.next();
    });
  }

  /** The panel is about another set. */
  private show(): void {
    const { current, knock } = this;
    knock.setAttribute('aria-disabled', String(!this.started.has(current) || !current.soft)); // prettier-ignore
    this.rate();
  }

  private shown = '';
  private rate(): void {
    const { current, lab } = this;
    const { fps = 0, lowest = Infinity, ratio = 0 } = this.started.has(current) ? current.player : {}; // prettier-ignore
    const text = [fps ? fps.toFixed(0) : '…', Number.isFinite(lowest) ? lowest.toFixed(0) : '…', ratio ? ratio.toFixed(2).replace(/0$/, '') : '…']; // prettier-ignore
    if (text.join() === this.shown) return;
    this.shown = text.join();
    ['fps', 'lowest', 'ratio'].forEach((name, k) => {
      lab.querySelector(`[data-rate="${name}"]`)!.textContent = text[k]!;
    });
  }
}
