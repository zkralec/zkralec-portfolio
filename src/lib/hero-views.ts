/**
 * The hero study's three compositions (/lab/hero), as cameras on the archive form. Each has a crop
 * for phones and one for wider screens. scripts/poster renders the posters from these numbers and
 * the page places them with the same numbers, so a poster and its text can't drift apart.
 */

/**
 * What a poster shows. Distances are in disc radii, measured on screen from the disc's center:
 * x to the right, y down.
 */
export interface Crop {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Image pixels per disc radius. */
  scale: number;
  /** CSS pixels per disc radius where the crop is designed: how thin a line may draw. */
  designed: number;
  /** Degrees the disc turns in its own plane, counterclockwise. */
  spin?: number;
  /** Degrees the disc leans back from facing the viewer. */
  tilt?: number;
  /** Degrees the leaning disc is rolled on screen, counterclockwise. */
  roll?: number;
  /** The camera's distance, for perspective. Without it the view is flat. */
  distance?: number;
}

export type ViewName = 'eye' | 'orbit' | 'close-up';
export type CropName = 'phone' | 'wide';

export const views: Record<ViewName, Record<CropName, Crop>> = {
  // Flat and centered: the disc bleeds off every edge and its empty middle holds the text.
  eye: {
    phone: {
      left: -0.46,
      right: 0.46,
      top: -0.8,
      bottom: 0.8,
      scale: 900,
      designed: 450,
    },
    wide: {
      left: -1.02,
      right: 1.02,
      top: -0.66,
      bottom: 0.66,
      scale: 1200,
      designed: 800,
    },
  },
  // Leaning back in perspective, the near edge under the viewer: text in the dark above it.
  orbit: {
    phone: {
      left: -0.72,
      right: 0.3,
      top: -0.66,
      bottom: 0.32,
      scale: 1040,
      designed: 520,
      tilt: 62,
      roll: 28,
      distance: 2.4,
    },
    wide: {
      left: -1.12,
      right: 0.44,
      top: -0.52,
      bottom: 0.42,
      scale: 1440,
      designed: 960,
      tilt: 66,
      roll: 18,
      distance: 2.4,
    },
  },
  // Twice as close, hung from the top right: single lines and stars, text under the arc.
  'close-up': {
    phone: {
      left: -0.42,
      right: 0.08,
      top: 0.55,
      bottom: 1.01,
      scale: 1640,
      designed: 820,
      spin: 300,
    },
    wide: {
      left: -0.78,
      right: 0.12,
      top: 0.68,
      bottom: 1.01,
      scale: 2475,
      designed: 1650,
      spin: 300,
    },
  },
};

/** A crop's size in image pixels. */
export const cropPixels = ({ left, right, top, bottom, scale }: Crop) => ({
  width: Math.round((right - left) * scale),
  height: Math.round((bottom - top) * scale),
});

const radians = (degrees = 0) => (degrees * Math.PI) / 180;

/**
 * A crop's camera as three rows: how far a point on the disc sits to the right, up, and toward the
 * viewer, each as the weights of its x, y and z.
 */
export function viewAxes({ spin, tilt, roll }: Crop) {
  const [cosSpin, sinSpin] = [Math.cos(radians(spin)), Math.sin(radians(spin))];
  const [cosTilt, sinTilt] = [Math.cos(radians(tilt)), Math.sin(radians(tilt))];
  const [cosRoll, sinRoll] = [Math.cos(radians(roll)), Math.sin(radians(roll))];
  return {
    right: [
      cosSpin * cosRoll - sinSpin * cosTilt * sinRoll,
      -sinSpin * cosRoll - cosSpin * cosTilt * sinRoll,
      sinTilt * sinRoll,
    ],
    up: [
      cosSpin * sinRoll + sinSpin * cosTilt * cosRoll,
      -sinSpin * sinRoll + cosSpin * cosTilt * cosRoll,
      -sinTilt * cosRoll,
    ],
    toward: [-sinSpin * sinTilt, -cosSpin * sinTilt, cosTilt],
  };
}

export interface Projected {
  /** On screen, in disc radii from the disc's center: x to the right, y down. */
  x: number;
  y: number;
  /** How much larger than at the center things are drawn there. */
  near: number;
}

/** Where a crop's camera shows a point given in disc units. */
export function projector(crop: Crop) {
  const { right, up, toward } = viewAxes(crop);
  return (x: number, y: number, z = 0): Projected => {
    const depth = toward[0] * x + toward[1] * y + toward[2] * z;
    const near = crop.distance ? crop.distance / (crop.distance - depth) : 1;
    return {
      x: (right[0] * x + right[1] * y + right[2] * z) * near,
      y: -(up[0] * x + up[1] * y + up[2] * z) * near,
      near,
    };
  };
}

/** The point of the disc's own plane (z 0) under a point on screen: projector, backwards. */
export function unprojector(crop: Crop) {
  const { right, up, toward } = viewAxes(crop);
  // How strongly depth bends the view; 0 without perspective.
  const bend = crop.distance ? 1 / crop.distance : 0;
  return (x: number, y: number): [number, number] => {
    const a = right[0] + x * bend * toward[0];
    const b = right[1] + x * bend * toward[1];
    const c = up[0] - y * bend * toward[0];
    const d = up[1] - y * bend * toward[1];
    const determinant = a * d - b * c;
    return [(x * d + y * b) / determinant, (-y * a - x * c) / determinant];
  };
}
