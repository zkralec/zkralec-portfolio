/**
 * The printer, from scripts/print/machine.py: a body that stands still, a carriage with the build plate
 * that rides the rail, and a lead screw that turns as it goes. Millimetres, z up, the middle of the vat's
 * floor at the origin.
 */
import {
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type IUniform,
  type Material,
} from 'three';
import type { Pack } from './pack';

export interface MachineFacts {
  materials: string[];
  /** Where the lead screw stands. */
  screw: [number, number];
  vat: { inner: [number, number]; top: number };
  lens: { top: number; radius: number };
}

/** Millimetres the carriage travels for one turn of the screw. */
const PITCH = 4;

/**
 * Darkens a material's share of the room's light where the model file says the point is closed in, and
 * lets the whole machine fade to black with `dim`.
 */
export function shaded<T extends Material>(
  material: T,
  dim: IUniform<number>,
): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDim = dim;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 tag;\nvarying float vOpen;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpen = tag.w;'); // prettier-ignore
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vOpen;\nuniform float uDim;',
      )
      .replace(
        '#include <lights_fragment_end>',
        '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vOpen;\nreflectedLight.indirectSpecular *= mix(1., vOpen, .8);',
      )
      .replace('#include <opaque_fragment>', 'outgoingLight *= uDim;\n#include <opaque_fragment>'); // prettier-ignore
  };
  material.customProgramCacheKey = () => 'shaded';
  return material;
}

export interface Machine {
  root: Group;
  facts: MachineFacts;
  /** The glass over the light. */
  lens: MeshPhysicalMaterial;
  /** Puts the build plate's face this many millimetres over the vat's floor. */
  plate(height: number): void;
}

export function machine(
  pack: Pack<MachineFacts>,
  dim: IUniform<number>,
): Machine {
  const { facts } = pack;
  const metal = (color: number, roughness: number) =>
    shaded(new MeshStandardMaterial({ color, roughness, metalness: 1 }), dim);
  const lens = shaded(
    new MeshPhysicalMaterial({
      color: 0x0b0d10,
      roughness: 0.04,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      emissive: 0xdfe8ff,
      emissiveIntensity: 0,
    }),
    dim,
  );
  const materials: Record<string, Material> = {
    // Bead-blasted and anodized black, a ground aluminium plate, polished steel.
    anodized: metal(0x24272b, 0.46),
    plate: metal(0xa6aaae, 0.3),
    steel: metal(0xcdd1d6, 0.2),
    black: shaded(new MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.42, metalness: 0 }), dim), // prettier-ignore
    rubber: shaded(new MeshStandardMaterial({ color: 0x070707, roughness: 0.9, metalness: 0 }), dim), // prettier-ignore
    glass: lens,
  };

  const root = new Group();
  const groups: Record<string, Group> = {};
  for (const [name, geometry] of pack.meshes as Map<string, BufferGeometry>) {
    const [group, material] = name.split('/') as [string, string];
    // The film is under the resin and never seen.
    if (material === 'film') continue;
    let parent = groups[group];
    if (!parent) {
      parent = groups[group] = new Group();
      root.add(parent);
    }
    if (group === 'screw') geometry.translate(-facts.screw[0], -facts.screw[1], 0); // prettier-ignore
    const mesh = new Mesh(geometry, materials[material]);
    mesh.castShadow = material !== 'glass';
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
  groups.screw?.position.set(facts.screw[0], facts.screw[1], 0);

  return {
    root,
    facts,
    lens,
    plate(height) {
      if (groups.carriage) groups.carriage.position.z = height;
      if (groups.screw) groups.screw.rotation.z = (height / PITCH) * 2 * Math.PI; // prettier-ignore
    },
  };
}
