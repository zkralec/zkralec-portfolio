/** Things with weight: values that follow a target and never jump, whatever moved the target. */

/** Critically damped: as fast as it can go without passing its target. */
export class Follower {
  value: number;
  target: number;
  speed = 0;
  /** How long it takes to do most of the way, in seconds. */
  readonly lag: number;
  /**
   * So near its target it is there. The last bit of the way takes the longest and nobody can see it, and
   * text is only sharp once its slab lies still: a quarter of a pixel is near enough.
   */
  private readonly near: number;

  constructor(value: number, lag: number, near = 2e-4) {
    this.value = this.target = value;
    this.lag = lag;
    this.near = near;
  }

  jump(value: number) {
    this.value = this.target = value;
    this.speed = 0;
  }

  step(seconds: number) {
    const rate = 2 / this.lag;
    const decay = Math.exp(-rate * seconds);
    const away = this.value - this.target;
    const push = (this.speed + rate * away) * seconds;
    this.value = this.target + (away + push) * decay;
    this.speed = (this.speed - rate * push) * decay;
    if (this.settled) this.jump(this.target);
  }

  get settled() {
    return (
      Math.abs(this.value - this.target) < this.near &&
      Math.abs(this.speed) < 10 * this.near
    );
  }
}

/** A machine that scrolling moves. It follows, but only as fast as its pace: units a second. */
export class Driven extends Follower {
  private readonly pace: number;
  private goal: number;

  constructor(value: number, lag: number, pace: number) {
    super(value, lag);
    this.pace = pace;
    this.goal = value;
  }

  follow(goal: number, seconds: number) {
    this.goal = goal;
    const most = this.pace * seconds;
    this.target += Math.min(most, Math.max(-most, goal - this.target));
    this.step(seconds);
  }

  override jump(value: number) {
    super.jump(value);
    this.goal = value;
  }

  override get settled() {
    return super.settled && Math.abs(this.goal - this.target) < 1e-6;
  }
}

/** Two in a row, so it also starts softly. A hand moves a slab this way: slow, faster, slow. */
export class Heavy {
  private readonly lead: Follower;
  private readonly body: Follower;

  constructor(value: number, lag: number, near?: number) {
    this.lead = new Follower(value, lag, near);
    this.body = new Follower(value, lag, near);
  }

  get value() {
    return this.body.value;
  }
  get speed() {
    return this.body.speed;
  }
  get target() {
    return this.lead.target;
  }
  set target(value: number) {
    this.lead.target = value;
  }
  get settled() {
    return this.lead.settled && this.body.settled;
  }

  /** Held in a hand: it is where the hand is, with the hand's speed. */
  hold(value: number, speed: number) {
    this.lead.jump(value);
    this.body.jump(value);
    this.lead.speed = this.body.speed = speed;
  }

  jump(value: number) {
    this.hold(value, 0);
  }

  step(seconds: number) {
    this.lead.step(seconds);
    this.body.target = this.lead.value;
    this.body.step(seconds);
  }
}
