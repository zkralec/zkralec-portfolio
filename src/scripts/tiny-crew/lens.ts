/**
 * A shift lens, as in architectural photography: the camera looks straight ahead from above and the
 * picture is cropped below its axis. Verticals stay vertical and every surface that faces the reader
 * keeps its proportions, so a letter in the scene can stand exactly on its letter in the page.
 */
import { PerspectiveCamera, Vector3 } from 'three';

export interface LensOptions {
  width: number;
  height: number;
  /** Focal length in CSS pixels: longer is flatter. */
  focal: number;
  /** Where the camera looks, in CSS pixels of the page: the vanishing point, usually above it. */
  axis: [number, number];
  /** The page's y where the floor (y = 0) meets the plane of the front letters (z = 0). */
  floor: number;
  /** CSS pixels per unit at z = 0. */
  unit: number;
  /** The part of the page the picture covers: all of it, unless given. */
  frame?: Frame;
}
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class ShiftLens {
  readonly camera = new PerspectiveCamera();
  readonly distance: number;

  constructor(private options: LensOptions) {
    const { width, height, axis, focal, floor, unit } = options;
    this.distance = focal / unit;
    const { camera } = this;
    const near = this.distance * 0.12;
    const far = this.distance * 6;
    camera.near = near;
    camera.far = far;
    camera.position.set(
      (axis[0] - width / 2) / unit,
      (floor - axis[1]) / unit,
      this.distance,
    );
    this.crop(options.frame ?? { x: 0, y: 0, width, height });
    camera.updateMatrixWorld();
  }

  /** Points the picture at another part of the page. Nothing in it moves. */
  crop({ x, y, width, height }: Frame): void {
    const { focal, axis } = this.options;
    const { camera } = this;
    const k = camera.near / focal;
    camera.projectionMatrix.makePerspective(
      (x - axis[0]) * k,
      (x + width - axis[0]) * k,
      (axis[1] - y) * k,
      (axis[1] - y - height) * k,
      camera.near,
      camera.far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  /** CSS pixels per unit at depth z. */
  scale(z: number): number {
    return (this.options.unit * this.distance) / (this.distance - z);
  }

  /** The depth at which the plane y = height is seen at the page's y. */
  depth(py: number, height = 0): number {
    const { axis, unit } = this.options;
    const drop = this.camera.position.y - height;
    return this.distance - (this.distance * unit * drop) / (py - axis[1]);
  }

  /** The point of the plane y = height seen at a page position. */
  ground(px: number, py: number, height = 0): Vector3 {
    const z = this.depth(py, height);
    return this.point(px, py, z).setY(height);
  }

  /** The point at depth z seen at a page position. */
  point(px: number, py: number, z: number): Vector3 {
    const { axis } = this.options;
    const scale = this.scale(z);
    return new Vector3(
      this.camera.position.x + (px - axis[0]) / scale,
      this.camera.position.y - (py - axis[1]) / scale,
      z,
    );
  }

  /** The page position of a point. */
  page(point: Vector3): [number, number] {
    const { axis } = this.options;
    const scale = this.scale(point.z);
    return [
      axis[0] + (point.x - this.camera.position.x) * scale,
      axis[1] - (point.y - this.camera.position.y) * scale,
    ];
  }
}
