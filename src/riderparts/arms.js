import * as THREE from 'three';

// Arms and gloves for the rider: puffy quilted jacket sleeves, a baggy
// forearm that bunches into a ribbed cuff, and oversized padded gloves with
// gauntlets. Everything is round in cross-section (rings around the limb's
// axis) so it looks the same at whatever roll placeLimb gives it.
//
// Limbs are modelled along +y from 0 (joint a) to 1 (joint b) with real metre
// widths in x/z; placeLimb stretches y by the bone length.
//
// All parts share one vertex-coloured Lambert material per buildArm() call.

const SEGS = 11;            // sides around a sleeve
const _c = new THREE.Color();

// Revolve a list of rings { y, r, c, fold } around +y. `c` is a hex colour,
// `fold` (0..1) adds lengthwise cloth folds so the sleeve isn't a perfect
// tube. Consecutive rings at the same y/r make a crisp colour seam.
function sleeve(rings, segs = SEGS, foldSeed = 0) {
    const pos = [], col = [], idx = [];
    for (let i = 0; i < rings.length; i++) {
        const { y, r, c, fold = 0 } = rings[i];
        _c.set(c);
        for (let j = 0; j < segs; j++) {
            const a = (j / segs) * Math.PI * 2;
            const k = 1 + fold * (0.045 * Math.sin(3 * a + foldSeed + y * 2.5) + 0.025 * Math.sin(5 * a - y * 4 + foldSeed * 2));
            pos.push(Math.cos(a) * r * k, y, Math.sin(a) * r * k);
            col.push(_c.r, _c.g, _c.b);
        }
    }
    for (let i = 0; i < rings.length - 1; i++) {
        const A = rings[i], B = rings[i + 1];
        if (A.y === B.y && A.r === B.r) continue;      // colour seam, no face
        for (let j = 0; j < segs; j++) {
            const a = i * segs + j, b = i * segs + (j + 1) % segs;
            const c = a + segs, d = b + segs;
            idx.push(a, c, b, b, c, d);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

// Uniform vertex colour for a primitive.
function paint(g, c) {
    _c.set(c);
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
}

// Rounded box ("pillow"): a sphere pushed out toward a box. e<1 = boxier.
function pillow(hx, hy, hz, c, e = 0.55, ws = 10, hs = 8) {
    const g = new THREE.SphereGeometry(1, ws, hs);
    const p = g.attributes.position;
    const f = v => Math.sign(v) * Math.pow(Math.abs(v), e);
    for (let i = 0; i < p.count; i++) p.setXYZ(i, f(p.getX(i)) * hx, f(p.getY(i)) * hy, f(p.getZ(i)) * hz);
    g.computeVertexNormals();
    return paint(g, c);
}

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

// Quarter-circle cap rings from radius r at y0 closing to a point `h` away.
function cap(rings, y0, r, h, c, n = 2) {
    const out = [];
    for (let i = 1; i <= n; i++) {
        const t = (i / n) * Math.PI / 2;
        out.push({ y: y0 + Math.sin(t) * h, r: Math.max(Math.cos(t) * r, 0.0005), c });
    }
    return h < 0 ? out.reverse().concat(rings) : rings.concat(out);
}

// Quilted puff between y0..y1: radius base(t) swelling by `bulge`, pinched
// at the ends; a darker stitch ring at each pinch.
function puff(rings, y0, y1, base0, base1, bulge, c, edge, fold, n = 4) {
    for (let i = 0; i <= n; i++) {
        const u = i / n, y = y0 + (y1 - y0) * u;
        const s = Math.pow(Math.sin(Math.PI * u), 0.55);
        rings.push({ y, r: base0 + (base1 - base0) * u + bulge * s, c: i === 0 || i === n ? edge : c, fold: fold * s });
    }
}

export function buildArm(colors) {
    const jacket = colors.jacket, panel = colors.panel;
    const accent = colors.accent ?? colors.goggle;
    const stitch = shade(jacket, 0.62);
    const cuffCol = shade(jacket, 0.86);
    const band = colors.stripe ?? 0xc9d6a6, bandEdge = colors.stripeEdge ?? 0x15161a;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });

    // ---------------- upper arm: shoulder (0) -> elbow (1)
    // Roomy shell sleeve with a retro stripe round the upper arm:
    // dark, pale sage, dark.
    let up = [];
    const R = u => 0.093 - 0.012 * u;
    const ring = (y, c, fold) => up.push({ y, r: R(y), c, fold });
    for (const y of [0.0, 0.12, 0.26, 0.4]) ring(y, jacket, 0.6);
    const stripe = [[0.42, bandEdge], [0.475, band], [0.585, bandEdge], [0.64, jacket]];
    let prev = jacket;
    for (const [y, c] of stripe) { ring(y, prev, 0.3); ring(y, c, 0.3); prev = c; }
    for (const y of [0.76, 0.88, 1.0]) ring(y, jacket, 0.8);
    up = cap(up, 0.0, 0.095, -0.2, jacket);   // dome buried in the shoulder
    up = cap(up, 1.0, 0.080, 0.12, jacket);   // rounds into the elbow ball
    const upper = new THREE.Mesh(sleeve(up, SEGS, 0.7), material);

    // ---------------- forearm: elbow (0) -> wrist (1)
    // Baggy, a couple of bunching folds, then a ribbed elastic cuff the glove's
    // gauntlet slides over.
    let fr = [
        { y: 0.00, r: 0.080, c: jacket, fold: 0.3 },
        { y: 0.15, r: 0.084, c: jacket, fold: 0.8 },
        { y: 0.32, r: 0.088, c: jacket, fold: 1.0 },
        { y: 0.46, r: 0.089, c: jacket, fold: 1.0 },
        { y: 0.54, r: 0.083, c: stitch, fold: 0.7 },   // bunch crease
        { y: 0.60, r: 0.088, c: jacket, fold: 0.9 },
        { y: 0.67, r: 0.087, c: jacket, fold: 0.8 },
        { y: 0.71, r: 0.081, c: stitch, fold: 0.5 },   // second crease
        { y: 0.75, r: 0.084, c: jacket, fold: 0.4 },
        { y: 0.78, r: 0.080, c: jacket, fold: 0.2 },
        { y: 0.78, r: 0.080, c: cuffCol },            // seam into the cuff
    ];
    // Velcro-tab cuff cinched in under the glove.
    fr.push({ y: 0.84, r: 0.078, c: cuffCol }, { y: 0.84, r: 0.078, c: stitch },
        { y: 0.855, r: 0.077, c: stitch }, { y: 0.855, r: 0.077, c: cuffCol },
        { y: 0.93, r: 0.07, c: cuffCol }, { y: 0.97, r: 0.062, c: cuffCol }, { y: 1.0, r: 0.058, c: cuffCol });
    fr = cap(fr, 0.0, 0.080, -0.12, jacket);
    fr = cap(fr, 1.0, 0.058, 0.05, cuffCol, 2);
    const fore = new THREE.Mesh(sleeve(fr, SEGS, 2.1), material);

    // ---------------- elbow fill
    const elbowGeo = paint(new THREE.SphereGeometry(0.082, 11, 7), jacket);
    const elbow = new THREE.Mesh(elbowGeo, material);

    // ---------------- glove (local +y = along forearm, away from elbow)
    const glove = new THREE.Group();
    glove.name = 'glove';
    const gc = mix(colors.glove, panel, 0.1), gHi = mix(colors.glove, panel, 0.45), gDark = shade(gc, 0.6);
    const add = (geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
        const m = new THREE.Mesh(geo, material);
        m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
        glove.add(m);
        return m;
    };

    // Gauntlet: wide flared cuff over the sleeve, rolled lip, accent strap.
    const gt = [
        { y: -0.062, r: 0.058, c: gDark },
        { y: -0.060, r: 0.084, c: gDark },
        { y: -0.054, r: 0.090, c: gHi },     // rolled lip
        { y: -0.046, r: 0.089, c: gc },
        { y: -0.030, r: 0.087, c: gc },
        { y: -0.030, r: 0.087, c: accent },  // strap
        { y: -0.027, r: 0.090, c: accent },
        { y: -0.010, r: 0.088, c: accent },
        { y: -0.007, r: 0.085, c: accent },
        { y: -0.007, r: 0.085, c: gc },
        { y: 0.015, r: 0.078, c: gc },
        { y: 0.035, r: 0.066, c: gc },       // wrist
        { y: 0.050, r: 0.040, c: gc },
    ];
    add(sleeve(gt, 12, 0.3));
    // Strap buckle / pull tab.
    add(pillow(0.011, 0.014, 0.024, gDark, 0.4, 5, 4), 0.09, -0.018, 0.0);

    // Hand: back of hand + palm as one padded block, 0.12 wide, 0.075 thick.
    add(pillow(0.065, 0.058, 0.042, gc, 0.5, 10, 7), 0, 0.072, 0);
    // Padded knuckle bar and a logo patch on the back (+z).
    add(pillow(0.056, 0.014, 0.012, gHi, 0.7, 8, 5), 0, 0.112, 0.033);
    add(pillow(0.024, 0.02, 0.006, accent, 0.35, 5, 4), 0.014, 0.068, 0.04);
    // Grip patch on the palm (-z).
    add(pillow(0.05, 0.042, 0.008, gHi, 0.4, 6, 4), 0, 0.072, -0.037);

    // Four fat padded fingers, curled toward the palm.
    const fingerGeo = paint(new THREE.CapsuleGeometry(0.0195, 0.05, 2, 7), gc);
    const lens = [0.95, 1.05, 1.0, 0.86];
    // Each hangs off a knuckle pivot so a gripping hand can curl them further
    // (glove.userData.fingers; rotate a pivot's x negative to close the hand).
    const KNUCKLE = 0.112;
    glove.userData.fingers = [];
    for (let i = 0; i < 4; i++) {
        const x = -0.0465 + i * 0.031;
        const pivot = new THREE.Group();
        pivot.position.set(x, KNUCKLE, -0.008);
        glove.add(pivot);
        const f = add(fingerGeo, 0, 0.15 + (lens[i] - 1) * 0.02 - KNUCKLE, 0, -0.35, 0, (i - 1.5) * -0.05);
        glove.remove(f); pivot.add(f);
        f.scale.set(1, lens[i], 1.05);
        glove.userData.fingers.push(pivot);
    }
    // Chunky thumb on the side, angled out and across the palm.
    add(paint(new THREE.CapsuleGeometry(0.023, 0.045, 2, 7), gc), 0.07, 0.08, -0.022, -0.5, 0, -0.55);

    return { upper, fore, elbow, glove };
}

// The rider's old stick-man arm, kept for side-by-side comparison in tools/.
export function buildOldArm(colors) {
    const limb = (r1, r2) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, 1, 10).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: colors.jacket }));
    return {
        upper: limb(0.055, 0.058), fore: limb(0.048, 0.052),
        elbow: new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 6), new THREE.MeshLambertMaterial({ color: colors.jacket })),
        glove: new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.09), new THREE.MeshLambertMaterial({ color: colors.glove, flatShading: true })),
    };
}
