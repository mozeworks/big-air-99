import * as THREE from 'three';
import { S_MIN, S_MAX, profileHeight } from './profile.js';
import { WALL_X, EDGE_X, BACK_S, FRONT_S, ROOF, POND } from './warehouse.js';

// The building round the indoor park: steel frame, corrugated walls, rows of
// lamps, pallet racks behind crash pads, murals, and the pond's water.
const BAY = 8;                       // metres between frames
const LAMPS = [-13, -4.5, 4.5, 13];  // lamp rows across
const FOG = new THREE.Color(0x8fa1b8);
export const HALL_FOG = [FOG.getHex(), 70, 400];

// The roof follows the hill, but not every dip in it.
const roofTable = [];
export function roofAt(s) {
    if (!roofTable.length) for (let u = S_MIN; u <= S_MAX; u += 2) {
        let sum = 0, n = 0;
        for (let v = u - 36; v <= u + 36; v += 2) { sum += profileHeight(v); n++; }
        roofTable.push(sum / n + ROOF);
    }
    const f = Math.min(roofTable.length - 1.001, Math.max(0, (s - S_MIN) / 2)), i = Math.floor(f);
    return roofTable[i] + (roofTable[i + 1] - roofTable[i]) * (f - i);
}

const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
function canvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}
const FONT = "Impact, 'Arial Black', sans-serif";

// Ribbed steel sheet, a panel line every few metres and rust along the seams.
function sheet(base, dark, light) {
    const t = canvas(256, 256, (g, w, h) => {
        for (let x = 0; x < w; x++) {
            const k = 0.5 + 0.5 * Math.sin(x / w * Math.PI * 2 * 16);
            g.fillStyle = k > 0.75 ? light : k < 0.25 ? dark : base;
            g.fillRect(x, 0, 1, h);
        }
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, w, 3);
        for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(90,60,40,${0.05 + 0.07 * ((i * 37) % 10) / 10})`; g.fillRect((i * 71) % w, 3, 2, 10 + (i * 53) % 60); }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

// A strip down the length of the shed between two edges: at(s, 0 | 1) -> [x, y].
function strip(at, material, s0, s1, step, u, vSize) {
    const pos = [], uv = [], idx = [];
    const n = Math.ceil((s1 - s0) / step);
    for (let i = 0; i <= n; i++) {
        const s = s0 + (s1 - s0) * i / n, a = at(s, 0), b = at(s, 1);
        pos.push(a[0], a[1], -s, b[0], b[1], -s);
        const v = Math.hypot(a[0] - b[0], a[1] - b[1]) / vSize;
        uv.push(s / u, 0, s / u, v);
        if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
}

// Lots of boxes at once. add(centre, size, colour, tilt round x, tilt round z)
class Boxes {
    constructor() { this.m = []; this.c = []; }
    add(x, y, z, w, h, d, color = 0xffffff, rx = 0, rz = 0) {
        this.m.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(w, h, d)));
        this.c.push(new THREE.Color(color));
    }
    beam(a, b, t, color) {
        const d = b.clone().sub(a), len = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(len));
        this.m.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(t, len, t)));
        this.c.push(new THREE.Color(color));
    }
    mesh(material) {
        const o = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, this.m.length);
        this.m.forEach((m, i) => { o.setMatrixAt(i, m); o.setColorAt(i, this.c[i]); });
        o.frustumCulled = false;
        return o;
    }
}

// A spray-painted wall piece: fat outlined letters over a splashy cloud.
function mural(text, inks, seed) {
    return canvas(1024, 320, (g, w, h) => {
        let r = seed;
        const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < 46; i++) {
            g.fillStyle = inks[i % 2 ? 0 : 1]; g.globalAlpha = 0.85;
            g.beginPath(); g.arc(90 + rnd() * (w - 180), h * (0.35 + rnd() * 0.35), 26 + rnd() * 50, 0, 7); g.fill();
        }
        g.globalAlpha = 1;
        let size = 210;
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        do g.font = `italic 900 ${size -= 6}px ${FONT}`; while (g.measureText(text).width > w - 130);
        for (const [dx, lw, col] of [[10, 40, '#111318'], [0, 34, '#111318'], [0, 16, '#ffffff']]) { g.strokeStyle = col; g.lineWidth = lw; g.strokeText(text, w / 2 + dx, h / 2 + dx); }
        const fill = g.createLinearGradient(0, h / 2 - size / 2, 0, h / 2 + size / 2);
        fill.addColorStop(0, inks[2]); fill.addColorStop(1, inks[3]);
        g.fillStyle = fill; g.fillText(text, w / 2, h / 2);
        for (let i = 0; i < 9; i++) { g.fillStyle = inks[3]; const x = 160 + rnd() * (w - 320); g.fillRect(x, h / 2 + size * 0.3, 5, 20 + rnd() * 70); }
    });
}

function water() {
    const RINGS = 24;
    const rings = Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0));
    const y = profileHeight(POND.s) + 0.005, seg = 72, pos = [0, 0, 0], idx = [];
    for (let i = 0; i < seg; i++) {
        const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = 1 / Math.pow(Math.abs(c) ** 3 + Math.abs(s) ** 3, 1 / 3);
        pos.push(c * r * (POND.hx + 0.12), 0, s * r * (POND.hs + 0.12));
        idx.push(0, 1 + (i + 1) % seg, 1 + i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
        transparent: true,
        uniforms: { t: { value: 0 }, rings: { value: rings }, roof: { value: roofAt(POND.s) - y }, fogC: { value: FOG } },
        vertexShader: 'varying vec3 w; void main() { w = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }',
        fragmentShader: /* glsl */`
            varying vec3 w;
            uniform float t, roof;
            uniform vec4 rings[${RINGS}];
            uniform vec3 fogC;
            void main() {
                vec2 p = w.xz, n = vec2(0.0);
                n += vec2(cos(p.x * 2.1 + p.y * 0.7 + t * 1.3), cos(p.y * 1.7 - p.x * 0.6 + t * 1.1)) * 0.022;
                n += vec2(cos(p.x * 4.7 - p.y * 2.9 - t * 2.1), cos(p.y * 5.3 + p.x * 2.2 + t * 1.8)) * 0.014;
                float foam = 0.0;
                for (int i = 0; i < ${RINGS}; i++) {
                    vec4 r = rings[i];
                    float age = t - r.z;
                    if (age < 0.0 || age > 3.0) continue;
                    vec2 d = p - r.xy; float q = length(d) + 1e-3, e = q - age * 2.4;
                    float k = r.w * exp(-e * e * 2.5) * exp(-age * 1.3);
                    n += d / q * sin(e * 7.0) * 0.4 * k;
                    foam += r.w * exp(-q * q * 1.4 / (0.2 + age)) * exp(-age * 2.2);
                }
                vec3 N = normalize(vec3(-n.x, 1.0, -n.y)), V = normalize(w - cameraPosition), R = reflect(V, N);
                float fres = 0.08 + 0.92 * pow(1.0 - max(0.0, dot(-V, N)), 4.0);
                // What's overhead: the lamps, in their rows.
                vec2 up = p + R.xz / max(R.y, 0.05) * roof;
                float lx = min(min(abs(up.x + 13.0), abs(up.x + 4.5)), min(abs(up.x - 4.5), abs(up.x - 13.0)));
                float lz = abs(mod(up.y + 4.0, 8.0) - 4.0);
                float lamp = smoothstep(1.5, 0.5, lx) * smoothstep(1.3, 0.4, lz) * step(0.05, R.y);
                vec3 col = mix(vec3(0.02, 0.22, 0.33), vec3(0.20, 0.27, 0.36), fres) + vec3(1.0, 0.97, 0.88) * lamp * (0.35 + fres);
                col = mix(col, vec3(0.92, 0.97, 1.0), clamp(foam, 0.0, 0.85));
                col = mix(col, fogC, smoothstep(70.0, 400.0, length(w - cameraPosition)));
                gl_FragColor = vec4(col, 0.72 + 0.25 * max(fres, clamp(foam + lamp, 0.0, 1.0)));
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(POND.x, y, -POND.s);
    // A line of blue dye round the edge, lying on the snow.
    const rim = [], ri = [];
    for (let i = 0; i <= seg; i++) for (const w of [0.02, 0.34]) {
        const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = 1 / Math.pow(Math.abs(c) ** 3 + Math.abs(s) ** 3, 1 / 3);
        const x = c * r * (POND.hx + w), z = s * r * (POND.hs + w);
        rim.push(x, Math.max(0.012, profileHeight(POND.s - z) - y + 0.02), z);
        if (i < seg && w < 0.1) { const k = i * 2; ri.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
    rg.setIndex(ri);
    rg.computeVertexNormals();
    mesh.add(new THREE.Mesh(rg, lam(0x2f6bff, { side: THREE.DoubleSide })));
    mesh.userData.noShadow = true;
    let next = 0;
    return {
        mesh,
        ripple(x, z, amp) { rings[next = (next + 1) % RINGS].set(x, z, mat.uniforms.t.value, amp); },
        update(dt) { mat.uniforms.t.value += dt; },
    };
}

export function buildWarehouse(scene, heightAt) {
    const hall = new THREE.Group();
    hall.userData.noShadow = true;       // the lamps are inside it: nothing here blocks them
    const wallTex = sheet('#8794a3', '#66717f', '#a3afbd'), roofTex = sheet('#4b5562', '#39424d', '#5b6673');
    const wallMat = lam(0xffffff, { map: wallTex, side: THREE.DoubleSide, emissive: 0x2a3038 });
    const roofMat = lam(0xffffff, { map: roofTex, side: THREE.DoubleSide, emissive: 0x20262e });
    for (const k of [-1, 1]) hall.add(strip((s, e) => [k * WALL_X, e ? roofAt(s) + 0.3 : profileHeight(s) - 2], wallMat, BACK_S, FRONT_S, 4, 4, 5));
    for (const k of [-1, 1]) hall.add(strip((s, e) => (e ? [0, roofAt(s) + 2.4] : [k * (WALL_X + 0.3), roofAt(s) + 0.2]), roofMat, BACK_S, FRONT_S, 4, 4, 5));

    // Frames: a column each side and a truss across, tied together lengthways.
    const steel = new Boxes(), lamps = new Boxes(), STEEL = 0x39424f, BRIGHT = 0xd9622b;
    const v = (x, y, s) => new THREE.Vector3(x, y, -s), glow = [];
    for (let s = BACK_S + 2, i = 0; s < FRONT_S; s += BAY, i++) {
        const top = roofAt(s), low = profileHeight(s) - 1;
        for (const k of [-1, 1]) {
            steel.add(k * (WALL_X - 0.2), (top + low) / 2, -s, 0.36, top - low, 0.3, BRIGHT);
            steel.beam(v(k * (WALL_X - 0.3), top, s), v(0, top + 2.1, s), 0.2, STEEL);
        }
        const y = top - 0.5;
        steel.beam(v(-WALL_X + 0.3, y, s), v(WALL_X - 0.3, y, s), 0.16, STEEL);
        for (let j = 0; j < 8; j++) {
            const x0 = -WALL_X + 1 + j * 5.5, x1 = x0 + 2.75, roof = x => top + 2.1 * (1 - Math.abs(x) / WALL_X);
            steel.beam(v(x0, y, s), v(x1, roof(x1), s), 0.09, STEEL);
            steel.beam(v(x1, roof(x1), s), v(Math.min(WALL_X - 1, x0 + 5.5), y, s), 0.09, STEEL);
        }
        if (s + BAY < FRONT_S) for (const x of [-15, -7.5, 0, 7.5, 15]) steel.beam(v(x, y + 0.4, s), v(x, roofAt(s + BAY) - 0.1, s + BAY), 0.08, STEEL);
        for (const x of LAMPS) {
            steel.add(x, y - 0.3, -s, 1.5, 0.22, 0.75, 0x2b3038);
            lamps.add(x, y - 0.44, -s, 1.35, 0.06, 0.6);
            glow.push(x, y - 0.55, -s);
        }
    }
    hall.add(steel.mesh(lam(0xffffff, { emissive: 0x14181d })), lamps.mesh(new THREE.MeshBasicMaterial({ color: 0xfffaf0, fog: false })));
    const halo = canvas(64, 64, g => {
        const r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
        r.addColorStop(0, 'rgba(255,248,228,0.8)'); r.addColorStop(0.25, 'rgba(255,246,226,0.24)'); r.addColorStop(1, 'rgba(255,246,226,0)');
        g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    });
    const gp = new THREE.BufferGeometry();
    gp.setAttribute('position', new THREE.Float32BufferAttribute(glow, 3));
    const halos = new THREE.Points(gp, new THREE.PointsMaterial({ map: halo, size: 5.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halos.frustumCulled = false;
    hall.add(halos);

    // Crash pads along both sides, and pallet racks standing behind them.
    const pads = new Boxes(), racks = new Boxes(), PAD = [0x2456b8, 0xe2581f, 0x2456b8, 0xf0f0ea], CARD = [0xb98a55, 0xa87a48, 0xc79a66, 0x9c7550];
    let r = 5;
    const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (const k of [-1, 1]) {
        for (let s = BACK_S + 1.5, i = 0; s < FRONT_S; s += 3, i++) {
            const slope = Math.atan2(profileHeight(s - 1.5) - profileHeight(s + 1.5), 3);
            pads.add(k * (EDGE_X + 0.75), profileHeight(s) + 0.9, -s, 0.4, 2.1, 3 / Math.cos(slope) - 0.06, PAD[i % 4], -slope);
        }
        for (let s = 34; s < FRONT_S - 20; s += 6) {
            if (rnd() < 0.3) continue;
            const y = profileHeight(s) - 0.4, tiers = 3;
            for (const e of [-2.6, 2.6]) racks.add(k * 22, y + 3.6, -(s + e), 0.1, 7.2, 0.1, 0x2456b8);
            for (let j = 1; j <= tiers; j++) {
                racks.add(k * 22, y + j * 2.2, -s, 1.3, 0.12, 5.3, 0xe2581f);
                for (let b = -1; b <= 1; b++) if (rnd() < 0.78) {
                    const h = 0.8 + rnd() * 0.8;
                    racks.add(k * (22 + rnd() * 0.15), y + j * 2.2 + 0.06 + h / 2, -(s + b * 1.65), 1.05, h, 1.2 + rnd() * 0.3, CARD[Math.floor(rnd() * 4)]);
                }
            }
        }
    }
    hall.add(pads.mesh(lam(0xffffff, { emissive: 0x101010 })), racks.mesh(lam(0xffffff, { emissive: 0x151515 })));

    // Murals high on the walls.
    const TAGS = [['SEND IT', ['#19c3d6', '#ff2d8a', '#fff34a', '#ff7a1f']], ["BIG AIR '99", ['#7bd63b', '#2456b8', '#ffffff', '#7fe0ff']], ['NO SNOW DAYS', ['#ff7a1f', '#7a3fb0', '#fff34a', '#ff2d8a']], ['GNARLY', ['#ff2d8a', '#fff34a', '#7bffcf', '#1f9e8f']]];
    [[66, 1, 0], [98, -1, 1], [170, -1, 2], [168, 1, 1], [226, 1, 3], [262, -1, 0], [318, 1, 2], [322, -1, 3]].forEach(([s, k, i], n) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(15, 4.7), new THREE.MeshLambertMaterial({ map: mural(...TAGS[i], 31 + n * 7), transparent: true, emissive: 0x3a3a3a }));
        const slope = Math.atan2(roofAt(s - 5) - roofAt(s + 5), 10);
        m.position.set(k * (WALL_X - 0.45), roofAt(s) - 4.1, -s);
        m.rotation.order = 'YXZ';
        m.rotation.set(0, -k * Math.PI / 2, -k * slope);
        hall.add(m);
    });
    // Cloth banners off the trusses.
    [['THE WAREHOUSE', '#c4161c', 40], ['GO BIG OR GO HOME', '#1f4fa8', 136], ['MIND THE POND', '#1d1d1d', 274]].forEach(([text, bg, at]) => {
        const s = BACK_S + 2 + Math.round((at - BACK_S - 2) / BAY) * BAY;
        const map = canvas(1024, 128, (g, w, h) => {
            g.fillStyle = bg; g.fillRect(0, 0, w, h);
            g.fillStyle = '#ffd21f'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
            g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 900 92px ${FONT}`;
            g.fillText(text, w / 2, h / 2 + 4);
        });
        for (const turn of [0, Math.PI]) {           // reads right from both sides
            const b = new THREE.Mesh(new THREE.PlaneGeometry(16, 2), new THREE.MeshLambertMaterial({ map, emissive: 0x2a2a2a }));
            b.position.set(0, roofAt(s) - 1.7, -s);
            b.rotation.y = turn;
            hall.add(b);
        }
    });

    // The two ends. Up top the way in; at the bottom, loading doors with the
    // daylight coming through the open one.
    for (const [s, turn] of [[BACK_S, Math.PI], [FRONT_S, 0]]) {
        const lo = profileHeight(s) - 1.5, hi = roofAt(s) + 2.6, w = WALL_X * 2 + 0.6;
        const map = wallTex.clone();
        map.repeat.set(w / 4, (hi - lo) / 5);
        map.needsUpdate = true;
        const end = new THREE.Mesh(new THREE.PlaneGeometry(w, hi - lo), lam(0xffffff, { map, emissive: 0x2a3038, side: THREE.DoubleSide }));
        end.position.set(0, (lo + hi) / 2, -s);
        hall.add(end);
        const z = -s + (turn ? -0.2 : 0.2), y = profileHeight(s);
        [-12, 0, 12].forEach((x, i) => {
            const open = !turn && i === 1;
            const map = open ? null : canvas(128, 128, g => { for (let q = 0; q < 16; q++) { g.fillStyle = q % 2 ? '#c7ccd2' : '#aeb5bd'; g.fillRect(0, q * 8, 128, 8); } });
            const door = new THREE.Mesh(new THREE.PlaneGeometry(7, 6), open ? new THREE.MeshBasicMaterial({ color: 0xeaf6ff, fog: false }) : lam(0xffffff, { map, emissive: 0x222222 }));
            door.position.set(x, y + 3, z);
            door.rotation.y = turn;
            const head = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.6, 0.4), lam(0xe2581f));
            head.position.set(x, y + 6.2, z);
            hall.add(door, head);
        });
        const big = new THREE.Mesh(new THREE.PlaneGeometry(20, 6.2), new THREE.MeshLambertMaterial({ map: mural(turn ? 'DROP IN' : 'THE END', TAGS[turn ? 3 : 0][1], 77), transparent: true, emissive: 0x3a3a3a }));
        big.position.set(0, y + 10, z);
        big.rotation.y = turn;
        hall.add(big);
    }
    scene.add(hall);
    const pond = water();
    scene.add(pond.mesh);

    // Keep a camera inside the building.
    const keepIn = p => {
        const s = Math.min(FRONT_S - 1, Math.max(BACK_S + 1, -p.z)), x = Math.max(-EDGE_X, Math.min(EDGE_X, p.x));
        const y = Math.max(heightAt(x, -s) + 0.5, Math.min(roofAt(s) - 1.2, p.y));
        const moved = x !== p.x || -s !== p.z || y !== p.y;
        p.set(x, y, -s);
        return moved;
    };
    return { group: hall, pond, keepIn };
}
