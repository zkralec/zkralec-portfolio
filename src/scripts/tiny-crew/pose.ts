/** Posing: finds a robot's joints and bends its arm so that the tool ends up where it is needed. */
import { Vector3, type Object3D } from 'three';

export function part(robot: Object3D, name: string): Object3D {
  const found = robot.getObjectByName(name);
  if (!found) throw new Error(`${robot.name} has no part ${name}`);
  return found;
}

export interface Reach {
  /** Angle of the hand from straight up, towards the front: 90° is level, 180° points down. */
  pitch: number;
  /** Distance from the wrist to the point that should touch, in the robot's own units. */
  hand: number;
  /** Puts the elbow in front and below instead of above. */
  low?: boolean;
  /** For a robot with more than one arm. */
  arm?: string;
}

/** Turns, lifts and bends an arm until the tip of its tool is at a point of the world. */
export function reach(robot: Object3D, target: Vector3, options: Reach): void {
  const { hand, low = false, arm = '' } = options;
  const pitch = (options.pitch * Math.PI) / 180;
  const turret = part(robot, `turret${arm}`);
  const upper = part(robot, `upper${arm}`);
  const fore = part(robot, `fore${arm}`);
  const wrist = part(robot, `wrist${arm}`);
  robot.updateWorldMatrix(true, true);
  const local = turret.parent!.worldToLocal(target.clone());
  local.sub(turret.position);
  turret.rotation.set(0, Math.atan2(local.x, local.z), 0);
  const z =
    Math.hypot(local.x, local.z) - upper.position.z - hand * Math.sin(pitch);
  const y = local.y - upper.position.y - hand * Math.cos(pitch);
  const a = upper.userData['length'] as number;
  const b = fore.userData['length'] as number;
  const d = Math.min(Math.hypot(z, y), (a + b) * 0.999);
  if (Math.hypot(z, y) > a + b)
    console.warn(
      `${robot.name}${arm} cannot reach that far: ${Math.hypot(z, y).toFixed(3)} of ${(a + b).toFixed(3)}`,
    );
  const along = Math.atan2(z, y);
  const side = low ? -1 : 1;
  const shoulder = Math.acos((a * a + d * d - b * b) / (2 * a * d)) * side;
  const elbow =
    (Math.PI - Math.acos((a * a + b * b - d * d) / (2 * a * b))) * side;
  upper.rotation.set(along - shoulder, 0, 0);
  fore.rotation.set(elbow, 0, 0);
  wrist.rotation.set(pitch - (along - shoulder) - elbow, 0, 0);
}

export function degrees(...angles: number[]): number[] {
  return angles.map((angle) => (angle * Math.PI) / 180);
}

const turn = Math.PI / 180;

/** The direction something faces, in degrees: 0 towards the reader, 90 to the right, 180 away. */
export function facing(object: Object3D, degrees: number): void {
  object.rotation.y = degrees * turn;
}

/** Turns wheels and gears to where they happen to be, so that no two machines match. */
export function wind(robot: Object3D, seed: number): void {
  let k = seed;
  const next = () => ((k = (k * 16807 + 11) % 2147483647) / 2147483647) * 6.283;
  robot.traverse((node) => {
    if (/^wheel/.test(node.name)) node.rotation.x = next();
    if (/^(train|second|balance)$/.test(node.name)) node.rotation.y = next();
  });
}
