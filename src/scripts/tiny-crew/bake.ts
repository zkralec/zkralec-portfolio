/**
 * Draws the pictures of everything in a set that stands still, once, on a developer's machine: the harbour at
 * its best, with soft shadows, reflections and depth of field. scripts/tiny-crew/bake.mjs opens the page with
 * ?bake=<layout>, saves the pictures, and play/ puts the crew in front of them. Never part of the built page.
 */
import {
  Color,
  Mesh,
  PlaneGeometry,
  Scene,
  SpotLight,
  Vector3,
  type Material,
} from 'three';
import lettersUrl from '../../assets/lab/tiny-crew/models/night-letters.bin?url';
import { Kit } from './kit';
import { layouts, type Name } from './layouts';
import {
  block,
  evening,
  grade,
  ground,
  paints,
  room,
  rows,
  words,
} from './looks/night';
import { stand } from './set';
import { DECK, PIER, survey, WIDE } from './site';
import { Mirror, Stage } from './stage';

/** The picture of a set, with its headline or without. */
export async function bake(
  name: Name,
  headline: boolean,
  ratio: number,
): Promise<string> {
  const layout = layouts[name];
  const { plate, baselines, size, water: WATER } = layout;
  const site = survey(layout);
  const { lens } = site;
  const canvas = document.createElement('canvas');
  const kit = await Kit.load(lettersUrl);
  const stage = new Stage(canvas, plate.width, plate.height, ratio);
  const scene = new Scene();
  scene.environment = stage.surround(room);
  scene.background = new Color(0.03, 0.06, 0.13);
  const paint = paints();
  const up = new Vector3(0, 1, 0);
  const sheets = {
    water: new Mirror(up, WATER),
    quay: new Mirror(up, 0),
    deck: new Mirror(up, WATER + 0.25),
  };
  const stone = ground(sheets, WATER, site.quays[0]!.y);
  const letters = layout.letters
    .filter(([char]) => char !== '.')
    .map(([char, line, x]) => ({ char, line, x, baseline: baselines[line]!, size })); // prettier-ignore
  const { group, stood } = stand(kit, lens, letters, paint, ({ line }) => site.quays[line]!.z); // prettier-ignore
  if (headline) scene.add(group);

  // Each word is one rectangle of light. It stays on in the picture without letters: the others are lit.
  words.value.forEach((word) => word.set(0, 0, 0, 0));
  rows.value.fill(99);
  let word = -1;
  let end = -Infinity;
  let row = -1;
  for (const { letter, node, z, em } of stood) {
    const x0 = node.position.x;
    const x1 = x0 + (node.userData['advance'] as number) * em;
    if (letter.line !== row || x0 - end > 0.1 * em) {
      word++;
      const y = node.position.y;
      words.value[word]!.set(x0, x1, y, y + 0.61 * em);
      rows.value[word] = z - 0.03;
    } else words.value[word]!.y = x1;
    row = letter.line;
    end = x1;
  }

  site.quays.forEach(({ y, front, slot }, line) => {
    const lowest = line === site.quays.length - 1;
    const outline: [number, number][] = [[-WIDE, -14], [WIDE, -14], [WIDE, front]]; // prettier-ignore
    if (slot) {
      const { back, near, far } = slot;
      outline.push([near[1], front], [far[1], back], [far[0], back], [near[0], front]); // prettier-ignore
    }
    outline.push([-WIDE, front]);
    const quay = block(outline, WATER - 1.2, y, [lowest ? stone.quay : stone.dry, stone.wall]); // prettier-ignore
    scene.add(quay);
    if (lowest) sheets.quay.hide.push(quay);
  });
  const sea = new Mesh(new PlaneGeometry(90, 26), stone.water);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, WATER, layout.edge + 12.9);
  sea.receiveShadow = true;
  const sky = new Mesh(new PlaneGeometry(90, 24), stone.sky);
  sky.position.set(0, site.quays[0]!.y + 11.4, -12);
  scene.add(sea, sky);
  sheets.water.hide.push(sea);
  sheets.quay.hide.push(sea);

  // The lock's walls. The left one comes all the way to the reader and carries what the page says.
  const { left, right, back } = site;
  const bank = [stone.bank, stone.wall] as [Material, Material];
  scene.add(
    block([[-WIDE, back], [left, back], [left, 9.6], [-WIDE, 9.6]], WATER - 1.2, layout.wall, bank, 0.02), // prettier-ignore
    block([[right, back], [WIDE, back], [WIDE, back + PIER], [right, back + PIER]], WATER - 1.2, layout.wall, bank, 0.02), // prettier-ignore
  );

  // The floodlight on its mast behind the reader.
  const { scale } = layout;
  const target = site.berth.clone().setY(WATER + DECK * scale);
  const flood = new SpotLight(new Color(1, 0.9, 0.78), 60 * scale, 0, 0.4, 0.95, 2); // prettier-ignore
  flood.position.copy(target).add(new Vector3(2.7, 3.7, 3.3));
  flood.target.position.copy(target);
  scene.add(flood, flood.target, ...evening(stage, [0, 0, 1], 24));

  stage.draw({
    scene,
    camera: lens.camera,
    mirrors: [sheets.water, sheets.quay],
    focus: { from: lens.distance - target.z - 1.3, to: lens.distance + 4, near: 60, far: 46, most: 20 }, // prettier-ignore
    grade,
    occlusion: { radius: 0.2, wide: 0.9, power: 1.15 },
    page: [
      -plate.x / plate.width,
      1 - (layout.height - plate.y) / plate.height,
      layout.width / plate.width,
      layout.height / plate.height,
    ],
  });
  return canvas.toDataURL('image/png');
}
