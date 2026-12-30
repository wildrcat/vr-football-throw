"""
Prints the true controller poses from SteamVR, about 250 times a second, already in WebXR grip space.

Why: a browser playing through SteamVR only hands out a pose GUESSED ahead to when the picture will be shown.
For a wrist that whips through a throw that guess can be far off. This asks SteamVR for the pose as it is now.
You do not need this in a native engine or in the headset's own browser.

    pip install openvr
    python steamvr_poses.py          SteamVR has to be running. It is only read, nothing is changed

Each line: side time x y z qx qy qz qw    (seconds, metres, SteamVR standing space)
Send these to your page (a web socket, for example) and pass them to ThrowDetector.push().
The grip offset is for Quest 2 Touch controllers.
"""
import math
import sys
import time

import openvr

GRIP_TILT, GRIP_POS = math.radians(20.6), (-.007, -.00182941, .1019482)


class Unjump:
    """Over Wi-Fi a controller sometimes stands still for a moment and then jumps to where it really is.
    A repeated sample is no news, so it is left out. Only what is faster than an arm can speed up is taken out,
    and the limit grows with every sample, so a real hard throw is never held back."""

    def __init__(self, most=6.0):
        self.most, self.t = most, None

    def __call__(self, t, p):
        if self.t is None or t - self.t > .3:
            self.t, self.p, self.raw, self.speed, self.off = t, p, p, 0.0, [0.0] * 3
            return p
        if p == self.raw:
            return None if self.speed > 1 else [a + b for a, b in zip(p, self.off)]
        if t - self.t < .0066:
            return [a + b for a, b in zip(p, self.off)]
        self.raw, dt = p, t - self.t
        q = [a + b for a, b in zip(p, self.off)]
        d = [a - b for a, b in zip(q, self.p)]
        s, top = math.hypot(*d) / dt, self.speed + self.most * max(1, dt / .0071)
        if s > top:
            f = top / s
            self.off = [o - x * (1 - f) for o, x in zip(self.off, d)]
            q, self.speed = [a + x * f for a, x in zip(self.p, d)], top
        else:
            self.speed = s
            if s < .4:
                self.off = [o * .9 for o in self.off]
        self.t, self.p = t, q
        return q


def quat(m):
    a, b, c = m[0], m[1], m[2]
    t = a[0] + b[1] + c[2]
    if t > 0:
        s = math.sqrt(t + 1) * 2
        return (c[1] - b[2]) / s, (a[2] - c[0]) / s, (b[0] - a[1]) / s, s / 4
    if a[0] > b[1] and a[0] > c[2]:
        s = math.sqrt(1 + a[0] - b[1] - c[2]) * 2
        return s / 4, (a[1] + b[0]) / s, (a[2] + c[0]) / s, (c[1] - b[2]) / s
    if b[1] > c[2]:
        s = math.sqrt(1 + b[1] - a[0] - c[2]) * 2
        return (a[1] + b[0]) / s, s / 4, (b[2] + c[1]) / s, (a[2] - c[0]) / s
    s = math.sqrt(1 + c[2] - a[0] - b[1]) * 2
    return (a[2] + c[0]) / s, (b[2] + c[1]) / s, s / 4, (b[0] - a[1]) / s


def grip(m):
    """SteamVR's controller pose to the WebXR grip pose."""
    x, y, z = GRIP_POS
    p = [m[i][0] * x + m[i][1] * y + m[i][2] * z + m[i][3] for i in range(3)]
    ax, ay, az, aw = quat(m)
    s, c = math.sin(GRIP_TILT / 2), math.cos(GRIP_TILT / 2)
    return p, (ax * c + aw * s, ay * c + az * s, az * c - ay * s, aw * c - ax * s)


def main():
    vr = openvr.init(openvr.VRApplication_Background)
    n, clean = openvr.k_unMaxTrackedDeviceCount, {1: Unjump(), 2: Unjump()}
    end = time.perf_counter() + float(sys.argv[1]) if len(sys.argv) > 1 else math.inf
    try:
        while time.perf_counter() < end:
            now = time.perf_counter()
            poses = vr.getDeviceToAbsoluteTrackingPose(openvr.TrackingUniverseStanding, 0.0, n)
            for role, side in ((1, 'left'), (2, 'right')):
                i = vr.getTrackedDeviceIndexForControllerRole(role)
                if i >= n or not poses[i].bPoseIsValid:
                    continue
                p, q = grip(poses[i].mDeviceToAbsoluteTracking.m)
                p = clean[role](now, p)
                if p:
                    print(side, '%.5f' % now, *('%.5f' % v for v in (*p, *q)), flush=True)
            time.sleep(.0035)
    finally:
        openvr.shutdown()


if __name__ == '__main__':
    main()
