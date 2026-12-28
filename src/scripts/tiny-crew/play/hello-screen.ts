/** The last set. The crew looks at the way to say hello that the visitor is on. */
import type { Name } from '../layouts';
import type { Hello } from './hello';
import { Screen } from './screen';

export class HelloScreen extends Screen<Hello> {
  protected get name(): Name {
    return this.tall.matches ? 'hello-tall' : 'hello-wide';
  }

  protected ready(): void {
    // Everybody is at work already
  }

  override async start(): Promise<void> {
    await super.start();
    const { signal } = this.stop;
    const look = ({ target }: Event) => {
      const link = (target as HTMLElement).closest('.ways a');
      if (!link) return;
      const { left, top, width, height } = link.getBoundingClientRect();
      const at = { clientX: left + width / 2, clientY: top + height / 2 };
      this.place.call(...this.player.at(at));
    };
    this.area.addEventListener('focusin', look, { signal });
    this.area.addEventListener('pointerover', look, { signal, passive: true });
  }
}
