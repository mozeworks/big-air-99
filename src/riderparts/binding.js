import * as THREE from 'three';

// A stiff modern strap binding, built in the boot's own frame (x along the
// foot toward the toe, y up, z across; the boot sole sits at y = -0.066 and
// the deck top at y = -0.0835):
//   low side rails, tall at the heel and sweeping down to the toe, with the
//   middle cut out of them; a footbed between; a heel cup standing clear of
//   it round the back; bolted strap arms; a layered ankle strap and a slatted
//   toe cap, each pulled in by a ridged ladder through a ratchet on the
//   outside of the foot; and a tall highback of pressed carbon flake with a
//   lean adjuster on its spine, its foot down inside the heel cup.
// The highback is its own group so the rider can lean it with the shin; the
// pants cuff is meant to sit over it.

const DECK_Y = -0.0835, SOLE_Y = -0.066;
const BLACK = 0x17181b, SOFT = 0x26282d, RAIL = 0x565d66, LADDER = 0x101114, METAL = 0xb4b9c1, ORANGE = 0xf0682f;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const plastic = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x2c2f34, shininess: 28 });

// Thick shell from a parametric surface: f(u, v) -> { p, n } with u, v in
// 0..1. Builds the outer and inner skins (offset +-t/2 along n) and closes
// the four edges, so it reads as a solid moulded part from every angle.
function shell(f, nu, nv, t) {
    const pos = [], idx = [], uv = [];
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    const vert = (u, v, s) => { const r = f(u, v); P.copy(r.p).addScaledVector(r.n, s * t / 2); pos.push(P.x, P.y, P.z); uv.push(u, v); };
    for (const s of [1, -1]) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) vert(i / nu, j / nv, s);
    const W = nu + 1, L = W * (nv + 1);
    const id = (s, i, j) => (s ? L : 0) + j * W + i;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = id(0, i, j), b = id(0, i + 1, j), c = id(0, i + 1, j + 1), d = id(0, i, j + 1);
        idx.push(a, b, c, a, c, d);
        const a2 = id(1, i, j), b2 = id(1, i + 1, j), c2 = id(1, i + 1, j + 1), d2 = id(1, i, j + 1);
        idx.push(a2, c2, b2, a2, d2, c2);
    }
    // Edges: v = 0 and v = 1 rows, u = 0 and u = 1 columns.
    for (let i = 0; i < nu; i++) {
        for (const [j, flip] of [[0, false], [nv, true]]) {
            const a = id(0, i, j), b = id(0, i + 1, j), c = id(1, i + 1, j), d = id(1, i, j);
            flip ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c);
        }
    }
    for (let j = 0; j < nv; j++) {
        for (const [i, flip] of [[0, true], [nu, false]]) {
            const a = id(0, i, j), b = id(0, i, j + 1), c = id(1, i, j + 1), d = id(1, i, j);
            flip ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

// A path over the boot, with a way out from it at every point. c: a point
// inside the boot, so a strap wraps over it and not through it.
function over(pts, c) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => V(...p))), C = V(...c);
    return u => {
        const p = curve.getPoint(u), t = curve.getTangent(u), n = p.clone().sub(C);
        n.addScaledVector(t, -n.dot(t)).normalize();
        return { p, t, n, b: t.clone().cross(n).normalize() };
    };
}
// A band along it from u0 to u1: w(k) wide, t thick, `up` off the boot and
// `across` to one side.
function band(path, w, t, { u0 = 0, u1 = 1, up = 0, across = 0, n = 26 } = {}) {
    const wide = typeof w === 'function' ? w : () => w, off = typeof across === 'function' ? across : () => across;
    return shell((u, v) => {
        const f = path(u0 + (u1 - u0) * u);
        return { p: f.p.addScaledVector(f.b, off(u) + (v - 0.5) * wide(u)).addScaledVector(f.n, up), n: f.n };
    }, n, 2, t);
}
// Something sitting on it: x along the band, y out, z across.
function seat(g, path, u, up = 0, across = 0) {
    const f = path(u);
    return g.applyMatrix4(new THREE.Matrix4().makeBasis(f.t, f.n, f.b.clone().negate()).setPosition(f.p.addScaledVector(f.n, up).addScaledVector(f.b, across)));
}

// Parts in one colour each, all in one mesh.
class Kit {
    constructor() { this.pos = []; this.nor = []; this.col = []; }
    add(g, colour) {
        if (!g.attributes.normal) g.computeVertexNormals();
        g = g.index ? g.toNonIndexed() : g;
        const c = new THREE.Color(colour), P = g.attributes.position.array, N = g.attributes.normal.array;
        for (let i = 0; i < P.length; i++) { this.pos.push(P[i]); this.nor.push(N[i]); }
        for (let i = 0; i < P.length / 3; i++) this.col.push(c.r, c.g, c.b);
        return this;
    }
    mesh() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        return new THREE.Mesh(g, plastic);
    }
}

// The foot outline the chassis follows: superellipse, rounder toe than heel.
function outline(a, grow) {
    const cx = Math.cos(a), sy = Math.sin(a);
    const hw = (cx > 0 ? 0.072 : 0.064) + grow, hl = (cx > 0 ? 0.19 : 0.125) + grow, e = 0.6;
    return new THREE.Vector2(Math.sign(cx) * Math.abs(cx) ** e * hl, Math.sign(sy) * Math.abs(sy) ** e * hw);
}

const poly = pts => pts.map(([x, y]) => new THREE.Vector2(x, y));
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const disc = (r, h, n = 16) => new THREE.CylinderGeometry(r, r, h, n).rotateX(Math.PI / 2);   // facing out sideways

// Carbon flake pressed in a mould: dark shards at every angle. `mark` paints
// whatever is printed over it.
function carbon(w, h, mark) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    let s = 5;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = '#1b1c1f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w * h / 48; i++) {
        const x = r() * w, y = r() * h, a = r() * 6.3, l = 10 + r() * 30, t = 5 + r() * 13, k = 24 + r() ** 1.8 * 62;
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = `rgba(${k},${k + 1},${k + 4},0.6)`;
        g.beginPath(); g.moveTo(-l / 2, 0); g.lineTo(0, -t / 2); g.lineTo(l / 2, t * 0.2); g.lineTo(l * 0.1, t / 2); g.fill();
        g.restore();
    }
    mark?.(g, w, h);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
}
let prints = null;
function printed() {
    return prints ??= {
        highback: carbon(256, 384, (g, w) => {
            g.fillStyle = '#e9ebee'; g.textAlign = 'center';
            g.font = 'italic 900 104px Impact, "Arial Black", sans-serif';
            g.fillText("'99", w / 2 - 4, 150);
            g.fillRect(w / 2 - 62, 166, 124, 9);
        }),
        loop: (() => {
            const cv = document.createElement('canvas');
            cv.width = 512; cv.height = 64;
            const g = cv.getContext('2d');
            g.fillStyle = '#1a1b1e'; g.fillRect(0, 0, 512, 64);
            g.fillStyle = '#f0682f'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.font = '900 34px "Arial Black", Arial, sans-serif';
            g.translate(256, 34); g.scale(0.92, 1);
            g.fillText('MOSELEY', 0, 0);
            const tex = new THREE.CanvasTexture(cv);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = THREE.RepeatWrapping;
            tex.anisotropy = 8;
            return tex;
        })(),
    };
}
// The rider is mirrored to ride goofy: turn the printing round so it still reads.
export function mirrorBindings(on) {
    for (const t of Object.values(printed())) { t.repeat.x = on ? -1 : 1; t.offset.x = on ? 1 : 0; }
}

// side: which way is the outside of this foot (+1: +z, -1: -z).
export function buildBinding(colors = {}, side = 1) {
    const accent = colors.bindingAccent ?? ORANGE;
    const group = new THREE.Group(), all = new THREE.Group(), kit = new Kit();
    all.scale.z = side;                  // everything below has its ratchets on +z
    group.add(all);
    const { highback: carbonMap, loop: loopMap } = printed();
    // Print reads left to right from behind, whichever foot it's on.
    const reads = g => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) if (side > 0) uv.setX(i, 1 - uv.getX(i)); return g; };

    // ------------------------------------------------------------ chassis
    // Footbed, short of the toe, with grip pads showing at either end.
    {
        const pts = [];
        for (let i = 0; i < 40; i++) { const v = outline(i / 40 * Math.PI * 2, 0.006); pts.push(new THREE.Vector2(Math.min(v.x, 0.158), v.y)); }
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: SOLE_Y - DECK_Y - 0.002, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.003, bevelSegments: 1 });
        kit.add(g.rotateX(Math.PI / 2).translate(0, SOLE_Y, 0), BLACK);
        // The gas pedal: a wedge under the ball of the foot, out past the rails.
        kit.add(new THREE.ExtrudeGeometry(new THREE.Shape(poly([[0.12, DECK_Y], [0.176, DECK_Y], [0.178, SOLE_Y - 0.006], [0.168, SOLE_Y + 0.001], [0.12, SOLE_Y + 0.001]])), { depth: 0.124, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.002, bevelSegments: 1 }).translate(0, 0, -0.062), SOFT);
    }
    // Side rails.
    const PIVOT = [-0.036, -0.02];
    for (const s of [-1, 1]) {
        const rail = new THREE.Shape(poly([
            [-0.104, DECK_Y + 0.004], [-0.112, -0.062], [-0.092, -0.052], [-0.066, -0.034], [-0.054, -0.008], [-0.04, -0.002], [-0.022, -0.006], [-0.008, -0.022],
            [0.03, -0.036], [0.075, -0.05], [0.12, -0.0585], [0.152, -0.062], [0.162, -0.069], [0.16, DECK_Y + 0.003],
        ]));
        rail.holes.push(new THREE.Path(poly([[0.004, -0.0685], [0.012, -0.05], [0.034, -0.0525], [0.082, -0.0655], [0.078, -0.0695]])));
        rail.holes.push(new THREE.Path(poly([[-0.09, -0.0655], [-0.06, -0.046], [-0.05, -0.0655]])));
        const g = new THREE.ExtrudeGeometry(rail, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.002, bevelSegments: 2 });
        kit.add(g.translate(0, 0, s * 0.082 - 0.003), RAIL);
        // Darker shoe under the heel end, and a line of colour along the sill.
        kit.add(new THREE.ExtrudeGeometry(new THREE.Shape(poly([[-0.112, DECK_Y], [-0.114, -0.069], [-0.05, -0.0725], [-0.022, DECK_Y]])), { depth: 0.012, bevelEnabled: false }).translate(0, 0, s * 0.0835 - 0.006), BLACK);
        kit.add(box(0.062, 0.0022, 0.0012).translate(0.045, -0.0757, s * 0.0881), accent);
        // Bolts: the big one the strap arm turns on, a small one ahead of it.
        for (const [x, y, r, h] of [[PIVOT[0], PIVOT[1], 0.0135, 0.0125], [0.012, -0.033, 0.0075, 0.005]]) {
            kit.add(disc(r, h).translate(x, y, s * (0.0868 + h / 2)), BLACK);
            kit.add(disc(r * 0.62, 0.0015).translate(x, y, s * (0.0868 + h)), SOFT);
            for (const a of [0.5, 0.5 + Math.PI / 2]) kit.add(box(r * 0.85, r * 0.2, 0.0014).rotateZ(a).translate(x, y, s * (0.0875 + h)), METAL);
        }
        // Toe strap anchor.
        kit.add(disc(0.008, 0.007).translate(0.094, -0.06, s * 0.0895), BLACK);
        kit.add(disc(0.0042, 0.0014).translate(0.094, -0.06, s * 0.0935), METAL);
    }
    // Heel cup: a deep band from one rail round behind the heel to the other,
    // highest at the back, with daylight under it. The highback stands in it.
    const loopPath = (u, v, out = 0) => {
        const a = 1.66 + (Math.PI * 2 - 3.32) * u, o = outline(a, 0.0135), back = Math.max(0, -Math.cos(a)) ** 0.8;
        const n = V(o.x, 0, o.y * 1.6).normalize();
        return { p: V(o.x, -0.03 + 0.022 * back + (v - 0.5) * (0.026 + 0.018 * back), o.y).addScaledVector(n, out), n };
    };
    const cup = shell((u, v) => loopPath(u, v), 44, 2, 0.0075);
    {   // Print laid along it at one size, not bunched up round the corners.
        const run = [0];
        for (let i = 1; i <= 220; i++) run.push(run[i - 1] + loopPath(i / 220, 0.5).p.distanceTo(loopPath((i - 1) / 220, 0.5).p));
        const uv = cup.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, run[Math.round(uv.getX(i) * 220)] / run[220]);
    }
    const heelLoop = new THREE.Mesh(reads(cup), new THREE.MeshPhongMaterial({ map: loopMap, specular: 0x2c2f34, shininess: 28 }));
    all.add(heelLoop);
    for (const v of [0, 1]) kit.add(shell((u, w) => loopPath(u, v + (w - 0.5) * 0.13, 0.001), 44, 1, 0.0095), BLACK);    // rolled lips

    // -------------------------------------------------------------- straps
    // Ladder with its ridges, and the ratchet that bites on it. The buckle is
    // a frame round a lever, the big one in colour.
    const ladder = (path, u0, u1, up, w) => {
        kit.add(band(path, k => w * (k < 0.08 ? 0.7 + k * 3.7 : 1), 0.0032, { u0, u1, up, n: 22 }), LADDER);
        const N = Math.round((u1 - u0) * 62);
        for (let i = 1; i < N; i++) kit.add(seat(box(0.0024, 0.0026, w * 0.9), path, u0 + (u1 - u0) * i / N, up + 0.0026), SOFT);
    };
    const ratchet = (path, u, up, k, colour) => {
        const L = 0.031 * k, W = 0.0215 * k, frame = new THREE.Shape(poly([[-L, -W * 0.72], [-L * 0.72, -W], [L * 0.5, -W * 0.86], [L, -W * 0.5], [L * 1.04, W * 0.55], [L * 0.6, W * 0.92], [-L * 0.7, W], [-L, W * 0.7]]));
        frame.holes.push(new THREE.Path(poly([[-L * 0.5, -W * 0.55], [-L * 0.5, W * 0.55], [L * 0.55, W * 0.52], [L * 0.74, W * 0.25], [L * 0.72, -W * 0.3], [L * 0.45, -W * 0.5]])));
        const flat = (shape, h) => new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 2 }).rotateX(-Math.PI / 2);
        kit.add(seat(box(L * 1.8, 0.005 * k, W * 1.35), path, u, up), BLACK);                                       // body
        kit.add(seat(flat(frame, 0.0055 * k).rotateZ(0.1), path, u, up + 0.0045 * k), colour);
        kit.add(seat(box(L * 0.95, 0.0065 * k, W * 0.72).rotateZ(-0.1).translate(L * 0.02, 0, 0), path, u, up + 0.0085 * k), LADDER);   // lever
        for (const z of [-1, 1]) kit.add(seat(new THREE.CylinderGeometry(0.0034 * k, 0.0034 * k, 0.003, 10), path, u, up + 0.0118 * k, z * W * 0.1).translate(0, 0, 0), METAL);
        for (const z of [-1, 1]) kit.add(seat(new THREE.CylinderGeometry(0.0036 * k, 0.0036 * k, 0.0025, 10).translate(-L * 0.76, 0, z * W * 0.6), path, u, up + 0.011 * k), METAL);
    };

    // Ankle: arms up from the big bolts, a soft pad over the instep with a
    // moulded frame on top of it, slotted between its two ribs.
    const ankle = over([
        [PIVOT[0], PIVOT[1], -0.0945], [-0.006, 0.003, -0.094], [0.032, 0.026, -0.08], [0.068, 0.052, -0.048],
        [0.087, 0.068, 0],
        [0.068, 0.052, 0.048], [0.032, 0.026, 0.08], [-0.006, 0.003, 0.094], [PIVOT[0], PIVOT[1], 0.0945],
    ], [-0.01, -0.05, 0]);
    const swell = (lo, hi, k = 1) => u => lo + (hi - lo) * Math.sin(Math.PI * u) ** k;
    kit.add(band(ankle, 0.021, 0.0042, { u0: 0, u1: 0.27, up: 0.001, n: 10 }), BLACK);
    kit.add(band(ankle, 0.021, 0.0042, { u0: 0.77, u1: 1, up: 0.001, n: 10 }), BLACK);
    kit.add(band(ankle, swell(0.03, 0.068, 0.55), 0.008, { u0: 0.17, u1: 0.83, n: 30 }), SOFT);
    for (const s of [-1, 1]) kit.add(band(ankle, 0.0125, 0.0055, { u0: 0.18, u1: 0.82, up: 0.0062, across: u => s * swell(0.007, 0.0235, 0.6)(u), n: 30 }), BLACK);
    for (let i = 0; i < 8; i++) kit.add(seat(box(0.0065, 0.004, 0.04).rotateY(0.45), ankle, 0.27 + i * 0.062, 0.0055), BLACK);
    ladder(ankle, 0.4, 0.8, 0.0125, 0.0195);
    ratchet(ankle, 0.765, 0.0125, 1, accent);
    kit.add(seat(box(0.03, 0.006, 0.026), ankle, 0.225, 0.006), LADDER);                                            // fixed end, screwed on
    for (const x of [-0.007, 0.007]) kit.add(seat(new THREE.CylinderGeometry(0.003, 0.003, 0.003, 8).translate(x, 0, 0), ankle, 0.225, 0.0095), METAL);

    // Toe cap: two rails over the end of the boot with slats between them.
    const toe = over([
        [0.094, -0.06, -0.0905], [0.122, -0.043, -0.083], [0.156, -0.016, -0.058], [0.176, 0.004, -0.028],
        [0.181, 0.01, 0],
        [0.176, 0.004, 0.028], [0.156, -0.016, 0.058], [0.122, -0.043, 0.083], [0.094, -0.06, 0.0905],
    ], [0.07, -0.05, 0]);
    kit.add(band(toe, 0.017, 0.004, { u0: 0, u1: 0.24, n: 8 }), BLACK);
    kit.add(band(toe, 0.017, 0.004, { u0: 0.78, u1: 1, n: 8 }), BLACK);
    for (const s of [-1, 1]) kit.add(band(toe, 0.01, 0.007, { u0: 0.15, u1: 0.84, up: 0.002, across: u => s * swell(0.004, 0.0185, 0.5)(u), n: 28 }), BLACK);
    for (let i = 0; i < 8; i++) kit.add(seat(box(0.007, 0.0035, 0.036).rotateY(-0.5), toe, 0.25 + i * 0.07, 0.001), SOFT);
    ladder(toe, 0.5, 0.82, 0.0082, 0.015);
    ratchet(toe, 0.78, 0.0085, 0.74, LADDER);
    all.add(kit.mesh());

    // ------------------------------------------------------------ highback
    // Its foot follows the inside of the heel cup and stays down in there: it
    // tips from the very back of the cup, not from the ankle. Above the lip
    // it's waisted, then spreads to a rounded top a little higher outside.
    const highback = new THREE.Group(), trim = new Kit();
    const SEAT = outline(Math.PI, 0.0068);
    highback.position.set(SEAT.x, -0.024, 0);
    const step = THREE.MathUtils.smoothstep;
    const wing = v => 1.2 - 0.46 * step(v, 0.08, 0.45) + 0.18 * step(v, 0.5, 0.85);
    const plate = (u, v, inset = 0, out = 0) => {
        const e = (u - 0.5) * 2, edge = Math.abs(e);
        const corner = 1 - 0.3 * Math.max(0, (v - 0.86) / 0.14) ** 2.4;                         // shoulders rounded off
        const ang = Math.PI + e * (wing(v) - inset) * corner;
        const n = V(Math.cos(ang), 0, Math.sin(ang)), R = 0.083 + 0.01 * v * v + out;
        const foot = outline(ang, 0.0068 + out), k = step(v, 0.1, 0.42);
        const spine = 0.003 * Math.exp(-((e / 0.22) ** 2)) * k * (1 - v);                         // a rib up the middle
        const x = (foot.x - SEAT.x) * (1 - k) + (n.x * (R + spine) + 0.083 + 0.01) * k, z = foot.y * (1 - k) + n.z * R * 0.88 * k;
        // The bottom edge rises towards the sides, so tipping forward doesn't
        // drive the wings out under the cup.
        const low = Math.max(0, x) * 0.6, top = 0.268 - 0.03 * edge ** 3 + 0.007 * -e;
        return { p: V(x, low + (inset * 0.3 + v * (1 - inset * 0.42)) * (top - low), z), n };
    };
    // Two of them: the whole thing, and what's below the pants cuff for while
    // he's strapped in (his calf would come through the rest).
    const flake = new THREE.MeshPhongMaterial({ map: carbonMap, specular: 0x4a4d52, shininess: 40 });
    const [whole, worn] = [1, 0.4].map(cut => {
        const g = shell((u, v) => plate(u, v * cut), 36, Math.ceil(26 * cut), 0.0055), uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * cut);
        const m = new THREE.Mesh(reads(g), flake);
        m.add(new Kit().add(shell((u, v) => plate(u, v * cut, 0.13, -0.0055), 26, Math.ceil(16 * cut), 0.005), SOFT).mesh());   // calf pad
        highback.add(m);
        return m;
    });
    highback.userData.wear = on => { worn.visible = on; whole.visible = !on; };
    highback.userData.wear(false);
    // Lean adjuster on the spine.
    const back = 0.0035;
    trim.add(box(0.012, 0.046, 0.03).translate(back - 0.005, 0.064, 0), BLACK);
    trim.add(new THREE.ExtrudeGeometry(new THREE.Shape(poly([[0, 0], [0.011, 0], [0.007, 0.032], [0, 0.036]])), { depth: 0.019, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 1 }).rotateY(Math.PI).translate(back - 0.01, 0.048, 0.0095), SOFT);
    trim.add(box(0.006, 0.01, 0.011).translate(back - 0.02, 0.046, 0), METAL);
    highback.add(trim.mesh());
    all.add(highback);

    return { group, highback };
}
