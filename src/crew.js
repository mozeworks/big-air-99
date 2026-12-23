import * as THREE from 'three';
import { GRABS, POSES, Rider, blendPose, clonePose } from './rider.js';
import { Ragdoll } from './ragdoll.js';
import { Debris } from './debris.js';
import { PUNCH_LANDS, throwPunch } from './punch.js';
import { railAt, railDir } from './rails.js';
import { CREW_SPOTS, CREW_STOP, MAILBOXES } from './warehouse.js';

// The other people in the park: six riders of mixed ability, skidding about in
// your way. They stand around until you come near, then push off, skidding,
// and have a go at the rails and jumps on their line (and don't always make
// it). Punch them (Player.punch) or ride into them and they go over: the first
// time they get up again and come after you. So do some of their friends.
// They wind up where you can see it: duck it, jump it, steer clear, or hit
// first. Floored twice, or swinging at nothing, they stay down.
const G = 9.81, UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const WAKE = 34, REACH = 2.4, BODY = 0.8;
const GET_UP = 0.95;                                     // seconds, flat out to standing
const WIND_UP = 0.75, SWING = 0.42, THEIR_REACH = 2.5;   // seconds with the arm back, the punch itself, metres
const CHASE_TIME = 14, CHASE_SPEED = 22, TRIES = 2;
const GIVE_UP = 256;                                     // leave him his run at the pond
const RAIL_BAIL = 0.3, JUMP_BAIL = 0.3;
const LOOKS = [
    { jacket: 0x7a3fb0, panel: 0x3a3d45, pants: 0x23262d, beanie: 0xffd21f, goggle: 0x19c3d6, deck: 0xffd21f },
    { jacket: 0x1f9e8f, panel: 0xe8e3d4, pants: 0xb59a6a, beanie: 0xd9512c, goggle: 0xff5a1f, deck: 0xff7ab0 },
    { jacket: 0xf2c21b, panel: 0x23262d, pants: 0x2f4fa0, beanie: 0x15161a, goggle: 0xe2231a, deck: 0x7fd0ff },
    { jacket: 0xe85a9b, panel: 0xf4f4f4, pants: 0x5a5f6b, beanie: 0x7bd63b, goggle: 0xb46bff, deck: 0x9be07a },
    { jacket: 0x2d6fd6, panel: 0xf2f2f2, pants: 0x8a2f2a, beanie: 0xf4f4f4, goggle: 0xffd21f, deck: 0xff9a5a },
    { jacket: 0xe9e6dc, panel: 0xd9512c, pants: 0x3f5a3a, beanie: 0x8a2f2a, goggle: 0x4be08a, deck: 0xc9a6ff },
];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function starGeometry() {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? 0.035 : 0.085; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    return new THREE.ShapeGeometry(s);
}

// Over the head of anyone who's coming for you.
let markMap = null;
function angryMark() {
    if (!markMap) {
        const c = document.createElement('canvas'), g = c.getContext('2d');
        c.width = c.height = 128;
        g.font = 'italic 900 124px Impact, "Arial Black", sans-serif';
        g.textAlign = 'center';
        g.lineWidth = 12; g.lineJoin = 'round';
        g.strokeStyle = '#15161a'; g.fillStyle = '#ff3b30';
        g.strokeText('!', 60, 112); g.fillText('!', 60, 112);
        markMap = new THREE.CanvasTexture(c);
        markMap.colorSpace = THREE.SRGBColorSpace;
    }
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: markMap, depthWrite: false }));
    m.visible = false;
    return m;
}

export class Crew {
    // hooks: { groundAt(x, z), normalAt(x, z, out), rails, spray(at, vel, n),
    //   onHit(who, how, down, first), onMad(who), onSwing(who), onTag(who, floored), onDodge(who) }
    constructor(scene, hooks) {
        this.hooks = hooks;
        this.debris = new Debris(scene);
        const star = starGeometry(), gold = new THREE.MeshBasicMaterial({ color: 0xffe14a, side: THREE.DoubleSide });
        this.list = CREW_SPOTS.map(([s, x, wander, line], i) => {
            const rider = new Rider(LOOKS[i % LOOKS.length]);
            scene.add(rider.root);
            const stars = new THREE.Group();
            for (let k = 0; k < 4; k++) stars.add(new THREE.Mesh(star, gold));
            stars.visible = false;
            scene.add(stars);
            const mark = angryMark();
            scene.add(mark);
            return { i, home: { s, x, wander }, line: line.map(f => typeof f === 'number' ? { rail: hooks.rails[f], s: -hooks.rails[f].a.z, x: hooks.rails[f].a.x } : { s: f[0], x: f[1] }), rider, stars, mark, from: { pose: clonePose(POSES.ride), p: new THREE.Vector3() }, stand: clonePose(POSES.ride), ragdoll: new Ragdoll(), pos: new THREE.Vector3(), vel: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0) };
        });
        this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._e = new THREE.Euler(); this._t = new THREE.Vector3(); this._a = new THREE.Vector3(); this._n = new THREE.Vector3();
        this.time = 0;
        this.reset();
    }

    // How many you've put down this run (some of them get up again).
    get downed() { return this.list.filter(c => c.hits > 0).length; }
    // Whoever has his arm back, about to swing at you.
    get threat() { return this.list.find(c => c.swing !== null && c.swing < WIND_UP) ?? null; }
    // The nearest one coming up behind you, and how far back.
    chaser(p) {
        let best = null, gap = 60;
        for (const c of this.list) {
            const d = c.pos.z - p.pos.z;
            if (c.mad && c.state === 'ride' && d > 3 && d < gap) { gap = d; best = c; }
        }
        return best && { who: best, gap };
    }

    reset() {
        this.debris.clear();
        this.riled = false;
        for (const c of this.list) {
            const { s, x } = c.home, r = c.rider;
            c.state = 'wait';
            c.pos.set(x, this.hooks.groundAt(x, -s), -s);
            c.vel.set(0, 0, 0);
            c.speed = c.vy = c.t = c.skid = 0;
            c.nextSkid = 0.8 + Math.random() * 1.5;
            c.skidSide = 1;
            c.pace = 6 + Math.random() * 2;
            c.ph = Math.random() * 6;
            c.yaw = (c.i % 2 ? 1 : -1) * 1.35;       // across the hill
            c.air = false;
            c.lean = 0;
            c.dir = 0;
            c.hits = 0;              // times you've floored him
            c.mad = c.out = false;
            c.asked = false;
            c.swing = null;          // seconds into a punch at you
            c.tries = c.madT = c.rest = 0;
            c.next = 0;              // what's next on his line
            c.trick = null;
            c.spin = 0;
            c.stars.visible = c.mark.visible = false;
            c.ragdoll.stop();
            this.hooks.normalAt(c.pos.x, c.pos.z, c.n);
            r.setGear(null);
            r.pose = clonePose(POSES.ride);
            r.settle();
            r.root.visible = true;
        }
    }

    // p: the Player.
    update(dt, p, awake = true) {
        this.time += dt;
        this.at = p.pos;
        this.debris.update(dt, (x, z) => this.hooks.groundAt(x, z));
        const up = p.state === 'ride' || p.state === 'air' || p.state === 'rail';
        for (const c of this.list) {
            const gap = -c.pos.z - p.s;
            c.rider.root.visible = Math.abs(gap) < 150;
            if (!c.rider.root.visible) { c.stars.visible = c.mark.visible = false; continue; }
            if (c.state === 'down') { this.stepDown(c, dt); continue; }
            if (c.state === 'wait' && awake && up && gap < WAKE && gap > -5) c.state = 'ride';
            if (c.state === 'getup') { this.stepUp(c, dt, up && !p.finished); this.show(c, dt); continue; }
            // Saw what you did to his mate.
            if (c.state === 'ride' && this.riled && !c.mad && !c.asked && c.i % 2 && gap < 26 && gap > 6) { c.asked = true; this.anger(c); }
            if (c.mad && (!up || p.finished || (c.madT += dt) > CHASE_TIME || (-c.pos.z > GIVE_UP && c.swing === null))) this.calm(c);
            if (c.state === 'rail') this.stepRail(c, dt);
            else if (c.state === 'ride' && c.mad) this.stepChase(c, dt, p);
            else if (c.state === 'ride') this.stepRide(c, dt);
            if (up && !p.finished && c.state !== 'down') this.meet(c, p);
            if (c.state !== 'down') this.show(c, dt);
        }
    }

    // Close enough to hit, or be hit by?
    meet(c, p) {
        const d = this._t.subVectors(c.pos, p.pos), flat = Math.hypot(d.x, d.z);
        if (Math.abs(d.y) > 1.9) return;
        const fall = Math.min(0, c.vy);          // up from the slope he's going down, not from level
        const swinging = p.punchT > 0.04 && p.punchT < 0.26;
        if (swinging && flat < REACH) {
            const dir = this._a.set(d.x, 0, d.z).normalize().multiplyScalar(5).addScaledVector(p.vel, 0.42);
            const how = c.swing !== null ? 'counter' : c.hits ? 'again' : p.state === 'air' ? 'flying' : p.state === 'rail' ? 'rail' : 'punch';
            this.floor(c, dir.setY(3.5 + fall), 7);
            this.struck(c, how);
        } else if (flat < BODY && Math.abs(d.y) < 1.3) {
            const dir = this._a.set(d.x, 0, d.z).normalize().multiplyScalar(4).addScaledVector(p.vel, 0.3);
            this.floor(c, dir.setY(1.8 + fall), 4);
            this.struck(c, 'crash');
        }
    }

    // You put him down.
    struck(c, how) {
        c.hits++;
        c.out = c.hits > 1;
        this.riled = true;
        this.hooks.onHit(c, how, this.downed, c.hits === 1);
    }

    anger(c) {
        c.mad = true;
        c.madT = c.tries = 0;
        c.rest = 0.3;
        c.side = 0;
        this.hooks.onMad(c);
    }
    calm(c) { c.mad = false; c.swing = null; c.mark.visible = false; c.speed = Math.min(c.speed, 12); }

    // The one a punch thrown now would go to.
    target(p) {
        let best = null, near = 4.5;
        for (const c of this.list) {
            const d = c.pos.distanceTo(p.pos);
            if (c.state !== 'down' && c.state !== 'getup' && d < near) { near = d; best = c; }
        }
        return best;
    }

    floor(c, vel, spin) {
        const r = c.rider;
        c.state = 'down';
        c.t = 0;
        c.lie = 1.5 + Math.random() * 0.7;
        c.mad = false;
        c.swing = c.trick = null;
        c.spin = 0;
        c.mark.visible = false;
        c.vel.copy(vel);
        const omega = new THREE.Vector3(vel.z, 0, -vel.x).normalize().multiplyScalar(-spin);
        c.ragdoll.start(r, c.pos, c.vel, omega);
        for (const [name, lift] of [['beanie', 4], ['goggles', 3]]) if (r.gear[name].visible && Math.random() < 0.65) {
            this.debris.spawn(r.gear[name], this._t.copy(vel).multiplyScalar(0.7).setY(lift + Math.random() * 2), 11);
            r.gear[name].visible = false;
        }
        r.root.quaternion.identity();
    }

    stepRide(c, dt) {
        const H = this.hooks, s = -c.pos.z;
        c.t += dt;
        // Now and then he loses his nerve and throws it sideways.
        c.nextSkid -= dt;
        if (c.nextSkid < 0) { c.skidT = 0.6 + Math.random() * 0.8; c.nextSkid = c.skidT + 1 + Math.random() * 2.2; c.skidSide = Math.random() < 0.5 ? -1 : 1; }
        c.skidT = Math.max(0, (c.skidT || 0) - dt);
        const stop = CREW_STOP - c.i * 2.2, ending = s > stop - 14;
        // The next thing on his line: straighten up and go for it.
        while (c.line[c.next] && s > c.line[c.next].s + 1.5) c.next++;
        const go = c.line[c.next], near = go && go.s - s < 24;
        const skidding = !c.air && (near ? go.s - s > 14 && c.skidT > 0 : c.skidT > 0 || ending);
        c.skid += ((skidding ? 1 : 0) - c.skid) * Math.min(1, 7 * dt);
        const want = ending ? Math.max(0, (stop - s) * 0.7) : skidding ? c.pace * 0.62 : near ? 9.5 : c.pace;
        c.speed += (want - c.speed) * Math.min(1, (ending ? 4 : 1.6) * dt);
        if (ending && c.speed < 0.3) { c.speed = 0; c.state = 'stopped'; }
        // Where to: his own wobbly line, round the mailboxes, off to the side at the end.
        let x = ending ? (c.i % 2 ? 1 : -1) * (12.5 + c.i * 0.8) : c.home.x + Math.sin(s / 8 + c.ph) * c.home.wander;
        if (near) x = go.x;
        for (const [ms, mx] of MAILBOXES) if (ms > s && ms < s + 9 && Math.abs(mx - x) < 1.3) x = mx + (x < mx ? -1.4 : 1.4);
        const head = Math.max(-0.8, Math.min(0.8, (c.pos.x - x) * 0.3));       // + is toward -x, like yaw
        c.lean += (head * 0.35 + c.skid * c.skidSide * 0.12 - c.lean) * Math.min(1, 5 * dt);
        if (!c.air) c.dir = (c.dir ?? 0) + (head - (c.dir ?? 0)) * Math.min(1, 3 * dt);
        c.yaw += wrap(c.dir + c.skid * c.skidSide * 1.25 - c.yaw) * Math.min(1, 9 * dt);
        c.vel.set(-Math.sin(c.dir) * c.speed, 0, -Math.cos(c.dir) * c.speed);
        const flew = c.air;
        this.glide(c, dt);
        const at = -c.pos.z;
        if (go?.rail && at >= go.s && at < go.s + 1.2 && Math.abs(c.pos.x - go.x) < 0.8) this.getOn(c, go.rail);
        else if (go && !go.rail && c.air && !flew && Math.abs(at - go.s) < 1.5) this.takeOff(c);
        if (c.trick) {
            c.trick.t += dt;
            c.spin = c.trick.spin * Math.min(1, c.trick.t / c.trick.air);
            if (!c.air) {
                const { bail } = c.trick;
                c.trick = null; c.spin = 0;
                if (bail) this.floor(c, this._a.copy(c.vel).multiplyScalar(0.8).setY(1.5), 6);
            }
        }
        if (c.state === 'ride' && skidding && c.speed > 2 && Math.random() < 0.7) H.spray(c.pos, c.vel, 4);
    }

    // Move him over the snow, or through the air.
    glide(c, dt) {
        const H = this.hooks, was = c.pos.y;
        c.pos.addScaledVector(c.vel, dt);
        const gy = H.groundAt(c.pos.x, c.pos.z), fly = was + c.vy * dt - 0.5 * G * dt * dt;
        if (gy > fly - 0.004) {
            if (c.air && c.vy < -3) H.spray(c.pos, c.vel, 14);
            c.air = false;
            c.pos.y = gy;
            c.vy = Math.min(5, (gy - was) / Math.max(dt, 1e-3));
        } else { c.air = true; c.pos.y = fly; c.vy -= G * dt; }
        c.n.lerp(c.air ? UP : H.normalAt(c.pos.x, c.pos.z, this._n), Math.min(1, 10 * dt)).normalize();
    }

    // Off a jump: a grab or a spin, and he may not be good enough for it.
    takeOff(c) {
        c.vy += 1.4;
        let air = 0.3;
        for (; air < 2.5; air += 0.05) {
            const y = c.pos.y + c.vy * air - 0.5 * G * air * air;
            if (y < this.hooks.groundAt(c.pos.x + c.vel.x * air, c.pos.z + c.vel.z * air)) break;
        }
        const bail = Math.random() < JUMP_BAIL, spins = Math.random() < 0.5;
        c.trick = { t: 0, air, bail, spin: spins ? (Math.random() < 0.5 ? 1 : -1) * Math.PI * (bail ? 1.4 : 2) : 0, grab: spins ? null : ['method', 'indy', 'stalefish'][Math.floor(Math.random() * 3)] };
    }

    getOn(c, r) {
        c.state = 'rail';
        c.rail = { r, t: 0, y: c.pos.y - r.a.y, x: c.pos.x - r.a.x, across: Math.random() < 0.5 ? 1.4 : 0, bail: Math.random() < RAIL_BAIL ? 0.35 + Math.random() * 0.45 : 2 };
        c.air = false;
        c.next++;
    }

    stepRail(c, dt) {
        const g = c.rail, r = g.r;
        c.t += dt;
        c.speed = Math.max(7, c.speed - 0.4 * dt);
        g.t += c.speed * dt / r.len;
        const d = railDir(r, Math.min(1, g.t), this._a);
        c.vel.copy(d).multiplyScalar(c.speed);
        c.dir = Math.atan2(-d.x, -d.z);
        c.yaw += wrap(c.dir + g.across - c.yaw) * Math.min(1, 9 * dt);
        const settle = Math.exp(-c.speed * g.t * r.len / 8);
        railAt(r, Math.min(1, g.t), c.pos);
        c.pos.x += g.x * settle; c.pos.y += Math.max(0, g.y) * settle;
        c.n.lerp(UP, Math.min(1, 10 * dt)).normalize();
        // Going... going...
        const slip = Math.max(0, 1 - Math.max(0, g.bail - g.t) / 0.18);
        c.lean = Math.sin(this.time * 9 + c.ph) * 0.08 + slip * 0.5;
        if (g.t > g.bail) return this.floor(c, this._a.copy(c.vel).multiplyScalar(0.85).setY(0.8).add(this._t.set(-2, 0, 0)), 5);
        if (g.t >= 1) { c.state = 'ride'; c.air = true; c.vy = c.vel.y + 0.8; }
    }

    // After you: alongside, then an arm goes back.
    stepChase(c, dt, p) {
        const H = this.hooks, d = this._t.subVectors(p.pos, c.pos), flat = Math.hypot(d.x, d.z);
        if (!c.side) c.side = Math.abs(d.x) > 0.6 ? -Math.sign(d.x) : c.i % 2 ? 1 : -1;
        if (Math.abs(p.pos.x + c.side * 2) > 19.5) c.side *= -1;
        const other = this.list.some(o => o !== c && o.swing !== null);
        const x = p.pos.x + c.side * (other ? 3.4 : c.swing !== null ? 1.6 : 1.9), z = p.pos.z + (other ? 1.5 : -0.5);
        // His speed plus whatever closes the gap.
        const want = this._a.set(p.vel.x + (x - c.pos.x) * 2.2, 0, p.vel.z + (z - c.pos.z) * 1.3);
        want.z = Math.min(-2, want.z);
        const ahead = -c.pos.z;
        for (const [ms, mx] of MAILBOXES) if (ms > ahead && ms < ahead + 7 && Math.abs(mx - c.pos.x) < 1.2) want.x += c.pos.x < mx ? -5 : 5;
        if (want.length() > CHASE_SPEED) want.setLength(CHASE_SPEED);
        c.vel.setY(0).lerp(want, 1 - Math.exp(-(c.air ? 1.5 : 5) * dt));
        c.speed = c.vel.length();
        c.dir = Math.atan2(-c.vel.x, -c.vel.z);
        c.yaw += wrap(c.dir - c.yaw) * Math.min(1, 9 * dt);
        c.lean += (Math.max(-0.5, Math.min(0.5, (c.vel.x - want.x) * 0.08)) - c.lean) * Math.min(1, 6 * dt);
        c.skid += -c.skid * Math.min(1, 7 * dt);
        this.glide(c, dt);
        c.pos.x = Math.max(-20, Math.min(20, c.pos.x));
        c.rest = Math.max(0, c.rest - dt);
        if (c.swing === null) {
            if (!other && !c.rest && !c.air && flat < THEIR_REACH && Math.abs(d.y) < 1 && p.state !== 'air') { c.swing = 0; H.onSwing(c); }
            return;
        }
        const was = c.swing, lands = WIND_UP + SWING * PUNCH_LANDS + 0.03;
        c.swing += dt;
        if (was < lands && c.swing >= lands) {
            const inReach = flat < THEIR_REACH + 0.2 && Math.abs(d.y) < 2.4;
            if (inReach && !p.ducking) {
                H.onTag(c, p.takePunch(Math.sign(d.x) || 1));
                c.tries = TRIES;
            } else if (inReach) c.whiff = true;        // nothing there: it takes him with it
            else c.tries++;
        }
        if (c.whiff && c.swing > lands + 0.12) {
            c.whiff = false;
            this.floor(c, this._a.copy(c.vel).multiplyScalar(0.7).add(this._t.set(-c.side * 1.5, 0, 0)).setY(1.2), 5);
            c.hits++;
            c.out = true;
            H.onDodge(c, this.downed, c.hits === 1);
        } else if (c.swing > WIND_UP + SWING) {
            c.swing = null;
            c.rest = 0.9;
            if (c.tries >= TRIES) this.calm(c);         // made his point, or run out of puff
        }
    }

    // Back on his feet: from however he was lying to standing.
    stepUp(c, dt, chase) {
        c.t += dt;
        c.speed = c.skid = c.lean = 0;
        c.stars.visible = false;
        if (c.t < GET_UP) return;
        c.state = 'ride';
        c.dir = 0;
        c.vy = 0;
        c.air = false;
        if (c.hits && chase && -c.pos.z < GIVE_UP) this.anger(c);
    }
    getUp(c) {
        const p = c.rider.pose, nose = this._t.set(0, 0, -1).applyQuaternion(this._q.set(...p.boardQ));
        c.state = 'getup';
        c.t = 0;
        blendPose(c.from.pose, p, p, 0);
        c.from.p.copy(c.rider.root.position);
        c.yaw = Math.atan2(-nose.x, -nose.z);          // the way his board lies
        c.pos.y = this.hooks.groundAt(c.pos.x, c.pos.z);
        this.hooks.normalAt(c.pos.x, c.pos.z, c.n);
        c.vel.set(0, 0, 0);
        c.ragdoll.stop();
        this.hooks.spray(c.pos, c.vel, 10);
    }

    stepDown(c, dt) {
        const g = this.hooks.groundAt, v = c.vel;
        c.t += dt;
        if (!c.out && c.t > c.lie && c.pos.y < g(c.pos.x, c.pos.z) + 0.3 && -c.pos.z < CREW_STOP) return this.getUp(c);
        if (c.t < 5) {
            const gy = g(c.pos.x, c.pos.z);
            v.y -= G * dt;
            if (c.pos.y <= gy + 0.05) {
                const n = this.hooks.normalAt(c.pos.x, c.pos.z, this._n), sp0 = v.dot(n);
                if (sp0 < 0) v.addScaledVector(n, -sp0);
                const sp = v.length();
                if (sp > 1e-3) v.multiplyScalar(Math.max(0, sp - (0.8 * G + 0.06 * sp * sp) * dt) / sp);
            }
            c.pos.addScaledVector(v, dt);
            if (Math.abs(c.pos.x) > 20.6) { c.pos.x = Math.sign(c.pos.x) * 20.6; v.x *= -0.3; }
            const y = g(c.pos.x, c.pos.z);
            if (c.pos.y < y) c.pos.y = y;
            c.ragdoll.step(dt, g, G, c.pos, v, c.pos.y <= y + 0.06);
            c.rider.root.position.copy(c.pos).addScaledVector(UP, 0.25);
            c.ragdoll.writePose(c.rider.pose, c.rider.root.position);
            c.rider.update(this.time);
        }
        // Seeing stars.
        c.stars.visible = c.t > 0.7;
        if (!c.stars.visible) return;
        c.rider.head.getWorldPosition(c.stars.position).y += 0.34;
        c.stars.children.forEach((m, k) => {
            const a = this.time * 4.2 + k * Math.PI / 2;
            m.position.set(Math.cos(a) * 0.3, Math.sin(a * 2) * 0.03, Math.sin(a) * 0.3);
            m.rotation.y = this.time * 3 + k;
        });
    }

    show(c, dt) {
        const r = c.rider, m = r.motion, moving = c.state === 'ride';
        r.root.position.copy(c.pos);
        r.root.quaternion.setFromUnitVectors(UP, c.n).multiply(this._q.setFromAxisAngle(UP, c.yaw + c.spin)).multiply(this._q.setFromAxisAngle(Z, c.lean));
        m.ground = c.air ? 0 : 1; m.air = c.air;
        m.look = (m.look || new THREE.Vector3()).set(c.vel.x, 0, c.vel.z).normalize();
        m.lookW = moving && c.speed > 1 ? 1 : 0;
        if (c.state === 'getup') return this.showUp(c);
        // Grabs it for the middle of the jump.
        const grab = c.trick?.grab && c.trick.t > 0.12 && c.trick.t < c.trick.air - 0.35 && GRABS[c.trick.grab][0];
        r.blendTo(POSES[c.state === 'rail' ? 'slide' : grab || (c.air ? 'air' : c.mad ? c.swing !== null ? 'ride' : 'tuck' : moving && c.skid > 0.4 ? 'brake' : 'ride')], grab ? 14 : 8, dt);
        c.mark.visible = c.mad;
        if (c.mad) {
            // The arm goes back and shakes there: that's your chance.
            const w = c.swing === null ? 0 : c.swing < WIND_UP ? PUNCH_LANDS * 0.98 * Math.min(1, c.swing / 0.2) : PUNCH_LANDS + (c.swing - WIND_UP) / SWING * (1 - PUNCH_LANDS);
            if (c.swing !== null) throwPunch(r, r.root, this._t.copy(this.at).setY(this.at.y + 1.35), w);
            const big = c.swing !== null && c.swing < WIND_UP ? 1.5 + 0.25 * Math.sin(this.time * 40) : 1;
            c.mark.scale.setScalar(0.6 * big);
            c.mark.position.copy(c.pos).y += 2.25 + 0.1 * big;
        }
        // Not very good at this: arms all over the place.
        if (moving && !c.mad && !grab) {
            const w = this.time * 5 + c.ph, k = (0.25 + c.skid * 0.6 + (c.air ? 0.6 : 0)) * Math.min(1, 10 * dt);
            r.pose.lHand[1] += Math.sin(w) * 0.5 * k; r.pose.rHand[1] += Math.cos(w * 1.13) * 0.5 * k;
            r.pose.lHand[0] += Math.cos(w * 0.8) * 0.2 * k;
        }
        r.update(this.time);
    }

    // Halfway between lying there and standing up.
    showUp(c) {
        const r = c.rider, k0 = Math.min(1, c.t / GET_UP), k = k0 * k0 * (3 - 2 * k0), to = c.stand, a = c.from.pose;
        blendPose(to, POSES.crouch, POSES.ride, k);
        const e = this._e, q = this._q;
        q.setFromEuler(e.set(...to.torso, 'YZX')).toArray(to.torsoQ);
        q.multiply(this._q2.setFromAxisAngle(UP, to.head[1] * 0.7)).toArray(to.headQ);
        q.setFromEuler(e.set(...to.boardRot, 'XYZ')).toArray(to.boardQ);
        to.rag = 1;
        blendPose(r.pose, a, to, k);
        for (const n of ['torsoQ', 'headQ', 'boardQ']) q.fromArray(a[n]).slerp(this._q2.fromArray(to[n]), k).toArray(r.pose[n]);
        if (k0 >= 1) r.pose = clonePose(POSES.ride);
        r.root.position.lerpVectors(c.from.p, c.pos, k);
        this._q2.copy(r.root.quaternion);
        r.root.quaternion.identity().slerp(this._q2, k);
        r.update(this.time);
    }

    // For the replay: only whoever was near enough to be in it.
    snapshot(at) {
        return this.list.map(c => c.pos.distanceTo(at) > 40 ? null
            : { p: c.rider.root.position.clone(), q: c.rider.root.quaternion.clone(), pose: clonePose(c.rider.pose) });
    }
    restore(a, t) {
        a?.forEach((o, i) => {
            const c = this.list[i];
            c.stars.visible = c.mark.visible = false;
            if (!o) return;
            c.rider.root.position.copy(o.p);
            c.rider.root.quaternion.copy(o.q);
            c.rider.pose = clonePose(o.pose);
            c.rider.update(t);
        });
    }
}
