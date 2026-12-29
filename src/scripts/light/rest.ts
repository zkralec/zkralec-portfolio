/** Where the light may come to rest: anywhere on screen that isn't on text. */

export interface Place {
  x: number;
  y: number;
}
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The nearest place to `goal` that's inside `bounds` and at least `room` from every box. */
export function clearOf(
  boxes: Box[],
  goal: Place,
  bounds: Box,
  room: number,
): Place {
  const free = (x: number, y: number) =>
    x >= bounds.left &&
    x <= bounds.right &&
    y >= bounds.top &&
    y <= bounds.bottom &&
    boxes.every(
      (box) =>
        x < box.left - room ||
        x > box.right + room ||
        y < box.top - room ||
        y > box.bottom + room,
    );
  if (free(goal.x, goal.y)) return goal;
  const farthest = Math.hypot(
    bounds.right - bounds.left,
    bounds.bottom - bounds.top,
  );
  for (let far = 4; far < farthest; far += 4)
    for (let i = 0; i < 16; i++) {
      const x = goal.x + Math.cos((i * Math.PI) / 8) * far;
      const y = goal.y + Math.sin((i * Math.PI) / 8) * far;
      if (free(x, y)) return { x, y };
    }
  return goal;
}
