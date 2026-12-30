// Finds the throw in the motion of the controller. No button, and it never knows where a target is.
import { clamp, dot, fromAngles, len, rotate, smooth, toAngles } from './math.js';
import { holdBall, QUEST2_GRIP } from './grip.js';

/** The fixed aim correction measured on 63 throws by one right handed player: 8.5 degrees at 39 mph, more on harder throws. */
export const MEASURED_AIM = { yaw: .148, perSpeed: .0148, atSpeed: 16.5, min: .03, max: .25, pitch: 0 };
/** Raw hand direction, nothing corrected. */
export const NO_AIM = { yaw: 0, perSpeed: 0, atSpeed: 0, min: 0, max: 0, pitch: 0 };

export const DEFAULTS = {
  hand: 'right',
  grip: QUEST2_GRIP,
  /** metres from the middle of the held ball out to the fingertips, where the ball really leaves */
  fingerReach: .08,
  /** the ball leaves this long after the fastest forward moment, seconds. The hand turns down by about a degree every millisecond there, so this decides high or low */
  releaseOffset: -.015,
  /** set to NO_AIM for the raw direction, or calibrate your own with fitAim() */
  aim: MEASURED_AIM,
  /** 0: the ball is as fast as the hand. 1: full speed loss for a real 411 g ball instead of a 147 g controller */
  ballWeight: 0,
};

/** A light controller swings faster than a real ball. Fraction of the speed left with a 411 g ball. See the README. */
export const weightFactor = v => 1 - .103 * smooth(6, 15, v);

const lerpPose = (a, b, t) => {
  const u = clamp((t - a.t) / ((b.t - a.t) || 1), 0, 1), mixP = k => a[k].map((v, i) => v + (b[k][i] - v) * u);
  const s = a.turn[0] * b.turn[0] + a.turn[1] * b.turn[1] + a.turn[2] * b.turn[2] + a.turn[3] * b.turn[3] < 0 ? -1 : 1;
  const q = a.turn.map((v, i) => v + (b.turn[i] * s - v) * u), l = Math.hypot(...q) || 1;
  return { palm: mixP('palm'), tip: mixP('tip'), turn: q.map(v => v / l) };
};
/** Angle between the long axis of the ball and a direction. 0 is nose first, 90 degrees is sideways. */
export const noseAngle = (turn, v) => Math.acos(clamp(Math.abs(dot(rotate(turn, [0, 1, 0]), v)) / (len(v) || 1), 0, 1));

export class ThrowDetector {
  constructor(options = {}) { this.options = { ...DEFAULTS, ...options }; this.samples = []; this.clear(); }

  /** Call when a new ball is picked up. */
  clear() { this.samples.length = 0; this.ignoreBefore = -Infinity; this.openedAt = null; }

  /**
   * Feed one controller pose. Feed every one you can get, 90 a second or more.
   * @param {number} t seconds, the time the pose was measured
   * @param {number[]} position [x,y,z] metres, grip pose, in play space (so walking with a stick is not part of the throw)
   * @param {number[]} quaternion [x,y,z,w]
   */
  push(t, position, quaternion) {
    const s = this.samples, last = s[s.length - 1];
    if (last) { if (t <= last.t) return; if (t - last.t > .08) { const o = this.openedAt; this.clear(); this.openedAt = o; } }
    const h = holdBall(position, quaternion, this.options.hand, this.options.grip), r = this.options.fingerReach;
    s.push({ t, palm: h.ball, tip: [h.ball[0] + h.fingers[0] * r, h.ball[1] + h.fingers[1] * r, h.ball[2] + h.fingers[2] * r], turn: h.turn });
    while (s.length && t - s[0].t > .6) s.shift();
  }

  /** Velocity at time t: the slope of a parabola fitted through every sample within w seconds. */
  velocity(t, w = .02, point = 'tip') {
    let n = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0; const b = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], K = 40;
    for (const a of this.samples) {
      if (Math.abs(a.t - t) > w) continue;
      const x = (a.t - t) * K, x2 = x * x; n++; s1 += x; s2 += x2; s3 += x2 * x; s4 += x2 * x2;
      for (let j = 0; j < 3; j++) { b[j][0] += a[point][j]; b[j][1] += a[point][j] * x; b[j][2] += a[point][j] * x2; }
    }
    if (n < 4) return null;
    const D = n * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
    if (Math.abs(D) < 1e-9) return null;
    return b.map(r => (n * (r[1] * s4 - s3 * r[2]) - r[0] * (s1 * s4 - s3 * s2) + s2 * (s1 * r[2] - r[1] * s2)) / D * K);
  }

  /** Hand and ball at time t, between two samples. */
  pose(t) { const s = this.samples; let i = 0; while (i < s.length - 2 && s[i + 1].t < t) i++; return lerpPose(s[i], s[i + 1] || s[i], t); }

  /** How fast and around what the hand turns at time t, radians a second, world axes. */
  spin(t, w = .016) {
    const a = this.pose(t - w).turn, b = this.pose(t + w).turn, [x, y, z, c] = [-a[0], -a[1], -a[2], a[3]], [X, Y, Z, C] = b;
    let d = [C * x + X * c + Y * z - Z * y, C * y - X * z + Y * c + Z * x, C * z + X * y - Y * x + Z * c, C * c - X * x - Y * y - Z * z];
    if (d[3] < 0) d = d.map(v => -v);
    const s = Math.hypot(d[0], d[1], d[2]); if (s < 1e-6) return [0, 0, 0];
    const k = 2 * Math.atan2(s, d[3]) / s / (2 * w); return [d[0] * k, d[1] * k, d[2] * k];
  }

  /**
   * Has the ball left the hand? Call once a frame while a ball is held.
   * @param {number[]} facing [x, z], the way the head faces over the ground. Only used to tell forward from backward
   * @param {number} eyeHeight metres, in the same space as push()
   * @param {boolean} open true while the player opens the hand. A swing still decides for itself, a quiet hand drops the ball
   * @returns {null | object} a throw: {time, position, velocity, speed, yaw, pitch, turn, nose, handSpin, dropped}
   */
  update(facing, eyeHeight, open = false) {
    const s = this.samples, end = s.length ? s[s.length - 1].t : 0;
    if (!open) this.openedAt = null; else if (this.openedAt === null) this.openedAt = end;
    const thrown = this.#find(facing, eyeHeight, end);
    if (thrown) { this.clear(); return thrown; }
    if (this.openedAt !== null && s.length) {
      const t = end - .02, v = this.velocity(t) || this.velocity(t, .06) || [0, 0, 0];
      if (end - this.openedAt > .25 || len(v) < 2.6) { const r = this.#leave(t, true); this.clear(); return r; }
    }
    return null;
  }

  #find(facing, eyeHeight, end) {
    const s = this.samples; if (s.length < 12 || end - s[0].t < .1) return null;
    const l = Math.hypot(facing[0], facing[1]) || 1, fx = facing[0] / l, fz = facing[1] / l;
    const forward = (t, w = .02, point = 'tip') => { const v = this.velocity(t, w, point); return v ? v[0] * fx + v[2] * fz : -9; };
    // 1. The fastest forward moment of the last 0.13 s
    const now = end - .02, f = forward(now); let top = -9, tp = 0;
    for (let t = Math.max(s[0].t + .02, this.ignoreBefore, now - .13); t <= now; t += .004) { const v = forward(t); if (v > top) { top = v; tp = t; } }
    // 2. Is it over? A hard throw is decided at once. A soft one waits until the hand has really slowed, because the start of a windup looks just like it
    const hard = top > 10;
    if (top < 3.7 || (f > top * (hard ? .86 : .5) && (hard || now - tp < .075)) || now - tp < (hard ? .008 : .042)) return null;
    // to the millisecond. tp moves along while it still goes up
    for (let t = tp - .004; t <= tp + .004; t += .001) { const v = forward(t); if (v > top) { top = v; tp = t; } }
    // 3. Everything that moves fast and is not a throw
    const no = () => { this.ignoreBefore = now; return null; }, v = this.velocity(tp); if (!v) return no();
    const speed = len(v);
    if (speed > 30 || speed < 4.6 || top < .5 * speed) return no();          // tracking jump, too slow, or not going forward
    if (v[1] > 1.3 * Math.hypot(v[0], v[2])) return no();                     // the ball is being lifted
    const at = this.pose(tp).palm; let far = 0;
    for (const a of s) if (a.t <= tp && a.t >= tp - .22) far = Math.max(far, (at[0] - a.palm[0]) * fx + (at[2] - a.palm[2]) * fz);
    if (far < .14 || forward(tp, .03, 'palm') < 2.2 || at[1] < eyeHeight - .75) return no(); // only a flick of the wrist, or down at the hip
    if (!hard) {                                                              // after a soft throw the hand follows through, in a windup it stops
      const p = this.velocity(tp, .02, 'palm'), n = this.velocity(tp + .04, .02, 'palm');
      if (!p || !n || dot(p, n) < .35 * dot(p, p)) return no();
    }
    const steep = this.#steep(tp), r = this.#leave(steep + this.options.releaseOffset, false, tp);
    // the windup test looks 8 ms before the fastest forward moment, where it was measured
    const lie = noseAngle(this.pose(tp - .008).turn, this.velocity(tp - .008, .036) || r.velocity);
    return lie > (r.speed < 11 ? 1.13 : 1.257) || r.speed > 30 ? no() : r; // a ball lying across its path is still being cocked back
  }

  /**
   * A lob goes up more than out, so its fastest forward moment comes too late: the hand is already coming over.
   * For a steep throw the moment that counts is the fastest one along the ball's own way. Between 15 and 28 degrees one rule goes over into the other.
   */
  #steep(tp) {
    const offset = this.options.releaseOffset, v = this.velocity(tp + offset, .036); if (!v) return tp;
    const k = smooth(.26, .49, Math.atan2(v[1], Math.hypot(v[0], v[2]))); if (k <= 0) return tp;
    let t = tp;
    for (let i = 0; i < 6; i++) {
      const way = this.velocity(t + offset, .036); if (!way) break;
      let best = -Infinity, next = t;
      for (let u = tp - .05; u <= tp + .0001; u += .001) { const w = this.velocity(u); if (w && dot(w, way) > best) { best = dot(w, way); next = u; } }
      if (Math.abs(next - t) < .0015) break;
      t = (next + t) / 2;
    }
    return tp + (t - tp) * k;
  }

  /** fastest: the fastest forward moment, for a throw */
  #leave(t, dropped = false, fastest = t) {
    const o = this.options; let speed = 0;
    for (let u = t - .008; u <= Math.max(t + .008, Math.min(fastest, t - o.releaseOffset)) + .0001; u += .002) { const v = this.velocity(u); if (v) speed = Math.max(speed, len(v)); }
    // a jump in the tracking just before is not the arm
    if (!dropped) { const v = this.velocity(fastest); if (v) speed = Math.min(speed, 1.2 * len(v)); }
    const d = toAngles(this.velocity(t, .036) || this.velocity(t, .05) || [0, 0, 0]), a = o.aim, side = o.hand === 'left' ? -1 : 1;
    if (dropped) speed = Math.min(speed, d.speed);
    const yaw = dropped ? d.yaw : d.yaw - side * clamp(a.yaw + a.perSpeed * (speed - a.atSpeed), a.min, a.max), pitch = dropped ? d.pitch : d.pitch - a.pitch;
    const pose = this.pose(t); speed *= 1 - o.ballWeight * (1 - weightFactor(speed));
    const velocity = fromAngles(speed, yaw, pitch);
    return { time: t, position: pose.tip, velocity, speed, yaw, pitch, turn: pose.turn, nose: noseAngle(pose.turn, velocity), handSpin: this.spin(t), hand: o.hand, dropped };
  }
}

/**
 * Work out a fixed aim correction for another player. Take 10 or more throws made with aim: NO_AIM at a known target.
 * Only the steady part is taken out. The scatter stays, that is the player.
 * @param {{yaw:number, wantedYaw:number}[]} throws radians
 */
export function fitAim(throws, hand = 'right') {
  const side = hand === 'left' ? -1 : 1, e = throws.map(q => Math.atan2(Math.sin(q.yaw - q.wantedYaw), Math.cos(q.yaw - q.wantedYaw)) * side).sort((a, b) => a - b), n = e.length;
  const yaw = n ? clamp((e[(n - 1) >> 1] + e[n >> 1]) / 2, -.25, .25) : 0;
  return { yaw, perSpeed: 0, atSpeed: 0, min: yaw, max: yaw, pitch: 0 };
}
