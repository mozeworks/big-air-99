import * as THREE from 'three';

export const SKY_LOW = 0xdbe9f7;   // at the horizon and below
export function buildSky(scene) {
    const geo = new THREE.SphereGeometry(1500, 24, 12);
    const top = new THREE.Color(0x2f6fc4), mid = new THREE.Color(0x8fbfe8), low = new THREE.Color(SKY_LOW);
    const cols = [];
    const c = new THREE.Color();
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const t = pos.getY(i) / 1500;
        if (t > 0.25) c.copy(mid).lerp(top, Math.min(1, (t - 0.25) / 0.6));
        else c.copy(low).lerp(mid, Math.max(0, t / 0.25));
        cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -1;
    scene.add(sky);
    return sky;
}

// Dark disc that sits on the snow under the rider and fades with height.
export class BlobShadow {
    constructor(scene) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const g = canvas.getContext('2d');
        const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
        grad.addColorStop(0, 'rgba(20,30,60,0.55)');
        grad.addColorStop(1, 'rgba(20,30,60,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        const tex = new THREE.CanvasTexture(canvas);
        this.mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
        );
        this.mesh.renderOrder = 1;
        scene.add(this.mesh);
        this._q = new THREE.Quaternion();
    }

    update(x, groundY, z, normal, height, yaw) {
        this.mesh.position.set(x, groundY + 0.03, z);
        this._q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        this.mesh.quaternion.copy(this._q);
        this.mesh.rotateZ(yaw);
        const fade = Math.max(0, 1 - height / 30);
        this.mesh.material.opacity = fade * 0.5;     // the sun casts his real shadow; this just grounds him
        const s = 1 + height * 0.06;
        this.mesh.scale.set(0.9 * s, 1.9 * s, 1);
    }
}

// Square particles right in front of the lens blow up into big white
// blocks. Shrink them away inside the last couple of meters instead.
function nearFade(material, near = 0.7, far = 2.2) {
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>',
            `#include <fog_vertex>\n\tgl_PointSize *= smoothstep(${near.toFixed(2)}, ${far.toFixed(2)}, -mvPosition.z);`);
    };
    return material;
}

// A soft round grain, so points don't draw as hard squares.
let grain = null;
function grainTexture() {
    if (grain) return grain;
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 1, 16, 16, 15);
    r.addColorStop(0, '#fff'); r.addColorStop(0.45, 'rgba(255,255,255,0.85)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32);
    return grain = new THREE.CanvasTexture(c);
}

export class Spray {
    constructor(scene, max = 1500) {
        this.max = max;
        this.pos = new Float32Array(max * 3);
        this.vel = new Float32Array(max * 3);
        this.life = new Float32Array(max);
        this.next = 0;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        this.points = new THREE.Points(geo, nearFade(new THREE.PointsMaterial({ map: grainTexture(), color: 0xffffff, size: 0.1, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false })));
        this.points.frustumCulled = false;
        scene.add(this.points);
        for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -1e5;
    }

    emit(origin, baseVel, count, spread = 2.5, up = 1.5) {
        for (let n = 0; n < count; n++) {
            const i = this.next;
            this.next = (this.next + 1) % this.max;
            this.pos[i * 3] = origin.x + (Math.random() - 0.5) * 0.4;
            this.pos[i * 3 + 1] = origin.y + Math.random() * 0.2;
            this.pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.4;
            this.vel[i * 3] = baseVel.x + (Math.random() - 0.5) * spread;
            this.vel[i * 3 + 1] = baseVel.y + Math.random() * up;
            this.vel[i * 3 + 2] = baseVel.z + (Math.random() - 0.5) * spread;
            this.life[i] = 0.5 + Math.random() * 0.7;
        }
    }

    update(dt) {
        for (let i = 0; i < this.max; i++) {
            if (this.life[i] <= 0) continue;
            this.life[i] -= dt;
            if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -1e5; continue; }
            const k = Math.exp(-2.5 * dt);
            this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k;
            this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - 6 * dt;
            this.pos[i * 3] += this.vel[i * 3] * dt;
            this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
            this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        }
        this.points.geometry.attributes.position.needsUpdate = true;
    }
}

// Powder: soft round puffs that swell, hang in the air and fade, for deep
// snow, and the smoke off a hard carve or a landing.
const powderVS = /* glsl */`
    attribute float age;              // 0 at birth .. 1 at death
    attribute float size;
    uniform float scale;
    varying float vAlpha;
    void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = size * (1.0 + 2.2 * age) * scale / d;
        gl_PointSize *= smoothstep(0.8, 3.0, d);      // shrink away right at the lens
        vAlpha = (age < 0.0 || age >= 1.0) ? 0.0 : smoothstep(0.0, 0.3, age) * pow(1.0 - age, 1.2) * 0.75;   // thin at the board, thickest just behind
    }`;
const powderFS = /* glsl */`
    uniform vec3 core, edge;
    varying float vAlpha;
    void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.3, r) * vAlpha;
        if (a < 0.01) discard;
        // Bright in the middle, cool blue-grey toward the edge, so a puff
        // reads as a lump of snow even against snow.
        vec3 c = mix(core, edge, smoothstep(0.1, 0.95, r));
        gl_FragColor = vec4(c, a);
    }`;

export class PowderCloud {
    // core / edge: puff colour in the middle and at the rim (default: snow).
    constructor(scene, renderer, max = 700, core = 0xffffff, edge = 0xc2d1ed) {
        this.max = max;
        this.renderer = renderer;
        this.pos = new Float32Array(max * 3);
        this.vel = new Float32Array(max * 3);
        this.age = new Float32Array(max).fill(-1);
        this.life = new Float32Array(max).fill(1);
        this.size = new Float32Array(max);
        this.next = 0;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        geo.setAttribute('age', new THREE.BufferAttribute(this.age, 1));
        geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
        this.uniforms = { scale: { value: 300 }, core: { value: new THREE.Color(core) }, edge: { value: new THREE.Color(edge) } };
        this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
            vertexShader: powderVS, fragmentShader: powderFS, uniforms: this.uniforms,
            transparent: true, depthWrite: false,
        }));
        this.points.frustumCulled = false;
        scene.add(this.points);
        this._v = new THREE.Vector2();
    }

    // Puffs from `origin`, moving with `baseVel` plus a random kick.
    emit(origin, baseVel, count, spread = 1.5, up = 1.2, size = 0.6) {
        for (let n = 0; n < count; n++) {
            const i = this.next;
            this.next = (this.next + 1) % this.max;
            this.pos[i * 3] = origin.x + (Math.random() - 0.5) * 0.5;
            this.pos[i * 3 + 1] = origin.y + Math.random() * 0.25;
            this.pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.5;
            this.vel[i * 3] = baseVel.x + (Math.random() - 0.5) * spread;
            this.vel[i * 3 + 1] = baseVel.y + Math.random() * up;
            this.vel[i * 3 + 2] = baseVel.z + (Math.random() - 0.5) * spread;
            this.age[i] = 0;
            this.life[i] = 1.3 + Math.random() * 1.2;
            this.size[i] = size * (0.6 + Math.random() * 0.8);
        }
    }

    update(dt) {
        // Point size is in pixels: scale with the drawing buffer like PointsMaterial does.
        this.uniforms.scale.value = this.renderer.getDrawingBufferSize(this._v).y / 2;
        const drag = Math.exp(-3 * dt);
        for (let i = 0; i < this.max; i++) {
            if (this.age[i] < 0) continue;
            this.age[i] += dt / this.life[i];
            if (this.age[i] >= 1) { this.age[i] = -1; continue; }
            this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag;
            this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - 1.4 * dt;   // hangs, barely falls
            this.pos[i * 3] += this.vel[i * 3] * dt;
            this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
            this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        }
        const g = this.points.geometry.attributes;
        g.position.needsUpdate = g.age.needsUpdate = g.size.needsUpdate = true;
    }
}

// Static electricity crackling round the rider while he boosts: a handful
// of short jagged blue-white arcs, re-rolled every few frames so they
// flicker. Built round the origin and moved to the rider each frame.
export class BoostArcs {
    constructor(scene, max = 10, segs = 7) {
        this.max = max; this.segs = segs;
        this.pos = new Float32Array(max * segs * 2 * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
            color: 0xe2f8ff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        this.lines.frustumCulled = false;
        this.lines.visible = false;
        this.lines.renderOrder = 2;
        scene.add(this.lines);
        this.t = 0;
    }

    // centre: the middle of the rider; level 0..1, how hard it crackles.
    update(dt, centre, level) {
        if (level <= 0.01) { this.lines.visible = false; return; }
        this.lines.position.copy(centre);
        this.lines.visible = Math.random() < 0.5 + 0.45 * level;   // flicker
        if ((this.t -= dt) > 0) return;
        this.t = 0.04 + Math.random() * 0.04;
        const p = this.pos, arcs = Math.max(2, Math.round(this.max * level));
        let k = 0;
        for (let a = 0; a < this.max; a++) {
            // Start somewhere on the body, wander outward in jagged hops.
            let x = (Math.random() - 0.5) * 0.5, y = (Math.random() - 0.5) * 1.3, z = (Math.random() - 0.5) * 0.5;
            const dx = x * 0.5 + (Math.random() - 0.5) * 0.14, dy = (Math.random() - 0.5) * 0.16, dz = z * 0.5 + (Math.random() - 0.5) * 0.14;
            for (let n = 0; n < this.segs; n++) {
                const nx = x + dx + (Math.random() - 0.5) * 0.14, ny = y + dy + (Math.random() - 0.5) * 0.14, nz = z + dz + (Math.random() - 0.5) * 0.14;
                const on = a < arcs ? 1 : 0;   // unused arcs collapse to a point
                p[k++] = x * on; p[k++] = y * on; p[k++] = z * on;
                p[k++] = nx * on; p[k++] = ny * on; p[k++] = nz * on;
                x = nx; y = ny; z = nz;
            }
        }
        this.lines.geometry.attributes.position.needsUpdate = true;
    }
}

// An occasional snow flurry. Most of the time there's nothing; every so often
// (random, roughly every 30-90 s of play) the snow picks up for 4-8 seconds,
// with a gust of wind, then thins out again. Particles live in a box that
// follows the camera and wrap around its edges.
export class Flurries {
    constructor(scene, count = 1600, box = { x: 60, y: 28, z: 80 }) {
        this.count = count;
        this.box = box;
        this.pos = new Float32Array(count * 3);
        this.seed = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            this.pos[i * 3] = (Math.random() - 0.5) * box.x;
            this.pos[i * 3 + 1] = Math.random() * box.y;
            this.pos[i * 3 + 2] = (Math.random() - 0.5) * box.z;
            this.seed[i] = Math.random() * 100;
        }
        this.t = 0;
        this.intensity = 0;          // 0..1, eased toward the target
        this.target = 0;
        this.timer = 20 + Math.random() * 40;   // first one comes a little while in
        this.left = 0;
        this.enabled = true;
        this.gale = 0;               // 0..1: a blizzard's wind behind it
        const geo = new THREE.BufferGeometry();
        this.attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
        geo.setAttribute('position', this.attr);
        this.points = new THREE.Points(geo, nearFade(new THREE.PointsMaterial({
            map: grainTexture(), color: 0xffffff, size: 0.2, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false,
        }), 1, 3.5));
        this.points.frustumCulled = false;
        this.points.visible = false;
        scene.add(this.points);
    }

    setEnabled(on) { this.enabled = on; if (!on) { this.target = this.intensity = 0; this.points.visible = false; } }

    // Start one now (also used by the F key and ?flurry).
    start(seconds = 4 + Math.random() * 4) { this.left = seconds; this.target = 1; }

    // Don't let it stop yet (a blizzard is on).
    keep() { if (this.left < 0.5) this.start(0.5); }

    get active() { return this.intensity > 0.01; }

    update(dt, camPos) {
        if (!this.enabled && !this.gale) return;
        // Schedule: count down to the next flurry, run it, then pick a new gap.
        if (this.left > 0) {
            this.left -= dt;
            if (this.left <= 0) { this.target = 0; this.timer = 30 + Math.random() * 60; }
        } else if ((this.timer -= dt) <= 0 && this.target === 0) this.start();
        this.intensity += (this.target - this.intensity) * Math.min(1, dt * (this.target ? 1.2 : 0.9));
        if (this.intensity < 0.01 && !this.target) { this.points.visible = false; return; }
        this.points.visible = true;

        this.t += dt;
        const k = this.intensity;
        const windX = 1.5 + k * 7 + this.gale * 20, windZ = 0.5 + k * 2.5 + this.gale * 5;
        // A blizzard packs the same flakes into a smaller box round the camera.
        const pack = 1 - 0.62 * this.gale;
        const bx = this.box.x * pack, by = this.box.y * pack, bz = this.box.z * pack;
        const c = camPos, p = this.pos, out = this.attr.array;
        for (let i = 0; i < this.count; i++) {
            const s = this.seed[i], j = i * 3;
            p[j] += (windX + Math.sin(this.t * 1.3 + s) * 0.8) * dt;
            p[j + 1] -= (1.6 + (s % 1) * 1.6) * dt;
            p[j + 2] += (windZ + Math.cos(this.t * 1.1 + s) * 0.8) * dt;
            const dx = p[j] - c.x, dy = p[j + 1] - (c.y - by * 0.35), dz = p[j + 2] - c.z;
            // Wrap round into the box, however far the camera has jumped.
            p[j] -= bx * Math.round(dx / bx);
            p[j + 1] -= by * Math.floor(dy / by);
            p[j + 2] -= bz * Math.round(dz / bz);
            out[j] = p[j]; out[j + 1] = p[j + 1]; out[j + 2] = p[j + 2];
        }
        this.attr.needsUpdate = true;
        // Thicken as it builds: more flakes drawn, and more opaque.
        this.points.geometry.setDrawRange(0, Math.max(1, Math.round(this.count * (0.15 + 0.85 * k))));
        this.points.material.opacity = 0.85 * k;
    }
}

// Blood: red droplets that fly, fall and, where they land, leave a small
// splat on the snow (a pooled InstancedMesh, oldest splats get recycled).
// `bleed` keeps a trickle going from a moving point for a moment, so a body
// sliding after an attack leaves a trail.
export class Blood {
    constructor(scene, groundAt, normalAt, max = 700, maxDecals = 140) {
        this.max = max; this.groundAt = groundAt; this.normalAt = normalAt;
        this.pos = new Float32Array(max * 3);
        this.vel = new Float32Array(max * 3);
        this.life = new Float32Array(max);
        this.next = 0;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        this.points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xb0061c, size: 0.2, sizeAttenuation: true, depthWrite: false }));
        this.points.frustumCulled = false;
        scene.add(this.points);
        for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -1e5;

        this.maxDecals = maxDecals; this.dn = 0;
        this.decals = new THREE.InstancedMesh(
            new THREE.CircleGeometry(1, 10),
            new THREE.MeshBasicMaterial({ color: 0x8e0516, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }),
            maxDecals,
        );
        this.decals.frustumCulled = false;
        this.decals.renderOrder = 1;
        this.dMat = new Float32Array(maxDecals * 16);   // each splat's matrix, so a replay can hide the ones not yet made
        this.dT = new Float32Array(maxDecals).fill(Infinity);   // game time each splat landed
        this.now = 0;
        scene.add(this.decals);
        this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
        this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._z = new THREE.Vector3(0, 0, 1);
        this.clearDecals();
        this.bleedT = 0; this.drip = 0; this.src = null;
    }

    // A fan of droplets thrown along `dir` (world, roughly horizontal).
    burst(origin, dir, count = 120, speed = 6) {
        for (let n = 0; n < count; n++) this._emit(origin, dir, speed * (0.3 + Math.random() * 0.9), 2 + Math.random() * 4);
    }

    // Keep dripping from `src` (a live Vector3) for `seconds`.
    bleed(src, seconds = 1.6) { this.src = src; this.bleedT = seconds; this.drip = 0; }

    _emit(o, dir, speed, up) {
        const i = this.next;
        this.next = (this.next + 1) % this.max;
        this.pos[i * 3] = o.x + (Math.random() - 0.5) * 0.3;
        this.pos[i * 3 + 1] = o.y + Math.random() * 0.3;
        this.pos[i * 3 + 2] = o.z + (Math.random() - 0.5) * 0.3;
        this.vel[i * 3] = dir.x * speed + (Math.random() - 0.5) * 4;
        this.vel[i * 3 + 1] = up;
        this.vel[i * 3 + 2] = dir.z * speed + (Math.random() - 0.5) * 4;
        this.life[i] = 1 + Math.random() * 0.8;
    }

    _splat(x, y, z) {
        const n = this.normalAt(x, z);
        this._q.setFromUnitVectors(this._z, n);
        this._q2.setFromAxisAngle(this._z, Math.random() * 6.283);
        this._q.multiply(this._q2);
        const r = 0.1 + Math.random() * Math.random() * 0.45;
        this._s.set(r * (1 + Math.random() * 0.8), r, 1);
        this._p.set(x, y + 0.04, z).addScaledVector(n, 0.01);
        this._m.compose(this._p, this._q, this._s);
        this.decals.setMatrixAt(this.dn, this._m);
        this._m.toArray(this.dMat, this.dn * 16);
        this.dT[this.dn] = this.now;
        this.dn = (this.dn + 1) % this.maxDecals;
        this.decals.instanceMatrix.needsUpdate = true;
    }

    clearDecals() {
        this._m.makeScale(0, 0, 0);
        for (let i = 0; i < this.maxDecals; i++) this.decals.setMatrixAt(i, this._m);
        this.decals.instanceMatrix.needsUpdate = true;
        this.dn = 0;
        this.dT.fill(Infinity);
    }

    // --- replay: show the splats and droplets as they were at game time t.
    snapshot() {
        const out = [];
        for (let i = 0; i < this.max; i++) if (this.life[i] > 0) out.push(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
        return new Float32Array(out);
    }

    showAt(t, live) {
        for (let i = 0; i < this.maxDecals; i++) {
            if (this.dT[i] < Infinity && this.dT[i] <= t) this.decals.setMatrixAt(i, this._m.fromArray(this.dMat, i * 16));
            else this.decals.setMatrixAt(i, this._m.makeScale(0, 0, 0));
        }
        this.decals.instanceMatrix.needsUpdate = true;
        this.pos.fill(0);
        for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -1e5;
        if (live) this.pos.set(live.subarray(0, Math.min(live.length, this.max * 3)));
        this.points.geometry.attributes.position.needsUpdate = true;
    }

    // Back to the live world after a replay: every splat visible, no airborne droplets.
    endReplay() {
        this.life.fill(0);
        this.bleedT = 0;
        this.showAt(Infinity, null);
    }

    clear() {
        this.life.fill(0);
        for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -1e5;
        this.points.geometry.attributes.position.needsUpdate = true;
        this.bleedT = 0;
        this.clearDecals();
    }

    update(dt) {
        if (this.bleedT > 0 && this.src) {
            this.bleedT -= dt;
            const k = Math.max(0, this.bleedT / 1.6);
            const o = this._p.set(this.src.x, this.src.y + 0.7, this.src.z);
            const rnd = { x: Math.random() - 0.5, z: Math.random() - 0.5 };
            // Carry fractions over, so the trail is the same at any frame rate.
            this.drip += 70 * dt * (0.3 + k);
            for (; this.drip >= 1; this.drip--) this._emit(o, rnd, 2, 1 + Math.random() * 2.5);
        }
        for (let i = 0; i < this.max; i++) {
            if (this.life[i] <= 0) continue;
            this.life[i] -= dt;
            const j = i * 3;
            this.vel[j + 1] -= 11 * dt;
            this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
            const gy = this.groundAt(this.pos[j], this.pos[j + 2]);
            if (this.pos[j + 1] <= gy + 0.02) {
                if (Math.random() < 0.45) this._splat(this.pos[j], gy, this.pos[j + 2]);
                this.life[i] = 0;
            }
            if (this.life[i] <= 0) this.pos[j + 1] = -1e5;
        }
        this.points.geometry.attributes.position.needsUpdate = true;
    }
}
