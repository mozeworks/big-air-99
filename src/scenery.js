import * as THREE from 'three';
import { SKY_LOW } from './fx.js';
import { IS_WAREHOUSE } from './level.js';

// The mountain around the run: low winter sun with real shadows, snow-laden
// pines, and the range on the horizon.

// ----------------------------------------------------------------- sun
// Ahead and to the right, low; or the warehouse's lamps, high up.
export const SUN_DIR = (IS_WAREHOUSE ? new THREE.Vector3(38, 92, -30) : new THREE.Vector3(88, 72, -84)).normalize();
const REACH = 58;      // half-width (m) of the area that gets shadows
const AHEAD = 34;      // its centre, this far down the hill from the rider

// Let shadows fade out at the edge of that area instead of ending in a line.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace('return shadow;', `
        vec2 shEdge = abs(shadowCoord.xy * 2.0 - 1.0);
        return mix(shadow, 1.0, smoothstep(0.82, 0.98, max(shEdge.x, shEdge.y)));`);

export class Sunlight {
    constructor(scene, renderer) {
        this.scene = scene;
        this.renderer = renderer;
        this.hemi = IS_WAREHOUSE ? new THREE.HemisphereLight(0xdfe8f5, 0xc4d2e6, 1.75) : new THREE.HemisphereLight(0xb4cdfb, 0xe4ecf8, 1.65);
        this.sun = new THREE.DirectionalLight(IS_WAREHOUSE ? 0xfff6e6 : 0xffeed6, IS_WAREHOUSE ? 1.5 : 2.45);
        scene.add(this.hemi, this.sun, this.sun.target);
        this.sun.position.copy(SUN_DIR).multiplyScalar(150);
        const sh = this.sun.shadow, c = sh.camera;
        this.sun.castShadow = true;
        this.size = Math.min(4096, renderer.capabilities.maxTextureSize);
        sh.mapSize.set(this.size, this.size);
        c.left = c.bottom = -REACH; c.right = c.top = REACH;
        c.near = 10; c.far = 330;
        sh.bias = -0.0004; sh.normalBias = 0.035;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        // Once a frame, not again for the mirror.
        renderer.shadowMap.autoUpdate = false;
        // The light's own axes, to move it in whole texels: otherwise every
        // shadow edge crawls as he rides.
        this.right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
        this.up = new THREE.Vector3().crossVectors(SUN_DIR, this.right);
        this.c = new THREE.Vector3();
        this.tick = 0;
    }

    // For slower machines: a coarser shadow map.
    setSize(px) {
        const sh = this.sun.shadow;
        this.size = Math.min(px, this.renderer.capabilities.maxTextureSize);
        sh.mapSize.set(this.size, this.size);
        sh.map?.dispose(); sh.map = null;
    }

    // Everything solid casts and catches shadows. Things turn up during a run
    // (gear, bears, the rescue), so look again now and then.
    tag(root, on = true) {
        for (const o of root.children) {
            const skip = !on || o.userData.noShadow;
            if (o.isMesh && !o.userData.shadowed) {
                o.userData.shadowed = true;
                const m = Array.isArray(o.material) ? o.material[0] : o.material;
                const lit = m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial;
                if (lit && !skip) {
                    o.castShadow = !o.userData.ground && !m.transparent;
                    o.receiveShadow = true;
                }
            }
            this.tag(o, !skip);
        }
    }

    update(focus) {
        if (this.tick++ % 30 === 0) this.tag(this.scene);
        const c = this.c.copy(focus), step = 2 * REACH / this.size;
        c.z -= AHEAD; c.y -= AHEAD * 0.4;
        const r = c.dot(this.right), u = c.dot(this.up);
        c.addScaledVector(this.right, Math.round(r / step) * step - r).addScaledVector(this.up, Math.round(u / step) * step - u);
        this.sun.target.position.copy(c);
        this.sun.position.copy(c).addScaledVector(SUN_DIR, 150);
        this.renderer.shadowMap.needsUpdate = true;
    }
}

// --------------------------------------------------------------- pines
// Boughs in whorls up a trunk, each one drooping, with snow lying along its
// back. `reach` is how far they stick out, `sag` how far they hang per unit
// of that, both going up the tree (u, 0..1).
export function boughs({ seed, tiers, y0, y1, around, sag, thick, snowy, reach, greens }) {
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pos = [], col = [], nor = [];
    const green = new THREE.Color(greens[0]), dark = new THREE.Color(greens[1]), snow = new THREE.Color(0xf3f8ff), frost = new THREE.Color(0x8ea9a4);
    const n = new THREE.Vector3();
    const put = (p, c, ax, az) => {
        pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b);
        // Soft, rounded lighting: as if the tree were one full shape.
        n.set(p[0] * 0.6 + ax * 0.3, 1.1, p[2] * 0.6 + az * 0.3).normalize(); nor.push(n.x, n.y, n.z);
    };
    for (let t = 0; t < tiers; t++) {
        const u = t / (tiers - 1), y = y0 + (y1 - y0) * Math.pow(u, 0.92);
        const out = reach(u), count = Math.round(around * (1 - 0.46 * u));
        for (let b = 0; b < count; b++) {
            const a = (b + rand() * 0.7 + t * 0.37) / count * Math.PI * 2;
            const r = out * (0.62 + rand() * 0.5), droop = r * sag * (0.65 + rand() * 0.7), w = r * (0.15 + rand() * 0.07) + 0.026 * reach(0);
            const ax = Math.cos(a), az = Math.sin(a);
            const at = (along, side, h) => [ax * along - az * side, y + h, az * along + ax * side];
            const root = at(0, 0, thick * 2), tip = at(r, 0, -droop), mid = at(r * 0.58, 0, -droop * 0.3 + thick);
            const L = at(r * 0.6, w, -droop * 0.75), R = at(r * 0.6, -w, -droop * 0.75), under = at(r * 0.45, 0, -droop * 0.85 - thick);
            const load = rand() < snowy ? snow : rand() < 0.5 ? frost : green, edge = rand() < 0.4 ? frost : green;
            for (const [p, cp, q, cq, s, cs] of [
                [root, load, L, edge, mid, load], [L, edge, tip, frost, mid, load],
                [tip, frost, R, edge, mid, load], [R, edge, root, load, mid, load],
                [root, dark, under, dark, L, green], [under, dark, tip, green, L, green],
                [root, dark, R, green, under, dark], [under, dark, R, green, tip, green],
            ]) { put(p, cp, ax, az); put(q, cq, ax, az); put(s, cs, ax, az); }
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
}
// About 7 m tall and 1.9 m out at the bottom, before scaling.
export const pineGeometry = seed => boughs({
    seed, tiers: 19, y0: 1, y1: 6.9, around: 13, sag: 0.43, thick: 0.08, snowy: 0.85,
    reach: u => 1.95 * Math.pow(1 - u, 0.85) + 0.16,
    greens: [0x1f4a35, 0x10241b],
});

// --------------------------------------------------------------- range
function hash(i, j) {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// Sharp crests with spurs running off them.
function ridged(x, y) {
    let h = 0, amp = 0.55, f = 1, prev = 1;
    for (let o = 0; o < 6; o++) {
        const r = 1 - Math.abs(noise(x * f + o * 17.3, y * f - o * 9.1) * 2 - 1);
        h += r * r * amp * prev;
        prev = 0.35 + 0.65 * r; amp *= 0.5; f *= 2.07;
    }
    return h;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// A ring of mountains hung on the sky, which travels with the camera: the run
// drops so far that peaks left in place would end up floating overhead.
// Returns its material, for the weather.
export function buildRange(sky) {
    const AROUND = 640, OUT = 44, R0 = 480, R1 = 1180;
    const pos = new Float32Array((AROUND + 1) * OUT * 3), idx = [];
    for (let k = 0; k < OUT; k++) for (let i = 0; i <= AROUND; i++) {
        const a = (i % AROUND) / AROUND * Math.PI * 2, r = R0 + (R1 - R0) * k / (OUT - 1);
        const x = Math.sin(a) * r, z = Math.cos(a) * r, o = (k * (AROUND + 1) + i) * 3;
        const big = 0.55 + 0.75 * noise(x * 0.0035 + 40, z * 0.0035 + 7);
        const h = ridged(x * 0.0031 + 11, z * 0.0031 + 3) * big * smooth(R0, 900, r);
        pos[o] = x; pos[o + 1] = -130 + 275 * h; pos[o + 2] = z;
        if (k && i) {
            const d = k * (AROUND + 1) + i, c = d - 1, b = d - AROUND - 1, e = b - 1;
            idx.push(e, c, b, b, c, d);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Snow lies wherever it isn't too steep; rock shows through the faces.
    const nor = g.attributes.normal, col = new Float32Array(pos.length);
    const snow = new THREE.Color(0xf2f7ff), rock = new THREE.Color(0x454c5c), c = new THREE.Color();
    for (let i = 0; i < nor.count; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        const patch = (noise(x * 0.03, z * 0.03 + y * 0.05) + noise(x * 0.09, z * 0.09) * 0.6 - 0.8) * 0.36;
        c.copy(rock).lerp(snow, smooth(0.5, 0.62, nor.getY(i) + patch));
        c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false });
    const haze = { value: new THREE.Color(SKY_LOW) }, tint = { value: sky.material.color };
    mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { haze, tint });
        sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vRel;\nvoid main() {')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvRel = (modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition;');
        // Air between here and there: more of it farther off and lower down.
        sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 haze, tint;\nvarying vec3 vRel;\nvoid main() {')
            .replace('#include <opaque_fragment>', `
                float air = 0.12 + 0.4 * smoothstep(600.0, 1150.0, length(vRel.xz));
                outgoingLight = mix(outgoingLight, haze * tint, max(air, 1.0 - smoothstep(-95.0, 60.0, vRel.y)));
                #include <opaque_fragment>`);
    };
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    sky.userData.noShadow = true;
    sky.add(mesh);
    return [mat];
}

// High thin cloud and a glow round the sun, painted onto the sky dome.
export function dressSky(sky) {
    sky.material.onBeforeCompile = sh => {
        sh.uniforms.sunDir = { value: SUN_DIR };
        sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vDir;\nvoid main() {\nvDir = position;');
        sh.fragmentShader = sh.fragmentShader.replace('void main() {', `
            varying vec3 vDir;
            uniform vec3 sunDir;
            float cHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
            float cNoise(vec2 p) {
                vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
                return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x), mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), f.x), f.y);
            }
            void main() {`)
            .replace('#include <color_fragment>', `#include <color_fragment>
                {
                    vec3 d = normalize(vDir);
                    vec2 p = d.xz / (max(d.y, 0.0) + 0.16) * vec2(0.9, 2.1);
                    p += 0.7 * vec2(cNoise(p * 0.8), cNoise(p * 0.8 + 9.0));
                    float c = 0.0, a = 0.5;
                    for (int i = 0; i < 5; i++) { c += a * cNoise(p); p = p * 2.1 + 5.0; a *= 0.5; }
                    float cloud = smoothstep(0.42, 0.78, c) * smoothstep(0.03, 0.22, d.y) * 0.75;
                    float s = max(dot(d, sunDir), 0.0);
                    diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * vec3(0.97, 0.98, 1.0), cloud);
                    diffuseColor.rgb += diffuse * vec3(1.0, 0.86, 0.66) * (0.28 * pow(s, 8.0) + 0.5 * pow(s, 160.0));
                }`);
    };
    sky.material.needsUpdate = true;
}
