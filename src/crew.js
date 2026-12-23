import * as THREE from 'three';
import { POSES, Rider, clonePose } from './rider.js';
import { Ragdoll } from './ragdoll.js';
import { Debris } from './debris.js';
import { CREW_SPOTS, CREW_STOP, MAILBOXES } from './warehouse.js';

// The other people in the park: six riders of mixed ability, skidding about in
// your way. They stand around until you come near, then push off and wobble
// down the hill. Punch them (Player.punch) or ride into them and they go over.
const G = 9.81, UP = new THREE.Vector3(0, 1, 0);
const WAKE = 44, REACH = 2.4, BODY = 0.8;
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

export class Crew {
    // hooks: { groundAt(x, z), normalAt(x, z, out), spray(at, vel, n), onHit(who, how, down) }
    constructor(scene, hooks) {
        this.hooks = hooks;
        this.debris = new Debris(scene);
        const star = starGeometry(), gold = new THREE.MeshBasicMaterial({ color: 0xffe14a, side: THREE.DoubleSide });
        this.list = CREW_SPOTS.map(([s, x, wander], i) => {
            const rider = new Rider(LOOKS[i % LOOKS.length]);
            scene.add(rider.root);
            const stars = new THREE.Group();
            for (let k = 0; k < 4; k++) stars.add(new THREE.Mesh(star, gold));
            stars.visible = false;
            scene.add(stars);
            return { i, home: { s, x, wander }, rider, stars, ragdoll: new Ragdoll(), pos: new THREE.Vector3(), vel: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0) };
        });
        this._q = new THREE.Quaternion(); this._t = new THREE.Vector3(); this._a = new THREE.Vector3(); this._n = new THREE.Vector3();
        this.time = 0;
        this.reset();
    }

    get downed() { return this.list.filter(c => c.state === 'down').length; }

    reset() {
        this.debris.clear();
        for (const c of this.list) {
            const { s, x } = c.home, r = c.rider;
            c.state = 'wait';
            c.pos.set(x, this.hooks.groundAt(x, -s), -s);
            c.vel.set(0, 0, 0);
            c.speed = c.vy = c.t = c.skid = 0;
            c.nextSkid = 0.8 + Math.random() * 1.5;
            c.skidSide = 1;
            c.pace = 7.5 + Math.random() * 2.5;
            c.ph = Math.random() * 6;
            c.yaw = (c.i % 2 ? 1 : -1) * 1.35;       // across the hill
            c.air = false;
            c.lean = 0;
            c.stars.visible = false;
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
        this.debris.update(dt, (x, z) => this.hooks.groundAt(x, z));
        const up = p.state === 'ride' || p.state === 'air' || p.state === 'rail';
        for (const c of this.list) {
            const gap = -c.pos.z - p.s;
            c.rider.root.visible = Math.abs(gap) < 150;
            if (!c.rider.root.visible) { c.stars.visible = false; continue; }
            if (c.state === 'down') { this.stepDown(c, dt); continue; }
            if (c.state === 'wait' && awake && up && gap < WAKE && gap > -5) c.state = 'ride';
            if (c.state === 'ride') this.stepRide(c, dt);
            if (up && !p.finished) this.meet(c, p);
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
            this.floor(c, dir.setY(3.5 + fall), 7);
            this.hooks.onHit(c, p.state === 'air' ? 'flying' : p.state === 'rail' ? 'rail' : 'punch', this.downed);
        } else if (flat < BODY && Math.abs(d.y) < 1.3) {
            const dir = this._a.set(d.x, 0, d.z).normalize().multiplyScalar(4).addScaledVector(p.vel, 0.3);
            this.floor(c, dir.setY(1.8 + fall), 4);
            this.hooks.onHit(c, 'crash', this.downed);
        }
    }

    // The one a punch thrown now would go to.
    target(p) {
        let best = null, near = 4.5;
        for (const c of this.list) {
            const d = c.pos.distanceTo(p.pos);
            if (c.state !== 'down' && d < near) { near = d; best = c; }
        }
        return best;
    }

    floor(c, vel, spin) {
        const r = c.rider;
        c.state = 'down';
        c.t = 0;
        c.vel.copy(vel);
        const omega = new THREE.Vector3(vel.z, 0, -vel.x).normalize().multiplyScalar(-spin);
        c.ragdoll.start(r, c.pos, c.vel, omega);
        for (const [name, lift] of [['beanie', 4], ['goggles', 3]]) if (Math.random() < 0.65) {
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
        const skidding = !c.air && (c.skidT > 0 || ending);
        c.skid += ((skidding ? 1 : 0) - c.skid) * Math.min(1, 7 * dt);
        const want = ending ? Math.max(0, (stop - s) * 0.7) : skidding ? c.pace * 0.62 : c.pace;
        c.speed += (want - c.speed) * Math.min(1, (ending ? 4 : 1.6) * dt);
        if (ending && c.speed < 0.3) { c.speed = 0; c.state = 'stopped'; }
        // Where to: his own wobbly line, round the mailboxes, off to the side at the end.
        let x = ending ? (c.i % 2 ? 1 : -1) * (12.5 + c.i * 0.8) : c.home.x + Math.sin(s / 8 + c.ph) * c.home.wander;
        for (const [ms, mx] of MAILBOXES) if (ms > s && ms < s + 9 && Math.abs(mx - x) < 1.3) x = mx + (x < mx ? -1.4 : 1.4);
        const head = Math.max(-0.8, Math.min(0.8, (c.pos.x - x) * 0.3));       // + is toward -x, like yaw
        c.lean += (head * 0.35 + c.skid * c.skidSide * 0.12 - c.lean) * Math.min(1, 5 * dt);
        if (!c.air) c.dir = (c.dir ?? 0) + (head - (c.dir ?? 0)) * Math.min(1, 3 * dt);
        c.yaw += wrap(c.dir + c.skid * c.skidSide * 1.25 - c.yaw) * Math.min(1, 9 * dt);
        c.vel.set(-Math.sin(c.dir) * c.speed, 0, -Math.cos(c.dir) * c.speed);
        const was = c.pos.y;
        c.pos.addScaledVector(c.vel, dt);
        const gy = H.groundAt(c.pos.x, c.pos.z), fly = was + c.vy * dt - 0.5 * G * dt * dt;
        if (gy > fly - 0.004) {
            if (c.air && c.vy < -3) H.spray(c.pos, c.vel, 14);
            c.air = false;
            c.pos.y = gy;
            c.vy = Math.min(5, (gy - was) / Math.max(dt, 1e-3));
        } else { c.air = true; c.pos.y = fly; c.vy -= G * dt; }
        c.n.lerp(c.air ? UP : H.normalAt(c.pos.x, c.pos.z, this._n), Math.min(1, 10 * dt)).normalize();
        if (skidding && c.speed > 2 && Math.random() < 0.7) H.spray(c.pos, c.vel, 4);
    }

    stepDown(c, dt) {
        const g = this.hooks.groundAt, v = c.vel;
        c.t += dt;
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
        r.root.quaternion.setFromUnitVectors(UP, c.n).multiply(this._q.setFromAxisAngle(UP, c.yaw)).multiply(this._q.setFromAxisAngle(this._a.set(0, 0, 1), c.lean));
        m.ground = c.air ? 0 : 1; m.air = c.air;
        m.look = (m.look || new THREE.Vector3()).set(c.vel.x, 0, c.vel.z).normalize();
        m.lookW = moving && c.speed > 1 ? 1 : 0;
        r.blendTo(POSES[c.air ? 'air' : moving && c.skid > 0.4 ? 'brake' : 'ride'], 8, dt);
        // Not very good at this: arms all over the place.
        if (moving) {
            const w = this.time * 5 + c.ph, k = (0.25 + c.skid * 0.6 + (c.air ? 0.6 : 0)) * Math.min(1, 10 * dt);
            r.pose.lHand[1] += Math.sin(w) * 0.5 * k; r.pose.rHand[1] += Math.cos(w * 1.13) * 0.5 * k;
            r.pose.lHand[0] += Math.cos(w * 0.8) * 0.2 * k;
        }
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
            c.stars.visible = false;
            if (!o) return;
            c.rider.root.position.copy(o.p);
            c.rider.root.quaternion.copy(o.q);
            c.rider.pose = clonePose(o.pose);
            c.rider.update(t);
        });
    }
}
