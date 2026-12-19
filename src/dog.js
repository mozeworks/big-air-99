// The border collie: meets him at the finish some runs, and keeps him warm in
// a blizzard. Rounded and furry: mostly black, with gold legs,
// cheeks and eyebrows, and a little white on the chest, face and tail tip.
//
// buildDog() -> Group facing +Z, feet at y = 0. Pivots in userData: body (at
// the hips, so it can rear up onto its back legs), head, fl and hl (front and
// back legs, [-x, +x]) and tail.
import * as THREE from 'three';
import { loft, ball } from './fans.js';

const BLACK = new THREE.Color(0x1b1b1f), WHITE = new THREE.Color(0xf5f2ea), GOLD = new THREE.Color(0xd98f2b);
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });

// Fur: combed ridges along the limb, and a colour for every point.
const fur = (amt, n, along) => (p, a, y) => {
    const k = 1 + amt * (Math.sin(a * n + y * along) + 0.7 * Math.sin(a * (n * 1.7 | 0) - y * along * 2.3));
    p.x *= k; p.z *= k;
};
// 0 to 1 across a soft edge at d = 0.
const soft = (d, w = 0.006) => THREE.MathUtils.smoothstep(d, -w, w);
const coat = lam(0xffffff, { vertexColors: true });
function painted(g, colour) {
    const p = g.attributes.position, col = [], v = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        // Ragged edges where the colours meet, like real fur.
        const rag = 0.006 * Math.sin(v.x * 310 + v.z * 170) + 0.005 * Math.sin(v.z * 420 - v.y * 260);
        colour(v, rag, c);
        col.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return new THREE.Mesh(g, coat);
}

// [along the spine, half width, belly, back, drop], lofted lying down.
const BODY = [
    [-0.27, 0.01, 0.01, 0.01, 0], [-0.25, 0.058, 0.055, 0.055, 0], [-0.2, 0.086, 0.078, 0.084, 0], [-0.12, 0.088, 0.074, 0.086, 0],
    [-0.02, 0.089, 0.08, 0.085, 0], [0.08, 0.098, 0.098, 0.088, 0], [0.17, 0.101, 0.112, 0.092, 0], [0.25, 0.094, 0.102, 0.096, -0.006],
    [0.3, 0.074, 0.078, 0.084, -0.02], [0.335, 0.02, 0.02, 0.02, -0.03],
];

export function buildDog() {
    const root = new THREE.Group(), body = new THREE.Group();
    const HIP = new THREE.Vector3(0, 0.36, -0.18);
    body.position.copy(HIP);
    root.add(body);
    const onBody = m => { m.position.sub(HIP); body.add(m); return m; };
    const lying = g => g.rotateX(Math.PI / 2);                                // up the loft -> forward, its front -> the belly

    const trunk = painted(lying(loft(BODY, { rows: 60, sides: 52, shape: fur(0.022, 17, 30) })), (v, rag, c) =>
        c.copy(BLACK).lerp(WHITE, soft(v.z - 0.27 - Math.abs(v.x) * 0.7 + rag, 0.01)));
    trunk.position.set(0, 0.42, 0);
    onBody(trunk);
    const neck = painted(loft([
        [-0.07, 0, 0, 0, 0], [-0.055, 0.06, 0.06, 0.06, 0], [-0.02, 0.078, 0.084, 0.078, 0], [0.04, 0.078, 0.086, 0.07, 0.004], [0.1, 0.068, 0.07, 0.062, 0.002], [0.17, 0.055, 0.05, 0.05, 0],
    ], { rows: 34, sides: 46, shape: fur(0.035, 15, 26) }), (v, rag, c) => c.copy(BLACK).lerp(WHITE, soft(v.z - 0.05 - Math.abs(v.x) * 0.6 - Math.max(0, v.y) * 0.25 + rag, 0.01)));
    neck.position.set(0, 0.48, 0.245);
    neck.rotation.x = 0.62;
    onBody(neck);

    // ---------------------------------------------------------------- head
    const head = new THREE.Group();
    head.position.set(0, 0.64, 0.37).sub(HIP);
    body.add(head);
    head.add(painted(lying(loft([
        [-0.085, 0.01, 0.01, 0.01, 0], [-0.07, 0.044, 0.04, 0.042, 0], [-0.03, 0.07, 0.058, 0.064, 0], [0.015, 0.074, 0.06, 0.067, 0],
        [0.055, 0.061, 0.054, 0.056, 0.002], [0.088, 0.043, 0.043, 0.036, 0.01], [0.125, 0.034, 0.033, 0.027, 0.016], [0.162, 0.03, 0.028, 0.023, 0.018],
        [0.18, 0.02, 0.019, 0.016, 0.016], [0.186, 0, 0, 0, 0.014],
    ], { rows: 64, sides: 56, shape: fur(0.008, 19, 24) })), (v, rag, c) => {
        const x = Math.abs(v.x);
        const brow = soft(0.0135 - Math.hypot(x - 0.034, v.y - 0.046, (v.z - 0.052) * 0.6), 0.003);
        // Gold from the cheeks forward along the sides of the muzzle.
        const cheek = soft(-0.004 - v.y - Math.max(0, 0.07 - v.z) * 0.35 + rag * 0.6) * soft(v.z - 0.005 + rag, 0.012);
        const blaze = v.y > 0 ? soft(0.007 + Math.max(0, v.z - 0.05) * 0.05 - x + rag * 0.3, 0.004) * soft(v.z + 0.02, 0.015) : 0;
        c.copy(BLACK).lerp(GOLD, Math.max(brow, cheek)).lerp(WHITE, blaze);
    }));
    const gloss = (color, shine = 90) => new THREE.MeshPhongMaterial({ color, specular: 0xffffff, shininess: shine });
    head.add(ball(0.0135, gloss(0x101012, 40), 0, 0.001, 0.181, 1.15, 0.8, 0.8));      // nose
    // Panting: jaw dropped, tongue over the front of it.
    const jaw = painted(lying(loft([
        [0.05, 0.01, 0.008, 0.008, 0], [0.07, 0.028, 0.014, 0.012, 0], [0.12, 0.024, 0.011, 0.01, 0], [0.155, 0.017, 0.008, 0.008, 0], [0.163, 0.003, 0.003, 0.003, 0],
    ], { rows: 20, sides: 20 })), (v, rag, c) => c.copy(GOLD));
    jaw.position.set(0, -0.05, 0);
    jaw.rotation.x = 0.16;
    const tongue = new THREE.Mesh(lying(loft([
        [0.07, 0.012, 0.004, 0.004, 0.0], [0.12, 0.017, 0.004, 0.004, 0.0], [0.155, 0.018, 0.004, 0.004, 0.004], [0.178, 0.0175, 0.004, 0.004, 0.022], [0.184, 0.013, 0.004, 0.004, 0.043], [0.183, 0.002, 0.002, 0.002, 0.05],
    ], { rows: 24, sides: 18 })), gloss(0xe8708a, 30));
    tongue.position.set(0, -0.052, 0);
    head.add(jaw, tongue);
    const eye = gloss(0x4a2812);
    for (const s of [-1, 1]) {
        head.add(ball(0.0125, eye, s * 0.04, 0.022, 0.066), ball(0.0078, gloss(0x060606), s * 0.0425, 0.0225, 0.0725),
            ball(0.0024, new THREE.MeshBasicMaterial({ color: 0xffffff }), s * 0.0425, 0.0275, 0.0785));
        // Ears: pricked, with the tips flopped over.
        const ear = painted(loft([
            [-0.02, 0.027, 0.014, 0.016], [0.012, 0.029, 0.011, 0.013], [0.04, 0.026, 0.008, 0.009], [0.065, 0.021, 0.006, 0.007], [0.09, 0.012, 0.005, 0.005], [0.104, 0, 0, 0],
        ], { rows: 34, sides: 20, shape(p, a, y) {
            const t = y - 0.048, R = 0.013;
            if (t <= 0) return;
            const th = Math.min(2.1, t / R), rest = t - th * R, z = p.z;       // bent over a little roll
            p.y = 0.048 + R * Math.sin(th) + rest * Math.cos(th) - z * Math.sin(th);
            p.z = R * (1 - Math.cos(th)) + rest * Math.sin(th) + z * Math.cos(th);
        } }), (v, rag, c) => c.copy(BLACK));
        ear.position.set(s * 0.047, 0.05, -0.012);
        ear.rotation.set(0.05, s * 0.35, -s * 0.3);
        head.add(ear);
    }

    // ---------------------------------------------------------------- legs
    const paw = (p, z) => {
        const m = lam(GOLD);
        p.add(ball(0.028, m, 0, -0.341, z, 0.95, 0.68, 1.15));
        for (const t of [-1, 0, 1]) p.add(ball(0.0115, m, t * 0.0155, -0.348, z + 0.027 - Math.abs(t) * 0.004));
    };
    const leg = (parent, x, y, z, mesh) => {
        const p = new THREE.Group();
        p.position.set(x, y, z);
        p.add(mesh);
        parent.add(p);
        return p;
    };
    const fl = [-1, 1].map(s => {
        const p = leg(body, s * 0.065, 0.36 - HIP.y, 0.2 - HIP.z, painted(loft([
            [0.06, 0.015, 0.015, 0.015, 0], [0.04, 0.034, 0.042, 0.042, 0], [-0.03, 0.036, 0.044, 0.046, 0], [-0.1, 0.028, 0.032, 0.036, 0],
            [-0.18, 0.021, 0.022, 0.026, 0], [-0.27, 0.019, 0.02, 0.022, 0], [-0.345, 0.021, 0.021, 0.021, 0.002],
        ], { rows: 36, sides: 26, shape: fur(0.035, 9, 34) }), (v, rag, c) => c.copy(BLACK).lerp(GOLD, soft(-0.05 - v.y + rag * 2, 0.014))));
        paw(p, 0.008);
        return p;
    });
    const hl = [-1, 1].map(s => {
        const p = leg(root, s * 0.066, 0.36, -0.16, painted(loft([
            [0.085, 0.012, 0.014, 0.014, 0], [0.06, 0.034, 0.046, 0.048, 0], [0, 0.044, 0.064, 0.062, 0.004], [-0.06, 0.04, 0.054, 0.056, 0],
            [-0.12, 0.029, 0.034, 0.038, -0.012], [-0.175, 0.021, 0.021, 0.024, -0.03], [-0.215, 0.018, 0.018, 0.02, -0.036], [-0.29, 0.018, 0.018, 0.019, -0.018], [-0.345, 0.021, 0.021, 0.021, -0.004],
        ], { rows: 44, sides: 28, shape: fur(0.035, 9, 34) }), (v, rag, c) => c.copy(BLACK).lerp(GOLD, soft(-0.09 - v.y + rag * 2, 0.014))));
        paw(p, 0.004);
        return p;
    });

    // ---------------------------------------------------------------- tail
    // A plume, swept up towards the white tip.
    const tail = leg(body, 0, 0.45 - HIP.y, -0.22 - HIP.z, painted(loft([
        [-0.03, 0.012, 0.012, 0.012, 0], [0.02, 0.024, 0.022, 0.026, 0], [0.1, 0.034, 0.026, 0.046, 0], [0.19, 0.04, 0.03, 0.054, 0.012],
        [0.27, 0.037, 0.03, 0.046, 0.036], [0.34, 0.024, 0.021, 0.028, 0.066], [0.385, 0.002, 0.002, 0.002, 0.09],
    ], { rows: 50, sides: 34, shape: fur(0.06, 8, 30) }).rotateX(-Math.PI / 2), (v, rag, c) => c.copy(BLACK).lerp(WHITE, soft(-0.31 - v.z + rag * 2, 0.012))));

    root.userData = { body, head, fl, hl, tail };
    root.visible = false;
    return root;
}
