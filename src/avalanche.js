import * as THREE from 'three';

// Once in a long while the whole hill lets go above you. A wall of snow comes
// down the run: stay ahead of it to the finish, or that's it.
import { IS_PIPE, IS_POWDER } from './level.js';

export const AVALANCHE_CHANCE = 0.04;      // of a run having one
const FROM_S = 130, TO_S = 380;            // where on the run it lets go
const HEAD_START = 75;                     // how far above you it starts (m)
// It runs at SPEED, plus CHASE for every metre you're ahead, so it's always
// breathing down your neck. Clean fast riding down the chute just beats it;
// slowing down for the cliff doesn't. Deep snow holds it back as much as you.
const SPEED = IS_POWDER ? 11.5 : 15, CHASE = 0.11, ACCEL = 7; // m/s, 1/s, m/s²
const STOP = 11;                           // how fast it piles up (m/s²)
const COUNT = 1000, WIDTH = 58, DEPTH = 44; // lumps, half width and length of the cloud (m)
const PUFFS = 700;                         // powder billowing over them

// A rough chunk of snow: a ball with its corners pushed in and out.
function chunk() {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        // From the position, so corners shared between faces stay together.
        const n = Math.sin(v.x * 9.1 + v.y * 5.7) + Math.sin(v.y * 8.3 + v.z * 6.1) + Math.sin(v.z * 7.9 + v.x * 4.3);
        v.multiplyScalar(0.9 + n * 0.13);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
}

function puffTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 2, 16, 16, 16);
    r.addColorStop(0, '#ffff'); r.addColorStop(0.5, '#fff9'); r.addColorStop(1, '#fff0');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
}

export class Avalanche {
    constructor(scene, heightAt) {
        this.heightAt = heightAt;
        this.mesh = new THREE.InstancedMesh(
            chunk(), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x4a5666, flatShading: true }), COUNT);
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        scene.add(this.mesh);
        const c = new THREE.Color();
        this.lumps = [];
        for (let i = 0; i < COUNT; i++) {
            const r = Math.random;
            const back = DEPTH * r() ** 1.5;                  // thickest at the front
            this.lumps.push({ x: (r() * 2 - 1) * WIDTH, back, up: r(), size: 0.8 + r() ** 2 * 2.6, phase: r() * 7, spin: 1 + r() * 2 });
            this.mesh.setColorAt(i, c.setHex(0xffffff).lerp(new THREE.Color(0xcddaea), r()));
        }
        this.puffs = [];
        for (let i = 0; i < PUFFS; i++) {
            const r = Math.random;
            this.puffs.push({ x: (r() * 2 - 1) * WIDTH, back: DEPTH * r() ** 1.3 - 2, phase: r(), rate: 0.35 + r() * 0.5 });
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3));
        this.powder = new THREE.Points(geo, new THREE.PointsMaterial({
            map: puffTexture(), color: 0xe3ebf6, size: 7, transparent: true, opacity: 0.4, depthWrite: false,
        }));
        this.powder.frustumCulled = false;
        this.mesh.add(this.powder);       // shown and hidden with the lumps
        this._m = new THREE.Matrix4();
        this._q = new THREE.Quaternion();
        this._e = new THREE.Euler();
        this._p = new THREE.Vector3();
        this._s = new THREE.Vector3();
        this.reset();
    }

    // New run: decide now whether (and where) it goes.
    reset(chance = AVALANCHE_CHANCE) {
        // Never in the halfpipe.
        this.at = !IS_PIPE && Math.random() < chance ? FROM_S + Math.random() * (TO_S - FROM_S) : null;
        this.active = false;      // on its way down
        this.caught = false;      // got you
        this.front = 0;           // its leading edge, in metres down the run
        this.speed = 0;
        this.t = 0;
        this.settle = 0;          // 0 a rolling cloud .. 1 a still field of debris
        this.limit = null;        // where it runs out of steam
        this.mesh.visible = false;
    }

    start(s) {
        this.at = null;
        this.active = true;
        this.front = s - HEAD_START;
        this.speed = 4;
        this.mesh.visible = true;
        this.pose();
    }

    // Run out at `s` (or as soon as it can, if that's already behind it).
    stopAt(s) { this.limit = Math.max(s, this.front); }

    // `s`: how far down the rider is.
    update(dt, s) {
        if (!this.mesh.visible || this.settle >= 1) return;
        this.t += dt;
        this.speed = Math.min(SPEED + CHASE * Math.max(0, s - this.front), this.speed + ACCEL * dt);
        if (this.limit !== null) {
            const left = Math.max(0, this.limit - this.front);
            this.speed = Math.min(this.speed, Math.sqrt(2 * STOP * left) + 0.3);
            if (left < 0.3) { this.speed = 0; this.active = false; this.settle = Math.min(1, this.settle + dt / 1.2); }
        }
        this.front += this.speed * dt;
        this.pose();
    }

    // Everything you see follows from front, t and settle, so a replay only
    // needs those.
    pose() {
        const { t, _m: m, _q: q, _e: e, _p: p, _s: sc } = this;
        const k = this.settle * this.settle * (3 - 2 * this.settle);
        this.lumps.forEach((l, i) => {
            const churn = t * l.spin + l.phase;
            const z = -(this.front - l.back + Math.sin(churn) * 1.6 * (1 - k));
            // A steep breaking front, highest a little way back, tailing off.
            const b = l.back / DEPTH;
            const top = this.height(b);
            const up = (l.up * top + Math.cos(churn) * 0.8) * (1 - k);
            const size = l.size * (0.9 + 0.15 * Math.sin(churn * 1.7)) * (1 + k * 0.5);
            p.set(l.x, this.heightAt(l.x, z) + up, z);
            q.setFromEuler(e.set(-churn * (1 - k), l.phase, 0));
            m.compose(p, q, sc.set(size, size * (1 - k * 0.55), size));
            this.mesh.setMatrixAt(i, m);
        });
        this.mesh.instanceMatrix.needsUpdate = true;

        // Powder boils up out of it, over and over, and thins out as it settles.
        const at = this.powder.geometry.attributes.position;
        this.puffs.forEach((f, i) => {
            const u = (t * f.rate + f.phase) % 1;
            const z = -(this.front - f.back - u * 4);
            at.setXYZ(i, f.x + Math.sin(f.phase * 40 + t) * 1.5, this.heightAt(f.x, z) + 0.5 + u * (this.height(Math.max(0, f.back) / DEPTH) + 4), z);
        });
        at.needsUpdate = true;
        this.powder.material.opacity = 0.4 * (1 - k);
    }

    // How high the cloud stands, 0 (front) .. 1 (back) of the way along it.
    height(b) {
        return 2.5 + 10 * Math.sin(Math.min(1, b / 0.4) * Math.PI / 2) * (1 - Math.max(0, b - 0.5));
    }

    // For the replay.
    snapshot() { return { visible: this.mesh.visible, front: this.front, t: this.t, settle: this.settle }; }

    restore(s) {
        this.mesh.visible = s.visible;
        if (!s.visible) return;
        this.front = s.front;
        this.t = s.t;
        this.settle = s.settle;
        this.pose();
    }
}
