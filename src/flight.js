// The ball in the air: spin, wobble, drag that depends on how it flies, wind.
import { axisAngle, between, clamp, dot, mix, qinv, qmul, rotate, smooth, unit } from './math.js';

export const GRAVITY = 9.81;
/**
 * Drag per metre, k = 0.5 * air density * Cd * area / mass, so the slowing down is k * speed^2.
 * nose: ball flying nose first. side: what is added when it flies sideways.
 * TUNNEL_DRAG, the default, follows a wind tunnel test of balls that do not spin (Cd 0.19 and 0.77).
 * LOW_DRAG is the low end of what has been published for a ball flying nose first (Cd about 0.06 and 0.70). Deep passes carry further. See the README.
 */
export const LOW_DRAG = { nose: .0019, side: .022 };
export const TUNNEL_DRAG = { nose: .0065, side: .0199 };

/**
 * What the hand gives the ball. The fingers roll off the laces: more with a harder throw, less if they come round the side.
 * The turn of the forearm adds to it or takes from it. The wrist snapping over pushes the ball end over end, and about a quarter of that stays in it as wobble.
 * @returns {{spin:number, wobble:number, settle:number}} spin in radians a second, wobble: angle between nose and path at release, settle: how slowly that goes away
 */
export function spinFromHand(thrown) {
  const side = thrown.hand === 'left' ? -1 : 1, d = unit(thrown.velocity), w = thrown.handSpin, roll = dot(w, d) * side;
  const across = Math.sqrt(Math.max(0, dot(w, w) - roll * roll));
  const spin = clamp((12 + thrown.speed * 2.1) * (.3 + .7 * Math.cos(thrown.nose) ** 2) + roll * .5, 4, 85);
  const push = Math.atan(1.6 * .25 * across / spin);
  return { spin, wobble: Math.min(1.571, Math.hypot(thrown.nose, push)), settle: clamp(45 / spin, .7, 3) };
}
/** Angle between nose and path after t seconds. Nearly straight settles into a spiral, past about 40 degrees it stays a duck. */
export const wobbleAt = (wobble, t, settle = 1) => wobble * Math.exp(-t / ((.35 + 6 * smooth(.4, 1, wobble)) * settle));
/** Near the ground the stands shelter the wind. y in metres. Give your own function to BallFlight if you have no stadium. */
export const stadiumShelter = y => .35 + .65 * clamp((y - 1) / 16, 0, 1);

export class BallFlight {
  /**
   * @param thrown what ThrowDetector.update() returned
   * @param {object} [options] wind: [x, z] metres a second. shelter: height => 0..1. drag: TUNNEL_DRAG or LOW_DRAG
   */
  constructor(thrown, { wind = null, shelter = stadiumShelter, drag = TUNNEL_DRAG } = {}) {
    Object.assign(this, spinFromHand(thrown));
    this.position = [...thrown.position]; this.velocity = [...thrown.velocity]; this.time = 0;
    this.wind = wind; this.shelter = shelter; this.drag = drag; this.side = thrown.hand === 'left' ? -1 : 1;
    // the end of the ball that leads, and its tilt away from the path
    const path = unit(this.velocity), axis = rotate(thrown.turn, [0, 1, 0]); this.end = dot(axis, path) < 0 ? -1 : 1;
    this.tilt = between(path, axis.map(v => v * this.end)); this.path0 = path; this.rest = qmul(qinv(this.tilt), thrown.turn);
    this.angle0 = 2 * Math.acos(clamp(Math.abs(this.tilt[3]), 0, 1)); this.rolled = 0; this.circled = 0; this.orientation = [...thrown.turn];
  }
  /** Angle between nose and path right now, radians. */
  get wobbleNow() { return wobbleAt(this.wobble, this.time, this.settle); }

  /** Move on by dt seconds. Right after a release call it once with (now - thrown.time), so the ball is where it would really be. */
  step(dt) {
    const n = Math.max(1, Math.ceil(dt / .007)), h = dt / n, p = this.position, v = this.velocity;
    for (let i = 0; i < n; i++) {
      const s = Math.sin(this.wobbleNow), k = this.drag.nose + this.drag.side * s * s, f = this.wind ? this.shelter(p[1]) : 0;
      const x = v[0] - (this.wind ? this.wind[0] * f : 0), z = v[2] - (this.wind ? this.wind[1] * f : 0), a = k * Math.hypot(x, v[1], z) * h;
      v[0] -= x * a; v[1] -= v[1] * a + GRAVITY * h; v[2] -= z * a;
      p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h; this.time += h;
    }
    this.rolled += this.spin * this.side * dt; this.circled += this.spin * this.side * .6 * dt; // a wobble goes round at about 0.6 of the spin
    const path = unit(v), t = this.tilt, a0 = this.angle0;
    // from the tilt it was drawn with in the hand to the physical one within a sixth of a second, so nothing jumps
    const now = a0 > 1e-3 ? mix(a0, this.wobble, clamp(this.time * 6, 0, 1)) * (this.wobble > 1e-3 ? this.wobbleNow / this.wobble : 1) : 0;
    const m = Math.sqrt(Math.max(0, 1 - t[3] * t[3])), lean = m < 1e-4 ? [0, 0, 0, 1] : axisAngle([t[0] / m, t[1] / m, t[2] / m], now * (t[3] < 0 ? -1 : 1));
    this.orientation = qmul(qmul(qmul(qmul(axisAngle(path, this.circled), between(this.path0, path)), lean), this.rest), axisAngle([0, 1, 0], this.rolled * this.end));
    return this;
  }
}

/** Fly a throw to the ground without drawing it. Returns metres over the ground and seconds in the air. */
export function carry(thrown, options = {}, ground = .1) {
  const b = new BallFlight(thrown, options); while (b.position[1] > ground && b.time < 8) b.step(1 / 120);
  return { distance: Math.hypot(b.position[0] - thrown.position[0], b.position[2] - thrown.position[2]), time: b.time };
}

