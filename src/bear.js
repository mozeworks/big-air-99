import * as THREE from 'three';

// A chunky low-poly bear that guards the out-of-bounds. It charges in on all
// fours, rears up and swipes. Root faces +Z; the body sits on its own group so
// it can rear up without moving the feet.
const REACH = 1.1;   // it stops this far short: a swipe away, not on top of you
const FUR = 0x4a2f1c, FUR_DARK = 0x2e1d11, SNOUT = 0x8a6a4a;
// Points on the body (y, z) that can touch the snow as it goes over.
const DEAD_PTS = [[0.525, -0.8], [0.525, 0.8], [1.375, -0.8], [1.375, 0.8], [1.6, 0.35], [0.97, 1.23], [1.53, 1.23], [0.97, 0.67]];
const mat = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });

export class Bear {
    constructor(scene) {
        this.root = new THREE.Group();
        this.body = new THREE.Group();
        this.root.add(this.body);

        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.85, 1.6), mat(FUR));
        torso.position.set(0, 0.95, 0);
        const hump = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.3, 0.6), mat(FUR));
        hump.position.set(0, 1.45, 0.35);
        const head = new THREE.Group();
        head.position.set(0, 1.25, 0.95);
        const skull = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.55), mat(FUR));
        const snout = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.32), mat(SNOUT));
        snout.position.set(0, -0.08, 0.38);
        const nose = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.06), mat(0x111111));
        nose.position.set(0, -0.02, 0.56);
        const earGeo = new THREE.BoxGeometry(0.16, 0.16, 0.08);
        const earL = new THREE.Mesh(earGeo, mat(FUR_DARK)); earL.position.set(-0.22, 0.32, -0.05);
        const earR = earL.clone(); earR.position.x = 0.22;
        head.add(skull, snout, nose, earL, earR);
        this.head = head;
        this.body.add(torso, hump, head);

        // Legs pivot at the shoulder/hip so they can swing.
        const legGeo = new THREE.BoxGeometry(0.28, 0.8, 0.32).translate(0, -0.4, 0);
        this.legs = [[-0.3, 0.6], [0.3, 0.6], [-0.3, -0.6], [0.3, -0.6]].map(([x, z]) => {
            const leg = new THREE.Mesh(legGeo, mat(FUR_DARK));
            leg.position.set(x, 0.8, z);
            this.body.add(leg);
            return leg;
        });
        this.root.visible = false;
        scene.add(this.root);
        this.t = 0;
        this.active = false;
        this.fleeing = false;
        this.dying = false;
        this.away = new THREE.Vector3();
    }

    // Start a charge from `from` toward a moving target. Returns nothing; call
    // update() each frame with the target's position until it reports a hit.
    charge(from, duration = 1.1) {
        this.root.position.copy(from);
        this.start = from.clone();
        this.duration = duration;
        this.t = 0;
        this.active = true;
        this.fleeing = false;
        this.dying = false;
        this.body.rotation.z = this.head.rotation.z = 0;
        this.root.visible = true;
    }

    // Returns true on the frame the bear reaches its target.
    update(dt, target, groundAt) {
        if (!this.active) return false;
        this.t += dt;
        const k = Math.min(1, this.t / this.duration);
        const e = k * k * (3 - 2 * k);
        const p = this.root.position;
        const sx = target.x - this.start.x, sz = target.z - this.start.z;
        const d = Math.hypot(sx, sz) || 1;
        const go = e * Math.max(0, d - REACH) / d;
        p.x = this.start.x + sx * go;
        p.z = this.start.z + sz * go;
        p.y = groundAt(p.x, p.z);
        const dx = target.x - p.x, dz = target.z - p.z;
        if (dx * dx + dz * dz > 0.01) this.root.rotation.y = Math.atan2(dx, dz);
        // Galloping legs, then rear up for the last stretch.
        const gallop = Math.sin(this.t * 18);
        this.legs.forEach((leg, i) => { leg.rotation.x = (i % 2 ? 1 : -1) * gallop * 0.7 * (1 - k); });
        this.body.rotation.x = -Math.max(0, (k - 0.7) / 0.3) * 0.9;
        this.head.rotation.x = Math.sin(this.t * 9) * 0.15;
        return k >= 1;
    }

    // Freeze in the reared-up pose (used while the crash plays out).
    hold() { this.active = false; }

    // Reared up with its paws on the rider. `g` is the fight: which way the
    // bear is from him, how close he is to getting loose, and how recently
    // he landed one (it rocks back).
    wrestle(dt, target, g, groundAt) {
        this.t += dt;
        // Reared up a board's length off, clawing at him; each hit knocks it back a step.
        const p = this.root.position, near = 0.95 + g.hit * 0.25;
        const reach = REACH + (near - REACH) * Math.min(1, g.t / 0.25);
        p.x = target.x + g.dir.x * reach;
        p.z = target.z + g.dir.z * reach;
        // Level with him on a steep side slope, not towering over or below.
        p.y = Math.min(target.y + 0.25, Math.max(target.y - 0.25, groundAt(p.x, p.z)));
        this.root.rotation.y = Math.atan2(-g.dir.x, -g.dir.z) + Math.sin(this.t * 7) * 0.12;
        this.root.rotation.z = 0;
        // Groggier the closer he is to beating it: it sways and its head lolls.
        const daze = g.meter;
        this.body.rotation.x = -0.9 - g.hit * 0.35 + Math.sin(this.t * 11) * 0.06;
        this.body.rotation.z = Math.sin(this.t * 3) * 0.12 * daze + g.hit * 0.25 * (this.side = g.hit > 0.95 ? -(this.side || 1) : (this.side || 1));
        this.head.rotation.x = Math.sin(this.t * 14) * 0.3 * (1 - g.hit) + g.hit * 0.7;
        this.head.rotation.z = g.hit * 0.6 * this.side + Math.sin(this.t * 4) * 0.3 * daze;
        this.legs[0].rotation.x = -0.7 + Math.sin(this.t * 13) * 0.5;
        this.legs[1].rotation.x = -0.7 - Math.sin(this.t * 13) * 0.5;
    }

    // Clobbered: topples over backwards (away from him, along `dir`) and stays down.
    die(dir) {
        this.active = false;
        this.fleeing = false;
        this.dying = true;
        this.t = 0;
        this.away.copy(dir);
        this.root.rotation.y = Math.atan2(-dir.x, -dir.z);
        this.fallFrom = this.body.rotation.x;
    }

    stepDie(dt, groundAt) {
        this.t += dt;
        const p = this.root.position;
        // A stagger back, then down flat on its back with a bounce.
        const k = Math.min(1, this.t / 0.7), fall = k * k;
        const bounce = this.t > 0.7 ? Math.exp(-(this.t - 0.7) * 7) * Math.abs(Math.sin((this.t - 0.7) * 18)) * 0.12 : 0;
        p.addScaledVector(this.away, Math.max(0, 1.4 - this.t * 2) * dt);
        // Pitching on back past upright to flat on its back, belly up: lift
        // it so its lowest point (body box, head, hump) rests on the snow.
        const ang = this.fallFrom + (-Math.PI - this.fallFrom) * fall + bounce;
        const c = Math.cos(ang), sn = Math.sin(ang);
        let low = 0;
        for (const [y, z] of DEAD_PTS) low = Math.min(low, y * c - z * sn);
        p.y = groundAt(p.x, p.z) - low;
        this.body.rotation.x = ang;
        this.body.rotation.z *= Math.exp(-6 * dt);
        this.head.rotation.x = 0.4 * fall;
        this.head.rotation.z = 0.7 * fall;
        // Legs go stiff in the air.
        this.legs.forEach((leg, i) => { leg.rotation.x += ((i < 2 ? -0.5 : 0.4) + (i % 2 ? 0.15 : -0.15) - leg.rotation.x) * Math.min(1, 8 * dt); });
        if (this.t > 12) this.hide();
    }

    // Had enough: turn round and run off the way `dir` points.
    flee(dir) {
        this.active = false;
        this.fleeing = true;
        this.t = 0;
        this.away.copy(dir);
    }

    stepFlee(dt, groundAt) {
        this.t += dt;
        const p = this.root.position;
        p.addScaledVector(this.away, Math.min(11, this.t * 16) * dt);
        p.y = groundAt(p.x, p.z);
        const turn = Math.atan2(this.away.x, this.away.z) - this.root.rotation.y;
        this.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, 9 * dt);
        this.body.rotation.x *= Math.exp(-8 * dt);
        this.head.rotation.x = 0.2;
        const gallop = Math.sin(this.t * 20);
        this.legs.forEach((leg, i) => { leg.rotation.x = (i % 2 ? 1 : -1) * gallop * 0.8; });
        if (this.t > 3) this.hide();
    }

    hide() {
        this.active = false;
        this.fleeing = false;
        this.dying = false;
        this.body.rotation.z = this.head.rotation.z = 0;
        this.root.visible = false;
    }

    snapshot() {
        return { visible: this.root.visible, pos: this.root.position.clone(), rotY: this.root.rotation.y, bodyX: this.body.rotation.x,
            headX: this.head.rotation.x, bodyZ: this.body.rotation.z, headZ: this.head.rotation.z, legs: this.legs.map(l => l.rotation.x) };
    }

    restore(s) {
        this.root.visible = s.visible;
        this.root.position.copy(s.pos);
        this.root.rotation.y = s.rotY;
        this.body.rotation.x = s.bodyX;
        this.head.rotation.x = s.headX;
        this.body.rotation.z = s.bodyZ || 0;
        this.head.rotation.z = s.headZ || 0;
        this.legs.forEach((l, i) => { l.rotation.x = s.legs[i]; });
    }
}
