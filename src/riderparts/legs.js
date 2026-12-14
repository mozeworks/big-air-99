import * as THREE from 'three';

// Baggy 2000s snowboard pants + chunky boots for one leg.
//
// thigh / shin are limb meshes for placeLimb(): modelled along +y from y=0
// (start joint) to y=1 (end joint), real metre widths in x/z. The IK always
// gives them length THIGH / SHIN (0.46 m), so detail heights are authored in
// metres and divided by that length.
//
// Each part is a single vertex-coloured mesh (seams, crease shading, pocket,
// stitching baked into vertex colours) so a leg costs a handful of draw calls.

const LEN = 0.46;
const TAU = Math.PI * 2;

const _c = new THREE.Color();
function lin(hex) { return new THREE.Color(hex); }

// Merge non-indexed copies of geometries, each with a position/normal/color.
function merge(list) {
    let n = 0;
    const gs = list.map(g => { const q = g.index ? g.toNonIndexed() : g; n += q.attributes.position.count; return q; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let o = 0;
    for (const g of gs) {
        pos.set(g.attributes.position.array, o);
        nor.set(g.attributes.normal.array, o);
        col.set(g.attributes.color.array, o);
        o += g.attributes.position.count * 3;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
}

// Give a geometry a colour attribute: fn(x, y, z, i) -> THREE.Color, or a flat colour.
function paint(g, fn) {
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    const p = g.attributes.position, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
        const c = typeof fn === 'function' ? fn(p.getX(i), p.getY(i), p.getZ(i), i) : fn;
        a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
}

const matCache = new Map();
function vmat(flat = false, side = THREE.FrontSide) {
    const k = `${flat}|${side}`;
    if (!matCache.has(k)) matCache.set(k, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: flat, side }));
    return matCache.get(k);
}

const gauss = (x, w) => Math.exp(-(x * x) / (w * w));
// Angle around the limb: 0 = local +z (the rider's right/back side when placed
// with placeLeg), -PI/2 = local -x (the front of the leg: knee side, shin front).
const ang = (x, z) => Math.atan2(x, z);
const angDist = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

// A soft cloth tube from y=0..1. radius(t, a) gives metres; shade(t, a, dr)
// returns a brightness multiplier (dr = how far this vertex was pushed in/out
// by folds, used as fake occlusion in the creases).
function clothTube(radius, base, shade, radial, rows, open = true, yfn = null) {
    const g = new THREE.CylinderGeometry(1, 1, 1, radial, rows, open).translate(0, 0.5, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const rr = Math.hypot(x, z);
        if (rr < 1e-4) continue;
        const a = ang(x, z), r = radius(y, a);
        p.setXYZ(i, x / rr * r, yfn ? yfn(y, a) : y, z / rr * r);
    }
    g.computeVertexNormals();
    const out = g.toNonIndexed();
    return paint(out, (x, y, z) => {
        const a = ang(x, z);
        return shade(y, a, Math.hypot(x, z) - base(y));
    });
}

// A curved patch hugging a tube of radius R(t) on angle a0 (pocket body / flap).
// w = arc width in metres, y0..y1 in limb units, thick = standoff in metres.
function patch(R, a0, w, y0, y1, thick, cols = 5, rows = 4, bulge = 0.012) {
    const g = new THREE.BoxGeometry(1, 1, 1, cols, rows, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = p.getY(i) + 0.5, d = p.getZ(i) + 0.5; // u -0.5..0.5, v 0..1, d 0..1
        const y = y0 + (y1 - y0) * v;
        const pill = Math.sin(Math.PI * (u + 0.5)) * Math.sin(Math.PI * v);
        const r = R(y) - 0.004 + d * (thick + bulge * pill);
        const a = a0 + u * w / R(y);
        p.setXYZ(i, Math.sin(a) * r, y, Math.cos(a) * r);
    }
    g.computeVertexNormals();
    return g;
}

// ------------------------------------------------------------------ thigh

function buildThigh(colors, side) {
    const base = t => 0.128 + 0.022 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.01 * t;
    // Pocket angles: outer side(s) of the leg. Local z stays on the world z
    // axis while the leg bends in the sagittal plane, so +z is the outside of
    // the right (+z) leg and -z the outside of the left leg.
    const pocketAngles = side > 0 ? [0] : side < 0 ? [Math.PI] : [0, Math.PI];
    const radius = (t, a) => {
        let r = base(t);
        // Slightly oval: deeper front-back than side-side (thigh mass).
        r *= 1 + 0.06 * Math.cos(2 * (a - Math.PI / 2));
        // Lumpy cloth.
        r += 0.006 * Math.sin(3 * a + 5 * t) + 0.004 * Math.sin(7 * a - 9 * t);
        // Crotch-side drape folds running down from the hip (diagonal).
        r -= 0.01 * gauss(Math.sin(5 * a + 11 * t), 0.35) * (1 - t);
        // Crease bands bunched above the knee, strongest on the front.
        const front = 0.6 - 0.4 * Math.sin(a);
        for (const [tc, k] of [[0.72, 1], [0.84, 0.8], [0.93, 0.7]]) {
            const tt = tc + 0.03 * Math.sin(2 * a);
            r -= 0.013 * k * front * gauss(t - tt, 0.025);
            r += 0.006 * k * front * gauss(t - tt - 0.045, 0.03);
        }
        return r;
    };
    const pants = lin(colors.pants), seam = lin(colors.pants).multiplyScalar(0.55);
    const panel = lin(colors.pants).lerp(lin(0xc9d6a6), 0.12);
    const outA = side < 0 ? [Math.PI] : side > 0 ? [0] : [0, Math.PI];
    const shade = (t, a, d) => {
        let b = 1 + d * 9;                       // creases darker, puffs lighter
        b *= 0.92 + 0.08 * Math.sin(a + 0.6);    // a little panel variation
        // Reinforced panel low on the back of the thigh, its top edge a
        // shallow V (back of the leg is a = +PI/2).
        const back = Math.sin(a), edge = 0.6 + 0.06 * Math.abs(angDist(a, Math.PI / 2));
        const inPanel = back > 0.15 && t > edge;
        _c.copy(inPanel ? panel : pants).multiplyScalar(Math.max(0.55, b));
        if (back > 0.15 && Math.abs(t - edge) < 0.012) _c.lerp(seam, 0.6);
        // Full-length side zip down the outer seam.
        const s = Math.min(...outA.map(o => Math.abs(angDist(a, o + 0.25 * Math.sign(Math.cos(o))))));
        if (s < 0.05) _c.lerp(seam, 0.8);
        return _c.clone();
    };
    const parts = [clothTube(radius, base, shade, 36, 14)];

    const body = lin(colors.pants).multiplyScalar(0.9), flap = lin(colors.pants).multiplyScalar(0.8),
        stitch = lin(colors.pants).multiplyScalar(0.55), tab = lin(colors.pants).multiplyScalar(0.45);
    const R = y => base(y) + 0.004;
    for (const a0 of pocketAngles) {
        // Cargo pocket body (bellows pocket), mid-thigh, slightly forward.
        const ap = a0 - 0.55 * Math.sign(Math.cos(a0));   // forward of the side zip
        parts.push(paint(patch(R, ap, 0.13, 0.3, 0.62, 0.008, 3, 3, 0.012), (x, y, z) => {
            const a = ang(x, z), u = angDist(a, ap) * R(y);
            _c.copy(body).lerp(stitch, Math.abs(u) > 0.06 ? 0.35 : 0);
            return _c.clone();
        }));
        // Flap over the top with an orange pull tab.
        parts.push(paint(patch(y => R(y) + 0.014, ap, 0.145, 0.56, 0.66, 0.008, 3, 1, 0.004), flap));
        parts.push(paint(patch(y => R(y) + 0.022, ap, 0.03, 0.535, 0.585, 0.006, 1, 1, 0), tab));
    }
    const g = merge(parts);
    return new THREE.Mesh(g, vmat(false));
}

// ------------------------------------------------------------------ shin

function buildShin(colors, side = 0) {
    // Knee end ~0.13, straight-ish, then flares into a big stacked cuff.
    const base = t => {
        const flare = Math.max(0, (t - 0.55) / 0.45);
        return 0.13 + 0.012 * Math.sin(Math.PI * t * 0.8) + 0.024 * flare * flare;
    };
    const radius = (t, a) => {
        let r = base(t);
        r *= 1 + 0.05 * Math.cos(2 * (a - Math.PI / 2));
        r += 0.005 * Math.sin(3 * a - 4 * t) + 0.004 * Math.sin(6 * a + 7 * t);
        // Stack folds piling on top of the boot: ring bands, wobbling around.
        if (t > 0.5) {
            const k = (t - 0.5) / 0.5;
            const ph = t * 30 + 1.3 * Math.sin(2 * a + 1) + 0.8 * Math.sin(3 * a);
            r += 0.012 * k * Math.sin(ph);
        }
        // Hem: rolled lip at the very bottom.
        r += 0.008 * gauss(t - 0.985, 0.02);
        // Back of the knee bunching.
        r -= 0.01 * gauss(t - 0.08, 0.05) * Math.max(0, Math.sin(a));
        return r;
    };
    const pants = lin(colors.pants), hem = lin(colors.pants).multiplyScalar(0.78), inner = lin(0x0b0b0d),
        seam = lin(colors.pants).multiplyScalar(0.55), band = lin(colors.stripe ?? 0xc9d6a6), bandEdge = lin(colors.pantStripeEdge ?? 0xa8432a);
    const outA = side < 0 ? [Math.PI] : side > 0 ? [0] : [0, Math.PI];
    const shade = (t, a, d) => {
        let b = 1 + d * 10;
        b *= 0.92 + 0.08 * Math.sin(a + 0.6);
        _c.copy(pants).multiplyScalar(Math.max(0.5, b));
        // Side vent: the zip carries on down the outside of the leg, opened
        // up into a sage stripe edged in rust, curving a touch to the back.
        for (const o of outA) {
            const s = Math.abs(angDist(a, o + (0.25 - 0.2 * t) * Math.sign(Math.cos(o))));
            if (t < 0.05) { if (s < 0.05) _c.lerp(seam, 0.8); }
            else if (t < 0.97) {
                if (s < 0.1) _c.copy(band).multiplyScalar(Math.max(0.75, b));
                else if (s < 0.17) _c.copy(bandEdge).multiplyScalar(Math.max(0.75, b));
            }
        }
        if (t > 0.965) _c.copy(hem);
        return _c.clone();
    };
    // Hem rides up a little at the front (over the toe) and drags at the heel.
    const hemY = (t, a) => t + (t > 0.8 ? (t - 0.8) / 0.2 * 0.06 * Math.sin(a) : 0);
    const outer = clothTube(radius, base, shade, 56, 22, true, hemY);   // fine around, so the stripe stays crisp
    // Inside of the cuff: a slightly smaller dark tube, facing inward, so the
    // open hem never shows a see-through hole.
    const inR = (t) => base(t) - 0.012;
    const inside = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0);
    {
        const p = inside.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const y = 0.82 + p.getY(i) * 0.17, r = inR(y);
            p.setXYZ(i, p.getX(i) * r, y, p.getZ(i) * r);
        }
        // Flip winding so it faces inward.
        const idx = inside.index.array;
        for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
        inside.computeVertexNormals();
    }
    // Drawcord toggles hanging off the top of the vent, just below the knee.
    const cords = [];
    const cord = lin(colors.pants).multiplyScalar(0.5);
    for (const o of outA) {
        const a = o + 0.25 * Math.sign(Math.cos(o)), r = base(0.1) + 0.01;
        for (const k of [-1, 1]) {
            const aa = a + k * 0.12;
            const c = paint(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 5).translate(Math.sin(aa) * r, 0.14, Math.cos(aa) * r), cord);
            c.computeVertexNormals();
            cords.push(c);
        }
    }
    const g = merge([outer, paint(inside, inner), ...cords]);
    return new THREE.Mesh(g, vmat(false));
}

// ------------------------------------------------------------------ knee

function buildKnee(colors) {
    const g = new THREE.SphereGeometry(0.138, 12, 8);
    g.scale(1.03, 1, 1);
    const pants = lin(colors.pants), pad = lin(colors.pants).multiplyScalar(0.88), seam = lin(colors.pants).multiplyScalar(0.6);
    const out = paint(g, (x, y, z) => {
        // Articulated knee panel on the front (+x): slightly lighter, seam ring.
        const f = x / 0.142;
        if (f > 0.62 && f < 0.7) return seam;
        if (f >= 0.7) return pad;
        _c.copy(pants).multiplyScalar(0.9 + 0.1 * (y / 0.138 + 1) / 2);
        return _c.clone();
    });
    const knee = new THREE.Object3D();
    knee.add(new THREE.Mesh(out, vmat(false)));
    return knee;
}

// ------------------------------------------------------------------ boot

function buildBoot(colors, side) {
    const shell = lin(colors.boot), rubber = lin(0x141518), mid = lin(0xc9ccd3), padC = lin(0x4a4e58),
        accent = lin(colors.jacket), lace = lin(0xe6e7ea), tongue = lin(0x3a3d45), dial = lin(0xd8d9dd);
    const soft = [], hard = [];

    // Footprint (x = along the foot, y = across): wider round toe, narrower heel.
    const foot = (inset = 0) => {
        const s = new THREE.Shape();
        const pts = [];
        const N = 14;
        for (let i = 0; i < N; i++) {
            const a = i / N * TAU;
            const cx = Math.cos(a), sy = Math.sin(a);
            // Superellipse, toe half wider than heel half.
            const hw = (cx > 0 ? 0.072 : 0.064) - inset;
            const hl = (cx > 0 ? 0.19 : 0.125) - inset;
            const e = 0.6;
            pts.push(new THREE.Vector2(Math.sign(cx) * Math.abs(cx) ** e * hl, Math.sign(sy) * Math.abs(sy) ** e * hw));
        }
        s.setFromPoints(pts);
        return s;
    };
    const slab = (shape, y0, h, bevel) => {
        const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
        g.rotateX(Math.PI / 2);            // shape y -> z, extrude -> -y
        g.translate(0, y0 + h, 0);
        return g;
    };
    // Outsole (dark rubber, tread notches via colour) + light midsole stripe.
    hard.push(paint(slab(foot(0.004), -0.066, 0.016, 0.004), (x, y) => y < -0.062 ? rubber : (Math.sin(x * 120) > 0.6 ? lin(0x222327) : rubber)));
    hard.push(paint(slab(foot(0.002), -0.05, 0.014, 0.003), mid));

    // Toe box: big rounded half-ellipsoid.
    const toe = new THREE.SphereGeometry(1, 14, 6, 0, TAU, 0, Math.PI * 0.55);
    toe.scale(0.13, 0.088, 0.07).translate(0.06, -0.038, 0);
    soft.push(paint(toe, (x, y, z) => {
        // Rubber toe bumper around the front-bottom, accent welt line above it.
        if (x > 0.13 && y < 0.0) return rubber;
        if (y < -0.025) return x > 0.12 ? rubber : shell;
        _c.copy(shell).multiplyScalar(0.95 + 0.6 * Math.max(0, y)); return _c.clone();
    }));

    // Ankle shaft: elliptical, tilted forward, fatter at the heel.
    const shaft = new THREE.CylinderGeometry(1, 1, 1, 14, 3, false);
    {
        const p = shaft.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const v = p.getY(i) + 0.5;                   // 0 bottom .. 1 top
            const x = p.getX(i), z = p.getZ(i);
            const rx = 0.088 - 0.012 * v + (x < 0 ? 0.008 * (1 - v) : 0);
            const rz = 0.07 - 0.004 * v;
            const y = -0.05 + v * 0.14;
            p.setXYZ(i, -0.035 + x * rx + 0.03 * v, y, z * rz);
        }
        shaft.computeVertexNormals();
    }
    soft.push(paint(shaft, (x, y, z) => {
        // Heel counter (darker) and an accent stripe wrapping the ankle.
        if (y < -0.035) return rubber;
        if (x < -0.07 && y < 0.03) { _c.copy(shell).multiplyScalar(0.7); return _c.clone(); }
        _c.copy(shell).multiplyScalar(0.92 + 0.5 * Math.max(0, y)); return _c.clone();
    }));

    // Accent ankle strap wrapping the shaft, angled down toward the toe.
    const strap = new THREE.CylinderGeometry(1, 1, 0.026, 14, 1, true);
    {
        const p = strap.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), z = p.getZ(i), v = 0.5;
            p.setXYZ(i, -0.035 + x * (0.088 - 0.012 * v + 0.006) + 0.015, p.getY(i) + 0.025 - x * 0.025, z * (0.074 - 0.002));
        }
        strap.computeVertexNormals();
    }
    soft.push(paint(strap, accent));

    // Padded top collar.
    const collar = new THREE.TorusGeometry(0.071, 0.02, 5, 12);
    collar.rotateX(Math.PI / 2).scale(1.1, 1, 0.92).rotateZ(-0.2).translate(-0.0, 0.088, 0);
    soft.push(paint(collar, padC));

    // Puffy tongue poking up and forward out of the collar.
    const tng = new THREE.CapsuleGeometry(0.035, 0.08, 2, 8);
    tng.scale(0.8, 1, 1.5).rotateZ(-0.4).translate(0.07, 0.07, 0);
    soft.push(paint(tng, (x, y) => y > 0.115 ? accent : tongue));

    // Laces criss-crossing the instep (on the toe-box surface).
    const ellY = x => -0.038 + 0.088 * Math.sqrt(Math.max(0, 1 - ((x - 0.06) / 0.13) ** 2));
    for (let i = 0; i < 3; i++) {
        const x = 0.082 + i * 0.026;
        for (const s of [-1, 1]) {
            const b = new THREE.BoxGeometry(0.01, 0.007, 0.074);
            b.rotateY(s * 0.55).rotateZ(-0.25 + i * 0.15).translate(x, ellY(x) + 0.002, 0);
            hard.push(paint(b, lace));
        }
    }

    // BOA-style dial + heel pull loop.
    const sides = side > 0 ? [1] : side < 0 ? [-1] : [-1, 1];
    for (const s of sides) {
        const d = new THREE.CylinderGeometry(0.024, 0.026, 0.016, 10);
        d.rotateX(Math.PI / 2).translate(-0.03, 0.04, s * 0.075);
        hard.push(paint(d, (x, y, z) => Math.abs(z) > 0.08 ? accent : dial));
    }
    const loop = new THREE.TorusGeometry(0.022, 0.006, 4, 6, Math.PI);
    loop.rotateY(Math.PI / 2).translate(-0.108, 0.095, 0);
    hard.push(paint(loop, accent));

    const boot = new THREE.Object3D();
    boot.add(new THREE.Mesh(merge(soft), vmat(false)));
    boot.add(new THREE.Mesh(merge(hard), vmat(true)));
    return boot;
}

// ------------------------------------------------------------------ export

// side: optional, +1 = right/back leg (+z), -1 = left/front leg (-z), 0 = both
// sides get the cargo pocket / BOA dial (safe if the lead doesn't pass it).
export function buildLeg(colors, side = 0) {
    return {
        thigh: buildThigh(colors, side),
        shin: buildShin(colors, side),
        knee: buildKnee(colors),
        boot: buildBoot(colors, side),
    };
}

// Roll-stable alternative to rider.js placeLimb(): same contract (local +y
// from a to b, scale y = length) but keeps the limb's local +z pointing at the
// rig's +z (the rider's right/back side), so cargo pockets stay on the
// outside of the leg and the knee/shin creases stay on the front. Pass the
// SAME mesh/joint vectors as placeLimb. No allocation per call.
const _y = new THREE.Vector3(), _z = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4();
export function placeLeg(mesh, a, b) {
    _y.subVectors(b, a);
    const len = _y.length();
    _y.divideScalar(len || 1);
    _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
    if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0).addScaledVector(_y, -_y.x);
    _z.normalize();
    _x.crossVectors(_y, _z);
    mesh.position.copy(a);
    mesh.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    mesh.scale.set(1, len, 1);
}

export function legTriangles(leg) {
    let n = 0;
    for (const k of ['thigh', 'shin', 'knee', 'boot']) leg[k].traverse(o => { if (o.isMesh) n += o.geometry.attributes.position.count / 3; });
    return n;
}
