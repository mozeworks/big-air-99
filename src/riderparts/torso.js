// Chunky 2000s snowboard jacket + baggy pants seat for the rider.
//
// buildTorso(colors) -> { chest, belly, pelvis }, each an Object3D whose origin
// is the pelvis centre (hip), +y up the spine, +x the way the rider faces,
// -z his left/front side. Add chest to the chest (torso) frame group, belly to
// the waist group, pelvis to the pelvis group. The three overlap so the spine
// can bend and twist without opening gaps.
//
// The shells are lofted from rings of a rounded-box (superellipse) cross
// section with separate front/back depth, so the chest pushes forward, the
// seat pushes back and the shoulders are broad. Colour bands (yoke seam,
// hem cuff, belt) are vertex colours on the same mesh, with doubled rings at
// each boundary so the edges stay crisp.
import * as THREE from 'three';

const SEG = 22;          // around each ring
const SQ = 2.5;          // superellipse exponent: >2 = boxier, chunkier

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

// Rounded-box cross-section point. Returns [x, z, nx, nz] for angle a
// (a = 0 faces +x / front, a = PI/2 faces +z).
function section(a, xf, xb, z) {
    const c = Math.cos(a), s = Math.sin(a);
    const e = 2 / SQ;
    const x = Math.sign(c) * Math.pow(Math.abs(c), e) * (c >= 0 ? xf : xb);
    return [x, Math.sign(s) * Math.pow(Math.abs(s), e) * z];
}

// Interpolate a ring list at height y.
function ringAt(rings, y) {
    let i = 0;
    while (i < rings.length - 2 && rings[i + 1].y < y) i++;
    const r0 = rings[i], r1 = rings[i + 1];
    const t = Math.min(1, Math.max(0, (y - r0.y) / (r1.y - r0.y || 1)));
    return { xf: r0.xf + (r1.xf - r0.xf) * t, xb: r0.xb + (r1.xb - r0.xb) * t, z: r0.z + (r1.z - r0.z) * t };
}

// Point on a shell's surface at height y and angle a, pushed out by `off`.
function surface(rings, y, a, off = 0) {
    const r = ringAt(rings, y);
    const [x, z] = section(a, r.xf + off, r.xb + off, r.z + off);
    return new THREE.Vector3(x, y, z);
}

// rings: [{ y, xf, xb, z, c: THREE.Color }] bottom to top.
// capBottom/capTop: y of a centre vertex closing that end (or null = open).
function loft(rings, { capBottom = null, capTop = null, wobble = 0.012 } = {}) {
    const pos = [], col = [], idx = [];
    rings.forEach((r, ri) => {
        for (let k = 0; k < SEG; k++) {
            const a = (k / SEG) * Math.PI * 2;
            // A little irregularity so the cloth reads as soft, not turned.
            const w = 1 + wobble * Math.sin(3 * a + r.y * 23 + ri * 0.7) * Math.cos(2 * a - r.y * 11);
            const [x, z] = section(a, r.xf * w, r.xb * w, r.z * w);
            pos.push(x, r.y, z);
            col.push(r.c.r, r.c.g, r.c.b);
        }
    });
    for (let ri = 0; ri < rings.length - 1; ri++) {
        for (let k = 0; k < SEG; k++) {
            const a = ri * SEG + k, b = ri * SEG + (k + 1) % SEG;
            const c = a + SEG, d = b + SEG;
            idx.push(a, c, b, b, c, d);
        }
    }
    const cap = (y, ring, up) => {
        const r = rings[ring];
        const ci = pos.length / 3;
        pos.push(0, y, 0);
        col.push(r.c.r, r.c.g, r.c.b);
        for (let k = 0; k < SEG; k++) {
            const a = ring * SEG + k, b = ring * SEG + (k + 1) % SEG;
            if (up) idx.push(a, b, ci); else idx.push(b, a, ci);
        }
    };
    if (capBottom !== null) cap(capBottom, 0, false);
    if (capTop !== null) cap(capTop, rings.length - 1, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

// A thin tube that follows a list of points (zips, piping, seams).
function strip(points, radius, mat, radial = 5) {
    const curve = new THREE.CatmullRomCurve3(points);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(4, points.length * 2), radius, radial, false), mat);
}

// Place a flat-ish object on a shell, facing out along the surface normal.
function stickOn(obj, rings, y, a, off) {
    const p = surface(rings, y, a, off);
    const q = surface(rings, y, a, off + 0.05);
    obj.position.copy(p);
    obj.lookAt(q);        // local +z points out of the surface
    return obj;
}

// Woven chest patch: off-white square with a sun disc (orange ring, yellow
// middle), a thin stitched border.
function logoTexture() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#f1eee4'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#cfc9b8'; g.lineWidth = 2; g.strokeRect(3, 3, 58, 58);
    g.fillStyle = '#e0602a';
    g.beginPath(); g.arc(32, 32, 17, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f2c230';
    g.beginPath(); g.arc(32, 32, 11, 0, Math.PI * 2); g.fill();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export function buildTorso(colors) {
    const vc = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    const jacket = new THREE.Color(colors.jacket);
    const seam = shade(colors.jacket, 0.8);
    const cuff = shade(colors.jacket, 0.86);
    const pants = new THREE.Color(colors.pants);
    const belt = new THREE.Color(0x070708);
    const trimMat = new THREE.MeshLambertMaterial({ color: shade(colors.jacket, 0.55) });
    const tackMat = new THREE.MeshLambertMaterial({ color: 0xf1eee4 });
    const jacketMat = new THREE.MeshLambertMaterial({ color: colors.jacket });
    const jacketDarkMat = new THREE.MeshLambertMaterial({ color: cuff });

    // ------------------------------------------------------------ chest
    const chest = new THREE.Group();
    chest.name = 'torsoChest';
    const R = (y, xf, xb, z, c) => ({ y, xf, xb, z, c });
    const chestRings = [
        R(0.13, 0.158, 0.148, 0.198, jacket),
        R(0.20, 0.17, 0.152, 0.21, jacket),
        R(0.27, 0.182, 0.157, 0.225, jacket),
        R(0.33, 0.19, 0.162, 0.24, jacket),
        R(0.385, 0.193, 0.165, 0.256, jacket),
        R(0.387, 0.193, 0.165, 0.257, seam),       // yoke seam
        R(0.395, 0.193, 0.165, 0.259, seam),
        R(0.397, 0.193, 0.165, 0.26, jacket),
        R(0.42, 0.188, 0.166, 0.265, jacket),
        R(0.46, 0.172, 0.16, 0.268, jacket),
        R(0.495, 0.145, 0.142, 0.245, jacket),
        R(0.525, 0.11, 0.115, 0.185, jacket),
        R(0.548, 0.075, 0.08, 0.105, jacket),
    ];
    chest.add(new THREE.Mesh(loft(chestRings, { capTop: 0.556 }), vc));

    // Puffy shoulder pads (the arms start at z = +-0.2, y = 0.46, inside these).
    const puffGeo = new THREE.SphereGeometry(0.104, 14, 10);
    for (const s of [-1, 1]) {
        const puff = new THREE.Mesh(puffGeo, jacketMat);
        puff.position.set(-0.006, 0.452, s * 0.2);
        puff.scale.set(1.05, 0.82, 0.95);
        chest.add(puff);
    }

    // Tall funnel collar, zipped right up: a flared open tube, thick rim,
    // darker lining inside, a touch taller at the back.
    const collarGeo = new THREE.CylinderGeometry(0.104, 0.112, 0.12, 22, 2, true);
    {
        const p = collarGeo.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i);
            if (y > 0) p.setY(i, y + (x < 0 ? -x * 0.22 : -x * 0.08));   // higher at the back
        }
        collarGeo.scale(1, 1, 1.12);
        collarGeo.computeVertexNormals();
    }
    const collar = new THREE.Mesh(collarGeo, jacketMat);
    collar.position.set(-0.008, 0.575, 0);
    chest.add(collar);
    const lining = new THREE.Mesh(collarGeo, new THREE.MeshLambertMaterial({ color: shade(colors.jacket, 0.5), side: THREE.BackSide }));
    lining.position.copy(collar.position);
    lining.scale.setScalar(0.97);
    chest.add(lining);
    const rimGeo = new THREE.TorusGeometry(0.106, 0.009, 6, 24);
    rimGeo.rotateX(Math.PI / 2);
    rimGeo.scale(1, 1, 1.12);
    const rim = new THREE.Mesh(rimGeo, jacketMat);
    rim.position.set(-0.008, 0.635, 0);
    chest.add(rim);
    // Front zip: a dark track up the chest to the collar, with a pull tab.
    const zipPts = [];
    for (let y = 0.13; y <= 0.53; y += 0.04) zipPts.push(surface(chestRings, y, 0, 0.003));
    zipPts.push(new THREE.Vector3(0.098, 0.56, 0), new THREE.Vector3(0.104, 0.632, 0));
    chest.add(strip(zipPts, 0.006, trimMat));
    // Pull tab and cord at the top of the collar.
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.034, 0.016), trimMat);
    pull.position.set(0.112, 0.6, 0);
    pull.rotation.z = -0.15;
    chest.add(pull);

    // Square woven patch on his left chest, with a vertical zip pocket
    // just inside it (toward the main zip), white bar-tacks at each end.
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.062, 0.066), new THREE.MeshLambertMaterial({ map: logoTexture() }));
    stickOn(logo, chestRings, 0.36, -0.62, 0.004);
    chest.add(logo);
    const pz = [];
    for (let y = 0.25; y <= 0.43; y += 0.045) pz.push(surface(chestRings, y, -0.3, 0.003));
    chest.add(strip(pz, 0.006, trimMat, 4));
    for (const y of [0.245, 0.435]) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.004, 0.004), tackMat);
        stickOn(t, chestRings, y, -0.3, 0.005);
        chest.add(t);
    }
    // Raglan-style seams from the collar out to each underarm.
    for (const s of [-1, 1]) {
        const pts = [];
        for (let k = 0; k <= 5; k++) { const u = k / 5; pts.push(surface(chestRings, 0.52 - u * 0.2, s * (0.6 + u * 0.75), 0.002)); }
        chest.add(strip(pts, 0.004, jacketDarkMat, 4));
    }

    // Back: two long princess seams running down from the yoke.
    for (const s of [-1, 1]) {
        const pts = [];
        for (let y = 0.16; y <= 0.39; y += 0.046) pts.push(surface(chestRings, y, Math.PI + s * 0.78, 0.002));
        chest.add(strip(pts, 0.004, jacketDarkMat, 4));
    }

    // ------------------------------------------------------------ belly
    const belly = new THREE.Group();
    belly.name = 'torsoBelly';
    const bellyRings = [
        R(-0.03, 0.185, 0.178, 0.228, cuff),       // inner lip of the hem
        R(-0.068, 0.205, 0.198, 0.25, cuff),       // hem cuff, flared
        R(-0.045, 0.214, 0.205, 0.258, cuff),
        R(-0.012, 0.212, 0.203, 0.255, cuff),
        R(-0.01, 0.21, 0.201, 0.253, jacket),
        R(0.03, 0.2, 0.192, 0.244, jacket),
        R(0.07, 0.194, 0.183, 0.235, jacket),      // a soft blousy fold
        R(0.1, 0.19, 0.178, 0.232, jacket),
        R(0.15, 0.176, 0.163, 0.215, jacket),
        R(0.21, 0.165, 0.152, 0.203, jacket),
        R(0.28, 0.155, 0.143, 0.19, jacket),
    ];
    belly.add(new THREE.Mesh(loft(bellyRings, { capTop: 0.3, wobble: 0.018 }), vc));
    // Zip carries on down to the hem.
    const zipLow = [];
    for (let y = -0.05; y <= 0.2; y += 0.05) zipLow.push(surface(bellyRings, y, 0, 0.003));
    belly.add(strip(zipLow, 0.006, trimMat));
    // Slanted hand-warmer pocket flaps.
    for (const s of [-1, 1]) {
        // Big slanted cargo flap over a hand pocket, bar-tacked corners.
        const flap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.06, 0.014), jacketMat);
        stickOn(flap, bellyRings, 0.1, s * 0.75, 0.007);
        flap.rotateZ(s * -0.32);
        belly.add(flap);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.006, 0.016), jacketDarkMat);
        edge.position.set(0, -0.03, 0);
        flap.add(edge);
        for (const e of [-1, 1]) {
            const t = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.014, 0.018), tackMat);
            t.position.set(e * 0.07, 0.022, 0);
            flap.add(t);
        }
    }
    // Drawcord toggles hanging off the hem at the hips.
    for (const s of [-1, 1]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.04, 6), tackMat);
        cord.position.copy(surface(bellyRings, -0.085, s * 1.1, 0.005));
        belly.add(cord);
    }

    // ------------------------------------------------------------ pelvis
    const pelvis = new THREE.Group();
    pelvis.name = 'torsoPelvis';
    const pelvisRings = [
        R(-0.175, 0.11, 0.13, 0.17, pants),
        R(-0.14, 0.15, 0.172, 0.205, pants),
        R(-0.09, 0.162, 0.186, 0.218, pants),       // the seat sags back
        R(-0.04, 0.165, 0.18, 0.218, pants),
        R(-0.005, 0.163, 0.172, 0.213, pants),
        R(-0.003, 0.165, 0.174, 0.215, belt),       // belt, mostly under the hem
        R(0.035, 0.162, 0.168, 0.21, belt),
        R(0.037, 0.158, 0.164, 0.205, pants),
        R(0.07, 0.14, 0.148, 0.185, pants),
    ];
    pelvis.add(new THREE.Mesh(loft(pelvisRings, { capBottom: -0.2, capTop: 0.08, wobble: 0.02 }), vc));
    // Back pockets on the seat, peeking out below the jacket.
    const pocketMat = new THREE.MeshLambertMaterial({ color: shade(colors.pants, 0.85) });
    for (const s of [-1, 1]) {
        const pk = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.012), pocketMat);
        stickOn(pk, pelvisRings, -0.1, Math.PI + s * 0.55, 0.002);
        pelvis.add(pk);
    }
    // Fly seam down the front.
    const fly = [];
    for (let y = 0.0; y >= -0.16; y -= 0.04) fly.push(surface(pelvisRings, y, 0.0, 0.002));
    pelvis.add(strip(fly, 0.006, new THREE.MeshLambertMaterial({ color: shade(colors.pants, 0.6) }), 4));

    return { chest, belly, pelvis };
}
