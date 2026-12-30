// Where the palm, the fingers and the ball are, seen from the controller.
import { axisAngle, qmul, rotate } from './math.js';

const DEG = Math.PI / 180;

/**
 * Quest 2 Touch controller, WebXR grip space, right hand. The left hand is its mirror image.
 * wristOffset / wristTurn: from the grip pose to the wrist and hand. Measured with one adult player's hand.
 * palm: from the wrist to the middle of a held ball, in hand space (fingers point along -x on a right hand).
 * lean / lace: how the ball lies in the fingers.
 */
export const QUEST2_GRIP = {
  wristOffset: [.018207240213404013, .01251309445433409, -.0007515279303927837],
  tilt: 25 * DEG,
  wristTurn: [.4307958567407805, .011966416037023, -.02342930280834472, .9020658526250293],
  palm: [.079, .004, .044],
  lean: -22 * DEG,
  lace: .86,
};

/**
 * From a controller pose to the hand.
 * @returns {{ball:number[], fingers:number[], turn:number[]}} ball: middle of the held ball. fingers: unit vector the way the fingers point.
 *   turn: how the ball is turned, its long axis is local +y.
 */
export function holdBall(position, quaternion, hand = 'right', grip = QUEST2_GRIP) {
  const s = hand === 'left' ? -1 : 1, m = grip.wristTurn, wristTurn = s > 0 ? m : [m[0], -m[1], -m[2], m[3]];
  const o = rotate(quaternion, [grip.wristOffset[0] * s, grip.wristOffset[1], grip.wristOffset[2]]);
  const wrist = [position[0] + o[0], position[1] + o[1], position[2] + o[2]];
  const q = qmul(qmul(quaternion, axisAngle([1, 0, 0], grip.tilt)), wristTurn);
  const p = rotate(q, [-s * grip.palm[0], grip.palm[1], grip.palm[2]]);
  const hold = qmul(qmul(axisAngle([1, 0, 0], grip.lean), axisAngle([0, 0, 1], Math.atan2(-Math.sin(grip.lace), s * Math.cos(grip.lace)) - Math.PI)), axisAngle([1, 0, 0], Math.PI / 2));
  return { ball: [wrist[0] + p[0], wrist[1] + p[1], wrist[2] + p[2]], fingers: rotate(q, [-s, 0, 0]), turn: qmul(q, hold) };
}
