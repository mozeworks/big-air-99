import * as THREE from 'three';

// Deer along the edges of the run. They graze, look up and watch you go by,
// and bolt into the trees if you come close. Purely scenery: you can't hit one.
const COAT = 0x8a5a34, COAT_DARK = 0x5e3b22, BELLY = 0xc9a67c, WHITE = 0xf4efe6, BLACK = 0x17110d, ANTLER = 0xd8c4a0;

// Where the groups stand (s downhill, jittered each run).
const GROUPS = [48, 135, 220, 305, 390, 475, 560, 612];
const JITTER = 14;
const NOTICE = 48;                 // they look up from grazing (m)
const SPOOK = 9, SPOOK_SPEED = 0.35; // bolt inside this far, plus this per m/s you're doing
const RUN = 14, RUN_ACCEL = 28;    // quick off the mark (m/s, m/s²)
const GONE_X = 58;                 // this far out they're lost in the trees

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

// Boxes baked into one mesh with per-vertex colours: [w, h, d, x, y, z, colour, tilt].
function boxes(list) {
    const pos = [], col = [], c = new THREE.Color();
    for (const [w, h, d, x, y, z, colour, tilt = 0, roll = 0] of list) {
        const g = new THREE.BoxGeometry(w, h, d).rotateX(tilt).rotateZ(roll).translate(x, y, z).toNonIndexed();
        c.set(colour);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); col.push(c.r, c.g, c.b); }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.computeVertexNormals();
    return out;
}

const HEAD = [
    [0.2, 0.62, 0.22, 0, 0.24, 0.12, COAT, 0.45],            // neck
    [0.2, 0.22, 0.3, 0, 0.58, 0.32, COAT],                   // skull
    [0.13, 0.13, 0.24, 0, 0.54, 0.55, COAT_DARK],            // muzzle
    [0.1, 0.08, 0.05, 0, 0.56, 0.68, BLACK],                 // nose
    [0.22, 0.05, 0.06, 0, 0.62, 0.4, BLACK],                 // eyes
    [0.2, 0.09, 0.05, -0.18, 0.72, 0.22, COAT_DARK, 0, -0.5], // ears
    [0.2, 0.09, 0.05, 0.18, 0.72, 0.22, COAT_DARK, 0, 0.5],
];
const ANTLERS = [-1, 1].flatMap(k => [
    [0.05, 0.42, 0.05, k * 0.16, 0.88, 0.24, ANTLER, 0, -k * 0.5],
    [0.05, 0.28, 0.05, k * 0.25, 1.14, 0.28, ANTLER, 0.3],
    [0.05, 0.24, 0.05, k * 0.2, 0.96, 0.36, ANTLER, 0.9],
]);

let parts = null;
function geometry() {
    return parts ??= {
        body: boxes([
            [0.38, 0.42, 1.0, 0, 1.0, 0, COAT],
            [0.3, 0.06, 0.8, 0, 0.78, 0, BELLY],
            [0.3, 0.34, 0.05, 0, 0.98, -0.51, WHITE],        // rump
        ]),
        doe: boxes(HEAD),
        buck: boxes([...HEAD, ...ANTLERS]),
        // A little longer than the body is high, so they stand in the snow on a slope.
        leg: boxes([[0.13, 0.4, 0.16, 0, -0.16, 0, COAT], [0.08, 0.62, 0.09, 0, -0.62, 0, COAT_DARK]]),
        tail: boxes([[0.14, 0.28, 0.06, 0, -0.12, 0, COAT], [0.16, 0.28, 0.04, 0, -0.12, 0.04, WHITE]]),
        mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    };
}

class Deer {
    constructor(scene) {
        const g = geometry(), mesh = geo => new THREE.Mesh(geo, g.mat);
        this.root = new THREE.Group();
        this.root.rotation.order = 'YXZ';
        this.head = mesh(g.doe);
        this.head.position.set(0, 1.08, 0.42);
        this.head.rotation.order = 'YXZ';
        this.tail = mesh(g.tail);
        this.tail.position.set(0, 1.14, -0.54);
        this.legs = [[-0.13, 0.38], [0.13, 0.38], [-0.13, -0.4], [0.13, -0.4]].map(([x, z]) => {
            const leg = mesh(g.leg);
            leg.position.set(x, 0.86, z);
            return leg;
        });
        this.root.add(mesh(g.body), this.head, this.tail, ...this.legs);
        this.root.visible = false;
        scene.add(this.root);
        this.pos = new THREE.Vector3();
    }

    place(x, y, z, side, group) {
        this.pos.set(x, y, z);
        this.side = side;
        this.group = group;
        this.state = 'watch';
        this.out = false;             // run off for good
        const buck = Math.random() < 0.35;
        this.head.geometry = geometry()[buck ? 'buck' : 'doe'];
        this.root.scale.setScalar(buck ? 1.2 : 0.95 + Math.random() * 0.15);
        this.yaw = -side * Math.PI / 2 + (Math.random() - 0.5) * 1.8;   // facing the run, more or less
        this.t = Math.random() * 20;
        this.nerve = 0.85 + Math.random() * 0.4;
        this.speed = this.phase = this.hop = this.pitch = this.look = 0;
        this.neck = 1.9;
        this.flag = 0;
        this.delay = 0;
        this.pose();
    }

    pose() {
        const r = this.root, run = Math.min(1, this.speed / 6);
        r.visible = !this.out;
        r.position.copy(this.pos);
        r.position.y += this.hop;
        r.rotation.set(this.pitch, this.yaw, 0);
        this.head.rotation.set(this.neck, this.look, 0);
        this.tail.rotation.x = this.flag * 2.5;      // up like a white flag when it bolts
        // Bounding: front legs reach as the hind legs push.
        const swing = Math.cos(this.phase) * 0.95 * run;
        this.legs.forEach((leg, i) => { leg.rotation.x = (i < 2 ? -1 : 1) * swing + (i % 2 ? 0.1 : -0.1) * run; });
    }
}

export class Herd {
    // course: { inBranches, treeNear }; ok(x, s): may a deer stand here?
    constructor(scene, heightAt, course, halfWidth, ok = () => true) {
        Object.assign(this, { scene, heightAt, course, halfWidth, ok });
        this.deer = [];
        this.onBolt = null;           // (deer) the first of a group to run
        this.onHoof = null;           // (position) landing from a bound
        this.reset();
    }

    // A fresh lot of deer for each run.
    reset() {
        let n = 0;
        GROUPS.forEach((at, group) => {
            const side = Math.random() < 0.62 ? 1 : -1;
            const s = at + (Math.random() - 0.5) * 2 * JITTER;
            const spots = this.spots(s, side, 1 + Math.floor(Math.random() * 3));
            for (const [x, z] of spots.length ? spots : this.spots(s, -side, 2)) {
                const d = this.deer[n] ??= new Deer(this.scene);
                d.place(x, this.heightAt(x, z), z, Math.sign(x), group);
                n++;
            }
        });
        for (const d of this.deer.splice(n)) this.scene.remove(d.root);
    }

    // Up to `count` open spots near s, just off the side of the run.
    spots(s, side, count) {
        const found = [];
        for (let i = 0; i < 60 && found.length < count; i++) {
            const x = side * (this.halfWidth + 2.2 + Math.random() * (side > 0 ? 4.5 : 1.6));
            const z = -(s + (Math.random() - 0.5) * 11);
            if (!this.ok(x, -z) || this.course.inBranches(x, z, 0.5)) continue;
            if (found.some(([a, b]) => Math.hypot(a - x, b - z) < 2)) continue;
            found.push([x, z]);
        }
        return found;
    }

    // `slide`: how far down the run an avalanche has got, if there is one.
    update(dt, rider, riderSpeed, slide = -Infinity) {
        for (const d of this.deer) {
            if (d.out) continue;
            d.t += dt;
            const dx = rider.x - d.pos.x, dz = rider.z - d.pos.z, dist = Math.hypot(dx, dz);
            if (d.state === 'watch') {
                const spook = (SPOOK + riderSpeed * SPOOK_SPEED) * d.nerve;
                if (dist < spook || -d.pos.z < slide + 40) this.bolt(d);
                else this.watch(d, dt, dist, Math.atan2(dx, dz));
            } else if ((d.delay -= dt) <= 0) this.run(d, dt, dx, dz, dist);
            if (-d.pos.z < slide - 3) d.out = true;      // lost in the cloud
            d.pose();
        }
    }

    // One goes, they all go.
    bolt(first) {
        for (const d of this.deer) {
            if (d.group !== first.group || d.state !== 'watch') continue;
            d.state = 'run';
            d.delay = d === first ? 0 : 0.08 + Math.random() * 0.25;
            d.heading = null;
        }
        this.onBolt?.(first);
    }

    watch(d, dt, dist, toward) {
        const near = dist < NOTICE;
        // Nose in the snow, up for a look round now and then; head up and
        // following you once you're near.
        const grazing = !near && Math.sin(d.t * 0.45) > -0.35;
        d.neck = approach(d.neck, grazing ? 1.75 + Math.sin(d.t * 5) * 0.05 : near ? -0.08 : 0.1, near ? 7 : 3, dt);
        const turn = wrap(toward - d.yaw);
        d.look = approach(d.look, near ? Math.max(-1.3, Math.min(1.3, turn)) : 0, 6, dt);
        // Shuffle round if you're behind it.
        if (near && Math.abs(turn) > 1.3) d.yaw += Math.sign(turn) * Math.min(Math.abs(turn) - 1.3, 2.2 * dt);
        d.pitch = this.slope(d);
        d.flag = Math.max(0, Math.sin(d.t * 1.3) - 0.9) * 4 * Math.abs(Math.sin(d.t * 14));   // tail flick
    }

    run(d, dt, dx, dz, dist) {
        // Away from the rider, and off into the trees.
        const k = dist || 1;
        const want = Math.atan2(-dx / k + d.side * 1.3, -dz / k);
        const goal = this.clearHeading(d, want);
        d.heading = d.heading === null ? goal : d.heading + wrap(goal - d.heading) * (1 - Math.exp(-9 * dt));
        d.yaw += wrap(d.heading - d.yaw) * (1 - Math.exp(-14 * dt));
        d.speed = Math.min(RUN, d.speed + RUN_ACCEL * dt);
        d.pos.x += Math.sin(d.heading) * d.speed * dt;
        d.pos.z += Math.cos(d.heading) * d.speed * dt;
        d.pos.y = this.heightAt(d.pos.x, d.pos.z);

        const before = Math.floor(d.phase / Math.PI);
        d.phase += 8.5 * dt;
        if (Math.floor(d.phase / Math.PI) !== before) this.onHoof?.(d.pos);
        const up = Math.min(1, d.speed / 8);
        d.hop = Math.abs(Math.sin(d.phase)) * 0.6 * up;
        // Nose up leaving the snow, down coming back to it.
        const rise = Math.sign(Math.sin(d.phase)) * Math.cos(d.phase);
        d.pitch = approach(d.pitch, this.slope(d) - rise * 0.22 * up, 20, dt);
        d.neck = approach(d.neck, 0.15, 12, dt);
        d.look = approach(d.look, 0, 12, dt);
        d.flag = approach(d.flag, 1, 14, dt);
        if (Math.abs(d.pos.x) > GONE_X) d.out = true;
    }

    // Body pitch that lays it along the hill, front feet to back.
    slope(d) {
        const x = Math.sin(d.yaw) * 0.4, z = Math.cos(d.yaw) * 0.4;
        return -Math.atan2(this.heightAt(d.pos.x + x, d.pos.z + z) - this.heightAt(d.pos.x - x, d.pos.z - z), 0.8);
    }

    // The heading nearest `want` with no tree trunk in the next few metres.
    clearHeading(d, want) {
        let best = want, far = -1;
        for (const off of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1]) {
            const a = want + off;
            let m = 1;
            for (; m < 7; m += 1) {
                const x = d.pos.x + Math.sin(a) * m, z = d.pos.z + Math.cos(a) * m;
                if (this.course.treeNear(x, d.pos.y, z)) break;
            }
            if (m > far) { far = m; best = a; }
            if (m >= 7) break;
        }
        return best;
    }

    // For the replay.
    snapshot() {
        return this.deer.map(d => [d.pos.x, d.pos.y, d.pos.z, d.yaw, d.pitch, d.hop, d.neck, d.look, d.flag, d.phase, d.speed, d.out]);
    }

    restore(s) {
        this.deer.forEach((d, i) => {
            if (!s[i]) return;
            let x, y, z;
            [x, y, z, d.yaw, d.pitch, d.hop, d.neck, d.look, d.flag, d.phase, d.speed, d.out] = s[i];
            d.pos.set(x, y, z);
            d.pose();
        });
    }
}
