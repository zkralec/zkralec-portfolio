/**
 * A thread of its own that loads a picture and unpacks it. Safari would do that on the page's thread, and the
 * page would stand still meanwhile.
 */
import { unpack } from './picture';

const scope = globalThis as unknown as Worker;

scope.onmessage = async ({ data: url }: MessageEvent<string>) => {
  const bitmap = await unpack(url).catch(() => null);
  scope.postMessage(bitmap, bitmap ? [bitmap] : []);
};
