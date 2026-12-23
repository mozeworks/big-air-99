import * as THREE from 'three';
import { loft, ball } from './fans.js';

// The snowy owl that hunts the redwoods. Every so often on the powder run it
// comes over your shoulder screaming, drops to the snow just ahead of you,
// drags its talons through it, looks back at you and climbs off into the trees.
const WHITE = new THREE.Color(0xf7f8fb), BAR = new THREE.Color(0x2e2c31), CREAM = new THREE.Color(0xe9e2d4);
const SIZE = 2.3;                       // bigger than life: you're only passing it for a few seconds
const FIRST = [7, 14], AGAIN = [20, 38]; // seconds of riding before the first one, and between the rest
const START = 45;                       // not before he's dropped in
const LOW = 1.6;                        // closest it lets the snow get

// Its flight, relative to him: [seconds, to its side, up, ahead].
const PATH = [
    [0, 10, 12, -20], [0.8, 6, 6.8, -8], [1.5, 4, 4.2, 0], [2.3, 3.2, 3, 3.6], [3.1, 2.9, LOW, 5.6], [3.9, 1.6, 3.4, 6.8],
    [4.8, -2.8, 5.4, 9], [6, -10, 11, 15], [7.4, -26, 22, 26],
];
const LEAVES = PATH[PATH.length - 1][0];

const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
function colour(g, fn) {
    const p = g.attributes.position, col = [], v = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { fn(v.fromBufferAttribute(p, i), c); col.push(c.r, c.g, c.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
}

// One flight feather lying back along -z from its root: rounded, cupped a
// little, with the odd grey bar across it.
function feather(len, wide, bars) {
    const pos = [], col = [], ROWS = 12, c = new THREE.Color();
    const row = i => {
        const u = i / ROWS, w = wide * (0.45 + 0.55 * Math.min(1, u * 3)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.72) / 0.28) ** 2));
        return [[-w, -0.012 * u, -u * len], [0, 0.01, -u * len], [w, -0.012 * u, -u * len]];
    };
    for (let i = 0; i < ROWS; i++) {
        const a = row(i), b = row(i + 1);
        c.copy(WHITE).lerp(BAR, bars && i > 2 && i % 3 === 1 ? 0.85 : 0);
        for (const k of [0, 1]) for (const p of [a[k], b[k], b[k + 1], a[k], b[k + 1], a[k + 1]]) { pos.push(...p); col.push(c.r, c.g, c.b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
}

function merged(list) {
    const pos = [], col = [];
    for (let g of list) {
        if (g.index) g = g.toNonIndexed();
        for (const v of g.attributes.position.array) pos.push(v);
        for (const v of g.attributes.color.array) col.push(v);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.computeVertexNormals();
    return new THREE.Mesh(out, mat);
}

// Flecked like a young one: rows of small grey chevrons.
const flecked = amount => (v, c) => {
    const row = Math.sin(v.z * 95), cell = Math.sin(v.x * 80 + (Math.floor(v.z * 95 / Math.PI) % 2) * 1.6);
    c.copy(WHITE).lerp(BAR, row > 0.6 && cell > 0.35 ? amount : 0);
};
const lying = g => g.rotateX(Math.PI / 2);

// Faces +z, wings out along x. Wingspan about 1.6 before SIZE.
export function buildOwl() {
    const root = new THREE.Group(), smooth = g => new THREE.Mesh(g, mat);
    root.rotation.order = 'YXZ';
    root.add(smooth(colour(lying(loft([
        [-0.3, 0.01, 0.01, 0.01, 0], [-0.24, 0.05, 0.035, 0.035, 0], [-0.1, 0.095, 0.085, 0.075, 0], [0.05, 0.115, 0.11, 0.09, 0], [0.16, 0.1, 0.095, 0.085, 0], [0.24, 0.07, 0.07, 0.07, 0], [0.27, 0.01, 0.01, 0.01, 0],
    ], { rows: 40, sides: 30 })), flecked(0.85))));

    const head = new THREE.Group();
    head.position.set(0, 0.035, 0.25);
    const skull = new THREE.SphereGeometry(0.105, 26, 20);
    skull.scale(1.06, 0.98, 0.95);
    head.add(smooth(colour(skull, (v, c) => v.z > 0.03 ? c.copy(WHITE) : flecked(0.45)(v, c))));
    const lam = color => new THREE.MeshLambertMaterial({ color }), shiny = color => new THREE.MeshPhongMaterial({ color, specular: 0xffffff, shininess: 90 });
    for (const s of [-1, 1]) {
        head.add(ball(0.05, lam(CREAM), s * 0.042, 0.008, 0.064, 1, 1.05, 0.5));                                        // face disc
        head.add(ball(0.022, shiny(0xffc400), s * 0.041, 0.016, 0.088, 1, 1, 0.55), ball(0.012, shiny(0x050505), s * 0.041, 0.016, 0.0975, 1, 1, 0.5));
        const brow = ball(0.03, lam(WHITE), s * 0.041, 0.041, 0.086, 1.15, 0.3, 0.6);
        brow.rotation.z = s * 0.35;                                                                                    // that glare
        head.add(brow);
    }
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.045, 8), lam(0x1a1a1d));
    beak.position.set(0, -0.012, 0.106);
    beak.rotation.x = 2.7;
    head.add(beak);
    root.add(head);

    const wings = [1, -1].map(s => {
        const side = new THREE.Group(), arm = new THREE.Group(), hand = new THREE.Group();
        side.scale.x = s;
        arm.position.set(0.06, 0.045, 0.1);
        hand.position.set(0.36, 0, 0);
        // The arm: a thick leading edge, short feathers over long ones.
        const inner = [colour(loft([[0, 0.05, 0.05, 0.09, 0], [0.18, 0.026, 0.045, 0.1, 0.01], [0.38, 0.02, 0.035, 0.08, 0.005]], { rows: 14, sides: 16 }).rotateZ(-Math.PI / 2), flecked(0.5))];
        for (let i = 0; i < 9; i++) inner.push(feather(0.3 - i * 0.004, 0.034, i % 2 === 0).rotateY(0.12 - i * 0.03).translate(i * 0.044, -0.004 - (i % 2) * 0.004, 0));
        for (let i = 0; i < 9; i++) inner.push(feather(0.17, 0.034, i % 3 === 1).rotateY(0.08 - i * 0.025).translate(i * 0.044, 0.012 + (i % 2) * 0.004, 0.01));
        // The hand: long feathers fanning from straight back to straight out.
        const outer = [colour(loft([[0, 0.02, 0.035, 0.08, 0.005], [0.12, 0.016, 0.028, 0.06, 0], [0.24, 0.004, 0.01, 0.02, -0.02]], { rows: 10, sides: 14 }).rotateZ(-Math.PI / 2), flecked(0.4))];
        for (let i = 0; i < 9; i++) {
            const k = i / 8;
            outer.push(feather(0.31 + 0.12 * Math.sin(k * 2.4), 0.031, true).rotateX(-0.05 * k).rotateY(-0.12 - k * 1.22).translate(0.02 + k * 0.2, -0.003 * i, -0.005 - k * 0.01));
            if (i < 7) outer.push(feather(0.16, 0.03, i % 3 === 0).rotateY(-0.1 - k * 1.1).translate(0.01 + k * 0.17, 0.014, 0));
        }
        hand.add(merged(outer));
        arm.add(merged(inner), hand);
        side.add(arm);
        root.add(side);
        return { arm, hand };
    });

    const tail = new THREE.Group();
    tail.position.set(0, 0.005, -0.2);
    tail.add(merged(Array.from({ length: 7 }, (_, i) => feather(0.24, 0.034, i % 2 === 0).rotateY((i - 3) * 0.16).translate((i - 3) * 0.012, -Math.abs(i - 3) * 0.004, 0))));
    root.add(tail);

    // Feathered to the toes, claws black.
    const legs = [-1, 1].map(s => {
        const leg = new THREE.Group();
        leg.position.set(s * 0.05, -0.06, -0.04);
        leg.add(ball(0.034, lam(WHITE), 0, -0.05, 0, 1, 2, 1), ball(0.032, lam(WHITE), 0, -0.115, 0.012, 1, 0.75, 1.3));
        for (const t of [-1, 0, 1]) {
            const claw = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.045, 6), lam(0x141416));
            claw.position.set(t * 0.018, -0.135, 0.045 - Math.abs(t) * 0.008);
            claw.rotation.x = 2.3;
            leg.add(claw);
        }
        root.add(leg);
        return leg;
    });
    root.scale.setScalar(SIZE);
    root.visible = false;
    return { root, head, wings, tail, legs };
}

const between = ([a, b]) => a + Math.random() * (b - a);
const approach = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

// Where it is on PATH at t, smoothly through every point.
function along(t, out) {
    let i = 0;
    while (i < PATH.length - 2 && t > PATH[i + 1][0]) i++;
    const p1 = PATH[i], p2 = PATH[i + 1], p0 = PATH[i - 1] ?? p1, p3 = PATH[i + 2] ?? p2, h = p2[0] - p1[0], u = Math.min(1, (t - p1[0]) / h);
    const at = c => {
        const m1 = (p2[c] - p0[c]) / (p2[0] - p0[0]) * h, m2 = (p3[c] - p1[c]) / (p3[0] - p1[0]) * h, u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * p1[c] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * p2[c] + (u3 - u2) * m2;
    };
    return out.set(at(1), at(2), at(3));
}

export class Owl {
    // hooks: { groundAt(x, z), treeNear(x, y, z), sound, puff(at) }
    constructor(scene, hooks) {
        this.hooks = hooks;
        this.model = buildOwl();
        this.root = this.model.root;
        this.voice = Math.random() < 0.5 ? 'owl' : 'owlHawk';      // the two take turns, a flight each
        scene.add(this.root);
        this.pos = new THREE.Vector3();
        this.vel = new THREE.Vector3();
        this.dir = new THREE.Vector3(0, 0, -1);
        this.reset();
    }

    // soon: turn up as soon as he's riding (?owl).
    reset(soon = false) {
        this.soon = soon;
        this.wait = soon ? 1 : between(FIRST);
        this.t = -1;
        this.root.visible = false;
    }

    get flying() { return this.t >= 0; }

    // p: the player. on: is he riding, with room for this?
    update(dt, p, on) {
        if (!dt) return;
        const sp = Math.hypot(p.vel.x, p.vel.z);
        if (sp > 3) this.dir.lerp(_v.set(p.vel.x / sp, 0, p.vel.z / sp), 1 - Math.exp(-2.5 * dt)).normalize();
        if (!this.flying) {
            if (on && sp > 7 && -p.pos.z > START && (this.wait -= dt) <= 0) this.swoop(p);
            return;
        }
        this.fly(dt, p);
    }

    swoop(p) {
        this.t = 0;
        this.side = Math.random() < 0.5 ? -1 : 1;
        this.anchor = p.pos.clone();
        this.dodge = this.lean = this.phase = 0;
        this.low = null;
        this.cried = this.whooshed = 0;
        this.fresh = true;
        this.root.visible = true;
        this.voice = this.voice === 'owl' ? 'owlHawk' : 'owl';
    }

    fly(dt, p) {
        const h = this.hooks;
        this.t += dt;
        if (this.t >= LEAVES) { this.t = -1; this.wait = this.soon ? 6 : between(AGAIN); this.root.visible = false; return; }
        const t = this.t;
        // It flies its line around where he's heading, not every wobble. Down
        // a crash or a stop it carries straight on.
        const a = this.anchor;
        a.x = approach(a.x, p.pos.x, 5, dt); a.y = approach(a.y, p.pos.y, 5, dt); a.z = approach(a.z, p.pos.z, 12, dt);
        const o = along(t, _v), d = this.dir, off = o.x * this.side + this.dodge;
        const x = a.x + d.x * o.z - d.z * off, z = a.z + d.z * o.z + d.x * off;
        // Up is above him behind, above the snow ahead: it follows the hill down.
        const g = h.groundAt(x, z);
        this.low = this.low === null ? g : approach(this.low, g, 7, dt);
        const k = THREE.MathUtils.smoothstep(o.z, -4, 5);
        const y = Math.max(a.y * (1 - k) + this.low * k + o.y, g + LOW * 0.7);
        // Trunks: slide over to whichever side is open.
        if (t < 5.4) {
            let push = 0;
            for (const m of [2, 6, 11]) for (const s of [-1.4, 0, 1.4]) {
                const tree = h.treeNear(x + d.x * m - d.z * s, y, z + d.z * m + d.x * s);
                if (tree) push = ((tree.x - x) * -d.z + (tree.z - z) * d.x) > 0 ? -1 : 1;
            }
            this.dodge += push * 11 * dt;
        }
        _w.set(x, y, z);
        if (this.fresh) { this.pos.copy(_w); this.vel.set(d.x, -0.3, d.z).multiplyScalar(15); this.fresh = false; }
        const vx = (x - this.pos.x) / dt, vy = (y - this.pos.y) / dt, vz = (z - this.pos.z) / dt;
        const side = (vx - this.vel.x) * -d.z + (vz - this.vel.z) * d.x;
        this.vel.x = approach(this.vel.x, vx, 8, dt); this.vel.y = approach(this.vel.y, vy, 8, dt); this.vel.z = approach(this.vel.z, vz, 8, dt);
        this.pos.copy(_w);
        this.lean = approach(this.lean, THREE.MathUtils.clamp(side * 0.16, -0.95, 0.95), 5, dt);

        // Wings: tucked in the dive, wide open over the snow, rowing hard to climb.
        const dive = 1 - THREE.MathUtils.smoothstep(t, 0.9, 1.9), climb = THREE.MathUtils.smoothstep(t, 3.6, 4.4);
        const beat = 0.12 + climb * 0.88;
        this.phase += dt * (4 + climb * 11);
        this.pose({ dive, beat, phase: this.phase, grab: Math.max(0, 1 - Math.abs(t - 3.1) / 0.8), look: THREE.MathUtils.smoothstep(t, 3.3, 3.8) * (1 - THREE.MathUtils.smoothstep(t, 4.7, 5.3)) });

        if (t > 0.75 && this.cried < 1) { this.cried = 1; h.sound?.owl?.(1, this.side * 0.4, this.voice); }
        if (t > 1.25 && this.whooshed < 1) { this.whooshed = 1; h.sound?.wings?.(); }
        if (t > 5.2 && this.cried < 2) { this.cried = 2; h.sound?.owl?.(0.35, -this.side * 0.6, this.voice); }
        if (t > 2.85 && t < 3.5) h.puff?.(_w.set(x, g + 0.05, z));
    }

    pose({ dive, beat, phase, grab, look }) {
        const { root, head, wings, tail, legs } = this.model, v = this.vel;
        root.position.copy(this.pos);
        root.rotation.set(-Math.atan2(v.y, Math.hypot(v.x, v.z)) * 0.75 - grab * 0.35, Math.atan2(v.x, v.z), this.lean);
        const up = Math.sin(phase);
        for (const w of wings) {
            w.arm.rotation.set(0, -dive * 0.35, 0.16 + up * 0.62 * beat + dive * 0.2);
            w.hand.rotation.set(0, -dive * 0.95 - Math.max(0, up) * 0.25 * beat, 0.05 + Math.sin(phase - 0.95) * 0.6 * beat);
        }
        head.rotation.set(0, look * 2.3 * (this.side || 1), 0);     // owls can: right round at him
        tail.rotation.x = grab * 0.5;
        tail.scale.x = 1 + grab * 0.7;
        for (const l of legs) l.rotation.x = 1.35 - grab * 1.6;
        this.shown = [dive, beat, phase, grab, look];
    }

    // For the replay.
    snapshot() {
        return this.flying ? { pos: this.pos.clone(), vel: this.vel.clone(), lean: this.lean, shown: this.shown } : null;
    }

    restore(s) {
        this.root.visible = !!s?.shown;
        if (!s?.shown) return;
        this.pos.copy(s.pos); this.vel.copy(s.vel); this.lean = s.lean;
        const [dive, beat, phase, grab, look] = s.shown;
        this.pose({ dive, beat, phase, grab, look });
    }
}
