import * as THREE from 'three';
import { POSES, clonePose } from './rider.js';

// Poses with the rider off his board: standing at the top holding it, the
// twirl-and-hop drop-in, clobbering a bear with it, and hiking back up with it
// on his shoulder. All in rig space: he faces +x, the board's nose is -z when
// he rides it, y is up. Each writes a full pose into `out`.

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _e = new THREE.Euler();
const ease = k => k * k * (3 - 2 * k);
const clamp01 = k => Math.min(1, Math.max(0, k));
const lerp = (a, b, k) => a + (b - a) * k;
const set3 = (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; };

export const MOUNT_TIME = 1.3;   // drop-in: twirl, toss, hop on
export const BOARD_DOWN_T = 1.07;  // the tossed board slaps onto the snow
export const STRAP_T = 1.13;       // feet in, bindings ratcheted

// How far round the twirl has spun the board (radians) at drop-in time t.
export function mountSpin(t) {
    return ease(clamp01((t - 0.2) / 0.65)) * Math.PI * 4;
}

export function standingPose() {
    const p = clonePose(POSES.ride);
    p.free = 1;
    set3(p.hip, 0, 0.92, 0);
    set3(p.torso, 0, 0, 0.02);
    set3(p.head, 0, 0.25, 0.06);   // chin up
    set3(p.knee, 1, 0.1, 0);
    p.kneeBoard = 0; p.kneeLocal = 0;
    set3(p.lFoot, 0.02, 0.07, -0.21);   // feet planted wide
    set3(p.rFoot, -0.02, 0.07, 0.21);
    set3(p.lHand, 0.15, 0.9, -0.3);
    set3(p.rHand, 0.0, 0.85, 0.3);
    p.lGrab = p.rGrab = 0;
    return p;
}

// Put the board so its own point `local` (board space) sits at rig point
// `at`, turned by `q`.
const _pl = new THREE.Vector3();
function placeBoard(p, q, local, at) {
    _pl.set(local[0], local[1], local[2]).applyQuaternion(q);
    set3(p.board, at.x - _pl.x, at.y - _pl.y, at.z - _pl.z);
    _e.setFromQuaternion(q, 'XYZ');
    set3(p.boardRot, _e.x, _e.y, _e.z);
}

// Turn taking the board's nose (-z) along `nose` and its top (+y) as near `top` as fits.
function aim(q, nose, top) {
    const z = _a.copy(nose).normalize().negate();
    const x = _b.crossVectors(top, z).normalize();
    const y = _c.crossVectors(z, x);
    return q.setFromRotationMatrix(_m.makeBasis(x, y, z));
}

// Hands on the board at these board-space points.
function grip(p, l, r) {
    if (l) { p.lGrab = 1; set3(p.grabPt, l[0], l[1], l[2]); } else p.lGrab = 0;
    if (r) { p.rGrab = 1; set3(p.rGrabPt, r[0], r[1], r[2]); } else p.rGrab = 0;
}

// Waiting at the top: standing beside the board, stood up on its tail, a
// hand resting on the nose. A bit of fidget so he's alive.
const UPRIGHT = new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2);   // nose up, top toward the back foot
// Hand on the nose, in board space (the kick lifts the tip 9 cm toward the
// topsheet, +y, and the deck is set back 2 cm, so it ends near (0, 0.09, -0.83)).
// Wrist relaxed behind the base, hand carrying on along the forearm (about
// 15 degrees of bend), palm toward the board, fingers curled over the tip.
// Tuned against the live rig: no part of the glove, cuff included, is in the
// board; it sits about half a centimetre off it.
const GRIP_PT = [-0.045, -0.053, -0.804], GRIP_FINGERS = [0.35, 0.44, -0.83], GRIP_PALM = [0.09, 0.86, 0.5];
const GRIP_CURL = 2.3;
export function readyPose(out, time) {
    const p = Object.assign(out, standingPose());
    const sway = Math.sin(time * 1.3);
    p.hip[0] += sway * 0.015;
    p.head[1] += Math.sin(time * 0.7) * 0.25;
    p.torso[2] += Math.sin(time * 1.1) * 0.03;
    _q.copy(UPRIGHT).premultiply(_q2.setFromAxisAngle(X, sway * 0.04));
    placeBoard(p, _q, [0, 0, 0.78], _v.set(0.42, 0.02, -0.05));   // tail on the snow
    // Hand round the back of the nose, fingers over the tip (see GRIP_PT).
    grip(p, GRIP_PT, null);
    p.lHandAim = 1;
    p.lCurl = GRIP_CURL;
    set3(p.lFingers, GRIP_FINGERS[0], GRIP_FINGERS[1], GRIP_FINGERS[2]);
    set3(p.lPalm, GRIP_PALM[0], GRIP_PALM[1], GRIP_PALM[2]);
    set3(p.rHand, -0.05, 0.95, 0.3);
    return p;
}

// The drop-in, t = 0 .. MOUNT_TIME: lift it off the snow, spin it round
// the hand like a propeller, toss it flat, hop up and land on it.
export function mountPose(out, t, time) {
    const p = Object.assign(out, standingPose());
    const at = new THREE.Vector3(), q = new THREE.Quaternion();
    if (t < 0.2) {
        // Grab it mid-board and lift it up in front.
        const k = ease(t / 0.2);
        readyPose(p, time);
        const rest = new THREE.Vector3(p.board[0], p.board[1], p.board[2]);
        at.set(lerp(0.42, 0.5, k), lerp(0.8, 1.25, k), lerp(-0.05, 0, k));
        q.copy(UPRIGHT);
        placeBoard(p, q, [0, 0.03, 0], at);
        p.board[0] = lerp(rest.x, p.board[0], k); p.board[1] = lerp(rest.y, p.board[1], k); p.board[2] = lerp(rest.z, p.board[2], k);
        grip(p, [lerp(GRIP_PT[0], 0, k), lerp(GRIP_PT[1], 0.03, k), lerp(GRIP_PT[2], 0, k)], null);
        p.lHandAim = 1 - k; p.lCurl = GRIP_CURL * (1 - k);
        return p;
    }
    if (t < 0.85) {
        // Two full turns round the hand, fast in the middle.
        const k = (t - 0.2) / 0.65;
        const spin = mountSpin(t);
        at.set(0.5, 1.25 + Math.sin(k * Math.PI) * 0.12, 0);
        q.setFromAxisAngle(X, spin).multiply(UPRIGHT);
        placeBoard(p, q, [0, 0.03, 0], at);
        grip(p, [0, 0.03, 0], null);
        p.torso[2] -= 0.1;
        p.head[2] -= 0.15;
        set3(p.rHand, -0.1, 1.0, 0.35);
        return p;
    }
    // Toss it down flat underneath, hop, land on it.
    const k = clamp01((t - 0.85) / 0.22);
    const kf = ease(k);
    at.set(lerp(0.5, 0, kf), lerp(1.25, 0.03, kf * kf), 0);
    q.copy(UPRIGHT).slerp(_q.identity(), kf);
    placeBoard(p, q, [0, 0.03, 0], at);
    grip(p, k < 0.35 ? [0, 0.03, 0] : null, null);
    // The hop: up while it falls, down onto it as it lands.
    const hop = Math.sin(Math.PI * clamp01((t - 0.85) / 0.3));
    p.hip[1] += hop * 0.22;
    p.lFoot[1] += hop * 0.32; p.rFoot[1] += hop * 0.32;
    set3(p.lHand, 0.25, 1.05, -0.55); set3(p.rHand, 0.15, 1.0, 0.55);
    // Feet back in the bindings once it's down, then settle into a crouch.
    const on = clamp01((t - 1.08) / 0.08);
    p.free = 1 - on;
    const sink = Math.sin(Math.PI * clamp01((t - 1.08) / 0.22));
    p.hip[1] = lerp(p.hip[1], POSES.crouch.hip[1], on * (0.4 + sink * 0.6));
    set3(p.knee, 1, 0.35, 0);
    p.torso[2] = lerp(p.torso[2], POSES.ride.torso[2], on);
    p.torso[1] = lerp(p.torso[1], POSES.ride.torso[1], on);
    p.head[1] = lerp(p.head[1], POSES.ride.head[1], on);
    return p;
}

// Clobbering a bear that's in front of him (+x) with the board, two hands
// near the tail. `a` is the swing: 0 wound up, 1 follow-through. Every other
// hit is a flat sideways swat instead of the overhead chop.
export function fightPose(out, a, side, time, meter) {
    const p = Object.assign(out, standingPose());
    set3(p.lFoot, 0.22, 0.07, -0.22);
    set3(p.rFoot, -0.18, 0.07, 0.24);
    p.hip[1] = 0.84;
    set3(p.knee, 1, 0.2, 0);
    const k = ease(clamp01(a));
    const at = new THREE.Vector3(), nose = new THREE.Vector3(), top = new THREE.Vector3();
    if (!side) {
        // Overhead chop: from up behind the head down onto its skull.
        const th = lerp(2.0, -0.25, k);
        at.set(lerp(-0.08, 0.4, k), lerp(1.85, 1.3, k), lerp(0.05, -0.02, k));
        nose.set(Math.cos(th), Math.sin(th), 0);
        top.set(-Math.sin(th), Math.cos(th), 0);
        p.torso[2] = lerp(0.25, -0.5, k);
        p.hip[0] = lerp(-0.08, 0.1, k);
    } else {
        // Baseball swing round from the back-foot side.
        const ph = lerp(1.9, -0.6, k);
        at.set(lerp(0.05, 0.45, k), 1.3, lerp(0.35, -0.1, k));
        nose.set(Math.cos(ph), 0.12, Math.sin(ph));
        top.set(0, 1, 0);
        p.twist = lerp(-0.7, 0.6, k);
        p.torso[2] = lerp(0.05, -0.3, k);
    }
    // Breathing hard; a bit of shove the closer he is to winning.
    p.hip[1] += Math.sin(time * 9) * 0.012;
    p.torso[2] -= meter * 0.08;
    p.head[2] = lerp(-0.1, -0.35, k);
    aim(_q, nose, top);
    placeBoard(p, _q, [0, 0.03, 0.5], at);
    grip(p, [-0.06, 0.03, 0.42], [0.06, 0.03, 0.6]);
    return p;
}

// Trudging uphill (+x) with the board over his back-hand shoulder.
export function hikePose(out, t, hasBoard) {
    const p = Object.assign(out, standingPose());
    const ph = t * Math.PI * 2 * 0.9;
    const s = Math.sin(ph), c = Math.cos(ph);
    set3(p.lFoot, 0.24 * s, 0.07 + 0.12 * Math.max(0, c), -0.13);
    set3(p.rFoot, -0.24 * s, 0.07 + 0.12 * Math.max(0, -c), 0.13);
    p.hip[1] = 0.86 + Math.abs(c) * 0.03;
    p.hip[0] = 0.05;
    p.torso[2] = -0.35;
    p.twist = s * 0.12;
    p.head[2] = 0.15;
    set3(p.knee, 1, 0.2, 0);
    set3(p.lHand, -0.2 * s + 0.12, 0.82, -0.28);
    if (hasBoard) {
        // Under his back-hand arm: on its edge against his side, nose
        // forward and a touch down, his hand hooked under the bottom edge.
        const at = new THREE.Vector3(0.02, 1.07 + Math.abs(c) * 0.015, 0.38);
        aim(_q, _v.set(1, -0.12, 0), _a.set(0, 0, -1).clone());
        placeBoard(p, _q, [0, 0, 0], at);
        grip(p, null, [-0.13, 0, -0.12]);
        set3(p.rElbow, -0.4, -0.5, 1);
    } else {
        set3(p.rHand, 0.2 * s + 0.12, 0.82, 0.28);
        p.rGrab = 0;
    }
    return p;
}
