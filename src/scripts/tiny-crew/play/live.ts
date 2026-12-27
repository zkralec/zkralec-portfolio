/** The hero on the page: the scene over its picture, the words beside it and the controls. */
import { layouts, TALL, type Name } from '../layouts';
import { load } from './assets';
import { Hero, type Found } from './hero';
import { mix } from './math';
import { Player } from './player';
import { blow, Pointer } from './pointer';
import type { Phase } from './show';

export interface Ui {
  /** All of the set, words included: anywhere on it the crew notices the pointer. */
  area: HTMLElement;
  /** Its picture. */
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Shows the last picture while the scene behind it starts over. */
  ghost: HTMLCanvasElement;
  approve: HTMLButtonElement;
  status: HTMLElement;
  word: HTMLElement;
  pause: HTMLButtonElement;
  lab: HTMLElement;
}

const STATUS: Record<Phase, string> = {
  checking: 'The crew is checking it.',
  waiting: 'It waits for you.',
  moving: 'On its way to the headline.',
  done: 'Done. It’s in place.',
};
const PACE: Record<string, number> = { calm: 0.68, normal: 1, lively: 1.5 };
/** How long somebody's line stays, in milliseconds. */
const STAY = 5200;

export class Live {
  private hero!: Hero;
  private player!: Player;
  private pointer!: Pointer;
  private asked: { found: Found; until: number } | null = null;
  private turn = 0;
  private headline: 'when' | 'work' = 'when';
  private tall = matchMedia(TALL);
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private stop = new AbortController();
  /** One set after another, however fast somebody turns their phone. */
  private last = Promise.resolve();

  constructor(
    private ui: Ui,
    /** The visitor approved before anything could move. */
    private early: boolean,
  ) {}

  /** The set that fits the headline and the window. */
  private get name(): Name {
    return `${this.headline}-${this.tall.matches ? 'tall' : 'wide'}`;
  }

  async start(): Promise<void> {
    await this.open(this.name);
    this.wire();
    document.documentElement.dataset['live'] = '';
    if (this.early) this.approve();
  }

  private async open(name: Name): Promise<void> {
    const { ui } = this;
    const hero = new Hero(ui.canvas, name, await load(name));
    const paused = this.player ? this.player.paused : this.calm.matches;
    if (this.hero) {
      hero.more = this.hero.more;
      hero.crew.pace = this.hero.crew.pace;
      hero.begin();
    }
    this.hero = hero;
    await hero.view.prepare();
    hero.show.onPhase = () => this.say();
    if (paused) hero.skip('waiting');
    const player = new Player(ui.box, hero.site.layout, hero);
    this.player = player;
    const pointer = new Pointer(hero, player, ui.canvas, ui.area);
    this.pointer = pointer;
    pointer.onAsk = (found) => this.ask(found);
    pointer.onHeld = (found) => this.ask(found);
    player.onFrame = () => {
      pointer.tick();
      this.label();
      this.rate();
    };
    player.onSlow = () => this.end();
    player.paused = paused;
    this.say();
  }

  /** Another headline, or a phone that was turned: another set, with the same crew. */
  private change(): void {
    this.last = this.last.then(() => this.swap()).catch((error: unknown) => {
      console.warn('The other scene could not start.', error);
      this.end();
    }); // prettier-ignore
  }

  private async swap(): Promise<void> {
    const { ui, name, headline } = this;
    if (this.stop.signal.aborted || layouts[name] === this.hero.site.layout) return; // prettier-ignore
    const root = document.documentElement.dataset;
    const turned = root['headline'] === headline;
    this.ask(null);
    if (!turned) this.cover();
    this.pointer.dispose();
    this.player.dispose();
    // A canvas keeps its context for good, so the new scene gets a new one.
    const canvas = ui.canvas.cloneNode() as HTMLCanvasElement;
    canvas.style.opacity = '0';
    ui.canvas.replaceWith(canvas);
    ui.canvas = canvas;
    root['headline'] = headline;
    await this.open(name);
    if (turned) requestAnimationFrame(() => (canvas.style.opacity = ''));
    else {
      canvas.style.opacity = '';
      this.uncover();
    }
  }

  /** Back to the picture, for good. */
  end(): void {
    this.stop.abort();
    this.pointer.dispose();
    this.player.dispose();
    delete document.documentElement.dataset['live'];
  }

  // The approval

  private approve(): void {
    const { hero, player } = this;
    if (hero.show.phase === 'done') {
      this.again();
      return;
    }
    if (hero.show.approved) return;
    // Without motion it is before and after, with a fade between.
    if (player.paused) this.fade(() => hero.skip('done'));
    else hero.show.approve();
    this.say();
  }

  private again(): void {
    const { hero, player } = this;
    this.fade(() => {
      hero.begin();
      if (player.paused) hero.skip('waiting');
    });
    player.clear();
    this.ask(null);
    this.say();
  }

  private say(): void {
    const { ui, hero } = this;
    const { phase, approved } = hero.show;
    const early = approved && phase === 'checking';
    const text = early ? 'Approved. They finish the check first.' : STATUS[phase]; // prettier-ignore
    if (ui.status.textContent !== text) ui.status.textContent = text;
    const busy = phase === 'moving' || early;
    ui.approve.textContent = busy ? 'Approved' : phase === 'done' ? 'Replay again' : 'Replay the approval'; // prettier-ignore
    ui.approve.setAttribute('aria-disabled', String(busy));
  }

  /** Changes the scene behind its last picture, which then fades. */
  private fade(change: () => void): void {
    this.cover();
    change();
    this.hero.draw();
    this.uncover();
  }

  private cover(): void {
    const { ghost, canvas } = this.ui;
    this.hero.draw();
    ghost.width = canvas.width;
    ghost.height = canvas.height;
    ghost.getContext('2d')?.drawImage(canvas, 0, 0);
    ghost.dataset['shown'] = '';
  }

  private uncover(): void {
    const { ghost } = this.ui;
    // Two frames, so that the picture has been on the screen before it starts to fade.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => delete ghost.dataset['shown']),
    );
  }

  // Words

  private ask(found: Found | null): void {
    this.asked = found && { found, until: performance.now() + STAY };
    this.label();
  }

  /** Somebody's line, next to them, for as long as it is of interest. */
  private label(): void {
    const { asked, ui, hero, player } = this;
    const { word } = ui;
    if (asked && performance.now() > asked.until && !player.paused) this.asked = null; // prettier-ignore
    const said = this.asked && (player.paused && this.asked.found.kind === 'letter' ? this.held(this.asked.found) : hero.line(this.asked.found)); // prettier-ignore
    word.toggleAttribute('data-shown', !!said);
    if (!said) return;
    if (word.textContent !== said.text) word.textContent = said.text;
    const { width } = ui.box.getBoundingClientRect();
    const half = word.offsetWidth / 2 + 8;
    const x = Math.min(Math.max(player.left + said.x * player.scale, half), width - half); // prettier-ignore
    const y = Math.max(said.y * player.scale, word.offsetHeight + 8);
    word.style.translate = `calc(${x.toFixed(1)}px - 50%) calc(${y.toFixed(1)}px - 100%)`; // prettier-ignore
  }

  private held({ letter }: Found & { kind: 'letter' }) {
    const { x, y } = this.hero.view.page(letter.row.localToWorld(blow(letter))); // prettier-ignore
    return { text: 'Everything is paused. Press Play first.', x, y };
  }

  // Controls

  private wire(): void {
    const { lab, pause, approve } = this.ui;
    const { signal } = this.stop;
    const on = (node: EventTarget, type: string, run: (event: Event) => void) =>
      node.addEventListener(type, run, { signal });
    const hold = (paused: boolean) => {
      this.player.paused = paused;
      pause.textContent = paused ? 'Play' : 'Pause';
    };
    hold(this.player.paused);
    on(approve, 'click', () => this.approve());
    on(pause, 'click', () => hold(!this.player.paused));
    on(this.calm, 'change', () => hold(this.calm.matches));
    on(this.tall, 'change', () => this.change());

    on(lab, 'change', ({ target }) => {
      const { name, value } = target as HTMLInputElement;
      if (name === 'pace') this.hero.crew.pace = PACE[value] ?? 1;
      if (name === 'headline') {
        this.headline = value === 'work' ? 'work' : 'when';
        this.change();
      }
      if (name === 'crew') {
        this.hero.more = value === 'more';
        this.again();
      }
    });
    on(lab, 'click', ({ target }) => {
      const act = (target as HTMLElement).closest('button')?.dataset['act'];
      if (act === 'reset') this.again();
      if (act === 'knock') this.knock();
      if (act === 'ask') this.next();
    });
  }

  /** The keyboard's way to knock a letter over: the next one that stands, from a random start. */
  private knock(): void {
    const { hero, player } = this;
    const standing = hero.letters.list.filter(
      ({ standing, far }) => standing && !far,
    );
    const letter = standing[Math.floor(mix(0, standing.length, Math.random()))];
    if (!letter) return;
    if (player.paused) this.ask({ kind: 'letter', letter, at: blow(letter) });
    else letter.shove(blow(letter));
  }

  /** And its way to ask them, one after another. */
  private next(): void {
    const { hero } = this;
    const all: Found[] = [
      { kind: 'worker', worker: hero.inspector },
      { kind: 'crane' },
      ...hero.staff.map((worker): Found => ({ kind: 'worker', worker })),
    ];
    const found = all[this.turn++ % all.length]!;
    if (found.kind === 'worker') found.worker.hand.jolt(0.45);
    this.ask(found);
  }

  private shown = '';
  private rate(): void {
    const { player, ui } = this;
    const { fps, lowest, ratio } = player;
    const text = [fps ? fps.toFixed(0) : '…', Number.isFinite(lowest) ? lowest.toFixed(0) : '…', ratio.toFixed(2).replace(/0$/, '')]; // prettier-ignore
    if (text.join() === this.shown) return;
    this.shown = text.join();
    ['fps', 'lowest', 'ratio'].forEach((name, k) => {
      ui.lab.querySelector(`[data-rate="${name}"]`)!.textContent = text[k]!;
    });
  }
}
