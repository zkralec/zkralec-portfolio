/**
 * What a piece says to someone who listens to the page, when something in it has changed. New text costs Chrome
 * two or three frames wherever it is. After a key press that's fine. After anything else someone may be
 * watching, so then it's said once the light has come to rest.
 */
import type { Stage } from './director';
import { light } from './light';
import { find } from './piece';

/** For how long it has to hold still first, in seconds. */
const RESTS = 0.6;

export function createVoice(selector: string, stage: Stage) {
  const element = find(selector);
  let waits: string | undefined;
  let rests = 0;
  let byKey = false;
  function write(text: string) {
    waits = undefined;
    if (element.textContent !== text) element.textContent = text;
  }
  return {
    /** What happens from now on is because of a key, or not. */
    after(key: boolean) {
      byKey = key;
    },
    say(text: string) {
      if (byKey || stage.still.matches) return write(text);
      waits = text;
      rests = 0;
    },
    hush: () => write(''),
    tick(dt: number) {
      if (waits === undefined) return;
      const moves = stage.busy() || Math.hypot(light.vx, light.vy) > 20;
      rests = moves ? 0 : rests + dt;
      if (rests > RESTS) write(waits);
    },
  };
}
