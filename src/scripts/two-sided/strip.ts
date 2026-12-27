import { Follower } from '../../lib/two-sided-motion';
import { mark } from './sheet';

/** The strip on a card of code: it lies on the lines that the machine has got to. */
export class Strip {
  private readonly middle = new Follower(0, 0.2, 0.1);
  private readonly half = new Follower(1, 0.2, 0.1);
  /** Each group's middle, up from its side's, and half its height, in design units. */
  private lines: [middle: number, half: number][] = [];
  private at = -1;

  constructor(private readonly groups: HTMLElement[]) {}

  /** Reads where the groups are on their side. */
  look(face: HTMLElement, unit: number) {
    const { top, height } = face.getBoundingClientRect();
    this.lines = this.groups.map((group) => {
      const box = group.getBoundingClientRect();
      return [
        (height / 2 - (box.top - top) - box.height / 2) / unit,
        box.height / unit / 2 + 5,
      ];
    });
    this.at = -1;
  }

  /** Sends it to a group. True if that is another one than before. */
  tell(next: number): boolean {
    if (next === this.at) return false;
    const [middle, half] = this.lines[next];
    this.middle.target = middle;
    this.half.target = half;
    if (this.at < 0) {
      this.middle.jump(middle);
      this.half.jump(half);
    }
    this.at = next;
    mark(this.groups, next);
    return true;
  }

  /** Only marks the group: where nothing moves the stylesheet draws the strip. */
  rest(group: number) {
    this.at = -1;
    mark(this.groups, group);
  }

  step(seconds: number) {
    this.middle.step(seconds);
    this.half.step(seconds);
  }

  get settled() {
    return this.middle.settled && this.half.settled;
  }

  get value() {
    return { middle: this.middle.value, half: this.half.value };
  }
}
