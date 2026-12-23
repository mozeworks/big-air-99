import * as THREE from 'three';
import { MAILBOXES } from './warehouse.js';

// Mailboxes, planted all over the park. Come down on top of one and you pop
// off it, and the post goes everywhere. Ride into one on a post and the box
// comes off; the big steel ones stay where they are. (See Player.checkMail.)
const G = 9.81, LETTERS = 150;
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const COATS = [0xc9ced6, 0x24272d, 0xe8e3d4, 0xb8332a, 0x3f7d4f];

function arch(w, h, len) {       // a loaf: flat bottom, round top, lying along z
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2);
    s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
    s.lineTo(-w / 2, 0);
    return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 14 }).translate(0, 0, -len / 2);
}

function plate(text, w, h, bg, ink) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = Math.round(256 * h / w);
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic 900 ${c.height * 0.72}px Impact, 'Arial Black', sans-serif`;
    g.fillText(text, 128, c.height * 0.54);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), lam(0xffffff, { map }));
}

function letterTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 44;
    const g = c.getContext('2d');
    g.fillStyle = '#fbf7ea'; g.fillRect(0, 0, 64, 44);
    g.strokeStyle = '#b9b19a'; g.lineWidth = 2; g.strokeRect(1, 1, 62, 42);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(32, 22); g.lineTo(64, 0); g.stroke();
    g.fillStyle = '#c4312a'; g.fillRect(50, 28, 9, 10);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class Mailboxes {
    constructor(scene, heightAt) {
        this.heightAt = heightAt;
        const post = lam(0x7a5a3a), steel = lam(0x2b2f36), red = lam(0xe2231a), blue = lam(0x1f4fa8), dark = lam(0x173c80), white = lam(0xf4f8ff);
        this.list = MAILBOXES.map(([s, x, kind], i) => {
            const y = heightAt(x, -s), root = new THREE.Group(), head = new THREE.Group(), flag = new THREE.Group();
            root.position.set(x, y, -s);
            root.rotation.y = kind === 'post' ? (i % 2 ? 0.35 : -0.35) : (i % 2 ? 0.2 : -0.15);
            const drift = new THREE.Mesh(new THREE.SphereGeometry(kind === 'post' ? 0.32 : 0.62, 12, 6, 0, 7, 0, 1.5), white);
            drift.scale.y = 0.35;
            root.add(drift);
            if (kind === 'post') {
                const p = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.1, 0.11), post);
                p.position.y = 0.22;
                root.add(p);
                head.position.y = 0.76;
                head.add(new THREE.Mesh(arch(0.3, 0.36, 0.56), lam(COATS[i % COATS.length])));
                const door = new THREE.Mesh(arch(0.26, 0.32, 0.02), steel);
                door.position.set(0, 0.02, 0.29);
                const n = plate(String(90 + i), 0.16, 0.1, '#ffffff', '#111');
                n.position.set(0, 0.16, 0.315);
                head.add(door, n);
                flag.position.set(0.17, 0.16, -0.05);
            } else {
                const body = new THREE.Mesh(arch(0.62, 1.12, 0.6), blue);
                body.position.y = 0.06;
                const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.04), steel);
                mouth.position.set(0, 0.87, 0.32);
                const sign = plate('MAIL', 0.44, 0.2, '#ffffff', '#1f4fa8');
                sign.position.set(0, 0.62, 0.318);
                const low = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.1, 0.64), dark);
                low.position.y = 0.14;
                head.add(body, mouth, sign, low);
                flag.position.set(0.33, 0.7, 0);
            }
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.24, 0.035), red), bit = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.13), red);
            arm.position.y = 0.12; bit.position.set(0, 0.2, 0.05);
            flag.add(arm, bit);
            head.add(flag);
            root.add(head);
            scene.add(root);
            return { x, z: -s, r: kind === 'post' ? 0.24 : 0.36, top: y + (kind === 'post' ? 1.12 : 1.18), kind, root, head, flag, home: head.position.clone(), vel: new THREE.Vector3(), spin: new THREE.Vector3() };
        });
        const geo = new THREE.PlaneGeometry(0.2, 0.14);
        this.paper = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ map: letterTexture(), side: THREE.DoubleSide, emissive: 0x333333 }), LETTERS);
        this.paper.frustumCulled = false;
        this.paper.userData.noShadow = true;
        scene.add(this.paper);
        this.letters = Array.from({ length: LETTERS }, () => ({ on: false, moving: false, pos: new THREE.Vector3(0, -1e4, 0), vel: new THREE.Vector3(), rot: new THREE.Euler(), w: new THREE.Vector3() }));
        this.next = 0;
        this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._one = new THREE.Vector3(1, 1, 1);
        this.reset();
    }

    reset() {
        for (const m of this.list) {
            m.gone = m.resting = false;
            m.hitT = 0; m.shake = 0;
            m.head.position.copy(m.home);
            m.head.rotation.set(0, 0, 0);
            m.root.rotation.x = m.root.rotation.z = 0;
            m.flag.rotation.x = m.up = 1.5;                  // flag down
        }
        for (const l of this.letters) { l.on = l.moving = false; l.pos.y = -1e4; }
        this.dirty = true;
    }

    // The post goes everywhere.
    spill(m, vel, n) {
        for (let i = 0; i < n; i++) {
            const l = this.letters[this.next = (this.next + 1) % LETTERS], r = () => Math.random() - 0.5;
            l.on = l.moving = true;
            l.pos.set(m.x + r() * 0.4, m.top - 0.1 + Math.random() * 0.3, m.z + r() * 0.4);
            l.vel.set(vel.x * (0.25 + Math.random() * 0.45) + r() * 4, 2.2 + Math.random() * 3.6, vel.z * (0.25 + Math.random() * 0.45) + r() * 4);
            l.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            l.w.set(r() * 16, r() * 10, r() * 16);
        }
    }

    bonk(m, vel) { m.hitT = 0.5; m.shake = 1; m.up = 0; this.spill(m, vel, 16); }

    // Clean off its post.
    smash(m, vel) {
        m.hitT = 9; m.gone = true; m.shake = 1; m.up = 0;
        m.vel.set(vel.x * 0.9 + (Math.random() - 0.5) * 4, 4 + Math.random() * 2, vel.z * 0.9);
        m.spin.set(Math.random() * 12 - 14, Math.random() * 8 - 4, Math.random() * 8 - 4);
        this.spill(m, vel, 26);
    }

    update(dt) {
        for (const m of this.list) {
            m.hitT = Math.max(0, m.hitT - dt);
            m.flag.rotation.x += (m.up - m.flag.rotation.x) * Math.min(1, dt * 9);
            if (m.shake > 0) {
                m.shake = Math.max(0, m.shake - dt * 1.6);
                m.root.rotation.z = Math.sin(m.shake * 34) * m.shake * (m.kind === 'post' ? 0.16 : 0.05);
            }
            if (!m.gone || m.resting) continue;
            m.vel.y -= G * dt;
            const w = m.head.getWorldPosition(this._v ||= new THREE.Vector3()).addScaledVector(m.vel, dt), gy = this.heightAt(w.x, w.z) + 0.04;
            m.head.rotation.x += m.spin.x * dt; m.head.rotation.y += m.spin.y * dt; m.head.rotation.z += m.spin.z * dt;
            if (w.y < gy) {
                w.y = gy;
                m.vel.set(m.vel.x * 0.6, Math.abs(m.vel.y) * 0.35, m.vel.z * 0.6);
                m.spin.multiplyScalar(0.55);
                if (m.vel.length() < 0.8) m.resting = true;
            }
            m.head.position.copy(m.root.worldToLocal(w));
        }
        for (const l of this.letters) {
            if (!l.moving) continue;
            // Paper: it stops dead in the air and seesaws down.
            const k = Math.exp(-1.7 * dt);
            l.vel.x *= k; l.vel.z *= k;
            l.vel.y = Math.max(-1.5, l.vel.y - 7 * dt);
            l.pos.addScaledVector(l.vel, dt);
            l.pos.x += Math.sin(l.rot.x) * dt * 0.7;
            l.rot.x += l.w.x * dt; l.rot.y += l.w.y * dt; l.rot.z += l.w.z * dt;
            l.w.multiplyScalar(Math.exp(-0.7 * dt));
            const gy = this.heightAt(l.pos.x, l.pos.z) + 0.03;
            if (l.pos.y < gy) { l.pos.y = gy; l.rot.set(-Math.PI / 2 + 0.12, 0, l.rot.z); l.moving = false; }
            this.dirty = true;
        }
        if (!this.dirty) return;
        this.dirty = false;
        this.letters.forEach((l, i) => this.paper.setMatrixAt(i, this._m.compose(l.pos, this._q.setFromEuler(l.rot), this._one)));
        this.paper.instanceMatrix.needsUpdate = true;
    }

    snapshot() { return this.list.map(m => ({ p: m.head.position.clone(), r: m.head.rotation.clone(), z: m.root.rotation.z })); }
    restore(a) { a?.forEach((o, i) => { const m = this.list[i]; m.head.position.copy(o.p); m.head.rotation.copy(o.r); m.root.rotation.z = o.z; }); }
}
