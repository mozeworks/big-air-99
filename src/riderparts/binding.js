import * as THREE from 'three';

// A modern strap binding, built in the boot's own frame (x along the foot
// toward the toe, y up, z across; the boot sole sits at y = -0.066 and the
// deck top at y = -0.0835):
//   baseplate under the boot, a sidewall chassis that wraps the heel and runs
//   up both sides, a tall curved highback hinged at the heel cup, a padded
//   ankle strap over the instep and a toe cap strap, each with a ratchet
//   buckle and a toothed ladder strap on the outside.
// The highback is its own group so the rider can lean it with the shin; the
// pants cuff is meant to sit over it.

const DECK_Y = -0.0835, SOLE_Y = -0.066;

const mat = (c, opts = {}) => new THREE.MeshLambertMaterial({ color: c, ...opts });

// Thick shell from a parametric surface: f(u, v) -> { p, n } with u, v in
// 0..1. Builds the outer and inner skins (offset +-t/2 along n) and closes
// the four edges, so it reads as a solid moulded part from every angle.
function shell(f, nu, nv, t) {
    const pos = [], idx = [];
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    const vert = (u, v, s) => { const r = f(u, v); P.copy(r.p).addScaledVector(r.n, s * t / 2); pos.push(P.x, P.y, P.z); };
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
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

// A strap: a flat band swept along a smooth curve through pts, width w
// across the band, thickness t, bulging away from centre c (so it wraps
// over the boot rather than through it).
function strap(pts, c, w, t, n = 24) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(...c);
    return shell((u, v) => {
        const p = curve.getPoint(u); curve.getTangent(u, T);
        N.subVectors(p, C); N.addScaledVector(T, -N.dot(T)).normalize();   // out from the boot
        B.crossVectors(T, N).normalize();                                     // across the band
        return { p: p.clone().addScaledVector(B, (v - 0.5) * w), n: N.clone() };
    }, n, 2, t);
}

// The foot outline the chassis follows: superellipse, rounder toe than heel.
function outline(a, grow) {
    const cx = Math.cos(a), sy = Math.sin(a);
    const hw = (cx > 0 ? 0.072 : 0.064) + grow, hl = (cx > 0 ? 0.19 : 0.125) + grow, e = 0.6;
    return new THREE.Vector2(Math.sign(cx) * Math.abs(cx) ** e * hl, Math.sign(sy) * Math.abs(sy) ** e * hw);
}

export function buildBinding(colors = {}) {
    const C = {
        chassis: colors.bindingChassis ?? 0x17181b,
        highback: colors.bindingHighback ?? 0x1f2024,
        strap: colors.bindingStrap ?? 0x34373e,
        ladder: 0x0f1012,
        metal: 0xaeb3bb,
        accent: colors.bindingAccent ?? 0x2b4fd8,
    };
    const group = new THREE.Group();

    // Baseplate: a thin slab under the boot, a touch bigger than the sole,
    // stopping short of the toe like a real binding.
    {
        const s = new THREE.Shape();
        const pts = [];
        for (let i = 0; i < 28; i++) {
            const v = outline(i / 28 * Math.PI * 2, 0.008);
            pts.push(new THREE.Vector2(Math.min(v.x, 0.13), v.y));
        }
        s.setFromPoints(pts);
        const g = new THREE.ExtrudeGeometry(s, { depth: SOLE_Y - DECK_Y, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.003, bevelSegments: 1, curveSegments: 2 });
        g.rotateX(Math.PI / 2);
        g.translate(0, SOLE_Y, 0);
        group.add(new THREE.Mesh(g, mat(C.chassis)));
    }

    // Chassis sidewall: wraps from the front of the arch on one side, round
    // the heel, to the other side; tall at the heel cup, sweeping down
    // toward the toe.
    {
        const a0 = 0.62, a1 = Math.PI * 2 - 0.62;
        const g = shell((u, v) => {
            const a = a0 + (a1 - a0) * u;
            const o = outline(a, 0.014);
            const heel = Math.max(0, -Math.cos(a));
            const h = 0.022 + 0.062 * heel ** 1.4;
            const n = new THREE.Vector3(o.x, 0, o.y).normalize();
            return { p: new THREE.Vector3(o.x, DECK_Y + 0.004 + v * h, o.y), n };
        }, 40, 2, 0.011);
        group.add(new THREE.Mesh(g, mat(C.chassis)));
        // Hinge screws for the highback, one each side of the heel cup, plus
        // a blue accent screw on the outside like the real thing.
        const screw = new THREE.CylinderGeometry(0.0075, 0.0075, 0.004, 10).rotateX(Math.PI / 2);
        for (const z of [-1, 1]) {
            const s = new THREE.Mesh(screw, mat(C.metal));
            s.position.set(-0.05, DECK_Y + 0.05, z * 0.084);
            group.add(s);
        }
        const blue = new THREE.Mesh(screw, mat(C.accent));
        blue.position.set(0.0, DECK_Y + 0.03, 0.085);
        group.add(blue);
    }

    // Highback: a curved plate around the back of the boot shaft, wide at the
    // bottom, narrowing up the calf with a rounded top, hinged at the heel cup.
    const highback = new THREE.Group();
    highback.position.set(-0.04, DECK_Y + 0.035, 0);
    {
        const H0 = 0.25;
        const g = shell((u, v) => {
            const span = 1.15 - 0.4 * v;                    // half-angle around the back, radians
            const ang = Math.PI + (u - 0.5) * 2 * span;      // centred behind (-x)
            const edge = Math.abs(u - 0.5) * 2;              // 0 middle .. 1 sides
            // Rounded top: the sides finish lower than the middle.
            const top = H0 - 0.07 * edge ** 2.2;
            const y = v * top;
            const r = 0.084 - 0.008 * v + 0.008 * v * v;     // slight spoiler flare at the top
            const n = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
            return { p: new THREE.Vector3(Math.cos(ang) * r + 0.012, y, Math.sin(ang) * r * 0.86), n };
        }, 28, 10, 0.009);
        highback.add(new THREE.Mesh(g, mat(C.highback)));
    }
    group.add(highback);

    // Ankle strap: padded, arching over the instep from the heel cup sides.
    const strapMat = mat(C.strap), ladderMat = mat(C.ladder), metalMat = mat(C.metal);
    group.add(new THREE.Mesh(strap([
        [-0.045, -0.05, -0.088], [0.0, -0.005, -0.09], [0.04, 0.045, -0.06],
        [0.058, 0.07, 0.0],
        [0.04, 0.045, 0.06], [0.0, -0.005, 0.09], [-0.045, -0.05, 0.088],
    ], [0.0, -0.04, 0], 0.052, 0.016), strapMat));
    // Toe strap: a cap over the front of the toe box.
    group.add(new THREE.Mesh(strap([
        [0.095, -0.064, -0.083], [0.14, -0.035, -0.07], [0.172, 0.0, -0.035],
        [0.18, 0.012, 0.0],
        [0.172, 0.0, 0.035], [0.14, -0.035, 0.07], [0.095, -0.064, 0.083],
    ], [0.07, -0.05, 0], 0.034, 0.01), strapMat));

    // Ratchets on the outside (+z): a metal buckle on each strap with a
    // toothed ladder strap feeding through it and sticking up past.
    const ratchet = (x, y, z, rot, len) => {
        const r = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.016, 0.042), metalMat);
        const lever = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.008, 0.016), mat(0x1a1b1e));
        lever.position.set(0.004, 0.012, 0);
        r.add(body, lever);
        const lad = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.004, len), ladderMat);
        lad.position.set(0, -0.002, -len / 2 + 0.02);
        r.add(lad);
        for (let i = 0; i < Math.floor(len / 0.008); i++) {              // teeth
            const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.003, 0.003), ladderMat);
            tooth.position.set(0, 0.002, -i * 0.008);
            r.add(tooth);
        }
        r.position.set(x, y, z);
        r.rotation.set(rot[0], rot[1], rot[2]);
        return r;
    };
    group.add(ratchet(0.035, 0.03, 0.074, [0.95, 0, 0.35], 0.07));
    group.add(ratchet(0.155, -0.03, 0.062, [0.85, 0, -0.5], 0.05));

    return { group, highback };
}
