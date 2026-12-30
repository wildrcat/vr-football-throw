// Small vector and quaternion helpers. Vectors are [x, y, z], quaternions are [x, y, z, w].
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const len = v => Math.hypot(v[0], v[1], v[2]);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = v => { const l = len(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rotate v by q. */
export function rotate([x, y, z, w], v) {
  const a = [y * v[2] - z * v[1] + w * v[0], z * v[0] - x * v[2] + w * v[1], x * v[1] - y * v[0] + w * v[2]];
  return [v[0] + 2 * (y * a[2] - z * a[1]), v[1] + 2 * (z * a[0] - x * a[2]), v[2] + 2 * (x * a[1] - y * a[0])];
}
/** a then-applied-after b, the same order as three.js a.multiply(b). */
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]];
export const axisAngle = (axis, angle) => { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; };
/** Shortest turn that takes unit vector a to unit vector b. */
export function between(a, b) {
  const w = 1 + dot(a, b);
  if (w < 1e-7) { const p = Math.abs(a[0]) > .9 ? [0, 1, 0] : [1, 0, 0]; return [...unit(cross(a, p)), 0]; }
  const c = cross(a, b), l = Math.hypot(c[0], c[1], c[2], w);
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
/** yaw 0 is -z and grows to the right, pitch grows upward. Radians. */
export const toAngles = v => { const s = len(v) || 1e-6; return { speed: s, yaw: Math.atan2(v[0], -v[2]), pitch: Math.asin(clamp(v[1] / s, -1, 1)) }; };
export const fromAngles = (speed, yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch) * speed, Math.sin(pitch) * speed, -Math.cos(yaw) * Math.cos(pitch) * speed];
