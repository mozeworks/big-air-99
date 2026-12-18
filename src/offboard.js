import * as THREE from 'three';
import { POSES, clonePose, blendPose } from './rider.js';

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

// The drop-ins, one picked at random each time he sets off:
//   twirl  spin the board round his hand, toss it flat, hop on;
//   run    tuck it under his arm, run down the hill, throw it flat ahead and
//          jump on it like a surfer popping up;
//   strap  drop it flat, hop on and slide off, bent over ratcheting the
//          bindings on the move, then stand up into his stance.
// time: how long it takes; down: when the board slaps the snow (or he lands
// on it); straps: binding clicks; speed: how fast he rolls away (m/s).
export const DROP_INS = {
    twirl: { time: MOUNT_TIME, down: [BOARD_DOWN_T], straps: [STRAP_T], speed: 4 },
    run: { time: 1.55, down: [1.12, 1.38], straps: [], speed: 4.8 },
    strap: { time: 1.75, down: [0.3], straps: [0.95, 1.25], speed: 3.6 },
};
export const DROP_IN_KINDS = Object.keys(DROP_INS);

// The run-and-slide turns him to face down the hill to run, then back side-on
// as he jumps onto the board. Radians, toward facing down the hill.
export function dropInTurn(kind, t) {
    if (kind !== 'run') return 0;
    return Math.PI / 2 * (t < 1.12 ? ease(clamp01(t / 0.3)) : 1 - ease(clamp01((t - 1.12) / 0.24)));
}
// How fast he's moving down the hill (m/s) before he's riding: running
// with the board, or sliding off on it while he straps in.
export function dropInSpeed(kind, t) {
    if (kind === 'run') return 4.4 * ease(clamp01((t - 0.12) / 0.5));
    if (kind === 'strap') return 3.4 * ease(clamp01((t - 0.45) / 0.9));
    return 0;
}

// The drop-in, t = 0 .. its time. `turn` is how far the root is turned
// toward facing down the hill (signed for the stance), so a board lying on
// the snow can be kept pointing down the hill while he turns.
export function mountPose(out, t, time, kind = 'twirl', turn = 0) {
    if (kind === 'run') return runDropIn(out, t, time, turn);
    if (kind === 'strap') return strapDropIn(out, t, time);
    return twirlDropIn(out, t, time);
}

// Lift it off the snow, spin it round the hand like a propeller, toss it
// flat, hop up and land on it.
function twirlDropIn(out, t, time) {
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

// Feet on the bindings (free-foot targets), in ride-frame rig space.
const BIND = [[-0.048, 0.12, -0.27], [-0.048, 0.12, 0.27]];
const _rp = clonePose(POSES.ride), _hp = clonePose(POSES.ride);
const _Y = new THREE.Vector3(0, 1, 0), _qt = new THREE.Quaternion(), _qa = new THREE.Quaternion();

// Running down the hill (+x in rig space, the root turned to face it), the
// board under his back arm the way he carries it hiking.
function runGait(p, t) {
    hikePose(p, 0, true);
    const amt = ease(clamp01((t - 0.08) / 0.35));     // walk into a run
    const ph = Math.max(0, t - 0.08) * Math.PI * 2 * 2.4;
    const s = Math.sin(ph), c = Math.cos(ph);
    set3(p.lFoot, 0.36 * s * amt, 0.07 + 0.22 * Math.max(0, c) * amt, -0.12);
    set3(p.rFoot, -0.36 * s * amt, 0.07 + 0.22 * Math.max(0, -c) * amt, 0.12);
    p.hip[1] = 0.9 - 0.06 * amt + Math.abs(c) * 0.05 * amt;
    p.hip[0] = 0.1 * amt;
    p.torso[2] = -0.2 - 0.25 * amt;
    p.twist = s * 0.18 * amt;
    p.head[2] = 0.2;
    set3(p.knee, 1, 0.3, 0);
    set3(p.lHand, 0.15 - 0.32 * s * amt, 0.95 + 0.1 * Math.max(0, -s) * amt, -0.26);
    return p;
}

// Board flat on the snow `ahead` metres down the hill, pointing down it,
// whichever way the root is turned (`turn`).
function boardOnSnow(p, ahead, turn) {
    _qt.setFromAxisAngle(_Y, turn);
    placeBoard(p, _qt, [0, 0, 0], _v.set(0, 0, -ahead).applyQuaternion(_qt));
}

// Run and slide: scoop it under his arm and turn down the hill, run, throw it
// flat ahead onto the snow, then jump on it, turning side-on in the air like
// a surfer popping up, and land in his stance.
function runDropIn(out, t, time, turn) {
    const p = Object.assign(out, standingPose());
    if (t < 0.25) {
        readyPose(_rp, time);
        runGait(_hp, t);
        return blendPose(p, _rp, _hp, ease(t / 0.25));
    }
    if (t < 1.12) {
        runGait(p, t);
        if (t < 0.95) return p;
        // The throw: out from under his arm, down flat on the snow ahead.
        const k = ease((t - 0.95) / 0.17);
        const arm = _a.set(p.board[0], p.board[1], p.board[2]);
        _qa.setFromEuler(_e.set(p.boardRot[0], p.boardRot[1], p.boardRot[2], 'XYZ'));
        boardOnSnow(p, 0.9, turn);
        _qt.setFromEuler(_e.set(p.boardRot[0], p.boardRot[1], p.boardRot[2], 'XYZ'));
        _qa.slerp(_qt, k);
        const to = _b.set(p.board[0], p.board[1], p.board[2]);
        _e.setFromQuaternion(_qa, 'XYZ');
        set3(p.boardRot, _e.x, _e.y, _e.z);
        set3(p.board, lerp(arm.x, to.x, k), lerp(arm.y, to.y, k) + Math.sin(Math.PI * k) * 0.2, lerp(arm.z, to.z, k));
        if (k > 0.45) { p.rGrab = 0; set3(p.rHand, 0.45, 0.75, 0.3); }
        return p;
    }
    // The jump: board sliding just ahead, he hops up onto it, turning side-on.
    const ahead = 0.9 * (1 - ease(clamp01((t - 1.12) / 0.26)));
    boardOnSnow(p, ahead, turn);
    const hop = Math.sin(Math.PI * clamp01((t - 1.1) / 0.3));
    p.hip[1] = 0.88 + hop * 0.22;
    _qt.setFromAxisAngle(_Y, turn);
    for (const [f, b] of [[p.lFoot, BIND[0]], [p.rFoot, BIND[1]]]) {
        _v.set(b[0], b[1] + hop * 0.3, b[2] - ahead).applyQuaternion(_qt);
        set3(f, _v.x, _v.y, _v.z);
    }
    set3(p.lHand, 0.25, 1.1, -0.6); set3(p.rHand, 0.15, 1.05, 0.6);
    set3(p.knee, 1, 0.35, 0);
    // Feet in, then sink into a crouch and roll.
    const on = clamp01((t - 1.36) / 0.05);
    p.free = 1 - on;
    const sink = Math.sin(Math.PI * clamp01((t - 1.36) / 0.19));
    p.hip[1] = lerp(p.hip[1], POSES.crouch.hip[1], on * (0.4 + sink * 0.6));
    p.torso[1] = lerp(p.torso[1], POSES.ride.torso[1], on);
    p.head[1] = lerp(p.head[1], POSES.ride.head[1], on);
    return p;
}

// Strap in on the move: tip the board flat, hop both boots onto it and let
// it slide, bend right over and ratchet the front binding, then the back
// one, still rolling, then stand up into his stance.
function strapDropIn(out, t, time) {
    const p = Object.assign(out, standingPose());
    if (t < 0.3) {
        // Tip it over from standing on its tail to flat beside him.
        const k = ease(t / 0.3);
        readyPose(p, time);
        _qt.copy(UPRIGHT).slerp(_qa.identity(), k);
        placeBoard(p, _qt, [0, 0, 0], _a.set(lerp(0.42, 0, k), lerp(0.8, 0, k) + Math.sin(Math.PI * k) * 0.1, lerp(-0.05, 0, k)));
        if (k > 0.7) { p.lGrab = 0; p.lHandAim = 0; p.lCurl = 0; set3(p.lHand, 0.3, 0.7, -0.35); }
        // Step back off its heel edge, bending down with it.
        p.lFoot[0] = lerp(p.lFoot[0], -0.3, k); p.rFoot[0] = lerp(p.rFoot[0], -0.3, k);
        p.hip[0] = lerp(0, -0.2, k); p.hip[1] -= 0.1 * k;
        p.torso[2] -= 0.35 * k;
        p.head[2] -= 0.4 * k;
        return p;
    }
    set3(p.board, 0, 0, 0); set3(p.boardRot, 0, 0, 0);
    p.lGrab = p.rGrab = 0;
    set3(p.knee, 1, 0.35, 0);
    if (t < 0.5) {
        // Hop both boots onto it, into the bindings.
        const k = ease((t - 0.3) / 0.2);
        const hop = Math.sin(Math.PI * k);
        for (const [f, b, z0] of [[p.lFoot, BIND[0], -0.21], [p.rFoot, BIND[1], 0.21]])
            set3(f, lerp(-0.3, b[0], k), b[1] + hop * 0.18, lerp(z0, b[2], k));
        p.hip[0] = -0.2 + 0.08 * k; p.hip[1] = 0.8 + hop * 0.12;
        p.torso[2] = -0.35;
        set3(p.lHand, 0.25, 0.85, -0.5); set3(p.rHand, 0.1, 0.85, 0.5);
        p.free = 1 - clamp01((k - 0.8) / 0.2);
        return p;
    }
    p.free = 0;
    // Bent right over at the waist, hips back over the heels, ratcheting:
    // front binding, then back. Then stand up into the crouch, rolling.
    const end = POSES.crouch;
    const bend = ease(clamp01((t - 0.5) / 0.2)) * (1 - ease(clamp01((t - 1.33) / 0.35)));
    const back = t > 1.02;
    const zb = back ? 0.27 : -0.27;
    const pump = Math.abs(Math.sin((t - 0.7) * Math.PI * 7)) * 0.07 * clamp01((t - 0.7) / 0.05) * (t < 1.33 ? 1 : 0);
    const up = ease(clamp01((t - 1.33) / 0.35));
    set3(p.hip, lerp(-0.12, -0.2, bend), lerp(end.hip[1], 0.7, bend), lerp(end.hip[2], 0.04, bend));
    p.torso[2] = lerp(end.torso[2], -1.2, bend);
    p.torso[1] = lerp(POSES.ride.torso[1], back ? -0.2 : 0.25, bend);
    p.head[1] = lerp(POSES.ride.head[1], 0, bend);
    p.head[2] = lerp(0.05, -0.55, bend);
    const reach = clamp01((t - 0.62) / 0.12) * (1 - up);
    set3(p.lHand, lerp(end.lHand[0], 0.06, reach), lerp(end.lHand[1], 0.3 + pump, reach), lerp(end.lHand[2], zb - 0.07, reach));
    set3(p.rHand, lerp(end.rHand[0], 0.12, reach), lerp(end.rHand[1], 0.34, reach), lerp(end.rHand[2], zb + 0.07, reach));
    return p;
}

// Sat in the snow, knees up, hugging the heat of a camp stove; board planted
// in the snow next to him. eating/up: bar in the back hand, up at his mouth; hug: arm round the dog;
// asleep: nodded off; shiver; wake: looking up at the morning.
const PLANTED = new THREE.Quaternion();
export function campPose(out, time, { eating, up, asleep, shiver, hug, head, wake }) {
    const p = Object.assign(out || {}, standingPose());
    const j = Math.sin(time * 41) * 0.012 * shiver, breath = Math.sin(time * 1.8) * 0.015;
    set3(p.hip, -0.12, 0.17, 0);
    set3(p.torso, j, 0, -0.3 - asleep * 0.16 + wake * 0.22 + breath);
    set3(p.head, j * 2, -0.12 * eating, -0.12 - asleep * 0.6 + wake * 0.45);
    set3(p.knee, 0.35, 1, 0);
    set3(p.lFoot, 0.5, 0.1, -0.19);
    set3(p.rFoot, 0.54, 0.1, 0.17);
    // Hands held out over the stove, rubbing; down on the knees asleep.
    const rub = Math.sin(time * 9) * 0.035 * (1 - asleep) * (1 - eating);
    const x = lerp(0.6, 0.4, asleep), y = lerp(0.56, 0.5, asleep);
    set3(p.lHand, x + rub, y + j, lerp(-0.06, -0.15, asleep));
    set3(p.rHand, x - rub, y - j, lerp(0.08, 0.15, asleep));
    if (eating > 0) {
        const k = eating;
        p.rHand[0] = lerp(p.rHand[0], lerp(0.42, head.x + 0.23, up), k);
        p.rHand[1] = lerp(p.rHand[1], lerp(0.56, head.y - 0.2, up), k);
        p.rHand[2] = lerp(p.rHand[2], lerp(0.2, head.z + 0.1, up), k);
        // Fist round the bar, thumb side up; it tips in to his mouth to bite.
        p.rHandAim = k;
        set3(p.rFingers, 0.1, 0, -1);
        set3(p.rPalm, -1, 0.1 - 0.5 * up, 0);
        p.rCurl = 1.35 * k;
    } else p.rHandAim = p.rCurl = 0;
    // The other arm goes round the dog: a scratch over dinner, then asleep.
    const pet = Math.sin(time * 5) * 0.05 * eating * (1 - asleep);
    p.lHand[0] = lerp(p.lHand[0], 0.1 + pet, hug);
    p.lHand[1] = lerp(p.lHand[1], 0.31, hug);
    p.lHand[2] = lerp(p.lHand[2], -0.4, hug);
    p.lHandAim = hug;
    set3(p.lFingers, 0.75, -0.15, -0.65);
    set3(p.lPalm, -0.1, -1, -0.1);
    p.lCurl = 0.45 * hug;
    p.torso[0] += -0.13 * asleep;        // slumped over against him
    set3(p.lElbow, -0.3, -1, -0.5);
    set3(p.rElbow, -0.3, -1, 0.5);
    aim(PLANTED, _v.set(-0.12, 1, 0.1), X);
    placeBoard(p, PLANTED, [0, 0, 0.5], _v2.set(0.15, 0, 1.05));
    return p;
}
const _v2 = new THREE.Vector3();
