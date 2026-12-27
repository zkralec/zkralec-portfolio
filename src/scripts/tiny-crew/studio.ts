/**
 * The room around a set, as one glowing dome: soft boxes with clean edges for polished parts to mirror,
 * a floor below the horizon, and as much darkness as the metal needs to show its shape.
 */
import {
  BackSide,
  Color,
  Mesh,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';

export interface Panel {
  /** Direction of its middle, seen from the set. */
  at: [number, number, number];
  /** Half its width and height at distance one. */
  size: [number, number];
  color: [number, number, number];
  /** Width of its fading edge. */
  soft?: number;
  /** Panes: columns and rows of a window. */
  panes?: [number, number];
}

export interface Room {
  above: [number, number, number];
  horizon: [number, number, number];
  below: [number, number, number];
  /** The floor in front of the set, which upright faces mirror. */
  front?: [number, number, number];
  panels: Panel[];
}

const vec = (values: number[]) =>
  `vec${values.length}(${values.map((v) => v.toFixed(4)).join(', ')})`;

export function studio(room: Room): (scene: Scene) => void {
  const panels = room.panels
    .map(({ at, size, color, soft = 0.04, panes }) => {
      const c = new Vector3(...at).normalize();
      const u = new Vector3(0, 1, 0).cross(c);
      if (u.length() < 0.05) u.set(1, 0, 0);
      u.normalize();
      const v = c.clone().cross(u);
      const pane = panes
        ? `vec2 w = abs(fract((p / ${vec(size)} * .5 + .5) * ${vec(panes)}) - .5); k *= smoothstep(.47, .455, max(w.x, w.y));`
        : '';
      return `{ float d = dot(n, ${vec(c.toArray())});
        if (d > 0.) { vec2 p = vec2(dot(n, ${vec(u.toArray())}), dot(n, ${vec(v.toArray())})) / d;
          vec2 q = smoothstep(${vec(size)} + ${soft.toFixed(4)}, ${vec(size)} - ${soft.toFixed(4)}, abs(p));
          float k = q.x * q.y; ${pane} c = mix(c, ${vec(color)} * (1. - .25 * dot(p / ${vec(size)}, p / ${vec(size)}) * .5), k); } }`;
    })
    .join('\n');
  const { above, horizon, below, front = below } = room;
  return (scene) => {
    scene.background = new Color(0, 0, 0);
    scene.add(
      new Mesh(
        new SphereGeometry(40, 96, 48),
        new ShaderMaterial({
          side: BackSide,
          vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
          fragmentShader: `varying vec3 vDir; void main() {
            vec3 n = normalize(vDir);
            vec3 c = mix(${vec(horizon)}, ${vec(above)}, smoothstep(0., .8, n.y));
            vec3 low = mix(${vec(below)}, ${vec(front)}, smoothstep(.1, .75, n.z / max(length(n.xz), 1e-3)));
            c = mix(c, low, smoothstep(.02, -.06, n.y));
            ${panels}
            gl_FragColor = vec4(c, 1.);
          }`,
        }),
      ),
    );
  };
}
