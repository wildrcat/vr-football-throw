# VR Football Throw

Realistic American football throwing for VR. You hold the ball, make a real throwing motion, and it leaves your hand by itself at the right moment. **There is no release button and no aim assist.** Speed, direction, spin and wobble all come from how your hand moved.

It was built for a VR quarterback game and tuned on recorded throws from a Quest 2 controller. This repository is only the throwing part, so it can go into any other game.

- Plain JavaScript, no dependencies, no graphics. Works with three.js, Babylon.js, PlayCanvas or raw WebXR.
- About 300 lines of math, simple to port to Unity, Godot or Unreal ([how](#using-it-in-unity-godot-or-unreal)).
- Right and left handed.
- MIT license: free to use, change and sell. Keep the license text.

## Contents
1. [Try it](#try-it)
2. [Put it in your game](#put-it-in-your-game)
3. [How it is calculated](#how-it-is-calculated)
4. [How realistic is it?](#how-realistic-is-it)
5. [Tuning it for another player or controller](#tuning-it-for-another-player-or-controller)
6. [Using it in Unity, Godot or Unreal](#using-it-in-unity-godot-or-unreal)
7. [Playing through SteamVR](#playing-through-steamvr)
8. [What it does not do](#what-it-does-not-do)

## Try it

```
git clone https://github.com/wildrcat/vr-football-throw
cd vr-football-throw
npx http-server -p 8080
```

Open `http://localhost:8080/examples/webxr.html`. Without a headset, the buttons play a made up swing through the same code. In a headset, squeeze the index trigger to get a ball, then throw. You can keep the trigger squeezed. WebXR needs `localhost` or `https`.

Tests: `npm test` (Node 20 or newer).

## Put it in your game

Copy the `src` folder. Then:

```js
import { ThrowDetector, BallFlight, holdBall } from './vr-football-throw/src/index.js';

const detector = new ThrowDetector({ hand: 'right' });
let holding = false, flight = null;

function pickUp() { detector.clear(); holding = true; }

// every frame, inside the WebXR session
function frame(time, xrFrame, inputSource, space, dt) {
  const t = time / 1000;
  if (holding) {
    const { position: p, orientation: o } = xrFrame.getPose(inputSource.gripSpace, space).transform;
    const pos = [p.x, p.y, p.z], quat = [o.x, o.y, o.z, o.w];

    // draw the ball in the hand
    const inHand = holdBall(pos, quat, 'right');         // inHand.ball is the place, inHand.turn the quaternion

    // feed the controller, then ask whether the ball has left
    detector.push(t, pos, quat);
    const m = xrFrame.getViewerPose(space).transform;
    const facing = [-m.matrix[8], -m.matrix[10]];        // the way the head faces, x and z
    const handOpen = false;                              // set true while the player lets go of the button, to drop the ball
    const thrown = detector.update(facing, m.position.y, handOpen);

    if (thrown) {
      holding = false;
      flight = new BallFlight(thrown, { wind: [0, 0] });
      flight.step(t - thrown.time);                      // catch up, see below
    }
  } else if (flight) {
    flight.step(dt);
    // flight.position [x, y, z], flight.orientation [x, y, z, w], flight.velocity
    if (flight.position[1] < 0.09) flight = null;        // it hit the ground, your own bounce goes here
  }
}
```

**Four things to get right**

1. **Units.** Metres, seconds, y up, `-z` forward. This is what WebXR and three.js use.
2. **Your ball model's long axis must be local `+y`.** `turn` and `orientation` assume it.
3. **Leave stick movement out.** Push the controller in play space, not world space. If your player walks with a stick, move and turn the result (`position`, `velocity`, `turn`) into the world afterwards.
4. **Catch up.** A throw can only be recognised just after it happened, usually 30 to 60 ms later for a hard one and up to about 0.1 s for a soft one. `flight.step(t - thrown.time)` puts the ball where it would really be by then.

### What a throw contains

| Field | Meaning |
|---|---|
| `time` | when the ball left, in the same clock as `push` |
| `position`, `velocity` | at the fingertips, m and m/s |
| `speed`, `yaw`, `pitch` | the same velocity as numbers. m/s and radians, yaw 0 is `-z` and grows to the right |
| `turn` | how the ball was turned, quaternion |
| `nose` | angle between the ball's nose and its path, radians. 0 is perfect |
| `handSpin` | how the hand was turning, radians a second |
| `dropped` | true if the hand opened without a throw |

### Functions

| | |
|---|---|
| `new ThrowDetector(options)` | `hand`, `grip`, `fingerReach`, `releaseOffset`, `aim`, `ballWeight` |
| `new BallFlight(thrown, options)` | `wind`, `shelter`, `drag` (`TUNNEL_DRAG` or `LOW_DRAG`) |
| `holdBall(position, quaternion, hand)` | where the ball sits in the hand, for drawing |
| `carry(thrown, options)` | how far it will fly, without drawing it |
| `fitAim(throws)` | a fixed aim correction for another player |

## How it is calculated

### 1. The hand
The controller pose is turned into three things: the middle of the held ball, the way the fingers point, and how the ball is turned (`src/grip.js`). The offsets belong to a Quest 2 Touch controller and one adult hand.

### 2. Speed at the fingertips
A football does not leave from the palm. It rolls off the fingers, further out from the wrist, and there the snap of the wrist adds a lot of speed. So the path that counts is a point 8 cm past the ball's centre, in the direction of the fingers.

The velocity at any time is the slope of a parabola fitted (least squares) through all samples within 20 ms on both sides. One shaky sample cannot decide a throw, and the top of a hard one is hardly flattened. The direction uses a wider window of 36 ms, because direction is more sensitive to noise.

### 3. The moment it leaves
Fingers can push a ball but not pull it. So the ball goes when the hand stops gaining speed forward. The code looks for the fastest forward moment of the last 0.13 s and releases 15 ms before it. The hand turns down by about a degree every millisecond at that point, so this number decides high or low. It was 8 ms in 1.1. On 21 recorded throws at a target 5 to 9 m away, 8 ms put the ball about 10 degrees low and 6 to the left every time, 15 ms put it close to the target with the same small scatter.

A lob goes up more than out, and its fastest forward moment comes too late, when the hand is already coming over. So a steep throw leaves at the fastest moment along its own direction instead. Between 15 and 28 degrees one rule goes over into the other. In 442 recorded swings, throws above 30 degrees went from 7 to 46.

It then rejects everything that is fast but is not a throw:
- lifting the ball (mostly upward motion)
- a flick of the wrist while the arm stays put (the palm must come forward at least 14 cm)
- a hand down at the hip
- jumps in the tracking (over 30 m/s)
- **a windup**, which for a moment looks like a soft throw. Two things give it away: the ball lies across its own path (72 to 89 degrees in the recorded windups, 13 to 67 in real soft throws), and the hand stops instead of following through.

A hard throw is decided almost at once. A soft one waits until the hand has clearly slowed down.

Head direction is only used to know which way is forward. It never changes where the ball goes.

### 4. Direction
Yaw and pitch are those of the fingertip path, minus **one fixed correction**. A closed fist on a controller pulls across the body a bit more than an open hand on a ball, and more on harder throws: 8.5 degrees at 39 mph for the player it was measured on. It is the same for every throw and knows nothing about targets. Turn it off with `aim: NO_AIM`.

### 5. Spin and wobble
```
spin   = (12 + 2.1 * speed) * (0.3 + 0.7 * cos²(nose)) + 0.5 * forearm roll     rad/s, 4 to 85
wobble = √(nose² + push²),   push = atan(0.4 * wrist snap / spin)
```
A harder throw rolls faster off the laces. Coming round the side of the ball costs spin. The wrist snapping over tries to tip the ball end over end, and about a quarter of that stays in it.

### 6. Flight
```
acceleration = -g - k * |v - wind| * (v - wind)
k            = 0.0065 + 0.020 * sin²(wobble now)
```
A ball flying sideways has about four times the drag of one flying nose first, so a duck dies early. Both numbers are from a wind tunnel test of real footballs. The wobble fades with time if the ball left nearly straight. Past about 40 degrees it hardly fades and the pass stays a duck. The nose follows the path down, and a wobble circles at 0.6 times the spin.

## How realistic is it?

**Measured**

The numbers come from 63 recorded throws by one adult, right handed, not a trained quarterback, on a Quest 2 controller through SteamVR.

| | |
|---|---|
| Typical and hardest throw | 39 and 53 mph |
| Release found | 63 of 63 |
| Windups let go by mistake | 0 in 236 recorded swings |
| Typical scatter sideways / up and down | about 6° / 8° |
| Change in speed between 45 and 90 fps | at most 2 mph |

The rules were tuned on these same recordings, so expect somewhat worse on a new player. The scatter was left in on purpose: that is the player.

**Compared with real football**

| | Here | Real |
|---|---|---|
| Spin at 45 to 50 mph | about 510 to 560 rpm for a clean throw | around 600 rpm for a good spiral ([PopSci](https://www.popsci.com/science/how-to-throw-a-football-spiral/)). Two quarterbacks at a CFL combine averaged 515 and 644 ([CFL](https://www.cfl.ca/2019/04/02/quarterback-data-wilson-x-pro-footballs-combine/)) |
| Wobble rate against spin rate | 0.6 | 38.0 / 62.8 = 0.61 ([Price, Moss and Gay 2020](https://par.nsf.gov/servlets/purl/10185146)) |
| Drag coefficient, sideways | 0.77 | 0.75 to 0.78 in a wind tunnel ([ICME 2011](https://me.buet.ac.bd/public/old/icme/icme2011/Proceedings/PDF/ICME%2011-FL-035.pdf)) |
| Drag coefficient, nose first | 0.19 | 0.19 to 0.20 in the same paper, which also cites 0.16 from an older test. Reports range from 0.05 to 0.3 |

**The least certain number is nose first drag.** The wind tunnel balls did not spin, and published values differ a lot. On a short pass that hardly matters (3% on the recorded throws). On a deep ball it does: a perfect 55 mph spiral at 38 degrees flies 53 yards with the default and 63 with the low end of the published range. If your game should reward the deep ball more:

```js
import { LOW_DRAG } from './vr-football-throw/src/index.js';
new BallFlight(thrown, { drag: LOW_DRAG });
```

**Estimates, not measurements**
- the 8 cm finger reach
- the share of finger roll and wrist snap that ends up as spin and wobble
- how fast a wobble fades, and the 40 degree limit
- how much stands shelter the wind (`shelter`)

**A controller is lighter than a ball.** A Touch controller is about 147 g, a football about 411 g, so a full effort swing is a bit too fast. Tests with balls of 0.2 to 0.8 kg found a straight line between weight and speed ([van den Tillaar and Ettema 2004](https://pmc.ncbi.nlm.nih.gov/articles/PMC3938059)). By that line the real ball is about 10% slower. This is **off** by default. `ballWeight: 1` turns it on, `0.5` is half.

## Tuning it for another player or controller

**Another player.** The aim correction comes from one person. For somebody else, record 10 or more throws with it off and fit it:

```js
import { ThrowDetector, NO_AIM, fitAim } from './vr-football-throw/src/index.js';

const raw = new ThrowDetector({ aim: NO_AIM });
// for each throw keep: { yaw: thrown.yaw, wantedYaw: Math.atan2(target.x - x, -(target.z - z)) }
const aim = fitAim(throws);
const detector = new ThrowDetector({ aim });
```
It takes out only the steady part of the error, at most 14 degrees.

**Another controller.** Copy `QUEST2_GRIP` from `src/grip.js`, change the offsets until the drawn ball sits right in the hand, and pass it as `grip`. The ball's position and turn feed the windup check and the wobble, so do this before anything else.

**Feels too fast or slow?** Change `fingerReach` first (0.06 to 0.10 is believable), then `ballWeight`. Avoid multiplying the speed, it makes soft throws feel wrong.

**Should smaller kids or weaker arms throw further?** Multiply `thrown.velocity` and `thrown.speed` before you make the `BallFlight`. That is a game choice, not physics.

## Using it in Unity, Godot or Unreal

There is no ready made plugin. The files to port are `math.js`, `grip.js`, `release.js` and `flight.js`: numbers in, numbers out, no engine calls. Convert the poses on the way in, run the same math, convert back on the way out.

| Engine | Position to this library | Quaternion to this library |
|---|---|---|
| Godot | `(x, y, z)` | `(x, y, z, w)` |
| Unity | `(x, y, -z)` | `(-x, -y, z, w)` |
| Unreal | `(y, z, -x) / 100` | `(-y, -z, x, w)` |

- Ask for the OpenXR **grip** pose, not the aim pose.
- Give it the pose **as measured**, with its own time stamp, as often as you can. A pose predicted for display is not good enough for a wrist that turns at over 4000 degrees a second.
- Do not use the engine's own "controller velocity". It is measured at the controller, not at the fingertips.
- Turn off the ball's rigid body while `BallFlight` moves it, or the engine adds gravity and drag a second time. Give it back to the engine when it hits something.
- To check a port, feed it the made up swing from `test/swing.js` and compare the numbers with this version.

The Godot, Unity and Unreal rows follow from each engine's axes. They have not been run in those engines.

## Playing through SteamVR

A browser that plays through SteamVR or Steam Link only gets a **guess** of where the hand will be when the picture is shown, and that guess can spoil a throw. `tools/steamvr_poses.py` reads the true pose from SteamVR and also removes the jumps that Wi-Fi puts into it. Send its lines to your page and `push` those instead. They are in SteamVR's room space, so match that to your WebXR space first: compare both poses while the hand is still. Native games do not need this.

## What it does not do
- **Catching, bouncing, hitting things.** That is up to your game.
- **Sideways drift from spin.** A real spiral drifts a little to the side. This one does not.
- **Different air.** Drag assumes sea level. For thin or cold air scale `drag`.
- **Finger tracking.** It assumes a normal football grip.
- **Underhand and shovel passes.** A soft one under about 10 mph stays in the hand. Use `handOpen` for those and for handoffs.

## Files
| | |
|---|---|
| `src/release.js` | finds the throw |
| `src/flight.js` | spin, wobble, drag, wind |
| `src/grip.js` | controller to hand to ball |
| `src/math.js` | vectors and quaternions |
| `examples/webxr.html` | complete small WebXR scene |
| `tools/steamvr_poses.py` | true controller poses from SteamVR |
| `test/` | tests and a made up swing. No recordings of a person are included |

## License
[MIT](LICENSE)
