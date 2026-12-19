// The two spring-break fans at the finish line: smooth, rounded people to
// match the rider, in bikinis, shades and fuzzy snow boots.
// Two tall, full-figured women.
//
// buildFan(i) -> Group facing +Z, feet at y = 0, about 1.77 m tall. Joints are
// pivots in userData (hips, knees, shoulders, elbows, head, hair), posed by
// runPose() and hugPose().
import * as THREE from 'three';

const LOOKS = [
    { skin: 0xe9b795, suit: 0xff2d8a, trim: 0xffd1e6, hair: 0xe6c26a, hairDark: 0xb98f3e, lips: 0xc9505f, tail: false },
    { skin: 0xa8693f, suit: 0x12b9ae, trim: 0xd6fff6, hair: 0x7a3417, hairDark: 0x4f1f0e, lips: 0x8e3340, tail: true },
];
const FUR = 0xf4ead8, BOOT = 0xc79a6b, SOLE = 0x6b4a33;
const HIP_Y = 0.86, THIGH = 0.41, SHOULDER = new THREE.Vector3(0.177, 1.308, -0.002), UPPER = 0.265;

const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const bell = (x, w) => Math.exp(-(x / w) * (x / w));

// Skin a stack of rings [y, half width, front depth, back depth, z offset]
// with smooth curves between them. `shape(p, a, y)` can push points about;
// a = 0 is the front, + toward +X. The seam is at the back.
export function loft(rings, { rows = 24, sides = 22, shape } = {}) {
    const curve = k => {
        const f = k * (rings.length - 1), i = Math.min(rings.length - 2, Math.floor(f)), t = f - i;
        const r = j => rings[Math.max(0, Math.min(rings.length - 1, j))];
        return rings[0].map((_, c) => {
            const p0 = r(i - 1)[c], p1 = r(i)[c], p2 = r(i + 1)[c], p3 = r(i + 2)[c];
            return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
        });
    };
    const pos = [], uv = [], idx = [], v = new THREE.Vector3();
    const y0 = rings[0][0], y1 = rings[rings.length - 1][0];
    for (let i = 0; i <= rows; i++) {
        const [y, w, f, b, cz = 0] = curve(i / rows);
        for (let j = 0; j <= sides; j++) {
            const a = (j / sides) * Math.PI * 2 - Math.PI;
            v.set(Math.sin(a) * Math.max(0, w), y, Math.cos(a) * Math.max(0, Math.cos(a) > 0 ? f : b) + cz);
            shape?.(v, a, y);
            pos.push(v.x, v.y, v.z);
            uv.push(j / sides, (y - y0) / (y1 - y0));
            if (i < rows && j < sides) {
                const p = i * (sides + 1) + j, q = p + sides + 1;
                if (y1 > y0) idx.push(p, p + 1, q + 1, p, q + 1, q);
                else idx.push(p, q + 1, p + 1, p, q, q + 1);
            }
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Same normal on both sides of the seam, so it doesn't show.
    const n = g.attributes.normal, m = new THREE.Vector3();
    for (let i = 0; i <= rows; i++) {
        const p = i * (sides + 1), q = p + sides;
        m.set(n.getX(p) + n.getX(q), n.getY(p) + n.getY(q), n.getZ(p) + n.getZ(q)).normalize();
        n.setXYZ(p, m.x, m.y, m.z);
        n.setXYZ(q, m.x, m.y, m.z);
    }
    return g;
}

export const ball = (r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    return m;
};

// ------------------------------------------------------------------ body
const TORSO = [
    [0.765, 0.02, 0.02, 0.02, 0], [0.787, 0.12, 0.08, 0.092, 0], [0.83, 0.18, 0.102, 0.128, 0], [0.885, 0.197, 0.106, 0.136, 0],
    [0.945, 0.183, 0.102, 0.117, 0], [1.015, 0.149, 0.092, 0.09, 0], [1.08, 0.127, 0.085, 0.078, 0], [1.15, 0.143, 0.094, 0.086, 0],
    [1.22, 0.17, 0.105, 0.1, 0], [1.285, 0.181, 0.098, 0.102, 0], [1.325, 0.18, 0.079, 0.088, 0], [1.356, 0.148, 0.06, 0.069, -0.004],
    [1.385, 0.077, 0.051, 0.054, -0.006], [1.42, 0.051, 0.047, 0.049, -0.002], [1.5, 0.047, 0.045, 0.046, 0.006],
];

// Skin with the swimsuit drawn on: crisp edges, and it can't poke through.
function torsoTexture(L) {
    const W = 1024, H = 1024, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d'), y0 = TORSO[0][0], y1 = TORSO[TORSO.length - 1][0];
    // The rows are evenly spread over the rings, the texture over the height.
    const X = a => (a / (Math.PI * 2) + 0.5) * W, Y = y => (1 - (y - y0) / (y1 - y0)) * H;
    const css = (a, b = a, t = 0) => mix(a, b, t).getStyle();
    g.fillStyle = css(L.skin);
    g.fillRect(0, 0, W, H);
    const shade = css(L.skin, 0x6a2d1a, 0.22);
    // Collarbones, the line down the middle and a navel, all faint.
    g.strokeStyle = shade; g.lineCap = 'round';
    g.globalAlpha = 0.5; g.lineWidth = 7;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 0.12), Y(1.348)); g.quadraticCurveTo(X(s * 0.5), Y(1.338), X(s * 1.1), Y(1.35)); g.stroke(); }
    g.globalAlpha = 0.25; g.lineWidth = 9;
    g.beginPath(); g.moveTo(X(0), Y(1.15)); g.lineTo(X(0), Y(1.04)); g.stroke();
    g.beginPath(); g.moveTo(X(Math.PI) - 4, Y(1.3)); g.lineTo(X(Math.PI) - 4, Y(0.96)); g.moveTo(4, Y(1.3)); g.lineTo(4, Y(0.96)); g.stroke();
    g.globalAlpha = 0.7;
    g.beginPath(); g.ellipse(X(0), Y(1.03), 7, 11, 0, 0, 7); g.fillStyle = shade; g.fill();
    g.globalAlpha = 1;
    const fill = (path, edge = true) => {
        g.beginPath(); path(); g.closePath();
        g.fillStyle = css(L.suit); g.fill();
        if (edge) { g.strokeStyle = css(L.trim); g.lineWidth = 7; g.stroke(); }
    };
    // Bottoms: high-waisted, a full seat.
    fill(() => {
        g.moveTo(-9, Y(0.985));
        g.quadraticCurveTo(X(-1.5), Y(0.99), X(0), Y(0.965));
        g.quadraticCurveTo(X(1.5), Y(0.99), W + 9, Y(0.985));
        g.lineTo(W + 9, H + 9); g.lineTo(-9, H + 9);
    });
    // Top: a sporty band all the way round with a scooped neck, and straps.
    fill(() => {
        g.moveTo(-9, Y(1.235));
        g.lineTo(X(-1.6), Y(1.245));
        g.quadraticCurveTo(X(-0.95), Y(1.3), X(-0.72), Y(1.298));
        g.quadraticCurveTo(X(0), Y(1.225), X(0.72), Y(1.298));
        g.quadraticCurveTo(X(0.95), Y(1.3), X(1.6), Y(1.245));
        g.lineTo(W + 9, Y(1.235)); g.lineTo(W + 9, Y(1.175));
        g.quadraticCurveTo(X(0), Y(1.155), -9, Y(1.175));
    });
    g.strokeStyle = css(L.suit); g.lineWidth = 20;
    for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(X(s * 0.75), Y(1.29)); g.lineTo(X(s * 1.0), Y(1.375)); g.stroke();
        g.beginPath(); g.moveTo(X(s * 2.45), Y(1.235)); g.lineTo(X(s * 2.1), Y(1.375)); g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

function buildTorso(L) {
    return new THREE.Mesh(loft(TORSO, {
        rows: 56, sides: 40,
        shape(p, a, y) {
            const front = Math.max(0, Math.cos(a));
            p.z += 0.036 * front * bell(y - 1.22, 0.06) * (bell(a - 0.55, 0.45) + bell(a + 0.55, 0.45));
            p.z += 0.004 * front * bell(y - 0.985, 0.05);                          // a soft stomach
            p.z += 0.008 * bell(Math.abs(a) - Math.PI, 0.2) * bell(y - 1.12, 0.14);   // and the hollow of the back
        },
    }), lam(0xffffff, { map: torsoTexture(L) }));
}

// ------------------------------------------------------------------ legs
// Fleece: bumps all over a smooth shape.
const fluffy = (g, amount) => {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const k = amount * (Math.sin(x * 190 + y * 70) + Math.sin(z * 170 - y * 130) + Math.sin(y * 210 + x * 60));
        p.setXYZ(i, x + n.getX(i) * k, y + n.getY(i) * k, z + n.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
};

function buildLeg(L, s, skin) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.095, HIP_Y, 0);
    hip.add(new THREE.Mesh(loft([
        [0.03, 0.0599, 0.0599, 0.0718, 0], [0, 0.0934, 0.0958, 0.1101, 0], [-0.09, 0.097, 0.0994, 0.1054, 0], [-0.2, 0.0811, 0.0858, 0.0834, 0.002],
        [-0.31, 0.0633, 0.069, 0.0621, 0.004], [-0.38, 0.0539, 0.0572, 0.0528, 0.003], [-0.425, 0.0506, 0.0506, 0.0495, 0.001], [-0.45, 0.022, 0.022, 0.022, 0],
    ]), skin));
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    hip.add(knee);
    knee.add(ball(0.03, skin, 0, 0.004, 0.03, 1, 1.15, 0.8));                        // kneecap
    knee.add(new THREE.Mesh(loft([
        [0.05, 0.022, 0.022, 0.022, 0], [0.025, 0.0484, 0.0484, 0.0473, 0], [-0.03, 0.0523, 0.0506, 0.0583, 0], [-0.11, 0.055, 0.0473, 0.0726, 0],
        [-0.18, 0.0495, 0.0429, 0.0616, 0], [-0.27, 0.0385, 0.0374, 0.0396, 0], [-0.36, 0.0352, 0.0352, 0.0352, 0],
    ]), skin));
    // Fuzzy boot: suede shaft and foot, rubber sole, a big fleece cuff.
    const suede = lam(BOOT), fur = lam(FUR);
    knee.add(new THREE.Mesh(loft([
        [-0.19, 0.06, 0.06, 0.066, 0], [-0.25, 0.063, 0.064, 0.066, 0], [-0.31, 0.06, 0.063, 0.062, 0], [-0.36, 0.06, 0.075, 0.062, 0],
        [-0.395, 0.061, 0.105, 0.064, 0.006], [-0.425, 0.06, 0.135, 0.066, 0.01], [-0.437, 0.055, 0.13, 0.06, 0.01],
    ]), suede));
    const sole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.022, 22), lam(SOLE));
    sole.scale.set(0.064, 1, 0.106);
    sole.position.set(0, -0.439, 0.045);
    knee.add(sole);
    const cuff = new THREE.Mesh(fluffy(new THREE.TorusGeometry(0.06, 0.027, 12, 30).rotateX(Math.PI / 2), 0.0016), fur);
    cuff.scale.y = 1.25;
    cuff.position.y = -0.195;
    knee.add(cuff);
    // Fleece seam down the front and a pom-pom on the outside.
    const seam = new THREE.Mesh(fluffy(new THREE.CapsuleGeometry(0.009, 0.12, 4, 10), 0.001), fur);
    seam.position.set(0, -0.28, 0.064);
    knee.add(seam);
    const pom = new THREE.Mesh(fluffy(new THREE.SphereGeometry(0.02, 14, 10), 0.0012), fur);
    pom.position.set(s * 0.072, -0.26, 0.012);
    knee.add(pom);
    return { hip, knee };
}

// ------------------------------------------------------------------ arms
function buildArm(L, s, skin) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    shoulder.add(new THREE.Mesh(loft([
        [0.046, 0.0096, 0.012, 0.012, 0], [0.034, 0.0336, 0.0384, 0.0384, 0], [0.004, 0.0504, 0.0552, 0.0552, 0], [-0.07, 0.048, 0.0516, 0.0504, 0],
        [-0.15, 0.0432, 0.0456, 0.0432, 0], [-0.23, 0.0362, 0.0362, 0.0362, 0], [-0.28, 0.0339, 0.0339, 0.0339, 0], [-0.297, 0.0113, 0.0113, 0.0113, 0],
    ], { sides: 16 }), skin));
    const elbow = new THREE.Group();
    elbow.position.y = -UPPER;
    shoulder.add(elbow);
    elbow.add(new THREE.Mesh(loft([
        [0.03, 0.0113, 0.0113, 0.0113, 0], [0.012, 0.0328, 0.0328, 0.0328, 0], [-0.05, 0.0384, 0.0362, 0.0373, 0], [-0.13, 0.0316, 0.0305, 0.0305, 0],
        [-0.2, 0.021, 0.019, 0.019, 0], [-0.235, 0.02, 0.016, 0.016, 0], [-0.25, 0.018, 0.014, 0.014, 0],
    ], { sides: 16 }), skin));
    // Hand: palm, four slightly curled fingers and a thumb. The palm faces in.
    const hand = new THREE.Group();
    hand.position.y = -0.24;
    hand.rotation.y = s * Math.PI / 2;
    elbow.add(hand);
    hand.add(ball(0.034, skin, 0, -0.035, 0, 0.95, 1.25, 0.45));
    for (let f = 0; f < 4; f++) {
        const len = [0.04, 0.047, 0.044, 0.034][f];
        const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, len, 3, 8).translate(0, -len / 2, 0), skin);
        finger.position.set(-0.024 + f * 0.016, -0.066, 0);
        finger.rotation.set(0.25, 0, (f - 1.5) * 0.07);
        hand.add(finger);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.034, 3, 8).translate(0, -0.017, 0), skin);
    thumb.position.set(-0.026, -0.026, 0.004);
    thumb.rotation.z = -0.7;
    hand.add(thumb);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0215, 0.0045, 8, 20).rotateX(Math.PI / 2), lam(L.suit));   // bracelet
    band.position.y = -0.215;
    if (s > 0) elbow.add(band);
    return { shoulder, elbow };
}

// ------------------------------------------------------------------ head
// Unit direction -> point on the face, +Z forward.
function skull(x, y, z, s = 1, out = new THREE.Vector3()) {
    const t = Math.max(0, -y);
    let X = x * 0.089 * (1 - 0.3 * t * t), Y = y * (y > 0 ? 0.112 : 0.122), Z = z * (z > 0 ? 0.098 : 0.106);
    if (z < 0) Z *= 1 - 0.4 * t * t;                              // tucks into the neck
    else Z += 0.008 * bell(y + 0.85, 0.25) * z;                   // chin
    return out.set(X * s, Y * s, Z * s);
}

function buildHead(L, skin) {
    const head = new THREE.Group();
    head.position.set(0, 1.553, 0.012);
    head.scale.setScalar(1.06);
    const dir = new THREE.Vector3(), on = (x, y, z, s = 1) => { dir.set(x, y, z).normalize(); return skull(dir.x, dir.y, dir.z, s); };
    const g = new THREE.SphereGeometry(1, 32, 24), p = g.attributes.position, col = [];
    const base = new THREE.Color(L.skin), blush = mix(L.skin, 0xe0605a, 0.35), c = new THREE.Color(), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).normalize();
        const cheek = v.z > 0 ? bell(v.y + 0.28, 0.2) * bell(Math.abs(v.x) - 0.55, 0.2) : 0;
        c.copy(base).lerp(blush, cheek);
        col.push(c.r, c.g, c.b);
        skull(v.x, v.y, v.z, 1 + cheek * 0.02, v);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    head.add(new THREE.Mesh(g, lam(0xffffff, { vertexColors: true })));
    for (const s of [-1, 1]) {
        head.add(ball(0.022, skin, s * 0.087, -0.012, -0.008, 0.4, 1.1, 0.75));           // ears
        head.add(ball(0.007, lam(0xffd76a), s * 0.091, -0.042, -0.004));                   // earrings
    }
    // Nose: a slim bridge and a small rounded tip.
    const bridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.026, 4, 10), skin);
    bridge.position.set(0, -0.016, 0.098);
    bridge.rotation.x = -0.28;
    head.add(bridge, ball(0.0125, skin, 0, -0.034, 0.104, 1.1, 0.85, 1));
    // A big smile: lips round a row of teeth.
    const arc = (y, dip, w, s) => new THREE.CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map(t => on(t * w, y - dip * (1 - t * t), 0.88, s)));
    const tube = (curve, r, mat) => head.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, r, 8), mat));
    const lips = lam(L.lips);
    tube(arc(-0.535, 0.085, 0.22, 0.995), 0.0068, lam(0xfffaf2));
    tube(arc(-0.47, 0.03, 0.29, 1.003), 0.0042, lips);
    tube(arc(-0.47, 0.2, 0.29, 1.003), 0.0054, lips);

    // Shades: rounded lenses in a slim frame, arms back to the ears.
    const frame = lam(0x17171b), lens = new THREE.MeshPhongMaterial({ color: 0x1d1726, specular: 0xbfb4ff, shininess: 70 });
    for (const s of [-1, 1]) {
        const l = ball(0.03, lens, s * 0.036, 0.014, 0.089, 1.08, 0.86, 0.36);
        l.rotation.y = s * 0.3;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0305, 0.0034, 8, 28), frame);
        rim.position.copy(l.position);
        rim.scale.set(1.08, 0.88, 1);
        rim.rotation.y = s * 0.3;
        const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
            new THREE.Vector3(s * 0.067, 0.02, 0.08), new THREE.Vector3(s * 0.089, 0.018, 0.04), new THREE.Vector3(s * 0.093, 0.01, -0.01)]), 10, 0.003, 6), frame);
        const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0036, 0.028, 3, 8), lam(L.hairDark));
        brow.position.copy(on(s * 0.36, 0.42, 0.86, 1.01));
        brow.rotation.z = Math.PI / 2 - s * 0.14;
        head.add(l, rim, arm, brow);
    }
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.003, 0.012, 3, 8).rotateZ(Math.PI / 2), frame);
    bar.position.set(0, 0.02, 0.101);
    head.add(bar);

    // Hair: a cap with a side-swept hairline, combed into strands, then long
    // waves down the back or a high ponytail. The long part swings.
    const strand = mix(L.hair, L.hairDark, 0.15), light = lam(strand), dark = lam(L.hairDark);
    const cap = new THREE.SphereGeometry(1, 48, 28), q = cap.attributes.position;
    for (let i = 0; i < q.count; i++) {
        v.fromBufferAttribute(q, i).normalize();
        const a = Math.atan2(v.x, v.z), face = THREE.MathUtils.smoothstep(Math.cos(a), -0.15, 0.25);
        const line = -0.75 + face * (1.28 + 0.13 * Math.cos(a * 2 - 0.35));              // how low it comes, round the head
        const inside = THREE.MathUtils.smoothstep(v.y, line - 0.1, line + 0.08);
        const comb = 0.012 * Math.sin(a * 26 + v.y * 3) * inside;
        skull(v.x, v.y, v.z, 0.93 + 0.17 * inside + comb, v);
        q.setXYZ(i, v.x, v.y, v.z);
    }
    cap.computeVertexNormals();
    head.add(new THREE.Mesh(cap, light));
    const hair = new THREE.Group();
    head.add(hair);
    const waves = (amt, n) => (pt, a, y) => {
        pt.x += Math.sin(y * 34) * 0.006;
        const k = amt * Math.sin(a * n + y * 14);
        pt.x += Math.sin(a) * k; pt.z += Math.cos(a) * k;
    };
    if (L.tail) {
        hair.position.set(0, 0.07, -0.1);
        const band = new THREE.Mesh(fluffy(new THREE.TorusGeometry(0.02, 0.011, 10, 20), 0.0008), lam(L.suit));
        band.rotation.x = 0.5;
        hair.add(band);
        hair.add(new THREE.Mesh(loft([
            [0.016, 0.012, 0.012, 0.012, 0.004], [0.02, 0.022, 0.02, 0.02, -0.028], [-0.02, 0.036, 0.026, 0.026, -0.058], [-0.1, 0.044, 0.03, 0.03, -0.066],
            [-0.19, 0.042, 0.028, 0.028, -0.058], [-0.28, 0.03, 0.02, 0.02, -0.05], [-0.35, 0.006, 0.005, 0.005, -0.056],
        ], { rows: 40, sides: 36, shape: waves(0.0028, 9) }), light));
    } else {
        hair.position.set(0, 0.02, -0.05);
        hair.add(new THREE.Mesh(loft([
            [0.05, 0.05, 0.02, 0.04, -0.01], [0, 0.088, 0.03, 0.054, -0.012], [-0.08, 0.094, 0.024, 0.052, -0.024], [-0.17, 0.104, 0.022, 0.044, -0.052],
            [-0.27, 0.108, 0.022, 0.04, -0.066], [-0.36, 0.09, 0.02, 0.034, -0.062], [-0.43, 0.04, 0.01, 0.014, -0.06],
        ], { rows: 46, sides: 48, shape: waves(0.0034, 13) }), light));
        // Locks falling in front of the shoulders.
        for (const s of [-1, 1]) {
            const lock = new THREE.Mesh(loft([
                [0.035, 0.002, 0.004, 0.004, 0.03], [0, 0.01, 0.022, 0.022, 0.03], [-0.1, 0.018, 0.026, 0.026, 0.03], [-0.2, 0.019, 0.022, 0.022, 0.066],
                [-0.29, 0.015, 0.016, 0.016, 0.104], [-0.35, 0.003, 0.003, 0.003, 0.11],
            ], { rows: 34, sides: 18, shape: waves(0.0022, 6) }), s > 0 ? light : dark);
            lock.position.x = s * 0.084;
            lock.rotation.z = s * 0.04;
            hair.add(lock);
        }
    }
    return { head, hair };
}

export function buildFan(i) {
    const L = LOOKS[i], skin = lam(L.skin), g = new THREE.Group();
    g.add(buildTorso(L));
    const legs = [-1, 1].map(s => buildLeg(L, s, skin)), arms = [-1, 1].map(s => buildArm(L, s, skin));
    const { head, hair } = buildHead(L, skin);
    g.add(...legs.map(l => l.hip), ...arms.map(a => a.shoulder), head);
    g.scale.setScalar(1.04);
    g.userData = { legs, arms, head, hair };
    g.visible = false;
    return g;
}

// ----------------------------------------------------------------- poses
const DOWN = new THREE.Vector3(0, -1, 0), _q = new THREE.Quaternion(), _d = new THREE.Vector3();
// Point an upper arm and forearm along two directions in her own space
// (x given for the +X side, mirrored for the other).
function aimArm(arm, s, up, fore) {
    arm.shoulder.quaternion.setFromUnitVectors(DOWN, _d.set(up[0] * s, up[1], up[2]).normalize());
    _q.setFromUnitVectors(DOWN, _d.set(fore[0] * s, fore[1], fore[2]).normalize());
    arm.elbow.quaternion.copy(arm.shoulder.quaternion).invert().multiply(_q);
}

export function runPose(fan, ph) {
    const { legs, arms, head, hair } = fan.userData;
    legs.forEach((l, i) => {
        const a = ph + i * Math.PI;
        l.hip.rotation.set(-0.25 + Math.sin(a) * 0.75, 0, 0);
        l.knee.rotation.x = 0.35 + 0.95 * Math.max(0, Math.sin(a + 1.0));     // heel comes up as the leg swings through
    });
    arms.forEach((r, i) => {
        const w = Math.sin(ph + i * Math.PI);                                 // opposite the leg on the same side
        r.shoulder.rotation.set(0.1 - w * 0.75, 0, (i ? 1 : -1) * 0.22);
        r.elbow.rotation.set(-1.35, 0, 0);
    });
    head.rotation.set(-0.08, 0, Math.sin(ph) * 0.05);
    hair.rotation.set(0.4 + Math.sin(ph * 2) * 0.16, 0, Math.sin(ph) * 0.12);
}

export function hugPose(fan, t, i) {
    const { legs, arms, head, hair } = fan.userData, sway = Math.sin(t * 5 + i);
    legs[0].hip.rotation.set(0.02, 0, 0);
    legs[0].knee.rotation.x = 0.05;
    legs[1].hip.rotation.set(-0.08, 0, 0);
    legs[1].knee.rotation.x = 1.45 + sway * 0.15;                             // foot popped up behind
    aimArm(arms[0], -1, [0.42, -0.12, 0.9], [-0.5, 0.1, 0.8]);                // one arm over his shoulder, one round his back
    aimArm(arms[1], 1, [0.45, -0.6, 0.8], [-0.45, -0.05, 0.85]);
    head.rotation.set(-0.1, 0.15, (i ? -1 : 1) * 0.2 + sway * 0.04);          // head on one side, smiling up at him
    hair.rotation.set(0.06, 0, -head.rotation.z * 0.6 + sway * 0.05);
}
