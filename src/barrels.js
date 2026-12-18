import * as THREE from 'three';
import { IS_BIGAIR } from './level.js';

// Construction barrels: fat orange-and-white striped drums with a black
// rubber ring round the base. Standing ones can be bonked (hit the top with
// your board in the air and pop off it) or smashed (ride into one). Knocked
// loose, they bounce, tip over, and roll down the hill until they settle.
const G = 9.81;
export const BARREL_R = 0.34;
export const BARREL_H = 0.95;
const R = BARREL_R, H = BARREL_H;
const UP = new THREE.Vector3(0, 1, 0);

// [s, x] spots on the course: singles, well apart, kept off the demo's
// line down the middle.
export const BARREL_SPOTS = !IS_BIGAIR ? [] : [
    [36, 5.5],
    [58, -7.5],
    [98, 3],
    [120, 10],
    [168, 3],
    [176, -6],
    [362, 7],
    [480, 6],
    [500, 10.5],
    [620, 9],
    [642, 5],
];

function stripeTexture() {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 128;
    const g = c.getContext('2d');
    const bands = ['#ff5a12', '#f8f8f4', '#ff5a12', '#f8f8f4', '#ff5a12'];
    const h = 128 / bands.length;
    bands.forEach((col, i) => { g.fillStyle = col; g.fillRect(0, i * h, 32, h); });
    // Moulded ribs between bands: a darker line at each edge.
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = 1; i < bands.length; i++) g.fillRect(0, i * h - 2, 32, 3);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    return tex;
}

export class Barrels {
    constructor(scene, heightAt, normalAt, bounds) {
        this.heightAt = heightAt;
        this.normalAt = normalAt;
        this.bounds = bounds;
        this.onImpact = null;   // (strength 0..1, position) for sound
        const side = new THREE.MeshLambertMaterial({ map: stripeTexture() });
        const cap = new THREE.MeshLambertMaterial({ color: 0xd94a0e });
        const geo = new THREE.CylinderGeometry(R, R, H, 18, 1);
        const ring = new THREE.TorusGeometry(R * 1.02, 0.075, 6, 18).rotateX(Math.PI / 2).translate(0, -H / 2 + 0.06, 0);
        const ringMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
        this.list = BARREL_SPOTS.map(([s, x]) => {
            const mesh = new THREE.Group();
            mesh.add(new THREE.Mesh(geo, [side, cap, cap]));
            mesh.add(new THREE.Mesh(ring, ringMat));
            scene.add(mesh);
            return {
                home: [s, x], mesh,
                pos: new THREE.Vector3(), vel: new THREE.Vector3(),
                quat: new THREE.Quaternion(), w: new THREE.Vector3(),
                standing: true, resting: true, restT: 0, hitT: 0, wobble: 0, wobbleT: 0,
            };
        });
        this._a = new THREE.Vector3();
        this._n = new THREE.Vector3();
        this._t = new THREE.Vector3();
        this._q = new THREE.Quaternion();
        this.reset();
    }

    // Everything back on its spot, standing.
    reset() {
        for (const b of this.list) {
            const [s, x] = b.home;
            b.pos.set(x, this.heightAt(x, -s) + H / 2, -s);
            b.vel.set(0, 0, 0);
            b.w.set(0, 0, 0);
            b.quat.identity();
            b.standing = true;
            b.resting = true;
            b.hitT = 0;
            b.wobble = 0;
            b.mesh.visible = true;
            this.sync(b);
        }
    }

    axis(b, out = this._a) { return out.copy(UP).applyQuaternion(b.quat); }

    // How far the barrel reaches below its centre, in its current tilt.
    extentDown(b) {
        const ay = Math.abs(this.axis(b).y);
        return (H / 2) * ay + R * Math.sqrt(Math.max(0, 1 - ay * ay));
    }

    // Knock it loose: `vel` is where it goes, `spin` how hard it tumbles.
    knock(b, vel, spin) {
        b.standing = false;
        b.resting = false;
        b.restT = 0;
        b.vel.copy(vel);
        b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spin);
        // Mostly tumble end over end in the direction it's going.
        const h = this._t.set(vel.x, 0, vel.z);
        if (h.lengthSq() > 0.01) b.w.addScaledVector(h.normalize().cross(UP).negate(), spin * 1.2);
    }

    // A bump that doesn't knock it over: it rocks on its base for a moment.
    rock(b, amount) {
        b.wobble = Math.max(b.wobble, amount);
        b.wobbleT = 0;
    }

    update(dt) {
        if (dt <= 0) return;
        const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
        const h = dt / steps;
        for (const b of this.list) {
            b.hitT = Math.max(0, b.hitT - dt);
            if (!b.standing && !b.resting) for (let i = 0; i < steps; i++) this.step(b, h);
            if (b.wobble > 0) { b.wobbleT += dt; b.wobble = Math.max(0, b.wobble - dt * 0.9); }
            this.sync(b);
        }
        this.collideBarrels();
    }

    step(b, h) {
        const v = b.vel;
        v.y -= G * h;
        v.multiplyScalar(1 - 0.08 * h);
        b.pos.addScaledVector(v, h);
        const wl = b.w.length();
        if (wl > 1e-4) {
            this._q.setFromAxisAngle(this._t.copy(b.w).divideScalar(wl), wl * h);
            b.quat.premultiply(this._q).normalize();
        }

        // The rope line stops it; past the end of the course it's gone.
        const bx = this.bounds.x - 0.5;
        if (Math.abs(b.pos.x) > bx) { b.pos.x = Math.sign(b.pos.x) * bx; v.x *= -0.2; v.z *= 0.5; }
        if (-b.pos.z > this.bounds.sMax) { b.resting = true; b.mesh.visible = false; return; }

        const ext = this.extentDown(b);
        const gy = this.heightAt(b.pos.x, b.pos.z);
        if (b.pos.y - ext > gy) { b.restT = 0; return; }

        // On the snow.
        b.pos.y = gy + ext;
        const n = this.normalAt(b.pos.x, b.pos.z, this._n);
        const vn = v.dot(n);
        if (vn < 0) {
            if (vn < -2.2) this.onImpact?.(Math.min(1, -vn / 9), b.pos);
            v.addScaledVector(n, -vn * (vn < -1.5 ? 1.35 : 1));   // bounce, or just stick
            b.w.multiplyScalar(vn < -1.5 ? 0.75 : 1);
        }
        const a = this.axis(b);
        const an = a.dot(n);
        if (Math.abs(an) > 0.22) {
            // Still more upright than not: tip over, toward where it's going.
            const k = this._t.crossVectors(n, a);
            if (k.lengthSq() < 1e-4) k.set(v.z || 1, 0, -v.x);
            b.w.addScaledVector(k.normalize(), 16 * h);
            v.multiplyScalar(1 - 1.5 * h);
        } else {
            // Lying on its side: it rolls round its own axis. Sliding along
            // the axis scrubs off fast; rolling hardly at all.
            const along = v.dot(a);
            v.addScaledVector(a, -along * Math.min(1, 4 * h));
            v.multiplyScalar(1 - 0.12 * h);
            const roll = this._t.crossVectors(n, v).dot(a) / R;
            b.w.lerp(this._t.copy(a).multiplyScalar(roll), Math.min(1, 12 * h));
            // Settle flat on the snow.
            b.w.addScaledVector(this._t.crossVectors(n, a), an * 20 * h);
        }
        const sp = v.length();
        if (sp > 16) v.multiplyScalar(16 / sp);
        if (sp < 0.3 && b.w.length() < 0.8) {
            if ((b.restT += h) > 0.8) { b.resting = true; v.set(0, 0, 0); b.w.set(0, 0, 0); }
        } else b.restT = 0;
    }

    // Barrels knock each other around (a rolling one can take out a standing one).
    collideBarrels() {
        const L = this.list;
        for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
            const p = L[i], q = L[j];
            if (!p.mesh.visible || !q.mesh.visible) continue;
            const d = this._t.subVectors(q.pos, p.pos);
            const dist = d.length(), min = R * 2.1;
            if (dist >= min || dist < 1e-4) continue;
            d.divideScalar(dist);
            const rel = this._a.subVectors(p.vel, q.vel).dot(d);
            if (rel <= 0.3) continue;
            // Equal masses, a bit of bounce: each takes 0.7 of the closing speed.
            for (const [b, share] of [[p, -rel * 0.7], [q, rel * 0.7]]) {
                if (b.standing && Math.abs(share) < 1.5) { this.rock(b, 0.5); continue; }
                const v = b.vel.clone().addScaledVector(d, share);
                v.y += Math.abs(share) * 0.25;
                if (b.standing || b.resting) this.knock(b, v, 3 + Math.abs(share));
                else b.vel.copy(v);
            }
            this.onImpact?.(Math.min(1, rel / 8), q.pos);
        }
    }

    sync(b) {
        b.mesh.position.copy(b.pos);
        b.mesh.quaternion.copy(b.quat);
        if (b.standing && b.wobble > 0) {
            // Rock on the rim: tilt about a horizontal axis, swaying.
            const tilt = Math.sin(b.wobbleT * 16) * b.wobble * 0.22;
            b.mesh.quaternion.setFromAxisAngle(this._t.set(1, 0, 0.4).normalize(), tilt);
        }
    }

    // The barrel's centre line, end to end.
    segment(b, a, c) {
        const ax = this.axis(b);
        a.copy(b.pos).addScaledVector(ax, -H / 2);
        c.copy(b.pos).addScaledVector(ax, H / 2);
    }

    // For the replay.
    snapshot() {
        return this.list.map(b => [b.mesh.position.clone(), b.mesh.quaternion.clone(), b.mesh.visible]);
    }

    restore(s) {
        this.list.forEach((b, i) => {
            if (!s[i]) return;
            b.mesh.position.copy(s[i][0]);
            b.mesh.quaternion.copy(s[i][1]);
            b.mesh.visible = s[i][2];
        });
    }
}
