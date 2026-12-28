/** Loads a picture and unpacks it, its colors as they are. */
export async function unpack(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No picture at ${url}`);
  return createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
}

/** The same in a thread of its own (unpack.ts), or right here if that does not work out. */
export function fetchPicture(url: string): Promise<ImageBitmap> {
  return new Promise<ImageBitmap>((done, fail) => {
    const thread = new Worker(new URL('./unpack.ts', import.meta.url), {
      type: 'module',
    });
    const end = (bitmap?: ImageBitmap | null) => {
      thread.terminate();
      if (bitmap) done(bitmap);
      else fail(new Error(`No picture at ${url}`));
    };
    thread.onmessage = ({ data }: MessageEvent<ImageBitmap | null>) =>
      end(data);
    thread.onerror = () => end();
    thread.postMessage(url);
  }).catch(() => unpack(url));
}
