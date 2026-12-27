/** The hero on the page: the scene over its picture, the words beside it and the controls. */
import type { Name } from '../layouts';
import { load } from './assets';
import { Hero, type Found } from './hero';
import { mix } from './math';
import { Player } from './player';
import { blow, Pointer } from './pointer';
import type { Phase } from './show';

export interface Ui {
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
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private stop = new AbortController();

  constructor(
    private ui: Ui,
    /** The visitor approved before anything could move. */
    private early: boolean,
  ) {}

  async start(name: Name): Promise<void> {
    await this.open(name);
    this.wire();
    document.documentElement.dataset['live'] = '';
    if (this.early) this.approve();
  }

  private async open(name: Name): Promise<void> {
    const { ui } = this;
    const hero = new Hero(ui.canvas, name, await load(name), innerWidth < 700);
    const paused = this.player ? this.player.paused : this.calm.matches;
    if (this.hero) {
      hero.count = this.hero.count;
      hero.crew.pace = this.hero.crew.pace;
      hero.begin();
    }
    this.hero = hero;
    await hero.view.prepare();
    hero.show.onPhase = () => this.say();
    if (paused) hero.skip('waiting');
    const player = new Player(ui.box, hero.site.layout, hero);
    this.player = player;
    const pointer = new Pointer(hero, player, ui.canvas);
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

  /** Another headline: another set, with the same crew. */
  private async swap(headline: string): Promise<void> {
    const { ui } = this;
    this.ask(null);
    this.cover();
    this.pointer.dispose();
    this.player.dispose();
    // A canvas keeps its context for good, so the new scene gets a new one.
    const canvas = ui.canvas.cloneNode() as HTMLCanvasElement;
    ui.canvas.replaceWith(canvas);
    ui.canvas = canvas;
    document.documentElement.dataset['headline'] = headline;
    await this.open(headline === 'work' ? 'work-wide' : 'when-wide');
    this.uncover();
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
    const { x, y } = this.hero.view.page(blow(letter));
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

    on(lab, 'change', ({ target }) => {
      const { name, value } = target as HTMLInputElement;
      if (name === 'pace') this.hero.crew.pace = PACE[value] ?? 1;
      if (name === 'headline') void this.swap(value);
      if (name === 'crew') {
        this.hero.count = value === 'more' ? 5 : 2;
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
      ...hero.yard.active.map((worker): Found => ({ kind: 'worker', worker })),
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
