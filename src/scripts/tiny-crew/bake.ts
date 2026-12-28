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
import { shed } from './looks/shed';
import { stand } from './set';
import { PIER, SHED, survey, WIDE } from './site';
import { Mirror, Stage } from './stage';

/** The picture of a set with its lights on, or without its headline, or with its windows dark. */
export async function bake(
  name: Name,
  lit: boolean,
  ratio: number,
): Promise<string> {
  const layout = layouts[name];
  const { plate, baselines, size, water: WATER } = layout;
  const site = survey(layout);
  const { lens, lock, bays, flood } = site;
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
  if (lit) scene.add(group);

  // Each word is one rectangle of light. It stays on in the picture without letters: the others are lit.
  // The windows of a bay go dark together with what they light.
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
  if (lit)
    bays.forEach(({ from, to }, k) => {
      words.value[k]!.set(from + 0.05, to - 0.05, SHED.sill, SHED.head);
      rows.value[k] = -0.05;
    });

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

  // Banks: the lock's two, or one across the whole picture. They carry what the page says.
  const bank = [stone.bank, stone.wall] as [Material, Material];
  if (layout.lock && lock) {
    const { left, right, back } = lock;
    const { wall } = layout.lock;
    scene.add(
      block([[-WIDE, back], [left, back], [left, 9.6], [-WIDE, 9.6]], WATER - 1.2, wall, bank, 0.02), // prettier-ignore
      block([[right, back], [WIDE, back], [WIDE, back + PIER], [right, back + PIER]], WATER - 1.2, wall, bank, 0.02), // prettier-ignore
    );
  }
  if (layout.bank) {
    const { z, y } = layout.bank;
    scene.add(block([[-WIDE, z], [WIDE, z], [WIDE, 9.6], [-WIDE, 9.6]], WATER - 1.2, y, bank, 0.02)); // prettier-ignore
  }
  if (bays.length) scene.add(...shed(site, paint, stone, lit));

  // The floodlight on its mast behind the reader.
  if (flood) {
    const lamp = new SpotLight(new Color(1, 0.9, 0.78), flood.power, 0, 0.4, 0.95, 2); // prettier-ignore
    lamp.position.copy(flood.at);
    lamp.target.position.copy(flood.to);
    scene.add(lamp, lamp.target);
  }
  scene.add(...evening(stage, [bays[1]?.middle ?? 0, 0, 1], 24));
  // Everything is sharp from the nearest thing that the crew does to well behind the headline.
  const near = lock ? lock.berth.z + 1.3 : site.quays.at(-1)!.front + 0.4;

  stage.draw({
    scene,
    camera: lens.camera,
    mirrors: [sheets.water, sheets.quay],
    focus: { from: lens.distance - near, to: lens.distance + 4, near: 60, far: 46, most: 20 }, // prettier-ignore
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
