import { axisAngle, qmul, qinv, rotate } from '../src/math.js';
import { holdBall } from '../src/grip.js';
/**
 * A made up throw: the hand comes over the shoulder on an arc while the wrist snaps. Not a recording of anybody.
 * speed: metres a second of the ball centre at the fastest moment. angle: way it goes then, degrees up.
 */
export function swing({ speed = 14, angle = 10, snap = 20, hand = 'right', hz = 250, start = 0, side = 0 } = {}) {
  const s = hand === 'left' ? -1 : 1, up = angle * Math.PI / 180, out = [];
  // the turn of the controller that lays the ball nose first along the path at the fastest moment
  const want = [0, Math.sin(up), -Math.cos(up)], fingers = [0, Math.cos(up) * .8, -.6 * Math.cos(up)];
  let base = [0, 0, 0, 1], best = 9;
  for (let a = 0; a < 36; a++) for (let b = 0; b < 19; b++) for (let c = 0; c < 36; c += 2) {
    const q = qmul(qmul(axisAngle([0, 1, 0], a / 18 * Math.PI), axisAngle([1, 0, 0], (b - 9) / 18 * Math.PI)), axisAngle([0, 0, 1], c / 18 * Math.PI));
    const h = holdBall([0, 0, 0], q, hand), n = rotate(h.turn, [0, 1, 0]), dn = Math.abs(n[0] * want[0] + n[1] * want[1] + n[2] * want[2]);
    const df = h.fingers[0] * fingers[0] + h.fingers[1] * fingers[1] + h.fingers[2] * fingers[2], e = (1 - dn) * 3 + (1 - df);
    if (e < best) { best = e; base = q; }
  }
  const T = .30, peak = .19, dt = 1 / hz; let y = 0, z = 0; const path = [];
  for (let t = 0; t <= .42; t += dt) {
    const x = t < peak ? t / peak : Math.max(0, 1 - (t - peak) / (T - peak) * .9), v = speed * x * x * (3 - 2 * x), th = up + (peak - t) * 3.2;
    y += Math.sin(th) * v * dt; z -= Math.cos(th) * v * dt; path.push([t, y, z, axisAngle([1, 0, 0], (peak - t) * snap)]);
  }
  const k = path.findIndex(q => q[0] >= peak);
  for (const [t, y1, z1, w] of path) {
    const q = qmul(axisAngle([0, 1, 0], -side * Math.PI / 180), qmul(w, base)), c = [.25 * s, 1.85 + y1 - path[k][1], -.35 + z1 - path[k][2]], o = holdBall([0, 0, 0], q, hand).ball;
    const d = rotate(axisAngle([0, 1, 0], -side * Math.PI / 180), c); out.push({ t: start + t, position: d.map((v, i) => v - o[i]), quaternion: q });
  }
  return { samples: out, peak: start + peak };
}
/** Push a swing through a detector the way a game would, one check a frame. */
export function play(detector, samples, { fps = 90, facing = [0, -1], eye = 1.7, open = () => false } = {}) {
  let next = -Infinity;
  for (const a of samples) { detector.push(a.t, a.position, a.quaternion); if (a.t < next) continue; next = a.t + 1 / fps; const r = detector.update(facing, eye, open(a.t)); if (r) return { ...r, found: a.t }; }
  return null;
}
