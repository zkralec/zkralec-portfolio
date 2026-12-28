/** A section of the page and its scene: puts it over its picture, and says what somebody in it is doing. */
import { layouts, TALL, type Name } from '../layouts';
import { Headline } from './headline';
import { mix } from './math';
import { open } from './open';
import type { Found, Place, Said } from './place';
import { Player } from './player';
import { blow, Pointer } from './pointer';

/** What the visitor has chosen for all sets. */
export interface Settings {
  paused: boolean;
  pace: number;
  /** A larger crew. */
  more: boolean;
}

/** How long somebody's line stays, in milliseconds. */
const STAY = 5200;

export abstract class Screen<P extends Place = Place> {
  place!: P;
  player!: Player;
  /** After every frame. */
  onFrame: () => void = () => undefined;
  /** The scene has gone for good, and the picture is back. */
  onEnd: () => void = () => undefined;
  protected pointer!: Pointer;
  /** Its picture. */
  protected box: HTMLElement;
  protected canvas: HTMLCanvasElement;
  /** Shows the last picture while the scene behind it starts over. */
  private ghost: HTMLCanvasElement;
  private word: HTMLElement;
  protected stop = new AbortController();
  protected tall = matchMedia(TALL);
  private asked: { found: Found; until: number } | null = null;
  private turn = 0;
  /** One set after another, however fast somebody turns their phone. */
  private last = Promise.resolve();

  constructor(
    /** All of the section, words included: anywhere on it the crew notices the pointer. */
    readonly area: HTMLElement,
    protected settings: Settings,
  ) {
    const find = <T extends HTMLElement>(selector: string) =>
      area.querySelector<T>(selector)!;
    this.box = find('.stage');
    this.canvas = find('.scene');
    this.ghost = find('.ghost');
    this.word = find('.word');
  }

  /** The set that fits the window. */
  protected abstract get name(): Name;
  /** Everything is loaded, and nothing has been drawn yet. */
  protected abstract ready(place: P): void;

  async start(): Promise<void> {
    await this.open();
    this.area.dataset['live'] = '';
    this.tall.addEventListener('change', () => this.change(), { signal: this.stop.signal }); // prettier-ignore
    this.change(); // In case it was turned meanwhile
  }

  private async open(): Promise<void> {
    const { settings, canvas } = this;
    const place = (await open(canvas, this.name)) as unknown as P;
    this.place = place;
    place.crew.pace = settings.pace;
    if (settings.more) {
      place.more = true;
      place.begin();
    }
    await place.view.prepare();
    this.ready(place);
    if (settings.paused) place.skip();
    const player = new Player(this.box, place.site.layout, place);
    this.player = player;
    const pointer = new Pointer(place, player, canvas, this.area);
    this.pointer = pointer;
    pointer.onAsk = (found) => this.ask(found);
    pointer.onHeld = (found) => this.ask(found);
    player.onFrame = () => {
      pointer.tick();
      this.label();
      this.onFrame();
    };
    player.onSlow = () => this.end();
    player.paused = settings.paused;
    // Without its context a canvas is clear, so the picture shows. A paused scene has to be drawn again.
    canvas.addEventListener('webglcontextrestored', () => place.draw());
  }

  /** A phone that was turned, or another headline: another set, with the same crew. */
  protected change(cover = false, then?: () => void): void {
    this.last = this.last.then(() => this.swap(cover, then)).catch((error: unknown) => {
      console.warn('The other scene could not start.', error);
      this.end();
    }); // prettier-ignore
  }

  private async swap(cover: boolean, then?: () => void): Promise<void> {
    if (this.stop.signal.aborted || layouts[this.name] === this.place.site.layout) return; // prettier-ignore
    this.ask(null);
    if (cover) this.cover();
    this.pointer.dispose();
    this.player.dispose();
    // A canvas keeps its context for good, so the new scene gets a new one.
    const canvas = this.canvas.cloneNode() as HTMLCanvasElement;
    canvas.style.opacity = '0';
    this.canvas.replaceWith(canvas);
    this.canvas = canvas;
    then?.();
    await this.open();
    if (cover) {
      canvas.style.opacity = '';
      this.uncover();
    } else requestAnimationFrame(() => (canvas.style.opacity = ''));
  }

  /** Back to the picture, for good. */
  end(): void {
    this.stop.abort();
    this.pointer?.dispose();
    this.player?.dispose();
    delete this.area.dataset['live'];
    this.onEnd();
  }

  /** From the start, behind the last picture. */
  again(): void {
    const { place, player, settings } = this;
    this.fade(() => {
      place.more = settings.more;
      place.begin();
      if (player.paused) place.skip();
    });
    player.clear();
    this.ask(null);
  }

  /** Changes the scene behind its last picture, which then fades. */
  protected fade(change: () => void): void {
    this.cover();
    change();
    this.place.draw();
    this.uncover();
  }

  private cover(): void {
    const { ghost, canvas } = this;
    this.place.draw();
    ghost.width = canvas.width;
    ghost.height = canvas.height;
    ghost.getContext('2d')?.drawImage(canvas, 0, 0);
    ghost.dataset['shown'] = '';
  }

  private uncover(): void {
    const { ghost } = this;
    // Two frames, so that the picture has been on the screen before it starts to fade.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => delete ghost.dataset['shown']),
    );
  }

  // Words

  protected ask(found: Found | null): void {
    this.asked = found && { found, until: performance.now() + STAY };
    this.label();
  }

  /** Somebody's line, next to them, for as long as it is of interest. */
  private label(): void {
    const { asked, box, place, player, word } = this;
    if (asked && performance.now() > asked.until && !player.paused) this.asked = null; // prettier-ignore
    const said = this.asked && this.line(this.asked.found, place);
    word.toggleAttribute('data-shown', !!said);
    if (!said) return;
    if (word.textContent !== said.text) word.textContent = said.text;
    const { offsetWidth: width, offsetTop: top } = box;
    const half = word.offsetWidth / 2 + 8;
    const x = Math.min(Math.max(player.left + said.x * player.scale, half), width - half); // prettier-ignore
    const y = top + Math.max(said.y * player.scale, word.offsetHeight + 8);
    word.style.translate = `calc(${x.toFixed(1)}px - 50%) calc(${y.toFixed(1)}px - 100%)`; // prettier-ignore
  }

  private line(found: Found, place: P): Said | null {
    if (!this.player.paused || found.kind !== 'letter') return place.line(found); // prettier-ignore
    const { letter } = found;
    const { x, y } = place.view.page(letter.row.localToWorld(blow(letter)));
    return { text: 'Everything is paused. Press Play first.', x, y };
  }

  // The keyboard's way to do what a pointer does

  /** Is there anything to knock over? */
  get soft(): boolean {
    return this.place instanceof Headline;
  }

  /** Knocks a letter over: any one that stands. */
  knock(): void {
    const { place, player } = this;
    if (!(place instanceof Headline)) return;
    const standing = place.letters.list.filter(({ standing, far }) => standing && !far); // prettier-ignore
    const letter = standing[Math.floor(mix(0, standing.length, Math.random()))];
    if (!letter) return;
    if (player.paused) this.ask({ kind: 'letter', letter, at: blow(letter) });
    else letter.shove(blow(letter));
  }

  /** Asks everybody what they are doing, one after another. */
  next(): void {
    const all = this.place.speakers;
    const found = all[this.turn++ % all.length]!;
    if (found.kind === 'worker') found.worker.hand.jolt(0.45);
    this.ask(found);
  }
}
