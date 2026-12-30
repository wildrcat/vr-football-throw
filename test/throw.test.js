import test from 'node:test';
import assert from 'node:assert/strict';
import { ThrowDetector, BallFlight, carry, NO_AIM, MEASURED_AIM, LOW_DRAG, fitAim, noseAngle, weightFactor } from '../src/index.js';
import { swing, play } from './swing.js';
import { fromAngles, len, rotate, between, unit } from '../src/math.js';

const DEG = 180 / Math.PI, MPH = 2.23694;
const spiral = (mph, up, nose = 0) => { const velocity = fromAngles(mph / MPH, 0, up / DEG), n = fromAngles(1, nose / DEG, up / DEG); return { time: 0, position: [0, 1.9, 0], velocity, speed: mph / MPH, turn: between([0, 1, 0], n), nose: noseAngle(between([0, 1, 0], n), velocity), handSpin: [0, 0, 0], hand: 'right' }; };

test('a hard throw leaves by itself, at the fastest moment', () => {
  const s = swing({ speed: 14 }), r = play(new ThrowDetector({ aim: NO_AIM }), s.samples);
  assert.ok(r, 'left the hand'); assert.ok(!r.dropped);
  assert.ok(Math.abs(r.time - s.peak) < .03, `moment ${(r.time - s.peak) * 1000} ms`);
  assert.ok(r.found - r.time < .08, 'found soon after'); assert.ok(r.speed > 13 && r.speed < 20, `speed ${r.speed}`);
  assert.ok(Math.abs(r.yaw) * DEG < 2, `yaw ${r.yaw * DEG}`);
});
test('a harder swing gives a faster ball', () => {
  const v = [9, 12, 15, 18].map(speed => play(new ThrowDetector({ aim: NO_AIM }), swing({ speed }).samples)?.speed); assert.ok(v.every((x, i) => x && (!i || x > v[i - 1] + 1)), v.join());
});
test('frame rate hardly matters', () => {
  const v = [45, 72, 90, 120].map(fps => play(new ThrowDetector(), swing({ speed: 15 }).samples, { fps }).speed); assert.ok(Math.max(...v) - Math.min(...v) < .6, v.join());
});
test('it goes where the hand went, not where the head looks', () => {
  const at = side => play(new ThrowDetector({ aim: NO_AIM }), swing({ speed: 14, side }).samples).yaw * DEG; assert.ok(Math.abs(at(15) - at(0) - 15) < 1.5, `${at(15)} ${at(0)}`);
  const look = a => play(new ThrowDetector({ aim: NO_AIM }), swing({ speed: 14 }).samples, { facing: [Math.sin(a / DEG), -Math.cos(a / DEG)] }).yaw * DEG; assert.ok(Math.abs(look(25) - look(-25)) < 3, `${look(25)} ${look(-25)}`);
});
test('the left hand is the mirror image', () => {
  const r = play(new ThrowDetector(), swing({ speed: 14 }).samples), l = play(new ThrowDetector({ hand: 'left' }), swing({ speed: 14, hand: 'left' }).samples); assert.ok(r && l); assert.ok(r.yaw < 0 && l.yaw > 0, `${r.yaw} ${l.yaw}`);
});
test('slow moves and lifting the ball stay in the hand', () => {
  assert.equal(play(new ThrowDetector(), swing({ speed: 2 }).samples), null); assert.equal(play(new ThrowDetector(), swing({ speed: 8, angle: 85 }).samples), null);
});
test('opening a quiet hand drops the ball', () => {
  const s = swing({ speed: .5, snap: 1 }).samples, r = play(new ThrowDetector(), s, { open: t => t > .2 }); assert.ok(r?.dropped); assert.ok(r.speed < 2);
});
test('a spiral flies much further than a duck', () => {
  const a = carry(spiral(55, 38)).distance / .9144, b = carry(spiral(55, 38, 60)).distance / .9144, c = carry(spiral(55, 38), { drag: LOW_DRAG }).distance / .9144; console.log(`55 mph at 38 degrees: spiral ${a.toFixed(0)} yd, duck ${b.toFixed(0)} yd, spiral with low drag ${c.toFixed(0)} yd`); assert.ok(a > 47 && a < 60 && b < 45 && c > a && c < 70);
});
test('the ball leaves the way it was held, then points along its path', () => {
  const t = spiral(45, 25, 15), b = new BallFlight(t), axis = () => rotate(b.orientation, [0, 1, 0]), off = () => noseAngle(b.orientation, b.velocity) * DEG; b.step(1e-6); assert.ok(len(axis().map((v, i) => v - rotate(t.turn, [0, 1, 0])[i])) < .01);
  b.step(1.5); assert.ok(off() < 5, `${off()}`); assert.ok(b.orientation.every(Number.isFinite)); assert.ok(b.spin * 9.55 > 300 && b.spin * 9.55 < 800);
});
test('wind moves a duck more than a spiral', () => {
  const x = n => { const b = new BallFlight(spiral(45, 30, n), { wind: [9, 0] }), c = new BallFlight(spiral(45, 30, n)); for (let i = 0; i < 240; i++) { b.step(1 / 120); c.step(1 / 120); } return b.position[0] - c.position[0]; }; assert.ok(x(0) > .1 && x(60) > x(0) * 2, `${x(0)} ${x(60)}`);
});
test('aim can be fitted for somebody else', () => {
  const a = fitAim([4, 6, 5, 7, 5, 30].map(d => ({ yaw: d / DEG, wantedYaw: 0 }))); assert.ok(Math.abs(a.yaw * DEG - 5.5) < .01); assert.ok(MEASURED_AIM.yaw > 0); assert.ok(Math.abs(weightFactor(20) - .897) < 1e-9);
  const s = swing({ speed: 14 }).samples, q = play(new ThrowDetector({ aim: NO_AIM }), s), z = play(new ThrowDetector({ aim: a }), s); assert.ok(Math.abs((q.yaw - z.yaw) * DEG - 5.5) < .1);
});
test('the ball leaves before the hand comes over, and a lob stays a lob', () => {
  const at = (angle, options = {}) => play(new ThrowDetector({ aim: NO_AIM, ...options }), swing({ speed: 13, angle }).samples).pitch * DEG;
  assert.ok(at(10) > at(10, { releaseOffset: -.008 }), 'earlier is higher');
  assert.ok(at(40) > 35, `lob ${at(40)}`); assert.ok(at(40) - at(10) > 25, `${at(40)} ${at(10)}`);
});
