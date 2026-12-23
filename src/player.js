import * as THREE from 'three';
import { IS_PIPE, IS_POWDER, IS_WAREHOUSE } from './level.js';
import { pondDepth, POND, EDGE_X, BACK_S, FRONT_S } from './warehouse.js';
import { railAt, railDir, railNear, railX } from './rails.js';
import { qpHeight } from './profile.js';
import { heightAt, LIP_S, KNUCKLE_S, S_MAX, FINISH_S, FEATURES, CLIFF_X, BOUNDS, COURSE_HALF_WIDTH, QP, inQuarterPipe, wallAt, TUBE, tubeFloor, inTubePipe, groundAt, groundNormal } from './course.js';
import { Bear } from './bear.js';
import { Debris } from './debris.js';
import { POSES, GRABS, clonePose, blendPose, flipEnds, Rider, BOARD_HALF_LEN } from './rider.js';
import { throwPunch } from './punch.js';
import { Ragdoll } from './ragdoll.js';
import { readyPose, mountPose, fightPose, hikePose, mountSpin, DROP_INS, DROP_IN_KINDS, dropInTurn, dropInSpeed } from './offboard.js';

const G = 9.81;
const MU = 0.05, MU_BRAKE = 0.5;
const DRAG = 0.0036, DRAG_TUCK = 0.0024, DRAG_BRAKE = 0.007;
// Deep powder: it holds you back, so steeps that would be terrifying on
// hardpack just flow, and the edge lets go a little: long, surfy turns.
const POWDER_DRAG = IS_POWDER ? 2.3 : 1, PLANE_DRAG = IS_POWDER ? 1.8 : 1;
// 0 wallowing in deep snow, 1 up on top of it and skimming (speed in m/s).
export const planing = v => { const t = Math.max(0, Math.min(1, (v - 3) / 6)); return t * t * (3 - 2 * t); };
// The pond: water drags harder the faster he goes; under SINK_SPEED he goes in.
const WATER_DRAG = 0.012, WATER_HOLD = 1.2, SINK_SPEED = 5.5, SUNK = 0.55;
const PUNCH_TIME = 0.42;   // seconds, wind-up to follow-through
const BOOST_ACC = 4;   // m/s² while boosting (the meter is run by main.js)

// Hang time: off a big jump the rider travels the same arc, just slower
// around the top. Spins, flips and grabs keep their full rate, so there's
// more time for tricks, but the landing spot and speed are unchanged (the
// kickers' sweet spots and speed limits still hold). Returns the rate the
// arc is followed at: 1 normally, down to 1 - HANG right at the apex.
const HANG = 0.5, HANG_VY = 4.5;
export function hangRate(vy, height, big) {
    if (!big) return 1;
    const tall = Math.min(1, Math.max(0, (height - 2) / 3));      // only well off the snow
    const u = vy / HANG_VY;
    return 1 - HANG * tall * Math.exp(-u * u);
}
const TURN_RATE = 1.8;
const GRIP = IS_POWDER ? 5.5 : 8;
// Ollie pop speed (m/s off the snow): a quick tap to a fully loaded pop.
const POP_MIN = 2.2, POP_RANGE = 1.8;
const SPIN_RATE = Math.PI * 2 * 0.95;
const FLIP_RATE = Math.PI * 2 * 0.8;
const START_S = 10;
const SUBSTEPS = 4;


const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;

const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const GRAB_KEYS = ['method', 'indy', 'tail', 'shifty', 'stalefish'];
const GRAB_NAMES = { method: 'Method', indy: 'Indy', tail: 'Tail Grab', shifty: 'Shifty', stalefish: 'Stalefish' };
// Bears off-trail: seconds of grace, then chance per second.
const BEAR_GRACE = 2, BEAR_RATE = 0.12;
// It grabs you: mash Space to fill the meter and break free. Each press adds
// MASH_GAIN, the bear pulls it back down by MASH_DRAIN a second (more for each
// one you've already beaten this run). Roughly: 6 presses a second wins.
const MASH_START = 0.35, MASH_GAIN = 0.09, MASH_DRAIN = 0.35, MASH_HARDER = 0.06, MASH_HARDER_MAX = 0.18;
const ease01 = k => k * k * (3 - 2 * k);
// Butter: hold B to press the nose (with S, the tail) and slide down the hill
// on it with the board swung out sideways; A / D spins on it, letting go drops
// the other end, Space pops out of it. It scrubs a little speed, gets wobbly
// after BUTTER_WOBBLE seconds and slips out from under him at BUTTER_MAX: a
// stumble that costs the trick and the combo, never a crash.
const BUTTER_SPIN = Math.PI * 2 * 0.6, BUTTER_MU = 0.09, BUTTER_WOBBLE = 3, BUTTER_MAX = 5;
const BUTTER_IN = 0.55, BUTTER_OUT = 0.35, BUTTER_MIN_SPEED = 3;
const BUTTER_POSES = { nose: [POSES.nosePress, POSES.noseButter], tail: [flipEnds(POSES.nosePress), flipEnds(POSES.noseButter)] };
// Points on the base that can touch the snow first, and where each end rests.
const PRESS_Z = BOARD_HALF_LEN * 0.77;
const BASE_PTS = [-1, 1].flatMap(e => [[0.155, 0, e * PRESS_Z], [-0.155, 0, e * PRESS_Z], [0, 0.03, e * BOARD_HALF_LEN * 0.92]]);
const SWING_HIT = 0.08;   // seconds from a Space press to the board connecting
const MASH_GRACE = 0.6, MASH_LIMIT = 5, BEAR_POINTS = 1000;
const NO_INPUT = { left: false, right: false, up: false, down: false, jump: false };
// Stuck: riding but getting no further down the hill (stalled on a flat,
// rocking back and forth in a dip) for STUCK_TIME s. Traversing sideways
// through the trees still counts as going somewhere. Ski patrol hikes you up.
const STUCK_TIME = 8, STUCK_GAIN = 3, STUCK_SIDEWAYS = 8;
// Quarter pipe airs: how far out from the coping you come back down (m),
// so you drop back into the transition instead of landing on the deck.
const PUMP_ACC = 1.3;   // halfpipe pump, m/s² on a steep bit of wall
const QP_DRIFT = 0.35;
// Coming out of the tube: counts as a feature for the photo cam.
const TUBE_FEATURE = { id: 'tube', name: 'TUBE', lip: TUBE.sLip };

// Closest points between segments p1-q1 and p2-q2 (written to c1, c2).
function closestSegSeg(p1, q1, p2, q2, c1, c2) {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
    let s = 0, t = 0;
    if (a < 1e-9 && e < 1e-9) { /* both points */ }
    else if (a < 1e-9) t = Math.min(1, Math.max(0, f / e));
    else {
        const c = d1.dot(r);
        if (e < 1e-9) s = Math.min(1, Math.max(0, -c / a));
        else {
            const b = d1.dot(d2), den = a * e - b * b;
            s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
            t = (b * s + f) / e;
            if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
            else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
        }
    }
    c1.copy(p1).addScaledVector(d1, s);
    c2.copy(p2).addScaledVector(d2, t);
    return c1.distanceTo(c2);
}
const _bA = new THREE.Vector3(), _bC = new THREE.Vector3(), _bP = new THREE.Vector3(), _bQ = new THREE.Vector3();
const _r0 = new THREE.Vector3(), _r1 = new THREE.Vector3();
// Gear flying around inside the tube bounces off its walls and roof.
// `wasIn`: where it was before this step.
function keepInPipe(pos, vel, wasIn) {
    const t = TUBE, s = -pos.z;
    if (!inTubePipe(wasIn.x, -wasIn.z, wasIn.y) || s < t.sIn - 0.3 || s > t.sOut + 0.3) return;
    const dx = pos.x - t.x, lim = t.hw - 0.1, top = tubeFloor(s) + t.roof - 1;
    if (Math.abs(dx) > lim) { pos.x = t.x + Math.sign(dx) * lim; if (vel.x * dx > 0) vel.x *= -0.3; }
    if (pos.y > top) { pos.y = top; vel.y = Math.min(0, vel.y); }
}
const freshGrab = () => ({ held: false, type: null, time: 0, hold: 0, maxTweak: 0, used: false, done: [] });

export class Player {
    constructor(scene, course, body, events) {
        this.course = course;
        this.body = body;
        this.events = events;
        this.rider = new Rider();
        scene.add(this.rider.root);
        this.bear = new Bear(scene);
        this.debris = new Debris(scene);
        this.ragdoll = new Ragdoll();

        this.pos = new THREE.Vector3();
        this.vel = new THREE.Vector3();
        this.normal = new THREE.Vector3(0, 1, 0);
        this._target = clonePose(POSES.ride);
        this._off = clonePose(POSES.ride);   // off-board poses (offboard.js)
        this._fromQ = new THREE.Quaternion();
        this.turnIn = 0;
        this._a = new THREE.Vector3();
        this._b = new THREE.Vector3();
        this._q = new THREE.Quaternion();
        this._q2 = new THREE.Quaternion();
        this._q3 = new THREE.Quaternion();
        this._c = new THREE.Vector3();
        this._prev = new THREE.Vector3();
        this.reset();
    }

    // Back to the top, or (s, x given) back on your feet somewhere mid-run.
    // `y`: roughly how high you were, to stay in the tube rather than on top of it.
    reset(s = START_S, x = 0, y = Infinity) {
        this.pos.set(x, groundAt(x, -s, y), -s);
        groundNormal(x, -s, y, this.normal);
        this.vel.set(0, 0, 0);
        this.yaw = 0;
        this.switchStance = false;
        this.state = 'ready';
        this.mountT = 0;
        this.turnIn = 0;
        this.charge = 0;
        this.lean = 0;
        this.airTime = 0;
        this.spin = 0;
        this.spinVel = 0;
        this.grab = freshGrab();
        this.flip = 0;
        this.flipVel = 0;
        this.flipArmed = false;
        this.maxHeight = 0;
        this.takeoff = null;
        this.compress = 0;
        this.wobble = 0;
        this.crashT = 0;
        this.crashReported = false;
        this.tumble = new THREE.Vector3();
        this.finished = false;
        this.lastLanding = null;
        this.rail = null;
        this.railCooldown = 0;
        this.qpAir = null;
        this.layout = 0;
        this.butter = null;
        this.butterLock = false;
        this.skim = null;
        this.punchT = 9;
        this.tags = 0;              // punches taken this run
        (this.endOff ||= new THREE.Vector3()).set(0, 0, 0);
        this.bearing = false;
        this.grapple = null;
        this.mashLock = 0;
        this.bearsBeaten = 0;
        this.offTrail = false;
        this.offTrailT = 0;
        this.stuckT = 0;
        this.stuckAt = this.pos.clone();
        this.bear?.hide();
        this.debris?.clear();
        this.rider.setGear(null);
        this.rider.root.visible = true;   // a rescue takes you away
        this.rider.flail = 0;
        this.rider.pose = clonePose(POSES.ride);
        this.rider.settle();
        this.rider.root.quaternion.identity();
        this.ragdoll.stop();
        this.syncVisual(0, {});
    }

    get s() { return -this.pos.z; }
    get speed() { return this.vel.length(); }
    get heightAboveGround() { return this.pos.y - this.groundY; }
    // Ground under the rider: the tube floor when inside the pipe.
    get groundY() { return groundAt(this.pos.x, this.pos.z, this.pos.y); }
    get inQP() { return inQuarterPipe(this.pos.x, this.s); }
    get grabbing() { return this.state === 'air' && this.grab.held; }
    get slowmo() { return this.grabbing && this.heightAboveGround > 3 && this.grab.time > 0.15; }

    forward(out) {
        return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    }

    // Is the snow unbroken for `dist` metres straight ahead: no ledge to
    // walk off or wall to walk into?
    clearAhead(dist) {
        const f = this.forward(this._a), step = 0.1;
        let y = this.pos.y;
        for (let d = step; d <= dist; d += step) {
            const next = groundAt(this.pos.x + f.x * d, this.pos.z + f.z * d, y);
            if (Math.abs(next - y) > 0.3) return false;
            y = next;
        }
        return true;
    }

    update(dt, input, time) {
        const eff = this.body.effects;
        this.course.barrels.update(dt);
        this.course.mail?.update(dt);
        this.punchT += dt;
        this._prev.copy(this.pos);
        if (this.bear.fleeing) this.bear.stepFlee(dt, heightAt);
        if (this.bear.dying) this.bear.stepDie(dt, heightAt);

        if (this.state === 'ready') {
            // Twirl the board, toss it down, hop on: then you're riding.
            // A different drop-in each time (offboard.js DROP_INS).
            if (input.up || input.down || input.left || input.right) {
                this.state = 'mount'; this.mountT = 0;
                this.mountKind = this.forceDropIn || DROP_IN_KINDS[Math.floor(Math.random() * DROP_IN_KINDS.length)];
                // The others move him down the hill: not off a ledge.
                if (this.mountKind !== 'twirl' && !this.clearAhead(6)) this.mountKind = 'twirl';
            }
        } else if (this.state === 'mount') {
            const was = this.mountT, kind = this.mountKind, d = DROP_INS[kind];
            this.mountT += dt;
            // Sounds: a whoosh each half turn of the twirl (pitch rising with
            // the spin speed), the board slapping down, the bindings clicking.
            if (kind === 'twirl') {
                const h0 = Math.floor(mountSpin(was) / Math.PI), h1 = Math.floor(mountSpin(this.mountT) / Math.PI);
                if (h1 > h0) this.events.onTwirl?.(this, (mountSpin(this.mountT) - mountSpin(was)) / dt);
            }
            for (const at of d.down) if (was < at && this.mountT >= at) this.events.onBoardDown?.(this);
            for (const at of d.straps) if (was < at && this.mountT >= at) this.events.onStrapIn?.(this);
            // Running down the hill with it (run and slide).
            const run = dropInSpeed(kind, this.mountT);
            if (run > 0) {
                const f = this.forward(this._a);
                this.pos.x += f.x * run * dt; this.pos.z += f.z * run * dt;
                this.pos.y = groundAt(this.pos.x, this.pos.z, this.pos.y);
                groundNormal(this.pos.x, this.pos.z, this.pos.y, this.normal);
            }
            if (this.mountT >= d.time) {
                this.state = 'ride';
                this.forward(this.vel).multiplyScalar(d.speed);
            }
        } else if (this.state === 'crashed') {
            this.stepCrash(dt);
            // Went down some other way with a bear coming: it still gets to you.
            if (this.bear.active && this.bear.update(dt, this.pos, heightAt)) this.bear.hold();
        } else if (this.state === 'grapple') {
            this.stepGrapple(dt);
        } else {
            // Once a bear is coming you've lost control: just ride it out.
            // Just after a fight, leftover mashing doesn't count as ollies.
            this.mashLock = Math.max(0, this.mashLock - dt);
            const ctl = this.bearing ? NO_INPUT : this.mashLock > 0 ? { ...input, jump: false } : input;
            const h = dt / SUBSTEPS;
            for (let i = 0; i < SUBSTEPS; i++) {
                if (this.state === 'ride') this.stepGround(h, ctl, eff);
                else if (this.state === 'air') this.stepAir(h, ctl, eff);
                else if (this.state === 'rail') this.stepRail(h, ctl, eff);
                if (this.state === 'ride' || this.state === 'air') this.checkRail();
                if (this.state === 'crashed') break;
            }
            this.railCooldown = Math.max(0, this.railCooldown - dt);
            if (this.state === 'ride' || this.state === 'air') this.checkBarrels();
            if (this.state === 'ride' || this.state === 'air') this.checkStumps();
            if (IS_WAREHOUSE && this.state !== 'crashed') this.checkMail();
            if (IS_WAREHOUSE && this.state !== 'crashed') this.hallWalls();
            if (this.skim && !this.onWater) this.endSkim();
            if (this.state !== 'crashed') this.checkTrees();
            if (this.state !== 'crashed') this.checkBounds(dt);
            if (this.state === 'ride' && this.s > FINISH_S && !this.finished && !this.bearing) {
                this.dropButter();   // counts before the run is added up
                this.finished = true;
                this.events.onFinish?.();
            }
            this.checkStuck(dt);
        }

        this.wobble = Math.max(0, this.wobble - dt);
        this.compress = Math.max(0, this.compress - dt * 1.6);
        this.syncVisual(dt, input, time, eff);
    }

    // ------------------------------------------------------------ ground

    stepGround(h, input, eff) {
        const n = groundNormal(this.pos.x, this.pos.z, this.pos.y, this.normal);
        const qp = this.inQP;  // the quarter pipe wall is steep on purpose
        if (n.y < 0.35 && !qp) n.set(0, 1, 0); // sampling the cliff face itself
        const v = this.vel;

        // Steering. Sketchy landings cost you control for a beat.
        const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
        const control = (this.wobble > 0 ? 0.4 : 1) * eff.turn;
        const butter = this.stepButter(h, input, steer, eff);   // up on an end: A / D spin instead of carving
        // The board rolls onto its edge before it bites: about a tenth of a second.
        this.steerK = (this.steerK || 0) + (steer - (this.steerK || 0)) * Math.min(1, 11 * h);
        if (!butter) this.yaw += this.steerK * TURN_RATE * control * h;

        // Ollie: hold to load, release to pop.
        if (input.jump) this.charge = Math.min(1, this.charge + h / 0.45);
        else if (this.charge > 0) {
            // A pressed board is already loaded: a bit more snap out of a butter.
            const pop = (POP_MIN + POP_RANGE * this.charge + (butter ? 0.5 : 0)) * eff.pop;
            this.popPower = this.charge;
            v.addScaledVector(n, pop);
            this.charge = 0;
            this.leaveGround(true);
            return;
        }

        // Gravity along the slope, friction, drag.
        v.addScaledVector(UP, -G * h);
        v.addScaledVector(n, -v.dot(n));
        const speed = v.length();
        const mu = butter ? BUTTER_MU : input.down ? MU_BRAKE : MU;
        const drag = butter ? DRAG : input.down ? DRAG_BRAKE : input.up ? DRAG_TUCK : DRAG;
        if (speed > 1e-3) {
            const decel = (mu * G * n.y + drag * (POWDER_DRAG + (PLANE_DRAG - POWDER_DRAG) * planing(speed)) * speed * speed) * h;
            v.multiplyScalar(Math.max(0, speed - decel) / speed);
        }
        if (IS_WAREHOUSE && this.stepPond(h, input)) return;
        // Skating at the start deck.
        if (input.up && speed < 5) v.addScaledVector(this.forward(this._a), 2.5 * h);
        // Halfpipe pump: coming down a wall the rider drives the board into
        // the transition and comes out faster than gravity alone gives him
        // (tuck, W, to pump harder). Without it every hit loses height.
        if (IS_PIPE && qp && v.y < -0.5 && n.y < 0.985 && speed > 2)
            v.addScaledVector(this._a.copy(v).normalize(), (input.up ? PUMP_ACC * 2.4 : PUMP_ACC) * Math.min(1, (1 - n.y) * 2.5) * h);
        // Boost: a shove along the way you're already going.
        if (input.boost && speed > 1) v.addScaledVector(this._a.copy(v).normalize(), BOOST_ACC * h);

        // Edge grip: swing velocity toward the board's direction — the board
        // as drawn, laid onto the snow (on a vertical wall too).
        const f = this.forward(this._a).applyQuaternion(this._q3.setFromUnitVectors(UP, n));
        const sp = v.length();
        // On one end there's no edge to grip: he slides, and faces the slide.
        if (butter) this.yaw += wrapAngle(Math.atan2(-v.x, -v.z) - this.yaw) * Math.min(1, GRIP * h);
        else if (sp > 0.3) {
            const dir = this._b.copy(v).divideScalar(sp);
            const sgn = dir.dot(f) >= 0 ? 1 : -1;
            const slip = Math.sqrt(Math.max(0, 1 - dir.dot(f) ** 2));
            dir.lerp(f.multiplyScalar(sgn), Math.min(1, GRIP * h)).normalize();
            v.copy(dir).multiplyScalar(sp * (1 - 0.6 * slip * h));
            // Riding backwards means we're switch now.
            if (sgn < 0 && sp > 2) { this.yaw = wrapAngle(this.yaw + Math.PI); this.switchStance = !this.switchStance; }
        }

        // Move, then either stick to the snow or fly off it.
        const nx = this.pos.x + v.x * h, nz = this.pos.z + v.z * h;
        const ballisticY = this.pos.y + v.y * h - 0.5 * G * h * h;
        const groundY = groundAt(nx, nz, this.pos.y);
        if (groundY < ballisticY - 0.0005) {
            this.pos.set(nx, ballisticY, nz);
            this.leaveGround(false);
            return;
        }
        this.pos.set(nx, groundY, nz);
        // Right at a near-vertical face (the cliff edge) the sampled slope
        // is the rock face itself. Don't bend velocity down it; the next
        // step carries you past the edge and you fly off normally.
        const n2 = groundNormal(nx, nz, groundY, this._c);
        if (n2.y < 0.35 && !qp) { this.normal.set(0, 1, 0); return; }
        // Over a sharp crest (a kicker lip with a steep back face) the snow
        // falls away faster than the board can follow: fly off with the
        // velocity we had instead of bending it down the far side.
        const keep = v.length();
        if (!qp && keep > 4 && v.dot(n2) > keep * 0.2) {
            this.leaveGround(false);
            return;
        }
        this.normal.copy(n2);
        v.addScaledVector(n2, -v.dot(n2)).setLength(keep);

        // Keep the rider on the mountain.
        if (Math.abs(this.pos.x) > 60) { this.pos.x = Math.sign(this.pos.x) * 60; v.x *= -0.3; }
        this.tubeWalls();
    }

    // ------------------------------------------------------------ butter

    // Runs while riding. `yaw` stays the way he's sliding; butter.spin is how
    // far he has turned on top of that. Returns true while he's up on an end.
    stepButter(h, input, steer, eff) {
        let b = this.butter;
        const n = this.normal, onWall = this.inQP && Math.hypot(n.x, 0) > 0.3;
        if (!input.butter) this.butterLock = false;
        const can = input.butter && !this.butterLock && !onWall && !this.finished;
        if (!b) {
            if (!can || this.wobble > 0 || this.speed < BUTTER_MIN_SPEED) return false;
            // `end`: -1 the end in front, 1 the one behind (S). Riding fakie
            // the end in front is the tail, and it works just the same.
            b = this.butter = { held: true, t: 0, k: 0, spin: 0, spinVel: 0, end: input.down ? 1 : -1, lean: 0, goal: 0, paid: false };
            b.lean = b.end;
            this.events.onButterStart?.(this);
        }
        if (b.held) {
            b.t += h;
            b.k = Math.min(1, b.k + h / BUTTER_IN);
            if (input.down) b.end = 1; else if (input.up) b.end = -1;
            b.lean += (b.end - b.lean) * Math.min(1, 7 * h);
            b.spinVel += (steer * BUTTER_SPIN * eff.turn - b.spinVel) * Math.min(1, (steer ? 5 : 3.5) * h);
            b.spin += b.spinVel * h;
            if (b.t > BUTTER_MAX) {
                this.dropButter(true);
                this.butterLock = true;      // let go of B before the next one
                this.wobble = 1;
                this.events.onButterSlip?.(this);
            } else if (!can || this.speed < BUTTER_MIN_SPEED * 0.5) this.dropButter();
            return b.held;
        }
        // Let go: the other end drops as he comes round to the nearest way of
        // riding off, forwards or fakie.
        b.k = Math.max(0, b.k - h / BUTTER_OUT);
        b.spin += (b.goal - b.spin) * (1 - Math.exp(-10 * h));
        if (b.k === 0 && Math.abs(b.goal - b.spin) < 0.03) {
            if (Math.round(b.goal / Math.PI) % 2) this.switchStance = !this.switchStance;
            this.butter = null;
        }
        return false;
    }

    // What the butter's called and worth, having turned through `spin`.
    butterTrick(spin) {
        const b = this.butter, deg = Math.round(Math.abs(spin) / Math.PI) * 180;
        const name = (b.end < 0 ? 'Nose' : 'Tail') + ' Butter';
        return { base: name, name: deg ? `${name} ${deg}` : name, points: Math.round((80 + Math.min(b.t, BUTTER_MAX) * 130 + deg * 2) / 10) * 10 };
    }

    // Stop pressing. Pays out for it, unless it slipped out or was just a dab.
    dropButter(slipped = false) {
        const b = this.butter;
        if (!b?.held) return;
        b.held = false;
        b.goal = Math.round((b.spin + b.spinVel * 0.12) / Math.PI) * Math.PI;
        b.spinVel = 0;
        if (!slipped && b.t > 0.5) this.events.onButter?.(this, this.butterTrick(b.goal));
    }

    // In the trench or the pipe, the walls keep you in: bump off them.
    tubeWalls() {
        const t = TUBE, s = this.s;
        if (s < t.s0 + 4 || s > t.sOut + 0.3) return;
        const dx = this.pos.x - t.x;
        const lim = t.hw - 0.3;
        if (Math.abs(dx) <= lim || Math.abs(dx) > t.R + 0.5) return;
        const wallTop = s >= t.sIn ? tubeFloor(s) + t.roof : heightAt(t.x + Math.sign(dx) * (t.hw + 0.6), this.pos.z);
        if (this.pos.y > wallTop - 0.4) return;
        this.pos.x = t.x + Math.sign(dx) * lim;
        if (this.vel.x * dx > 0) this.vel.x *= -0.3;
        if (this.state === 'ride') this.pos.y = groundAt(this.pos.x, this.pos.z, this.pos.y);
    }

    leaveGround(popped) {
        this.state = 'air';
        this.airTime = 0; this.airPitch = 0; this.popped = !!popped;
        this.spin = 0;
        this.spinVel = 0;
        this.maxHeight = 0;
        this.grab = freshGrab();
        this.flip = 0;
        this.flipVel = 0;
        this.flipArmed = false;
        const feature = FEATURES.find(f => this.s > f.lip - 4 && this.s < f.lip + 1.5
            && (f.side !== 'left' || this.pos.x < CLIFF_X)
            && (!f.hw || Math.abs(this.pos.x - f.x) < f.hw))
            || (this.s > TUBE.sOut && this.s < TUBE.sLip + 1.5 && Math.abs(this.pos.x - TUBE.x) < TUBE.hw + 0.6 ? TUBE_FEATURE : null);
        // Off the top of the quarter pipe wall, going up.
        const qp = this.inQP && this.normal.y < 0.6 && this.vel.y > 1;
        // Off a halfpipe wall (it may taper away under you at the bottom of the pipe).
        const wallAir = IS_PIPE && this.inQP;
        this.takeoff = { s: this.s, y: this.pos.y, popped, nearLip: !!feature, feature, speed: this.speed, qp, wallAir };
        // Off a wall you're still holding the carve that took you up it: that
        // doesn't spin you until you let go once (like flips).
        this.spinArmed = !qp && !wallAir;
        this.sinceGrab = 9;
        // The big jumps hang (not the mini kicker, the quarter pipe or the tube).
        this.bigAir = !qp && !!feature && ['kicker', 'stepdown', 'cliff'].includes(feature.id);
        // Out of a butter: the turn he had going carries on in the air, and
        // the butter counts toward whatever he does up there.
        const b = this.butter;
        if (b) {
            this.yaw = wrapAngle(this.yaw + b.spin);
            this.takeoff.fromButter = true;
            this.endOff.copy(this.rider.root.position).sub(this.pos);   // he's off to one side of the end he spun on: drift back
            if (this.endOff.length() > 1.5) this.endOff.set(0, 0, 0);
            if (b.held) {
                this.spin = b.spin;
                this.spinVel = b.spinVel;
                if (b.t > 0.3) this.takeoff.butter = this.butterTrick(0);
            }
            this.butter = null;
        }
        this.qpAir = qp ? this.qpLipSnap() : null;
        if (popped) this.pos.y += 0.02;
        this.events.onTakeoff?.(this);
    }

    // Quarter pipe air: like any vert ramp game, kill the speed carrying you
    // over the deck so you go straight up and drop back into the transition.
    // Also work out how much the board has to swing round during the air so
    // a straight air lands fakie and a 180 lands forward, even when you hit
    // the wall on a diagonal (going up-and-downhill, coming down-and-downhill).
    qpLipSnap() {
        const n = this.normal;
        const flat = this._c.copy(this.vel).applyQuaternion(this._q3.setFromUnitVectors(n, UP));
        const upYaw = Math.atan2(-flat.x, -flat.z);   // travel going up the wall
        const downYaw = Math.atan2(flat.x, -flat.z);  // travel coming back down
        const vy = this.vel.y;
        // Drift back over the transition: away from the wall you're on
        // (the wall's slope tips the normal toward the middle of the pipe).
        this.vel.x = Math.sign(n.x || 1) * QP_DRIFT * G / (2 * vy);
        return {
            n: n.clone(), vy0: vy, T: 2 * vy / G, yaw0: this.yaw,
            corr: wrapAngle(downYaw + Math.PI - upYaw), applied: 0,
        };
    }

    // ------------------------------------------------------------ air

    stepAir(h, input, eff) {
        const v = this.vel;
        this.airTime += h;
        // Let go of a loaded ollie in the air and it's gone, not saved for the landing.
        if (!input.jump) this.charge = 0;
        const k = hangRate(v.y, this.heightAboveGround, this.bigAir), hk = h * k;
        v.y -= G * hk;
        const sp = v.length();
        v.multiplyScalar(1 - DRAG * sp * hk);
        this.pos.addScaledVector(v, hk);
        this.maxHeight = Math.max(this.maxHeight, this.heightAboveGround);

        // Spins: hold left/right.
        if (!input.left && !input.right) this.spinArmed = true;
        const steer = this.spinArmed ? (input.left ? 1 : 0) - (input.right ? 1 : 0) : 0;
        const targetSpin = steer * SPIN_RATE;
        this.spinVel += (targetSpin - this.spinVel) * Math.min(1, (steer ? 9 : 5) * h);
        this.yaw += this.spinVel * h;
        this.spin += this.spinVel * h;
        // Coming down off a pipe wall air with no wall under you (where the
        // walls taper away at the bottom): the board swings round to line up
        // with where you're going, as the air to fakie would on the wall.
        const flatBelow = this.takeoff?.wallAir && qpHeight(this.pos.x, this.s) < 0.5;
        if (flatBelow && !steer && v.y < 0) {
            if (this.qpAir) this.qpAir.applied = this.qpAir.corr;
            const hv = Math.hypot(v.x, v.z);
            if (hv > 1) {
                const along = Math.atan2(-v.x, -v.z);
                let d = wrapAngle(along - this.yaw);
                if (Math.abs(d) > Math.PI / 2) d = wrapAngle(d + Math.PI);   // ride out fakie if that's closer
                this.yaw += d * Math.min(1, 4 * h);
            }
        }
        // Popped out of a butter part way round: with nothing held he finishes
        // the turn to the nearest half, so it lands forwards or fakie.
        if (this.takeoff?.fromButter && !this.qpAir && !steer && Math.abs(this.spinVel) < 3) {
            const hv = Math.hypot(v.x, v.z);
            if (hv > 1) {
                let d = wrapAngle(Math.atan2(-v.x, -v.z) - this.yaw);
                if (Math.abs(d) > Math.PI / 2) d = wrapAngle(d + Math.PI);
                d *= Math.min(1, 7 * h);
                this.yaw += d;
                this.spin += d;
            }
        }
        const qa = this.qpAir;
        if (qa && Math.abs(qa.applied) < Math.abs(qa.corr)) {
            let d = qa.corr * h / Math.max(0.4, qa.T * 0.85);
            if (Math.abs(qa.applied + d) > Math.abs(qa.corr)) d = qa.corr - qa.applied;
            this.yaw += d;
            qa.applied += d;
        } else if (qa && !flatBelow && !steer && v.y < 0 && Math.abs(this.spinVel) < 1.5) {
            // Coming back down into the pipe: settle onto the opposite angle
            // (or that plus however many half turns you spun), so you land
            // lined up for a smooth arc across to the next wall.
            // Where you'll be heading on the wall: this velocity laid onto
            // the transition, turned back flat (as qpLipSnap measures it).
            const vt = this._c.copy(v).addScaledVector(qa.n, -v.dot(qa.n)).applyQuaternion(this._q3.setFromUnitVectors(qa.n, UP));
            if (Math.hypot(vt.x, vt.z) > 0.5) {
                const off = wrapAngle(this.yaw - Math.atan2(-vt.x, -vt.z));
                this.yaw -= (off - Math.round(off / Math.PI) * Math.PI) * Math.min(1, 4 * h);
            }
        }

        // Flips: up = frontflip, down = backflip. Keys held from the
        // approach (tucking, braking) don't count until released once.
        if (!input.up && !input.down) this.flipArmed = true;
        const flipIn = this.flipArmed ? (input.down ? 1 : 0) - (input.up ? 1 : 0) : 0;
        this.flipVel += (flipIn * FLIP_RATE - this.flipVel) * Math.min(1, (flipIn ? 7 : 8) * h);
        this.flip += this.flipVel * h;

        // Grabs: hold to grab, keep holding to tweak it out. Switching keys
        // mid-air chains grabs into a combo.
        const g = this.grab;
        const want = this.airTime > 0.08 ? GRAB_KEYS.find(k => input[k]) : null;
        if (want && want !== g.type) {
            this.endGrab();
            g.type = want;
        }
        if (want) {
            g.held = true;
            g.used = true;
            g.time += h * eff.grabSpeed;
            g.hold += h;
            g.maxTweak = Math.max(g.maxTweak, this.tweakAmount(eff));
        } else if (g.held) {
            this.endGrab();
            this.sinceGrab = 0;
        }
        this.sinceGrab = (this.sinceGrab ?? 9) + h;

        this.tubeWalls();
        const groundY = groundAt(this.pos.x, this.pos.z, this.pos.y);
        if (this.pos.y <= groundY) {
            this.pos.y = groundY;
            this.land();
        }
    }

    tweakAmount(eff) {
        // Grab locks in for 0.1 s, then tweaks fully over the next 0.4 s, so
        // even an ollie's worth of air shows the tweak.
        return Math.min(1, Math.max(0, (this.grab.time - 0.1) / 0.4)) * eff.tweak;
    }

    endGrab() {
        const g = this.grab;
        if (g.type && g.hold > 0.2) g.done.push({ type: g.type, hold: g.hold, tweak: g.maxTweak });
        g.held = false;
        g.type = null;
        g.time = 0;
        g.hold = 0;
        g.maxTweak = 0;
    }

    land() {
        // Still holding the grab key at touchdown = crash. Let go even a
        // moment before and the hand has time to come off the board.
        const heldGrab = this.grab.held;
        const handOnBoard = Math.max(this.rider.pose.lGrab, this.rider.pose.rGrab) > 0.45;
        this.endGrab();
        const n = groundNormal(this.pos.x, this.pos.z, this.pos.y, this.normal);
        const v = this.vel;
        const vn = -v.dot(n);
        const vt = this._a.copy(v).addScaledVector(n, vn);
        const vtSpeed = vt.length();
        const eff = this.body.effects;
        const tol = eff.landTolerance;

        // How far the board is from pointing along the direction of travel,
        // with the board laid onto the slope (matters on steep walls).
        const f = this.forward(this._b).applyQuaternion(this._q3.setFromUnitVectors(UP, n));
        const cos = vtSpeed > 1e-3 ? f.dot(vt) / vtSpeed : 0;
        const misalign = Math.acos(Math.min(1, Math.abs(cos)));
        const switched = cos < 0;
        const stillGrabbing = heldGrab;
        const flipOff = Math.abs(wrapAngle(this.flip));
        const s = this.s;

        // Only HOW you land decides a crash, never how fast or how far you
        // fell (user, 2026-12-16): board flat to the snow and pointing the
        // way you're going, hands off it. Injuries (tol < 0) tighten the
        // angles a little.
        const angTol = tol * 4 * DEG;
        let crash = null;
        if (flipOff > 65 * DEG + angTol) crash = 'flip';
        else if (stillGrabbing) crash = 'grab';
        else if (misalign > 58 * DEG + angTol) crash = 'sideways';

        const info = { vn, misalign: misalign / DEG, flipOff: flipOff / DEG, airTime: this.airTime, height: this.maxHeight, s };
        this.lastLanding = info;

        if (crash) {
            const energy = vn + vtSpeed * (crash === 'flat' || crash === 'grab' ? 0.1 : 0.18) + (crash === 'flip' ? 2 : 0);
            this.startCrash(crash, energy);
            return;
        }

        let quality = 'clean';
        const hurt = null;
        if (misalign > 25 * DEG + angTol || flipOff > 35 * DEG + angTol || handOnBoard) quality = 'sketchy';

        if (switched) { this.yaw = wrapAngle(this.yaw + Math.PI); this.switchStance = !this.switchStance; }
        v.copy(vt).multiplyScalar(1 - Math.min(0.35, vn * 0.02));
        this.state = 'ride';
        this.compress = Math.min(0.9, vn * 0.07);
        if (quality !== 'clean') this.wobble = 0.7;
        this.events.onLand?.(this, quality, info, this.scoreTrick(quality), hurt);
    }

    // `step`: spins count to the nearest this many degrees (90 onto a rail,
    // where you can come in sideways).
    scoreTrick(quality, step = 180) {
        const grabs = this.grab.done;
        const spinDeg = Math.round(Math.abs(this.spin) / DEG / step) * step;
        const flips = Math.round(Math.abs(this.flip) / (Math.PI * 2));
        const butter = this.takeoff?.butter;
        if (this.airTime < 0.45 && !grabs.length && spinDeg < 180 && !flips && !butter) return null;

        let pts = this.airTime * 140 + this.maxHeight * 35 + (butter?.points ?? 0);
        const parts = [];
        if (flips) {
            const back = this.flip > 0;
            const times = flips === 1 ? '' : flips === 2 ? 'Double ' : 'Triple ';
            if (spinDeg >= 180) parts.push(`${times}${back ? 'Rodeo' : 'Misty'} ${spinDeg}`);
            else parts.push(`${times}${back ? 'Backflip' : 'Frontflip'}`);
            pts += flips * 1500;
        } else if (spinDeg >= 180) {
            parts.push(String(spinDeg));
        }
        if (spinDeg >= 180) pts += spinDeg * 3;

        if (grabs.length) {
            const best = Math.max(...grabs.map(g => g.tweak));
            const huge = best > 0.8 && this.maxHeight > 8;
            const names = grabs.map(g => (g.tweak > 0.75 ? 'Tweaked ' : '') + GRAB_NAMES[g.type]);
            if (huge) parts.unshift('Huge');
            parts.push(names.join(' to '));
            for (const g of grabs) pts += 400 + Math.min(g.hold, 2.5) * 450 + g.tweak * 900;
            if (new Set(grabs.map(g => g.type)).size > 1) pts *= 1.25;
        } else if (!parts.length) {
            parts.push(butter ? 'Pop' : this.takeoff?.qp ? 'Air to Fakie' : this.maxHeight > 6 ? 'Big Air' : 'Straight Air');
        }
        if (butter) parts.unshift(butter.base);
        const mult = quality === 'clean' ? 1.5 : quality === 'sketchy' ? 0.6 : 0.8;
        return { name: parts.join(' '), points: Math.round(pts * mult / 10) * 10, mult };
    }

    // ------------------------------------------------------------ barrels

    // Sweep the board (this frame's path, at boot height) against each
    // barrel's centre line. Coming down on top of one in the air is a bonk:
    // you pop off it. Anything else is riding into it: it goes flying, you
    // lose some speed — and going fast, sometimes your legs.
    checkBarrels() {
        const B = this.course.barrels;
        const R = 0.34;
        _r0.copy(this._prev); _r0.y += 0.2;
        _r1.copy(this.pos); _r1.y += 0.2;
        const reach = this._prev.distanceTo(this.pos) + 1.5;
        for (const b of B.list) {
            if (!b.mesh.visible || b.hitT > 0 || b.pos.distanceTo(this.pos) > reach) continue;
            B.segment(b, _bA, _bC);
            const d = closestSegSeg(_r0, _r1, _bA, _bC, _bP, _bQ);
            if (d > R + 0.28) continue;
            b.hitT = 0.5;
            const top = b.pos.y + B.extentDown(b);
            const v = this.vel, sp = this.speed, hsp = Math.hypot(v.x, v.z);
            const jit = () => (Math.random() - 0.5) * 2;
            if (this.state === 'air' && _bP.y > top - 0.35) {
                // Bonk.
                v.y = Math.max(v.y, 3.4);
                v.x *= 0.94; v.z *= 0.94;
                this.pos.y = Math.max(this.pos.y, top - 0.15);
                const fly = !b.standing || Math.random() < 0.3 + hsp / 40;
                if (fly) B.knock(b, this._a.set(v.x * 0.5 + jit(), 2.2 + Math.random() * 2, v.z * 0.5 + jit()), 5 + hsp * 0.3);
                else B.rock(b, 1);
                const g = this.grab;
                const name = g.held && g.type ? `${GRAB_NAMES[g.type]} Bonk` : Math.abs(this.spinVel) > 2 ? 'Spinning Bonk' : 'Barrel Bonk';
                const points = 250 + (g.held ? 200 : 0) + (Math.abs(this.spinVel) > 2 ? 150 : 0);
                this.events.onBonk?.(this, { name, points }, fly);
                continue;
            }
            // Ride into it. A barrel already rolling at you hits harder.
            const rel = this._b.subVectors(b.vel, v).length();
            const big = b.standing ? 1 : 0.5;
            B.knock(b, this._a.set(v.x * (0.8 + Math.random() * 0.4) + jit() * 1.5, 2 + hsp * 0.12, v.z * (0.8 + Math.random() * 0.4) + jit() * 1.5), 7 + hsp * 0.4);
            const crashOdds = Math.min(0.55, Math.max(0, (sp - 13) / 12) * big + Math.max(0, (rel - sp - 6) / 10));
            if (Math.random() < crashOdds) {
                this.events.onBarrelSmash?.(this, null, 1);
                this.startCrash('barrel', sp * 0.55 + 3);
                return;
            }
            v.multiplyScalar(b.standing ? 0.85 : 0.92);
            this.wobble = Math.max(this.wobble, b.standing ? 0.6 : 0.35);
            this.events.onBarrelSmash?.(this, { name: 'Barrel Smash', points: 100 }, Math.min(1, hsp / 15));
        }
    }

    // Come down on top of a stump and you pop off it. Ride into one and it wins.
    checkStumps() {
        for (const t of this.course.stumps) {
            if (Math.hypot(this.pos.x - t.x, this.pos.z - t.z) > t.r + 0.25) continue;
            const v = this.vel, was = this._prev.y;
            if (this.pos.y > t.top + 0.1) continue;
            if (this.state === 'air' && was > t.top - 0.3 && v.y < 1.5) {
                this.pos.y = t.top + 0.1;
                v.y = Math.max(v.y, 4);
                const g = this.grab, spun = Math.abs(this.spinVel) > 2;
                const name = g.held && g.type ? `${GRAB_NAMES[g.type]} Stump Bonk` : spun ? 'Spinning Stump Bonk' : 'Stump Bonk';
                this.events.onBonk?.(this, { name, points: 350 + (g.held ? 200 : 0) + (spun ? 150 : 0) }, false);
            } else if (this.pos.y < t.top - 0.2) this.startCrash('stump', this.speed * 0.6 + 3);
            return;
        }
    }

    // ------------------------------------------------------------ warehouse

    get onWater() { return IS_WAREHOUSE && pondDepth(this.pos.x, this.s) > 0.03; }

    // Skimming the pond. True if he's just gone under.
    stepPond(h, input) {
        if (!this.onWater) return false;
        const v = this.vel, sp = v.length();
        if (!this.skim) {
            this.skim = { dist: 0, from: sp, butter: false };
            this.events.onSkimStart?.(this);
        }
        const k = this.skim;
        k.dist += sp * h;
        k.butter ||= !!this.butter?.held;
        // Digging an edge in, or braking, is asking for it.
        const dig = (input.down ? 2.2 : 0) + Math.min(1, Math.abs(this.lean) / 0.45) * 1.4;
        v.multiplyScalar(Math.max(0, sp - (WATER_HOLD + WATER_DRAG * sp * sp + dig) * h) / Math.max(sp, 1e-3));
        if (sp > SINK_SPEED) return false;
        this.skim = null;
        this.events.onSplash?.(this);
        v.multiplyScalar(0.5);
        this.startCrash('pond', 3, { label: 'Sank in the pond', injuries: [] });
        return true;
    }

    endSkim() {
        const k = this.skim;
        this.skim = null;
        if (this.state !== 'crashed' && k.dist > 9)
            this.events.onSkim?.(this, { name: k.butter ? 'Butter Pond Skim' : 'Pond Skim', points: Math.round((700 + k.dist * 40 + (k.butter ? 600 : 0)) / 10) * 10 });
    }

    // Bounce off the crash pads.
    hallWalls() {
        const lim = EDGE_X - 0.15, p = this.pos, v = this.vel;
        const s0 = BACK_S + 2, s1 = FRONT_S - 3;
        let hit = 0;
        if (Math.abs(p.x) > lim) { hit = Math.abs(v.x); if (v.x * p.x > 0) v.x *= -0.35; p.x = Math.sign(p.x) * lim; }
        if (this.s < s0 || this.s > s1) { hit = Math.max(hit, Math.abs(v.z)); v.z *= -0.3; p.z = -Math.min(s1, Math.max(s0, this.s)); }
        if (!hit) return;
        if (this.state === 'ride') p.y = this.groundY;
        if (hit > 1.5) { this.wobble = Math.max(this.wobble, 0.5); this.events.onPad?.(this, Math.min(1, hit / 9)); }
    }

    // Over the top of a mailbox: bonk. Into one: the box comes off its post,
    // but the big steel ones win.
    checkMail() {
        const M = this.course.mail, v = this.vel;
        for (const m of M.list) {
            if (m.gone || m.hitT > 0 || Math.hypot(this.pos.x - m.x, this.pos.z - m.z) > m.r + 0.35 || this.pos.y > m.top + 0.1) continue;
            const g = this.grab, spun = Math.abs(this.spinVel) > 2;
            if (this.state === 'air' && this._prev.y > m.top - 0.4 && v.y < 2) {
                this.pos.y = m.top + 0.1;
                v.y = Math.max(v.y, 4);
                M.bonk(m, v);
                const name = g.held && g.type ? `${GRAB_NAMES[g.type]} Mailbox Bonk` : spun ? 'Spinning Mailbox Bonk' : 'Mailbox Bonk';
                this.events.onBonk?.(this, { name, points: 400 + (g.held ? 200 : 0) + (spun ? 150 : 0) }, false);
            } else if (m.kind === 'post') {
                M.smash(m, v);
                v.multiplyScalar(0.85);
                this.wobble = Math.max(this.wobble, 0.5);
                this.events.onBarrelSmash?.(this, { name: 'Return to Sender', points: 200 }, Math.min(1, this.speed / 15));
            } else if (this.pos.y < m.top - 0.2) { M.bonk(m, v); this.startCrash('mailbox', this.speed * 0.6 + 3); }
            return;
        }
    }

    // Throw one. Whether it lands is up to the crew (crew.js).
    punch() {
        if (!['ride', 'air', 'rail'].includes(this.state) || this.punchT < PUNCH_TIME || this.finished) return;
        this.punchT = 0;
        this.punches = (this.punches || 0) + 1;
        this.punchAt = this.crew?.target(this) ?? null;
        this.events.onPunch?.(this);
    }

    // The arm: thrown at whoever's there, or at nothing.
    punchPose(root, rider) {
        if (this.punchT >= PUNCH_TIME) return;
        const at = this._c;
        if (this.punchAt) at.copy(this.punchAt.pos).setY(this.punchAt.pos.y + 1.35);
        else this.forward(at).multiplyScalar(2).add(this.pos).setY(this.pos.y + 1.4);
        throwPunch(rider, root, at, this.punchT / PUNCH_TIME);
    }

    // Down low, or up over it: a punch goes past him.
    get ducking() {
        return this.state === 'air' ? this.heightAboveGround > 0.5 : this.charge > 0.12;
    }

    // One of the crew caught him. The first in a run rocks him; the next puts
    // him down. `side`: which way it knocks him (+ is toward +x).
    takePunch(side) {
        if (this.tags++) {
            this.vel.x += side * 3;
            this.startCrash('punched', this.speed * 0.4 + 4);
            return true;
        }
        this.wobble = 1;
        if (this.state === 'rail') this.rail.balVel += side * 1.1;
        else { this.vel.multiplyScalar(0.65); this.vel.x += side * 2.2; }
        return false;
    }

    // ------------------------------------------------------------ rail

    checkRail() {
        if (this.railCooldown > 0) return;
        for (const r of this.course.rails) {
            this.checkOneRail(r);
            if (this.state === 'rail' || this.state === 'crashed') return;
        }
    }

    checkOneRail(r) {
        const t = railNear(r, this.pos);
        if (t === null) return;
        const on = railAt(r, t, this._b);
        const lateral = Math.hypot(this.pos.x - on.x, this.pos.z - on.z);
        const dy = this.pos.y - on.y;
        // Generous catch when coming down onto it, like SSX's rail magnet.
        // A bent one swings away from you, and the ramp up to it still has you
        // rising, so it reaches further.
        const [wide, rising] = r.path ? [1, 3] : [0.6, 0.5];
        if (this.state === 'air' && lateral < wide && dy > -0.25 && dy < 1.2 && this.vel.y < rising) {
            const from = this.pos.clone();
            this.startRail(r, t);
            this.endOff.subVectors(from, this.pos);      // slides across onto it
        }
        // Riding into it at snow level takes your legs out.
        else if (this.state === 'ride' && lateral < (r.log ? 0.6 : 0.3) && dy < -0.25 && dy > -1.2) this.startCrash(r.log ? 'log' : 'rail', this.speed * 0.6 + 3);
    }

    // What you did in the air on the way to the rail. Just hopping on isn't a trick.
    railTrick(flipOff) {
        const flips = Math.round(Math.abs(this.flip) / (Math.PI * 2));
        const spun = Math.round(Math.abs(this.spin) / DEG / 90) * 90 >= 180;
        if (!flips && !spun && !this.grab.done.length && !this.takeoff?.butter) return null;
        return this.scoreTrick(flipOff > 35 * DEG ? 'sketchy' : 'clean', 90);
    }

    startRail(r, t) {
        this.endGrab();
        // Same rule as landing on snow: board under you, or you go down.
        const flipOff = Math.abs(wrapAngle(this.flip));
        if (flipOff > 65 * DEG) {
            this.startCrash('flip', Math.max(0, -this.vel.y) + Math.hypot(this.vel.x, this.vel.z) * 0.18 + 2);
            return;
        }
        const trick = this.railTrick(flipOff);
        this.flip = this.flipVel = this.spinVel = 0;
        const dir = railDir(r, t, new THREE.Vector3());
        const railYaw = Math.atan2(-dir.x, -dir.z);
        const along = Math.abs(Math.cos(wrapAngle(this.yaw - railYaw)));
        const type = along > 0.6 ? '50-50' : 'Boardslide';
        // Snap the board straight (or square) to the rail.
        const offset = type === '50-50' ? 0 : Math.PI / 2;
        const options = [railYaw + offset, railYaw + offset + Math.PI];
        this.yaw = options.reduce((a, b) => Math.abs(wrapAngle(b - this.yaw)) < Math.abs(wrapAngle(a - this.yaw)) ? b : a);
        this.state = 'rail';
        this.rail = { r, t, dir, type, speed: Math.max(3, this.vel.dot(dir)), dist: 0, trick, balance: (Math.random() - 0.5) * 0.3, balVel: 0 };
        this.charge = 0;
        this.events.onRailStart?.(this);
    }

    stepRail(h, input, eff) {
        const rail = this.rail, r = rail.r;
        const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
        rail.speed += (-G * rail.dir.y - 0.06 * G - DRAG * rail.speed * rail.speed) * h;
        rail.speed = Math.max(1.5, rail.speed);
        rail.dist += rail.speed * h;
        rail.t += rail.speed * h / r.len;
        // Round a bend the board comes with it, and it tries to throw him off the outside.
        if (r.path) {
            const was = Math.atan2(-rail.dir.x, -rail.dir.z);
            railDir(r, rail.t, rail.dir);
            const turn = wrapAngle(Math.atan2(-rail.dir.x, -rail.dir.z) - was);
            this.yaw += turn;
            rail.balVel += turn * 1.3;
        }

        // Balance: unstable on its own, nudged by noise, corrected by ←/→.
        // Bad knees and ankles make it twitchier.
        const shaky = 1 + (1 - eff.turn) * 3;
        rail.balVel += (rail.balance * 3.2 + (Math.random() - 0.5) * 7 * shaky - steer * 6) * h;
        rail.balVel *= 1 - 1.8 * h;
        rail.balance += rail.balVel * h;
        if (Math.abs(rail.balance) > 1) {
            this.vel.copy(rail.dir).multiplyScalar(rail.speed);
            this.vel.x += Math.sign(rail.balance) * 2;
            this.startCrash(r.log ? 'logslip' : 'rail', rail.speed * 0.5 + 4);
            return;
        }

        railAt(r, rail.t, this.pos);
        this.vel.copy(rail.dir).multiplyScalar(rail.speed);

        if (input.jump) {
            this.charge = Math.min(1, this.charge + h / 0.45);
            if (this.crew?.threat) rail.ducked = true;
        } else if (this.charge > 0 && rail.ducked) {       // that was a duck, not an ollie: stay on
            this.charge = 0;
            rail.ducked = false;
        } else if (this.charge > 0) {
            this.vel.y += (POP_MIN + POP_RANGE * this.charge) * eff.pop;
            this.popPower = this.charge;
            this.charge = 0;
            this.exitRail(true);
        } else if (rail.t >= 1) {
            this.exitRail(false);
        }
    }

    exitRail(popped) {
        const rail = this.rail;
        const name = rail.r.log ? (rail.type === '50-50' ? 'Log Slide' : 'Log Boardslide') : rail.type;
        const grind = Math.round((100 + rail.dist * 45 * (rail.type === 'Boardslide' ? 1.3 : 1)) / 10) * 10;
        // The trick onto it pays out with the grind, if you held on.
        const { trick } = rail;
        this.events.onRail?.(this, {
            log: !!rail.r.log,
            name: trick ? `${trick.name} to ${name}` : name,
            points: grind + (trick?.points ?? 0), dist: rail.dist,
        });
        this.railCooldown = 0.6;
        this.pos.y += 0.05;
        this.leaveGround(popped);
    }

    // Get up after a crash and keep riding from (near) where you went down:
    // on the groomed run, facing downhill, standing until you push off.
    checkStuck(dt) {
        // stuckAt.z holds the furthest point down the hill so far (most
        // negative z); stuckAt.x where the last sideways traverse began.
        const progress = this.pos.z < this.stuckAt.z - STUCK_GAIN || Math.abs(this.pos.x - this.stuckAt.x) > STUCK_SIDEWAYS;
        if (this.state !== 'ride' || this.finished || this.bearing || progress) {
            this.stuckT = 0;
            this.stuckAt.set(this.pos.x, 0, Math.min(this.stuckAt.z, this.pos.z));
            return;
        }
        this.stuckT += dt;
        if (this.stuckT >= STUCK_TIME) {
            this.stuckT = 0;
            this.events.onStuck?.(this);
        }
    }
    get stuckLeft() { return this.stuckT > STUCK_TIME - 5 ? Math.ceil(STUCK_TIME - this.stuckT) : 0; }

    getUp() {
        let s = Math.min(S_MAX - 45, Math.max(BOUNDS.sMin + 5, this.s));
        if (this.onWater) s = POND.s + POND.hs + 1.5;            // waded out the far side
        const edge = COURSE_HALF_WIDTH - 2;
        let x = Math.min(edge, Math.max(-edge, this.pos.x));
        // Not halfway up a quarter pipe / halfpipe wall: at its foot.
        const wl = wallAt(x, s);
        if (wl) x = wl.side < 0 ? Math.max(x, wl.x0 + 1) : Math.min(x, wl.x0 - 1);
        // Went down in the tube: get up in the tube, clear of its walls.
        const inPipe = inTubePipe(this.pos.x, s, this.pos.y);
        if (inPipe) x = Math.min(TUBE.x + TUBE.hw - 0.5, Math.max(TUBE.x - TUBE.hw + 0.5, x));
        // Not standing in a rail either, or just uphill of its end: beside
        // it, or pushing off takes your legs out again.
        else for (const r of this.course.rails) {
            if (s > -r.a.z - 8 && s < -r.b.z + 1 && Math.abs(x - railX(r, s)) < 1.3) x = railX(r, s) - (Math.sign(railX(r, s)) || 1) * 1.3;
        }
        if (IS_POWDER) x = this.course.clearX(x, s, edge);      // not nose to a redwood
        const beaten = this.bearsBeaten;   // same run
        this.reset(s, x, inPipe ? this.pos.y : Infinity);
        this.bearsBeaten = beaten;
    }

    // Digging in for the night here: off his board, same run.
    campAt(s, x) {
        const beaten = this.bearsBeaten;
        this.reset(s, x);
        this.bearsBeaten = beaten;
    }

    // Hiking back up after a fall: on his feet, board on his shoulder,
    // trudging uphill (+z) for a few steps before the cut to the top.
    startHike() {
        this.ragdoll.stop();
        this.state = 'hike';
        this.hikeT = 0;
        this.vel.set(0, 0, 0);
        this.bear.hide();
        this.pos.y = this.groundY;
        this.rider.root.visible = true;
        this.rider.flail = 0;
    }

    stepHike(dt, time) {
        this.hikeT += dt;
        const sp = Math.min(1, Math.max(0, this.hikeT - 0.5) / 0.5) * 1.1;   // up on his feet first
        const nz = this.pos.z + sp * dt;
        if (!this.course.treeNear(this.pos.x, this.pos.y, nz)) this.pos.z = nz;
        this.pos.y = groundAt(this.pos.x, this.pos.z, this.pos.y);
        groundNormal(this.pos.x, this.pos.z, this.pos.y, this.normal);
        const rider = this.rider, root = rider.root;
        const face = rider.goofy ? Math.PI / 2 : -Math.PI / 2;
        const want = this._q2.setFromUnitVectors(UP, this._c.copy(this.normal).lerp(UP, 0.7).normalize())
            .multiply(this._q3.setFromAxisAngle(UP, face));
        root.quaternion.slerp(want, 1 - Math.exp(-(this.hikeT < 0.1 ? 60 : 6) * dt));
        root.position.copy(this.pos);
        rider.motion.ground = 0;
        rider.blendTo(hikePose(this._off, Math.max(0, this.hikeT - 0.5), rider.board.visible), this.hikeT < 0.6 ? 7 : 14, dt);
        rider.update(time);
    }

    get boardSnapped() {
        return this.state === 'crashed' && !!this.crashResult?.gear?.some(g => g.startsWith('board snapped'));
    }

    // ------------------------------------------------------------ bounds

    // Off the groomed run (in the trees, inside the rope) is bear country:
    // after a short grace period a bear can find you at any moment. The rope
    // itself is a hard edge — cross it and ski patrol puts you back on the trail.
    checkBounds(dt) {
        const x = Math.abs(this.pos.x), s = this.s;
        if (this.bearing) {
            // No patrol while it's on you, so the rope itself holds you in.
            if (x > BOUNDS.x) { this.pos.x = Math.sign(this.pos.x) * BOUNDS.x; this.vel.x = 0; }
            if (s < BOUNDS.sMin || s > BOUNDS.sMax) { this.pos.z = -Math.min(BOUNDS.sMax, Math.max(BOUNDS.sMin, s)); this.vel.z = 0; }
            if (this.state === 'ride') this.pos.y = this.groundY;
            if (this.bear.update(dt, this.pos, heightAt)) this.startGrapple();
            return;
        }
        if (x > BOUNDS.x || s < BOUNDS.sMin || s > BOUNDS.sMax) {
            this.returnToTrail();
            return;
        }
        this.offTrail = x > COURSE_HALF_WIDTH + 2 && !this.inQP;
        this.offTrailT = this.offTrail ? this.offTrailT + dt : 0;
        if (this.offTrailT > BEAR_GRACE && !this.noBears && Math.random() < dt * BEAR_RATE) {
            // A bear comes out of the trees on the far side, ahead of you.
            const ahead = this.forward(this._b);
            const from = this.pos.clone().addScaledVector(ahead, 6);
            from.x += Math.sign(this.pos.x) * 8;
            from.y = heightAt(from.x, from.z);
            this.bearing = true;
            this.bear.charge(from, 1.1);
            this.endGrab();
            this.events.onBear?.(this);
        }
    }

    // ------------------------------------------------------------ bear fight

    startGrapple() {
        this.endGrab();
        this.bear.hold();
        this.state = 'grapple';
        const dir = this.bear.root.position.clone().sub(this.pos).setY(0);
        if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0);
        // swingT: time into the current swing with the board (it lands at SWING_HIT).
        this.grapple = { meter: MASH_START, t: 0, hit: 0, dir: dir.normalize(), out: null, swingT: 9, swings: 0, queued: false };
        this.charge = this.layout = this.lean = this.leanVel = this.steerK = 0;
        this.butter = null;
        this.flip = this.flipVel = this.spin = this.spinVel = 0;
        this.qpAir = null;
        this.events.onGrapple?.(this);
    }

    // One press of Space.
    struggle() {
        const g = this.grapple;
        if (this.state !== 'grapple' || g.dead) return;
        g.meter = Math.min(1, g.meter + MASH_GAIN);
        // Each press is a swing of the board; mash faster than he can swing
        // and the next one goes as soon as he's wound back up.
        if (g.swingT > SWING_HIT + 0.05) this.swing(g); else g.queued = true;
    }

    swing(g) {
        g.swingT = 0;
        g.swings++;
        g.queued = false;
        this.events.onStruggle?.(this);
    }

    stepGrapple(dt) {
        const g = this.grapple, v = this.vel;
        g.t += dt;
        g.hit = Math.max(0, g.hit - dt * 6);
        const was = g.swingT;
        g.swingT += dt;
        if (was < SWING_HIT && g.swingT >= SWING_HIT && !g.dead) {
            g.hit = 1;
            this.events.onClobber?.(this);
            if (g.meter >= 1) this.killBear();   // a full bar: this blow is the one
        }
        if (!g.dead && (g.queued || g.meter >= 1) && g.swingT > SWING_HIT + 0.05) this.swing(g);
        // Dragged to a stop (and down to the snow, if it caught you in the air).
        const k = Math.exp(-5 * dt);
        v.x *= k; v.z *= k;
        v.y -= G * dt;
        const nx = this.pos.x + v.x * dt, nz = this.pos.z + v.z * dt;
        if (Math.abs(nx) > BOUNDS.x || -nz < BOUNDS.sMin || -nz > BOUNDS.sMax || this.course.treeNear(nx, this.pos.y, nz)) v.x = v.z = 0;
        else { this.pos.x = nx; this.pos.z = nz; }
        this.pos.y += v.y * dt;
        const gy = this.groundY;
        if (this.pos.y <= gy) { this.pos.y = gy; v.y = 0; }
        groundNormal(this.pos.x, this.pos.z, this.pos.y, this.normal);
        // Swing round to face downhill and back toward the run, ready to go.
        if (g.out === null && g.t > 0.5) g.out = this.clearWay();
        this.yaw += wrapAngle((g.out ?? Math.sign(this.pos.x) * 0.5) - this.yaw) * Math.min(1, 3 * dt);
        // Down it goes: stand over it a beat, watching, then ride off.
        if (g.dead) { if ((g.deadT += dt) > 0.9) this.winGrapple(); return; }
        this.bear.wrestle(dt, this.pos, g, heightAt);

        if (g.meter >= 1) return;   // full: the next swing finishes it
        if (g.t > MASH_GRACE) g.meter -= (MASH_DRAIN + Math.min(MASH_HARDER_MAX, this.bearsBeaten * MASH_HARDER)) * dt;
        if (g.meter <= 0 || g.t > MASH_LIMIT) this.loseGrapple();
    }

    // The heading closest to "downhill, back toward the run" with no tree
    // in the first stretch.
    clearWay() {
        const side = Math.sign(this.pos.x) || 1;
        let best = side * 0.5, far = -1;
        for (const a of [0.5, 0.3, 0.7, 0.1, 0.9, -0.1, 1.1, -0.3, 1.3]) {
            const yaw = side * a;
            let d = 0;
            for (; d < 12; d += 0.5) if (this.course.treeNear(this.pos.x - Math.sin(yaw) * d, this.pos.y, this.pos.z - Math.cos(yaw) * d)) break;
            if (d > far) { far = d; best = yaw; }
        }
        return best;
    }

    killBear() {
        const g = this.grapple;
        g.dead = true;
        g.deadT = 0;
        this.bear.die(g.dir);
        this.bearsBeaten++;
        this.events.onBearBeaten?.(this, { name: 'Bear Clobbered', points: BEAR_POINTS * this.bearsBeaten });
    }

    winGrapple() {
        this._fromQ.copy(this.rider.root.quaternion);
        this.turnIn = 1;   // swing round from facing the bear to riding off
        this.grapple = null;
        this.bearing = false;
        this.rider.flail = 0;
        this.offTrailT = -6;       // a head start before the next one
        this.mashLock = 0.6;
        this.state = 'ride';
        this.forward(this.vel).multiplyScalar(6);
    }

    loseGrapple() {
        // Swatted off his feet: backwards, away from the bear, and down.
        this.knock = this.grapple.dir.clone().negate();
        this.vel.copy(this.knock).multiplyScalar(6);
        this.grapple = null;
        this.startCrash('bear', 9 + Math.random() * 3);
    }

    returnToTrail() {
        const s = this.s < BOUNDS.sMin ? 10 : this.s > BOUNDS.sMax ? BOUNDS.sMax - 60 : this.s;
        const x = IS_POWDER ? this.course.clearX(0, s, COURSE_HALF_WIDTH - 2) : 0;
        this.pos.set(x, heightAt(x, -s), -s);
        this.state = 'ride';
        this.yaw = 0;
        this.vel.set(0, 0, -6);
        this.endGrab();
        this.flip = this.flipVel = this.spin = this.spinVel = 0;
        this.layout = 0;
        this.charge = 0;
        this.butter = null;
        this.qpAir = null;
        this.offTrail = false;
        this.offTrailT = 0;
        this.events.onReturned?.(this);
    }

    checkTrees() {
        const t = this.course.treeNear(this.pos.x, this.pos.y, this.pos.z);
        if (t) this.startCrash('tree', this.speed * 0.9);
    }

    // ------------------------------------------------------------ crash

    // Knock gear loose depending on how hard and how you went down. Returns
    // what was lost, for the crash report.
    loseGear(type, energy) {
        const k = Math.min(1, Math.max(0, (energy - 6) / 8));
        const headFirst = { flip: 1, tree: 1, grab: 0.8, bear: 0.7, edge: 0.6 }[type] ?? 0.4;
        const gear = this.rider.gear, lost = [];
        const fling = (name, label, up, spread, spin) => {
            const v = this.vel.clone().multiplyScalar(0.7);
            v.x += (Math.random() - 0.5) * spread; v.z += (Math.random() - 0.5) * spread; v.y += up;
            this.debris.spawn(gear[name], v, spin);
            gear[name].visible = false;
            lost.push(label);
        };
        if (Math.random() < 0.05 + k * 0.7 * headFirst) fling('beanie', 'beanie', 4, 3, 10);
        if (Math.random() < k * 0.8 * headFirst) fling('goggles', 'goggles', 3.5, 3, 12);
        const gloveOdds = type === 'bear' ? 0.6 : k * 0.35;
        if (Math.random() < gloveOdds) fling('lGlove', 'left glove', 3, 4, 14);
        if (Math.random() < gloveOdds) fling('rGlove', 'right glove', 3, 4, 14);
        if (type === 'bear') {
            fling('board', 'board (swatted out of his hands)', 1, 2, 5);
            return lost;
        }
        const bigHit = energy >= 14 && ['flat', 'casedeck', 'tree', 'flip'].includes(type);
        if (bigHit && Math.random() < 0.55) {
            this.debris.spawnSnapped(gear.board, this.vel.clone().multiplyScalar(0.6));
            gear.board.visible = false;
            lost.push('board snapped in half');
        } else if (energy >= 10 && Math.random() < 0.3) {
            fling('board', 'board (binding ripped out)', 3, 3, 7);
        }
        return lost;
    }

    // `result`: injuries already worked out (a landing that broke something).
    startCrash(type, energy, result = null) {
        // Lost a bear fight with the board in his hands: he falls from where
        // his feet are, not from where the board is.
        const rp = this.rider.pose, knock = this.knock;
        this.knock = null;
        const feet = knock && [rp.lFoot, rp.rFoot].map(f => this.rider.rig.localToWorld(new THREE.Vector3(...f)));
        rp.free = 0; rp.lGrab = rp.rGrab = 0;
        this.state = 'crashed';
        if (this.butter) { this.yaw += this.butter.spin; this.butter = null; }
        this.crashT = 0;
        this.crashReported = false;
        this.crashType = type;
        this.crashResult = result || this.body.crash(type, energy);
        this.crashResult.gear = this.loseGear(type, energy);
        this.crashEnergy = energy;
        const dir = this._a.copy(this.vel).setY(0).normalize();
        this.tumble.crossVectors(UP, dir).normalize();
        this.tumble.x += (Math.random() - 0.5) * 0.6;
        this.tumble.z += (Math.random() - 0.5) * 0.6;
        this.tumble.normalize();
        if (type === 'tree') this.vel.multiplyScalar(-0.15);
        // Go limp: hand the body over to the ragdoll, carrying the spin it had.
        const omega = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(this.flipVel * 0.7);
        omega.y += this.spinVel * 0.7;
        this.ragdoll.start(this.rider, this.pos, this.vel, omega, knock && { dir: knock, feet });
        this.rider.root.quaternion.identity();
        this.rider.flail = 0;
        this.events.onCrash?.(this, type, energy);
    }

    // Loose gear keeps falling after the body has settled (behind the crash
    // report, during a rescue), so this is also called from the main loop.
    stepGear(dt) {
        this.debris.update(dt, (x, z, y) => groundAt(x, z, y + 0.3), keepInPipe);
    }

    // The avalanche has you. `speed`: how fast it's moving.
    bury(speed) {
        this.grapple = null;
        this.bearing = false;
        this.bear.hide();
        this.vel.set(this.vel.x * 0.3, 3, -speed * 0.8);
        if (this.state !== 'crashed') this.startCrash('avalanche', 9, { label: 'Buried in an avalanche', injuries: [] });
    }

    // All that's left to see when the snow settles: the board, standing in it.
    plantBoard() {
        this.rider.root.visible = false;
        const { board } = this.rider.gear;
        if (!board.visible) return;             // it came off earlier
        const obj = this.debris.spawn(board, this._a.set(0, 0, 0), 0);
        obj.position.copy(this.pos).setY(this.groundY + 1.5);
        obj.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2 - 0.2, 0, 0.25));
        this.debris.pieces[this.debris.pieces.length - 1].resting = true;
    }

    stepCrash(dt) {
        this.crashT += dt;
        const wet = this.onWater;
        const ground = (x, z) => groundAt(x, z, this.pos.y + 0.5) - (IS_WAREHOUSE ? pondDepth(x, -z) * SUNK / POND.depth : 0);
        if (wet) this.vel.multiplyScalar(Math.exp(-2.5 * dt));
        this.stepGear(dt);
        if (IS_WAREHOUSE) this.hallWalls();
        const v = this.vel;
        const groundY = ground(this.pos.x, this.pos.z);
        if (this.pos.y > groundY + 0.05) {
            v.y -= G * dt;
        } else {
            const n = groundNormal(this.pos.x, this.pos.z, this.pos.y + 0.5, this.normal);
            v.addScaledVector(UP, -G * dt);
            v.addScaledVector(n, -v.dot(n));
            // A tumbling body digs in: strong friction, more on steep ground,
            // so a slam on a steep face doesn't turn into a 600 km/h slide.
            const sp = v.length();
            const friction = 0.85 * G * Math.max(0.6, n.y) + 0.08 * sp * sp;
            if (sp > 1e-3) v.multiplyScalar(Math.max(0, sp - friction * dt) / sp);
            this.pos.y = groundY;
        }
        const capped = v.length();
        if (capped > 25) v.multiplyScalar(25 / capped);
        this.pos.addScaledVector(v, dt);
        // The rope line catches a tumble before it reaches bear country.
        const bx = BOUNDS.x + 1, s = -this.pos.z;
        if (Math.abs(this.pos.x) > bx) { this.pos.x = Math.sign(this.pos.x) * bx; v.multiplyScalar(0.3); v.x = 0; }
        if (s < BOUNDS.sMin - 1 || s > BOUNDS.sMax + 1) {
            this.pos.z = -Math.min(BOUNDS.sMax + 1, Math.max(BOUNDS.sMin - 1, s));
            v.multiplyScalar(0.3); v.z = 0;
        }
        const gy = ground(this.pos.x, this.pos.z);
        if (this.pos.y < gy) this.pos.y = gy;
        this.tubeWalls();

        this.ragdoll.step(dt, ground, G, this.pos, v, this.pos.y <= ground(this.pos.x, this.pos.z) + 0.06);

        // Settled — or, whatever the terrain is doing, call it after 4 s.
        if (!this.crashReported && ((this.crashT > 1.2 && v.length() < 1.5) || this.crashT > 4)) {
            this.crashReported = true;
            this.events.onCrashSettled?.(this, this.crashResult);
        }
    }

    // ------------------------------------------------------------ visuals

    // The ollie, from reference sequences: he springs up tall and the nose
    // snaps up first, the board pivoting about the back foot, so the front
    // knee drives up while the back leg is still long. Then the tail follows:
    // the board levels out and comes up under him, both knees tucked, arms
    // wide. With the snow coming up the legs reach down again to land.
    // Riding fakie the tail leads, so it's the tail that snaps up.
    olliePose(out, air, t, coming) {
        blendPose(out, air, air, 0);
        const power = 0.6 + 0.4 * (this.popPower ?? 1);
        const sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
        const snap = t < 0.07 ? sm(t / 0.07) : 1 - sm((t - 0.07) / 0.2);
        const reach = coming < 0.35 ? sm(coming / 0.35) : 1;
        const tuck = sm((t - 0.05) / 0.17) * reach;
        const a = 0.5 * power * snap, sg = this.switchStance ? -1 : 1;
        const piv = 0.27;           // back binding (front binding riding fakie)
        out.boardRot[0] += sg * a;
        out.board[1] += piv * Math.sin(a) + 0.12 * power * tuck;
        out.board[2] += sg * piv * (1 - Math.cos(a));
        out.hip[1] += 0.08 * snap;
        return out;
    }

    // Blend `out` (riding) into the butter: first the press, then the swing
    // round. A change of end goes over through flat.
    butterPose(out, b) {
        const nose = (b.lean < 0) !== this.switchStance;
        const [press, full] = BUTTER_POSES[nose ? 'nose' : 'tail'];
        const w = Math.min(1, Math.abs(b.lean));
        const sm = x => ease01(Math.min(1, Math.max(0, x)));
        blendPose(out, out, press, sm(b.k / 0.5) * w);
        blendPose(out, out, full, sm((b.k - 0.3) / 0.7) * w);
        out.hip[1] -= 0.07 * this.charge * b.k;   // sinking in to pop out of it
    }

    // Keep the pressed end on the snow, and in one place as he turns on it.
    // Sets butterAt, the spot it's touching.
    setOnEnd(root, rider, b, flip) {
        const p = rider.pose, m = this._endM || (this._endM = new THREE.Matrix4()), e = this._endE || (this._endE = new THREE.Euler());
        const v = this._c, q = this._q3;
        m.makeRotationFromEuler(e.set(p.boardRot[0], p.boardRot[1], p.boardRot[2])).setPosition(p.board[0], p.board[1], p.board[2]);
        let low = 9;
        for (const pt of BASE_PTS) low = Math.min(low, v.set(pt[0], pt[1], pt[2]).applyMatrix4(m).y);
        // Across from the tail's resting spot to the nose's as he leans over.
        const z = PRESS_Z * Math.max(-1, Math.min(1, b.lean)) * (this.switchStance ? -1 : 1);
        v.set(0, 0, z).applyMatrix4(m);
        if (rider.goofy) v.x *= -1;
        v.y = 0;
        const at = this.butterAt || (this.butterAt = new THREE.Vector3());
        // Where it would be unturned, less where it is turned.
        q.setFromUnitVectors(UP, this.normal);
        at.copy(v).applyAxisAngle(UP, this.yaw + flip).applyQuaternion(q);
        v.applyAxisAngle(UP, this.yaw + flip + b.spin).applyQuaternion(q);
        const w = ease01(Math.min(1, b.k * 1.5));
        root.position.addScaledVector(at, w).addScaledVector(v, -w).addScaledVector(this.normal, -low * Math.min(1, b.k * 4));
        at.lerp(v, 1 - w).add(this.pos);
    }

    syncVisual(dt, input, time = 0, eff = this.body.effects) {
        const rider = this.rider;
        const root = rider.root;
        const target = this._target;
        // What the rider's secondary motion needs to know this frame.
        const m = rider.motion;
        // (Not carving up on a butter, however the slope tilts under him.)
        const bt = this.state === 'ride' ? this.butter : null;
        m.ground = this.state === 'ride' ? 1 - (bt?.k ?? 0) : 0;
        m.air = this.state === 'air' && Math.abs(this.flipVel) < 1.5;
        m.grab = !!this.grab.held;
        m.spinVel = this.state === 'air' ? this.spinVel : bt?.spinVel ?? 0;
        m.charge = this.charge || 0;
        m.steer = bt ? 0 : (input.left ? 1 : 0) - (input.right ? 1 : 0);
        m.fakie = this.switchStance;
        // Head looks down the hill, the way he's travelling, riding and in
        // plain airs (not while grabbing, flipping or spinning).
        const hvel = Math.hypot(this.vel.x, this.vel.z);
        const looking = ((this.state === 'ride' && Math.abs(bt?.spinVel ?? 0) < 1.5) || (this.state === 'air' && !this.grab.held && Math.abs(this.flipVel) < 1.5 && Math.abs(this.spinVel) < 1.5)) && hvel > 1;
        m.look = (m.look || new THREE.Vector3()).set(this.vel.x, 0, this.vel.z).normalize();
        m.lookW = looking ? 1 : 0;

        if (this.state === 'crashed') {
            root.position.copy(this.pos).addScaledVector(UP, 0.25);
            this.ragdoll.writePose(rider.pose, root.position);
            rider.update(time);
            return;
        }

        const flip = this.switchStance ? Math.PI : 0;
        const yawQ = this._q.setFromAxisAngle(UP, this.yaw);

        if (this.state === 'ready' || this.state === 'mount') {
            // Standing at the top with the board, or dropping in.
            // Standing, he's mostly upright on the slope; once the board is
            // down on the snow he follows the slope so it lies flat on it.
            const d = this.state === 'mount' ? DROP_INS[this.mountKind] : null;
            const onSnow = d ? Math.min(1, Math.max(0, (this.mountT - d.down[0] + 0.15) / 0.3)) : 0;
            const tilt = this._q2.setFromUnitVectors(UP, this._c.copy(this.normal).lerp(UP, 0.6 * (1 - onSnow)).normalize());
            // Waiting, he stands three-quarters on to the camera up the hill so
            // you see him and the board; he turns back side-on as he drops in.
            const w = this.state === 'ready' ? 1 : 1 - ease01(Math.min(1, Math.max(0, (this.mountT - 0.1) / 0.6)));
            // Run and slide: turned to face down the hill while he runs.
            const turn = this.state === 'mount' ? (rider.goofy ? -1 : 1) * dropInTurn(this.mountKind, this.mountT) : 0;
            root.quaternion.copy(tilt).multiply(yawQ).multiply(this._q3.setFromAxisAngle(UP, flip + (rider.goofy ? 0.87 : -0.87) * w + turn));
            root.position.copy(this.pos);
            rider.flail = 0;
            if (this.state === 'ready') rider.blendTo(readyPose(this._off, time), 8, dt);
            else rider.blendTo(mountPose(this._off, this.mountT, time, this.mountKind, turn), 30, dt);
            rider.update(time);
            return;
        }

        if (this.state === 'grapple') {
            // Out of the bindings and swinging the board at its head.
            const g = this.grapple;
            const d = g.dir, face = rider.goofy ? Math.atan2(d.z, -d.x) : Math.atan2(-d.z, d.x);
            const want = this._q2.setFromUnitVectors(UP, this._c.copy(this.normal).lerp(UP, 0.8).normalize())
                .multiply(this._q3.setFromAxisAngle(UP, face));
            root.quaternion.slerp(want, 1 - Math.exp(-10 * dt));
            root.position.copy(this.pos);
            rider.flail = 0;
            const a = g.dead ? 1 : g.swingT < SWING_HIT ? g.swingT / SWING_HIT : 1 - Math.min(1, (g.swingT - SWING_HIT) / 0.25);
            rider.blendTo(fightPose(this._off, a, g.swings % 2 === 0 && g.swings > 0, time, g.meter), g.t < 0.3 ? 14 : 32, dt);
            rider.update(time);
            return;
        }

        if (this.state === 'rail') {
            const dir = this.rail.dir;
            const railUp = this._a.copy(UP).addScaledVector(dir, -dir.y).normalize();
            root.quaternion.setFromUnitVectors(UP, railUp).multiply(yawQ)
                .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.rail.balance * -0.45))
                .multiply(new THREE.Quaternion().setFromAxisAngle(UP, flip));
            root.position.copy(this.pos).add(this.endOff.multiplyScalar(Math.exp(-9 * dt)));
            blendPose(target, POSES.slide, POSES.crouch, this.charge);
            rider.blendTo(target, 12, dt);
            this.punchPose(root, rider);
            rider.update(time);
            return;
        }

        if (this.state === 'air') {
            // Pitch the board to the trajectory so landings read clearly.
            const hv = Math.hypot(this.vel.x, this.vel.z) || 1;
            const f = this.forward(this._a);
            const along = (f.x * this.vel.x + f.z * this.vel.z) / hv;
            const qa = this.qpAir;
            // Ollie or jump: the leading end (nose, or tail riding fakie: the
            // flip is applied after) tips up off the snow, then levels out by
            // the top and stays flat for the landing.
            // An ollie snaps the leading end up for the first tenth of a
            // second whatever the slope does; a kicker adds its own angle.
            const t = this.airTime;
            // An ollie on the flat doesn't tip the rider at all: the board
            // does its own nose-up snap under him (olliePose). Popping off
            // a kicker still takes the kicker's angle.
            const flatOllie = this.popped && !this.takeoff?.nearLip;
            const rise = flatOllie ? 0 : Math.max(0, Math.atan2(this.vel.y, hv)) * Math.max(0, along);
            const pitchTarget = qa ? 0 : Math.min(0.5, rise * 0.9) * Math.max(0, Math.min(1, (0.42 - t) / 0.27));
            this.airPitch = (this.airPitch || 0) + (pitchTarget - (this.airPitch || 0)) * Math.min(1, 12 * dt);
            const pitch = this.airPitch;
            // Quarter pipe air: start laid back against the wall, come upright
            // at the top, lean back into the wall to land.
            const k = qa ? 0.3 + 0.7 * Math.min(1, Math.abs(this.vel.y) / qa.vy0) : 0;
            const wallTilt = this._q3.setFromUnitVectors(UP, this._c.copy(UP).lerp(qa ? qa.n : UP, k).normalize());
            // A fully tweaked method lays the whole body out sideways, back
            // toward the heel side, board heading overhead.
            const g = this.grab;
            const layoutTarget = g.held && g.type === 'method' ? this.tweakAmount(eff) * 0.3 : 0;
            this.layout = (this.layout || 0) + (layoutTarget - (this.layout || 0)) * Math.min(1, 6 * dt);
            root.quaternion.copy(wallTilt).multiply(yawQ)
                .multiply(this._q2.setFromAxisAngle(X_AXIS, this.flip))
                .multiply(this._q2.setFromAxisAngle(X_AXIS, pitch))
                .multiply(this._q2.setFromAxisAngle(UP, flip))
                .multiply(this._q2.setFromAxisAngle(Z_AXIS, this.layout * (rider.goofy ? -1 : 1)));
            root.position.copy(this.pos).add(this.endOff.multiplyScalar(Math.exp(-6 * dt)));

            if (g.held) {
                const [from, to] = GRABS[g.type];
                blendPose(target, POSES[from], POSES[to], this.tweakAmount(eff));
                rider.blendTo(target, 16 * eff.grabSpeed, dt);
            } else if (Math.abs(this.flipVel) > 1.5) {
                rider.blendTo(POSES.flipTuck, 10, dt);
            } else {
                // Let go of a grab: the board comes back in under the feet,
                // lined up with where you're going, quickly but not in one
                // frame; faster still with the snow coming up, so it's
                // straight for the landing even if you let go late.
                const coming = this.vel.y < 0 ? this.heightAboveGround / Math.max(1, -this.vel.y) : 9;   // ~seconds to the snow
                const rate = coming < 0.45 ? 16 : (this.sinceGrab ?? 9) < 0.5 ? 8 : 10;
                const air = POSES[this.switchStance ? 'airFakie' : 'air'];
                if (this.popped && !qa && t < 1.5 && !this.takeoff?.fromButter) rider.blendTo(this.olliePose(target, air, t, coming), t < 0.35 ? 30 : Math.max(rate, 14), dt);
                else rider.blendTo(air, rate, dt);
            }
        } else {
            // Lean into carves; heelside/toeside depends on which way we face.
            const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
            const leanTarget = this.state === 'ride' && !bt?.held ? steer * Math.min(1, this.speed / 10) * (0.5 + 0.12 * Math.min(1, Math.max(0, this.speed - 10) / 12)) : 0;
            // He has weight: the lean gathers, sets a hair past the angle and
            // settles, instead of jumping toward it the moment a key goes down.
            if (dt > 0) {
                const W = 9.5, h = Math.min(dt, 1 / 30);
                this.leanVel = (this.leanVel || 0) + ((leanTarget - this.lean) * W * W - 2 * 0.78 * W * (this.leanVel || 0)) * h;
                this.lean += this.leanVel * h;
            }
            const late = bt?.held ? Math.max(0, bt.t - BUTTER_WOBBLE) / (BUTTER_MAX - BUTTER_WOBBLE) : 0;   // losing a butter
            const wob = (this.wobble > 0 ? Math.sin(time * 22) * 0.12 * this.wobble : 0) + Math.sin(time * 15) * 0.13 * late;
            const tilt = this._q2.setFromUnitVectors(UP, this.normal);
            if (bt) yawQ.setFromAxisAngle(UP, this.yaw + bt.spin);
            root.quaternion.copy(tilt).multiply(yawQ)
                .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.lean + wob))
                .multiply(new THREE.Quaternion().setFromAxisAngle(UP, flip));
            if (this.turnIn > 0) {
                root.quaternion.slerpQuaternions(this._fromQ, root.quaternion.clone(), 1 - ease01(this.turnIn));
                this.turnIn = Math.max(0, this.turnIn - dt * 3.5);
            }
            root.position.copy(this.pos).add(this.endOff.multiplyScalar(Math.exp(-6 * dt)));

            // Riding fakie he looks and leads toward the tail: own poses.
            const fk = this.switchStance ? 'Fakie' : '';
            let base = POSES['ride' + fk];
            if (input.down && this.state === 'ride') base = POSES['brake' + fk];
            else if (input.up && this.state === 'ride') base = POSES['tuck' + fk];
            const crouch = Math.max(this.charge, this.compress);
            blendPose(target, base, POSES['crouch' + fk], crouch);
            if (bt) this.butterPose(target, bt);
            this.poseHook?.(target);     // a finish scene can take over an arm (the trophy)
            rider.blendTo(target, bt ? 18 : 12, dt);
            if (bt) this.setOnEnd(root, rider, bt, flip);
        }
        if (IS_WAREHOUSE) this.punchPose(root, rider);
        rider.update(time);
    }
}
