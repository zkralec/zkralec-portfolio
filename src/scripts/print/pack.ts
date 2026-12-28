/**
 * Reads the model files that scripts/print/pack.py writes: a zipped header and one block of numbers per
 * mesh. Positions come in 16 bits between the mesh's own bounds, normals in 8, (u, v) in 16, four bytes of
 * tags per point and triangle indices as differences.
 */
import { BufferAttribute, BufferGeometry } from 'three';

interface Entry {
  name: string;
  count: number;
  tris: number;
  lo: [number, number, number];
  span: [number, number, number];
  p: number;
  n: number;
  t: number;
  g: number;
  i: number;
}

export interface Pack<Facts> {
  facts: Facts;
  meshes: Map<string, BufferGeometry>;
  triangles: number;
}

/** Fetches a gzip file and unzips it here, whatever the server did or did not compress. */
export async function unzip(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok || !response.body)
    throw new Error(`${url}: ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** Columns stored one after another (all x, then all y…) back into one row per point. */
function rows<T extends Int8Array | Uint8Array | Uint16Array>(
  columns: T,
  count: number,
  size: number,
): T {
  const out = new (columns.constructor as new (length: number) => T)(
    count * size,
  );
  for (let c = 0; c < size; c++)
    for (let k = 0; k < count; k++) out[k * size + c] = columns[c * count + k]!;
  return out;
}

export async function loadPack<Facts>(url: string): Promise<Pack<Facts>> {
  const buffer = await unzip(url);
  const headerLength = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength)),
  ) as Facts & { meshes: Entry[] };
  const base = 4 + headerLength;
  const meshes = new Map<string, BufferGeometry>();
  let triangles = 0;

  for (const entry of header.meshes) {
    const { count, tris, lo, span } = entry;
    const packed = new Uint16Array(buffer, base + entry.p, count * 3);
    const position = new Float32Array(count * 3);
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < count; k++)
        position[k * 3 + c] =
          lo[c]! + (packed[c * count + k]! / 65535) * span[c]!;

    const deltas = new Int32Array(buffer, base + entry.i, tris * 3);
    const index = new Uint32Array(tris * 3);
    let at = 0;
    for (let k = 0; k < index.length; k++) {
      at += deltas[k]!;
      index[k] = at;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute(
      'normal',
      new BufferAttribute(
        rows(new Int8Array(buffer, base + entry.n, count * 3), count, 3),
        3,
        true,
      ),
    );
    geometry.setAttribute(
      'uv',
      new BufferAttribute(
        rows(new Uint16Array(buffer, base + entry.t, count * 2), count, 2),
        2,
        true,
      ),
    );
    geometry.setAttribute(
      'tag',
      new BufferAttribute(
        rows(new Uint8Array(buffer, base + entry.g, count * 4), count, 4),
        4,
        true,
      ),
    );
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshes.set(entry.name, geometry);
    triangles += tris;
  }
  return { facts: header, meshes, triangles };
}
