// Tex, the halfpipe announcer: a rounded cowboy to match the rider, with a
// western shirt (a B made of a 1 and a 3), leather vest, big buckle, handlebar mustache, aviators, a big
// hat and long hair (a wig: there's nothing under it).
//
// buildCowboy() -> Group facing +Z, feet at y = 0. userData: body (above the
// hips), head, hat, mouth, legL/legR with knees, armL/armR { sh, el, hand },
// mic, and `loose`: what the first snowball knocks off his head.
import * as THREE from 'three';
import { loft, ball } from './fans.js';

const C = {
    skin: 0xd99a6c, hat: 0x8a5a30, band: 0x2a1a10, shirt: 0xc4161c, yoke: 0xf2efe6, vest: 0x5a3a22,
    jeans: 0x2f5088, boot: 0x5a3218, sole: 0x24140a, stache: 0x4a2e18, hair: 0x6b4a2c, gold: 0xf2c230, mic: 0x1a1a1a, grille: 0x9aa0a8,
};
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const shiny = (color, shininess = 80, specular = 0xffffff) => new THREE.MeshPhongMaterial({ color, specular, shininess });
const bell = (x, w) => Math.exp(-(x / w) * (x / w));
const css = (c, d = 0) => new THREE.Color(c).lerp(new THREE.Color(0x000000), d).getStyle();
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
const tube = (pts, r, m, n = 16) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), n, r, 8), m);

function texture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

// ------------------------------------------------------------------ body
const TRUNK = [
    [-0.075, 0.02, 0.02, 0.02], [-0.05, 0.125, 0.085, 0.095], [0.01, 0.166, 0.106, 0.124], [0.09, 0.163, 0.112, 0.108], [0.19, 0.168, 0.122, 0.102],
    [0.31, 0.188, 0.128, 0.112], [0.41, 0.202, 0.122, 0.118], [0.48, 0.198, 0.104, 0.108], [0.53, 0.162, 0.082, 0.092], [0.56, 0.108, 0.068, 0.074], [0.6, 0.066, 0.062, 0.064],
];
const VEST = [
    [0.075, 0.172, 0.122, 0.118], [0.19, 0.18, 0.134, 0.113], [0.31, 0.2, 0.14, 0.124], [0.41, 0.213, 0.133, 0.13], [0.48, 0.208, 0.114, 0.12], [0.53, 0.172, 0.092, 0.104], [0.552, 0.135, 0.08, 0.09],
];
// Painting on a loft: X by the angle round (0 the front), Y by the height.
const pen = (rings, W, H) => {
    const y0 = rings[0][0], y1 = rings[rings.length - 1][0];
    return { X: a => (a / (Math.PI * 2) + 0.5) * W, Y: y => (1 - (y - y0) / (y1 - y0)) * H };
};

function trunkTexture() {
    return texture(1024, 1024, (g, W, H) => {
        const { X, Y } = pen(TRUNK, W, H);
        g.fillStyle = css(C.shirt); g.fillRect(0, 0, W, H);
        g.fillStyle = css(C.jeans); g.fillRect(0, Y(0.085), W, H);
        g.strokeStyle = css(C.jeans, 0.35); g.lineWidth = 5;
        g.beginPath(); g.moveTo(X(0), Y(0.085)); g.lineTo(X(0), H); g.stroke();
        // White yoke coming to points front and back, piped in black.
        g.beginPath(); g.moveTo(-20, 0); g.lineTo(-20, Y(0.42));
        g.lineTo(X(-2.3), Y(0.455)); g.lineTo(X(-1.5), Y(0.46)); g.lineTo(X(-0.62), Y(0.405)); g.lineTo(X(0), Y(0.45));
        g.lineTo(X(0.62), Y(0.405)); g.lineTo(X(1.5), Y(0.46)); g.lineTo(X(2.3), Y(0.455)); g.lineTo(W + 20, Y(0.42)); g.lineTo(W + 20, 0);
        g.closePath(); g.fillStyle = css(C.yoke); g.fill();
        g.strokeStyle = '#1a1a1a'; g.lineWidth = 7; g.stroke();
        // Button band and pearl snaps.
        g.strokeStyle = css(C.shirt, 0.35); g.lineWidth = 4;
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(s * 0.1), Y(0.45)); g.lineTo(X(s * 0.1), Y(0.38)); g.moveTo(X(s * 0.1), Y(0.18)); g.lineTo(X(s * 0.1), Y(0.085)); g.stroke(); }
        for (const y of [0.13, 0.43]) {
            g.beginPath(); g.arc(X(0), Y(y), 9, 0, 7); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#8a8a8a'; g.lineWidth = 3; g.stroke();
        }
        // A big B made of a 1 and a 3 pushed together.
        g.save();
        g.translate(X(0), Y(0.278));
        g.scale(2, 3.5);                                     // the paint is stretched wide going round him
        g.lineJoin = 'round';
        const one = new Path2D('M-17 -32 V32 H-31 V-19 L-38 -16 V-25 L-29 -32 Z');
        const three = new Path2D('M-14.5 -25.5 H7 A12 12 0 0 1 7 -1.5 H-12 M7 -1.5 H9 A13.5 13.5 0 0 1 9 25.5 H-14.5');
        g.strokeStyle = '#1a1a1a';
        g.lineWidth = 8; g.stroke(one);
        g.lineWidth = 21; g.stroke(three);
        g.fillStyle = g.strokeStyle = '#fff';
        g.fill(one);
        g.lineWidth = 13; g.stroke(three);
        g.restore();
    });
}

// The vest hangs open at the front and has big armholes: cut out of the paint.
function vestTexture() {
    return texture(1024, 512, (g, W, H) => {
        const { X, Y } = pen(VEST, W, H);
        g.fillStyle = css(C.vest); g.fillRect(0, 0, W, H);
        for (let i = 0; i < 500; i++) {                                         // leather grain
            g.fillStyle = `rgba(${i % 2 ? '255,220,180' : '0,0,0'},0.05)`;
            g.fillRect((i * 197) % W, (i * 313) % H, 14 + i % 30, 3);
        }
        const cut = path => {
            g.beginPath(); path(); g.closePath();
            g.strokeStyle = '#d9b98a'; g.lineWidth = 22; g.setLineDash([9, 7]); g.stroke();      // stitching round the edge
            g.setLineDash([]); g.strokeStyle = css(C.vest, 0.25); g.lineWidth = 16; g.stroke();
            g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill();
            g.globalCompositeOperation = 'source-over';
        };
        cut(() => {
            g.moveTo(X(-0.95), H + 30); g.lineTo(X(-0.82), Y(0.15)); g.lineTo(X(-0.8), Y(0.33)); g.lineTo(X(-0.95), -30);
            g.lineTo(X(0.95), -30); g.lineTo(X(0.8), Y(0.33)); g.lineTo(X(0.82), Y(0.15)); g.lineTo(X(0.95), H + 30);
        });
        for (const s of [-1, 1]) cut(() => g.ellipse(X(s * 1.57), Y(0.47), 62, 120, 0, 0, 7));
    });
}

function buildBody() {
    const body = new THREE.Group();
    body.position.y = 0.9;
    body.add(new THREE.Mesh(loft(TRUNK, { rows: 48, sides: 36, shape(p, a, y) {
        const k = 1 + 0.012 * Math.sin(y * 90 + Math.sin(a * 2) * 3) * bell(y - 0.15, 0.07);     // shirt bunched at the belt
        p.x *= k; p.z *= k;
    } }), lam(0xffffff, { map: trunkTexture() })));
    body.add(new THREE.Mesh(loft(VEST, { rows: 24, sides: 40 }), lam(0xffffff, { map: vestTexture(), alphaTest: 0.5, side: THREE.DoubleSide })));
    // Belt, and a buckle the size of a saucer.
    body.add(new THREE.Mesh(loft([[0.066, 0.168, 0.115, 0.118], [0.068, 0.172, 0.12, 0.122], [0.106, 0.171, 0.12, 0.117], [0.108, 0.166, 0.115, 0.112]], { rows: 6, sides: 36 }), lam(0x3a2414)));
    const gold = shiny(C.gold, 60, 0xfff2c0);
    body.add(ball(0.05, gold, 0, 0.088, 0.121, 1.15, 0.85, 0.2));
    const rope = mesh(new THREE.TorusGeometry(0.05, 0.006, 8, 30), shiny(0xc89a1c), 0, 0.088, 0.123);
    rope.scale.set(1.15, 0.85, 1);
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, r = i % 2 ? 0.012 : 0.028; star[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); }
    body.add(rope, mesh(new THREE.ExtrudeGeometry(star, { depth: 0.004, bevelEnabled: false }), shiny(0xd8dce4), 0, 0.088, 0.129));
    // Neck, collar points and a bolo tie.
    body.add(new THREE.Mesh(loft([[0.53, 0.058, 0.056, 0.06], [0.62, 0.056, 0.056, 0.058], [0.72, 0.054, 0.054, 0.058, 0.006]], { rows: 6 }), lam(C.skin)));
    const white = lam(C.yoke, { side: THREE.DoubleSide });
    body.add(new THREE.Mesh(loft([[0.555, 0.094, 0.078, 0.08], [0.585, 0.08, 0.071, 0.075], [0.622, 0.066, 0.064, 0.069]], { rows: 8 }), white));
    for (const s of [-1, 1]) {
        const flap = new THREE.Shape();
        flap.moveTo(0.004 * s, 0.03); flap.lineTo(0.062 * s, 0.022); flap.lineTo(0.052 * s, -0.052); flap.closePath();
        const f = mesh(new THREE.ExtrudeGeometry(flap, { depth: 0.004, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 }), white, 0, 0.572, 0.078);
        f.rotation.set(-0.5, s * 0.35, 0);
        body.add(f, tube([[s * 0.03, 0.59, 0.07], [0, 0.535, 0.105], [s * 0.01, 0.47, 0.122], [s * 0.016, 0.425, 0.131]], 0.0045, lam(0x141414)));
        body.add(mesh(new THREE.ConeGeometry(0.008, 0.03, 8).rotateX(Math.PI), shiny(0xd8dce4), s * 0.016, 0.413, 0.133));
    }
    body.add(ball(0.021, gold, 0, 0.533, 0.11, 1, 1.15, 0.45), ball(0.012, shiny(0x18a6a0), 0, 0.533, 0.117, 1, 1.15, 0.5));
    return body;
}

// ------------------------------------------------------------------ legs
function buildLeg(s) {
    const hip = new THREE.Group(), denim = lam(C.jeans), leather = shiny(C.boot, 25, 0x6a4a30);
    hip.position.set(s * 0.09, 0.9, 0);
    hip.add(new THREE.Mesh(loft([
        [0.05, 0.04, 0.05, 0.05], [0.01, 0.084, 0.09, 0.1], [-0.1, 0.085, 0.092, 0.096], [-0.24, 0.074, 0.08, 0.076], [-0.38, 0.063, 0.07, 0.062], [-0.45, 0.058, 0.062, 0.058], [-0.485, 0.03, 0.03, 0.03],
    ]), denim));
    const knee = new THREE.Group();
    knee.position.y = -0.43;
    hip.add(knee);
    // Bootcut, breaking over the instep.
    knee.add(new THREE.Mesh(loft([
        [0.05, 0.03, 0.03, 0.03], [0.02, 0.058, 0.062, 0.058], [-0.08, 0.06, 0.06, 0.068], [-0.2, 0.059, 0.06, 0.064], [-0.31, 0.066, 0.074, 0.07], [-0.385, 0.072, 0.092, 0.078], [-0.4, 0.07, 0.09, 0.076], [-0.395, 0.05, 0.06, 0.055],
    ], { rows: 30, shape(p, a, y) { const k = 1 + 0.02 * Math.sin(y * 80 + Math.sin(a) * 2) * bell(y + 0.34, 0.07); p.x *= k; p.z *= k; } }), denim));
    const foot = new THREE.Mesh(loft([                                         // heel to pointy, turned-up toe
        [-0.085, 0.004, 0.004, 0.004, 0], [-0.075, 0.034, 0.03, 0.05, 0], [-0.01, 0.043, 0.032, 0.09, 0], [0.06, 0.047, 0.032, 0.056, 0], [0.13, 0.041, 0.028, 0.036, -0.001], [0.195, 0.02, 0.017, 0.019, -0.008], [0.215, 0.002, 0.002, 0.002, -0.011],
    ], { rows: 30 }).rotateX(Math.PI / 2), leather);
    foot.position.set(0, -0.43, 0.02);
    const heel = mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.036, 16), lam(C.sole), 0, -0.452, -0.028);
    const sole = mesh(new THREE.SphereGeometry(1, 20, 10), lam(C.sole), 0, -0.461, 0.115);
    sole.scale.set(0.044, 0.009, 0.1);
    knee.add(foot, heel, sole);
    hip.userData.knee = knee;
    return hip;
}

// ------------------------------------------------------------------ arms
function buildArm(s, fist) {
    const sh = new THREE.Group(), el = new THREE.Group(), hand = new THREE.Group(), red = lam(C.shirt), skin = lam(C.skin);
    sh.position.set(s * 0.2, 0.478, 0);
    const folds = (p, a, y) => { const k = 1 + 0.018 * Math.sin(y * 95 + Math.sin(a) * 2.5); p.x *= k; p.z *= k; };
    sh.add(new THREE.Mesh(loft([
        [0.058, 0.015, 0.018, 0.018], [0.043, 0.04, 0.045, 0.045], [0, 0.06, 0.064, 0.064], [-0.1, 0.054, 0.058, 0.056], [-0.22, 0.047, 0.048, 0.049], [-0.3, 0.045, 0.045, 0.046], [-0.335, 0.02, 0.02, 0.02],
    ], { shape: folds }), red));
    el.position.y = -0.3;
    sh.add(el);
    el.add(new THREE.Mesh(loft([
        [0.04, 0.02, 0.02, 0.02], [0.015, 0.044, 0.044, 0.045], [-0.08, 0.047, 0.046, 0.047], [-0.18, 0.04, 0.038, 0.039], [-0.245, 0.036, 0.034, 0.034],
    ], { shape: folds }), red));
    el.add(new THREE.Mesh(loft([[-0.222, 0.036, 0.034, 0.034], [-0.226, 0.041, 0.039, 0.039], [-0.272, 0.04, 0.037, 0.037], [-0.276, 0.03, 0.027, 0.027]], { rows: 6 }), lam(C.yoke)));
    el.add(new THREE.Mesh(loft([[-0.25, 0.027, 0.025, 0.025], [-0.31, 0.029, 0.024, 0.024]], { rows: 3 }), skin));
    hand.position.y = -0.33;
    el.add(hand);
    if (fist) {
        // Wrapped round the mic, which stands up out of his hand.
        hand.add(ball(0.043, skin, 0, 0, -0.012, 0.9, 1.05, 0.7));
        for (let f = 0; f < 4; f++) hand.add(mesh(new THREE.TorusGeometry(0.028, 0.0125, 8, 18, Math.PI * 1.35).rotateZ(-Math.PI * 0.675 + Math.PI / 2).rotateX(Math.PI / 2), skin, 0, -0.033 + f * 0.022, 0.02));
        hand.add(tube([[0.03, 0.0, 0], [0.036, 0.03, 0.02], [0.02, 0.055, 0.042]], 0.0125, skin, 8));
    } else {
        const h = new THREE.Group();
        h.rotation.y = s * Math.PI / 2;
        hand.add(h);
        h.add(ball(0.044, skin, 0, -0.012, 0, 0.95, 1.2, 0.5));
        for (let f = 0; f < 4; f++) {
            const len = [0.046, 0.054, 0.05, 0.038][f];
            const m = mesh(new THREE.CapsuleGeometry(0.0105, len, 4, 8).translate(0, -len / 2, 0), skin, -0.032 + f * 0.0215, -0.05, 0.002);
            m.rotation.set(0.4, 0, (f - 1.5) * 0.08);
            h.add(m);
        }
        const thumb = mesh(new THREE.CapsuleGeometry(0.0125, 0.04, 4, 8).translate(0, -0.02, 0), skin, -0.034, 0, 0.006);
        thumb.rotation.z = -0.75;
        h.add(thumb);
    }
    return { sh, el, hand };
}

// ------------------------------------------------------------------ head
function skull(x, y, z, s = 1, out = new THREE.Vector3()) {
    const t = Math.max(0, -y);
    let X = x * 0.102 * (1 - 0.2 * t * t), Y = y * (y > 0 ? 0.122 : 0.142), Z = z * (z > 0 ? 0.11 : 0.118);
    if (z < 0) Z *= 1 - 0.42 * t * t;
    else Z += 0.014 * bell(y + 0.85, 0.28) * z;                                 // a good square chin
    return out.set(X * s, Y * s, Z * s);
}
const ridges = (amt, n) => (p, a, y) => { const k = 1 + amt * Math.sin(a * n + y * 16); p.x = p.x * k + Math.sin(y * 30) * 0.006; p.z *= k; };

function buildHead() {
    const head = new THREE.Group(), skin = lam(C.skin);
    head.position.y = 0.768;
    const g = new THREE.SphereGeometry(1, 34, 26), p = g.attributes.position, v = new THREE.Vector3(), c = new THREE.Color(), col = [];
    const base = new THREE.Color(C.skin), stubble = base.clone().lerp(new THREE.Color(C.stache), 0.35), rosy = base.clone().lerp(new THREE.Color(0xd9604a), 0.35);
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).normalize();
        c.copy(base).lerp(rosy, v.z > 0 ? bell(v.y + 0.2, 0.2) * bell(Math.abs(v.x) - 0.58, 0.22) : 0);
        c.lerp(stubble, THREE.MathUtils.smoothstep(-v.y, 0.38, 0.6) * THREE.MathUtils.smoothstep(v.z, -0.2, 0.1));
        col.push(c.r, c.g, c.b);
        skull(v.x, v.y, v.z, 1, v);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    head.add(new THREE.Mesh(g, new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x4a3a30, shininess: 35 })));   // shines once the wig's off
    const hairy = lam(C.stache);
    head.add(tube([[0, 0.03, 0.104], [0, 0.0, 0.118], [0, -0.022, 0.13]], 0.0125, skin, 10), ball(0.021, skin, 0, -0.026, 0.128, 1.1, 0.85, 0.9));
    for (const s of [-1, 1]) {
        head.add(ball(0.013, skin, s * 0.017, -0.031, 0.118));                                             // nostrils
        head.add(ball(0.03, skin, s * 0.101, -0.012, -0.006, 0.4, 1.1, 0.75));                             // ears
        head.add(ball(0.0155, lam(0xffffff), s * 0.04, 0.024, 0.088, 1.1, 0.85, 0.8), ball(0.0068, lam(0x2a1a10), s * 0.04, 0.024, 0.1002, 1, 1, 0.5));
        const brow = tube([[s * 0.016, 0.05, 0.106], [s * 0.042, 0.06, 0.099], [s * 0.068, 0.05, 0.08]], 0.0072, hairy, 10);
        // Handlebar mustache: out, down and up again at the waxed tips.
        const half = new THREE.Mesh(loft([
            [-0.006, 0.015, 0.012, 0.012, 0], [0.02, 0.021, 0.016, 0.012, 0], [0.05, 0.017, 0.013, 0.01, -0.006], [0.082, 0.009, 0.008, 0.008, -0.022], [0.108, 0.005, 0.005, 0.005, -0.034], [0.118, 0.001, 0.001, 0.001, -0.036],
        ], { rows: 40, sides: 20, shape(q, a, y) {
            const k = 1 + 0.05 * Math.sin(a * 8 + y * 60);
            q.x = q.x * k + 0.026 * bell(y - 0.06, 0.035) - Math.max(0, y - 0.085) * 0.9;
            q.z *= k;
        } }).rotateZ(-Math.PI / 2), hairy);
        half.position.set(0, -0.052, 0.118);
        half.scale.x = s;
        head.add(brow, half);
    }
    const mouth = mesh(new THREE.SphereGeometry(0.026, 16, 10).scale(1.05, 0.24, 0.45), lam(0x4a140e), 0, -0.084, 0.105);
    head.add(mouth, ball(0.02, lam(0xb5654a), 0, -0.1, 0.107, 1.2, 0.35, 0.5));

    // The wig: a cap of hair, long at the back and over the ears.
    const hair = new THREE.Group(), locks = lam(C.hair), dark = lam(new THREE.Color(C.hair).lerp(new THREE.Color(0), 0.25).getHex());
    const cap = new THREE.SphereGeometry(1, 44, 26), q = cap.attributes.position;
    for (let i = 0; i < q.count; i++) {
        v.fromBufferAttribute(q, i).normalize();
        const a = Math.atan2(v.x, v.z), face = THREE.MathUtils.smoothstep(Math.cos(a), 0.0, 0.35);
        const inside = THREE.MathUtils.smoothstep(v.y, -0.7 + face * 1.15 - 0.1, -0.7 + face * 1.15 + 0.08);
        skull(v.x, v.y, v.z, 0.92 + 0.17 * inside + 0.012 * Math.sin(a * 24 + v.y * 4) * inside, v);
        q.setXYZ(i, v.x, v.y, v.z);
    }
    cap.computeVertexNormals();
    hair.add(new THREE.Mesh(cap, locks));
    hair.add(mesh(loft([
        [0.06, 0.06, 0.02, 0.03, 0], [0, 0.102, 0.03, 0.05, -0.004], [-0.1, 0.112, 0.026, 0.05, -0.016], [-0.2, 0.122, 0.026, 0.046, -0.034], [-0.29, 0.118, 0.024, 0.044, -0.054], [-0.35, 0.09, 0.016, 0.03, -0.078], [-0.375, 0.03, 0.006, 0.01, -0.09],
    ], { rows: 44, sides: 48, shape: ridges(0.04, 14) }), locks, 0, 0, -0.07));
    for (const s of [-1, 1]) {
        const lock = mesh(loft([
            [0.04, 0.004, 0.006, 0.006, 0], [0, 0.015, 0.034, 0.036, 0], [-0.1, 0.02, 0.034, 0.038, 0], [-0.2, 0.021, 0.028, 0.034, 0.004], [-0.28, 0.015, 0.018, 0.022, 0.012], [-0.32, 0.002, 0.002, 0.002, 0.02],
        ], { rows: 34, sides: 22, shape: ridges(0.06, 7) }), dark, s * 0.104, 0.01, -0.02);
        lock.rotation.z = s * 0.06;
        hair.add(lock);
    }
    head.add(hair);

    // Aviators: teardrop lenses in gold wire.
    const shades = new THREE.Group(), wire = shiny(C.gold, 90, 0xfff2c0), glass = shiny(0x17141c, 110, 0xd0d8ff);
    for (const s of [-1, 1]) {
        const pts = [];
        for (let i = 0; i < 28; i++) {
            const a = i / 28 * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), drop = y < 0 ? 1.3 : 0.85;
            pts.push(new THREE.Vector3(x * (0.035 - 0.005 * Math.max(0, -y)) + s * 0.006 * Math.max(0, -y), y * 0.023 * drop, 0));
        }
        const lens = new THREE.Group();
        lens.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 40, 0.0028, 8, true), wire));
        const l = ball(0.034, glass, s * 0.002, -0.003, -0.002, 1, 0.74, 0.3);
        lens.add(l);
        lens.position.set(s * 0.043, 0.022, 0.118);
        lens.rotation.y = s * 0.3;
        shades.add(lens, tube([[s * 0.076, 0.034, 0.104], [s * 0.101, 0.03, 0.06], [s * 0.107, 0.018, -0.01]], 0.0026, wire, 10));
    }
    shades.add(tube([[-0.014, 0.035, 0.124], [0, 0.038, 0.127], [0.014, 0.035, 0.124]], 0.0026, wire, 8), tube([[-0.012, 0.022, 0.126], [0, 0.026, 0.13], [0.012, 0.022, 0.126]], 0.0026, wire, 8));
    head.add(shades);

    // The hat: brim swept up at the sides and dipped in front, pinched crown.
    const hat = new THREE.Group(), felt = lam(C.hat, { side: THREE.DoubleSide });
    hat.add(new THREE.Mesh(loft([
        [0, 0.118, 0.135, 0.135], [0.0005, 0.2, 0.215, 0.215], [0.001, 0.285, 0.3, 0.29], [0.006, 0.296, 0.312, 0.302], [0.012, 0.285, 0.3, 0.29], [0.013, 0.2, 0.215, 0.215], [0.014, 0.118, 0.135, 0.135],
    ], { rows: 36, sides: 56, shape(q, a) {
        const t = Math.max(0, Math.hypot(q.x, q.z) - 0.13) / 0.17, side = Math.sin(a) ** 2;
        q.y += side * 0.12 * t ** 1.8 - (1 - side) * 0.028 * t * t;
        q.x *= 1 - 0.14 * side * t * t;
    } }), felt));
    hat.add(new THREE.Mesh(loft([
        [0.004, 0.12, 0.137, 0.137], [0.06, 0.119, 0.136, 0.134], [0.13, 0.112, 0.128, 0.126], [0.175, 0.103, 0.118, 0.117], [0.196, 0.085, 0.1, 0.1], [0.2, 0.05, 0.065, 0.065], [0.201, 0.001, 0.001, 0.001],
    ], { rows: 44, sides: 44, shape(q, a, y) {
        const up = THREE.MathUtils.smoothstep(y, 0.07, 0.19);
        q.x *= 1 - 0.36 * up * Math.max(0, Math.cos(a)) ** 1.5;                    // pinched between finger and thumb
        q.y -= 0.042 * THREE.MathUtils.smoothstep(y, 0.16, 0.2) * bell(q.x, 0.036) - 0.012 * up * Math.cos(a);
    } }), felt));
    hat.add(new THREE.Mesh(loft([[0.012, 0.123, 0.14, 0.14], [0.03, 0.124, 0.141, 0.14], [0.046, 0.122, 0.139, 0.137]], { rows: 4, sides: 44 }), lam(C.band)));
    for (const a of [-1.2, -0.8, -0.4, 0.4, 0.8, 1.2]) hat.add(ball(0.0085, shiny(0xd8dce4), Math.sin(a) * 0.125, 0.029, Math.cos(a) * 0.142, 1, 1, 1));
    // A feather in the band.
    const feather = new THREE.Mesh(loft([[0, 0.002, 0.002, 0.002], [0.03, 0.012, 0.003, 0.003], [0.08, 0.016, 0.003, 0.003, -0.01], [0.13, 0.009, 0.002, 0.002, -0.03], [0.15, 0.001, 0.001, 0.001, -0.04]], { rows: 20, sides: 12 }), lam(0xf2efe6));
    feather.position.set(0.127, 0.02, 0.01);
    feather.rotation.set(-0.45, Math.PI / 2, 0);
    hat.add(feather);
    hat.position.set(0, 0.076, -0.004);
    hat.rotation.x = -0.06;
    head.add(hat);
    return { head, hat, shades, hair, mouth };
}

export function buildCowboy() {
    const g = new THREE.Group(), body = buildBody(), { head, hat, shades, hair, mouth } = buildHead();
    g.add(body);
    body.add(head);
    const legL = buildLeg(-1), legR = buildLeg(1);
    g.add(legL, legR);
    const armR = buildArm(-1, true), armL = buildArm(1, false);   // his right is on -x (he faces +z)
    body.add(armR.sh, armL.sh);
    const mic = new THREE.Group();
    mic.add(mesh(new THREE.CylinderGeometry(0.02, 0.015, 0.2, 16), shiny(C.mic, 40, 0x666666)));
    mic.add(mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 22).rotateX(Math.PI / 2), shiny(0xc8ccd4), 0, 0.118, 0));
    mic.add(ball(0.037, shiny(C.grille, 30, 0xdddddd), 0, 0.126, 0));
    mic.position.set(0, 0.04, 0.02);
    armR.hand.add(mic);
    const loose = [hat, shades, hair].map(o => ({ obj: o, pos: o.position.clone(), rot: o.rotation.clone() }));
    g.userData = { body, head, hat, loose, mouth, legL, legR, armR, armL, mic };
    g.visible = false;
    return g;
}

// Bend his right arm so the mic is up at his mouth, elbow down and out.
export function holdMic(man) {
    const { armR } = man.userData, down = new THREE.Vector3(0, -1, 0), A = 0.3, B = 0.33;
    const hand = new THREE.Vector3(-0.1, 0.545, 0.215), mouth = new THREE.Vector3(0, 0.675, 0.125);      // in the body's space
    const to = hand.clone().sub(armR.sh.position), D = to.length();
    to.normalize();
    const pole = new THREE.Vector3(-0.55, -1, -0.1);
    pole.addScaledVector(to, -pole.dot(to)).normalize();
    const along = (A * A + D * D - B * B) / (2 * D), out = Math.sqrt(Math.max(0, A * A - along * along));
    const elbow = to.multiplyScalar(along).addScaledVector(pole, out);
    const fore = hand.clone().sub(armR.sh.position).sub(elbow).normalize();
    armR.sh.quaternion.setFromUnitVectors(down, elbow.normalize());
    const f = new THREE.Quaternion().setFromUnitVectors(down, fore);
    armR.el.quaternion.copy(armR.sh.quaternion).invert().multiply(f);
    // His grip: the mic points at his mouth, knuckles away from the wrist.
    const y = mouth.sub(hand).normalize(), z = fore.clone().addScaledVector(y, -fore.dot(y)).normalize(), x = y.clone().cross(z);
    armR.hand.quaternion.copy(f).invert().multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)));
}
