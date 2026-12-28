// Chunky cartoon head for the rider: big skull with a square stubbly jaw,
// nose, ears, smirk, shaggy grunge hair, a slouchy knit beanie with a fold-up
// cuff and tag, big 2000s goggles with a fat black frame and a printed strap, and a
// neck that shows between a low fleece gaiter and the jaw.
//
// buildHead(colors) -> { head, beanie, goggles, neck }
//   head    Group, origin = head centre, face toward +x, up +y. Contains hair,
//           and beanie + goggles as children.
//   beanie  Object3D child of head (self-contained crash gear).
//   goggles Object3D child of head (self-contained crash gear, strap included).
//   neck    Group, limb space: y=0 inside the collar, y=1 at the head centre,
//           real metre widths in x/z. Place with placeLimb(neck, collar, headCentre).
import * as THREE from 'three';

const R = 0.13;                      // base skull radius, before HEAD_SIZE
// The whole head (hat and goggles too) is drawn at this size: smaller all
// round, and narrower ear to ear than it is tall, so it isn't a ball. Keep x
// and y the same: the beanie is tipped about z, and would shear otherwise.
const HEAD_SIZE = [0.86, 0.86, 0.79];

// Unit-sphere direction -> point on the deformed skull surface.
function skull(nx, ny, nz, s = 1, out = new THREE.Vector3()) {
    let x = nx * R * 0.98, y = ny * R * 1.08, z = nz * R * 0.9;
    if (nx < 0 && ny > -0.3) x *= 1.06;                       // rounder back of the cranium
    if (ny < 0) {
        const t = -ny;
        const front = THREE.MathUtils.smoothstep(nx, -0.1, 0.5);
        y *= 1.14 + 0.18 * front * THREE.MathUtils.smoothstep(t, 0.3, 0.8);   // long jaw, dropping to a chin well below the goggles
        z *= 1 - 0.12 * t * t;                                 // jaw narrows to a square chin
        if (nx > 0) x += 0.022 * t * nx + 0.045 * front * THREE.MathUtils.smoothstep(t, 0.45, 0.85);   // chin pushed forward, clear of the neck
        else x *= 1 - 0.45 * t * t;                            // back of the head tucks into the neck
        if (nx > 0.3 && t > 0.6) y -= 0.01 * (t - 0.6) * nx;   // a bit more chin
    }
    return out.set(x * s, y * s, z * s);
}

function deformSphere(geo, s) {
    const p = geo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).normalize();
        skull(v.x, v.y, v.z, s, v);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
}

const hex = c => new THREE.Color(c);
const lerpC = (a, b, t) => a.clone().lerp(b, t);

function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    return t;
}

// Knit rib texture: vertical ribs in the beanie colour.
function knitTex(color, ribs) {
    const base = hex(color);
    const lite = lerpC(base, hex(0xffffff), 0.07).getStyle();
    const dark = lerpC(base, hex(0x000000), 0.35).getStyle();
    return canvasTex(ribs * 4, 16, (g, w, h) => {
        g.fillStyle = base.getStyle(); g.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 4) {
            g.fillStyle = dark; g.fillRect(x, 0, 1, h);
            g.fillStyle = lite; g.fillRect(x + 2, 0, 1, h);
            for (let y = 0; y < h; y += 4) { g.fillStyle = dark; g.fillRect(x + 1, y, 2, 1); }  // stitch rows
        }
    });
}

// Brim band: the same knit with an orange stripe edged in rust, running
// round the hat (texture v runs up the band).
function stripeKnitTex(color, ribs) {
    const t = knitTex(color, ribs);
    const cv = t.image, g = cv.getContext('2d'), w = cv.width, h = cv.height;
    const band = (y0, y1, c) => { g.fillStyle = c; g.fillRect(0, Math.round(y0 * h), w, Math.max(1, Math.round((y1 - y0) * h))); };
    band(0.38, 0.45, '#b7472a');
    band(0.45, 0.6, '#ee8a2c');
    band(0.6, 0.67, '#b7472a');
    for (let x = 0; x < w; x += 4) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, 0, 1, h); }   // ribs through the stripe
    t.needsUpdate = true;
    return t;
}

// Goggle outline: 90s style, a tall boxy rounded rectangle with a broad
// arch cut out over the nose.
const GW = 0.126, GH = 0.058, GN = 0.034;
function goggleOutline(t, k = 1) {
    const c = Math.cos(t), s = Math.sin(t);
    const x = GW * Math.sign(c) * Math.pow(Math.abs(c), 0.42);
    let y = GH * Math.sign(s) * Math.pow(Math.abs(s), 0.42);
    if (y < 0) y += GN * Math.exp(-((x / 0.046) ** 2));       // nose arch
    return [x * k, y * k];
}

export function buildHead(colors) {
    const C = colors;
    const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });

    // ------------------------------------------------------------- head
    const head = new THREE.Group();
    head.name = 'head';
    head.scale.set(...HEAD_SIZE);

    // Skull with vertex-coloured stubble on the jaw and warm cheeks.
    const skullGeo = deformSphere(new THREE.SphereGeometry(1, 20, 14), 1);
    {
        const p = skullGeo.attributes.position, n = new THREE.Vector3();
        const skin = hex(C.skin), stub = lerpC(skin, hex(C.hairDark), 0.32), rosy = lerpC(skin, hex(0xd9776a), 0.25);
        const col = new Float32Array(p.count * 3), tmp = new THREE.Color();
        for (let i = 0; i < p.count; i++) {
            n.fromBufferAttribute(p, i).normalize();
            tmp.copy(skin);
            const jaw = THREE.MathUtils.smoothstep(-n.y, 0.32, 0.5) * THREE.MathUtils.smoothstep(n.x, -0.45, -0.1);
            const cheek = Math.max(0, 1 - ((n.y + 0.2) / 0.15) ** 2) * THREE.MathUtils.smoothstep(n.x, 0.4, 0.7) * THREE.MathUtils.smoothstep(Math.abs(n.z), 0.25, 0.45);
            tmp.lerp(rosy, cheek * 0.8 * (1 - jaw));
            tmp.lerp(stub, jaw);
            col.set([tmp.r, tmp.g, tmp.b], i * 3);
        }
        skullGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const skinMat = lam(C.skin);
    head.add(new THREE.Mesh(skullGeo, lam(0xffffff, { vertexColors: true })));

    const at = (x, y, z, inset = 0) => {
        const d = new THREE.Vector3(x, y, z).normalize();
        const p = skull(d.x, d.y, d.z);
        return p.addScaledVector(d, -inset);
    };

    // Nose: a chunky rounded wedge sitting under the goggle notch.
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 7), skinMat);
    nose.scale.set(1.0, 1.1, 0.8);
    nose.position.copy(at(1, -0.33, 0, 0.012));
    head.add(nose);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 6), skinMat);
    tip.position.copy(nose.position).add(new THREE.Vector3(0.017, -0.012, 0));
    head.add(tip);

    // Mouth: a lopsided smirk line with a fuller lower lip.
    const lipMat = lam(0x4a2018);
    const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.004, 0.042, 2, 6), lipMat);
    mouth.scale.set(0.5, 1, 0.6);
    mouth.position.copy(at(1, -0.6, 0.025, -0.001));
    mouth.rotation.set(Math.PI / 2 + 0.12, 0, -0.5);
    head.add(mouth);
    const lowLip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 5), lam(lerpC(hex(C.skin), hex(0xb05a4a), 0.45)));
    lowLip.scale.set(0.35, 0.35, 1);
    lowLip.position.copy(at(1, -0.69, 0.015, 0.002));
    head.add(lowLip);
    // Chin bump.
    const chin = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 8), lam(lerpC(hex(C.skin), hex(C.hairDark), 0.26)));
    chin.scale.set(0.62, 0.68, 1.15);
    chin.position.copy(at(1, -1.35, 0, 0.024));
    head.add(chin);

    // Ears.
    const earGeo = new THREE.SphereGeometry(0.04, 8, 6);
    for (const sz of [-1, 1]) {
        const ear = new THREE.Mesh(earGeo, skinMat);
        ear.scale.set(0.62, 1, 0.38);
        ear.position.copy(at(-0.05, -0.32, sz, 0.006));
        ear.rotation.y = sz * 0.25;
        head.add(ear);
    }

    // ------------------------------------------------------------- hair
    const hair = new THREE.Group();
    hair.name = 'hair';
    const hairMats = [lam(C.hair), lam(C.hairDark)];
    // Cap of hair under the beanie (shows when the beanie flies off), which
    // also comes down as a shaggy shell over the back of the skull to the nape.
    {
        const g = new THREE.SphereGeometry(1, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.72);
        const p = g.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).normalize();
            // Front of the shell below the beanie line tucks inside the skull.
            const front = THREE.MathUtils.smoothstep(v.x, -0.35, 0.05) * THREE.MathUtils.smoothstep(-v.y, -0.3, -0.15);
            const s = 1.06 - 0.16 * front + 0.03 * Math.sin(i * 2.3);   // a bit lumpy
            skull(v.x, v.y, v.z, s, v);
            p.setXYZ(i, v.x, v.y, v.z);
        }
        g.computeVertexNormals();
        hair.add(new THREE.Mesh(g, hairMats[1]));
    }
    // A lock: a flat, tapered chunk curling outward at the tip. Root at y=0.
    const lockGeo = (len, w) => {
        const g = new THREE.CylinderGeometry(w * 0.5, w * 0.12, len, 5, 2).translate(0, -len / 2, 0);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const t = -p.getY(i) / len;
            p.setX(i, p.getX(i) * 0.5 + 0.03 * t * t);         // flat + curl out
        }
        g.computeVertexNormals();
        return g;
    };
    // [angle (0 face, PI back), length, width, flare, splay, rootY, radius]
    const locks = [
        // back curtain, outer layer: uneven, piecey, flicking out at the ends
        [1.95, 0.08, 0.06, 0.3, 0.15], [2.2, 0.12, 0.07, 0.22, -0.08], [2.45, 0.1, 0.07, 0.28, 0.1],
        [2.7, 0.15, 0.075, 0.18, -0.1], [2.95, 0.12, 0.075, 0.25, 0.08], [3.2, 0.16, 0.08, 0.16, -0.04],
        [3.45, 0.11, 0.075, 0.27, 0.12], [3.7, 0.14, 0.075, 0.2, -0.1], [3.95, 0.1, 0.07, 0.28, 0.1],
        [4.2, 0.12, 0.065, 0.22, -0.12], [4.42, 0.08, 0.06, 0.3, 0.1],
        // inner layer for volume
        [2.55, 0.12, 0.08, 0.06, 0.03, 0.03, 0.1], [3.05, 0.14, 0.085, 0.05, -0.03, 0.03, 0.1],
        [3.55, 0.12, 0.08, 0.06, 0.04, 0.03, 0.1],
        // sideburn chunks over the front of the ears
        [1.68, 0.06, 0.05, 0.12, 0.12, 0.035, 0.11], [4.6, 0.06, 0.05, 0.12, -0.12, 0.035, 0.11],
    ];
    locks.forEach(([a, l, w, flare, splay, y0 = 0.04, r = 0.118], i) => {
        const lock = new THREE.Mesh(lockGeo(l + 0.04, w), hairMats[i % 3 === 1 ? 1 : 0]);
        lock.position.set(Math.cos(a) * r, y0, Math.sin(a) * r * 0.95);
        lock.rotation.y = -a;
        lock.rotateZ(flare);
        lock.rotateX(splay);
        hair.add(lock);
    });
    head.add(hair);

    // ------------------------------------------------------------- beanie
    const beanie = new THREE.Group();
    beanie.name = 'beanie';
    const knitMat = lam(0xffffff, { map: knitTex(C.beanie, 16) });
    knitMat.map.repeat.set(4, 2);
    const cuffMat = lam(0xffffff, { map: stripeKnitTex(C.beanie, 16) });
    cuffMat.map.repeat.set(5, 1);
    // Body: a snug ribbed dome that follows the skull (an ellipse sitting
    // just over the hair), not a puffy tower.
    const bodyPts = [];
    for (let i = 0; i <= 8; i++) {
        const u = i / 8, a = u * Math.PI / 2;
        bodyPts.push(new THREE.Vector2(Math.max(0.0005, 0.143 * Math.cos(a)), 0.07 + 0.112 * Math.sin(a)));
    }
    const bodyGeo = new THREE.LatheGeometry(bodyPts, 18, -Math.PI / 2, Math.PI * 2);
    {
        const p = bodyGeo.attributes.position;
        for (let i = 0; i < p.count; i++) {
            let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            const h = THREE.MathUtils.clamp((y - 0.09) / 0.15, 0, 1);
            const bulge = 1 + 0.025 * Math.sin(h * Math.PI) * (x < 0 ? 1.5 : 0.6);
            x *= bulge; z *= bulge * 0.94;
            x -= 0.012 * h * h;                   // the faintest slouch toward the back
            p.setXYZ(i, x, y, z);
        }
        bodyGeo.computeVertexNormals();
    }
    beanie.add(new THREE.Mesh(bodyGeo, knitMat));
    // Snug brim band with the stripe, barely thicker than the crown.
    const cuffPts = [[0.133, 0.03], [0.141, 0.032], [0.145, 0.045], [0.146, 0.072], [0.145, 0.094], [0.14, 0.1], [0.134, 0.097]]
        .map(([r, y]) => new THREE.Vector2(r, y));
    const cuffGeo = new THREE.LatheGeometry(cuffPts, 24, -Math.PI / 2, Math.PI * 2);
    cuffGeo.scale(1, 1, 0.94);
    cuffGeo.computeVertexNormals();
    beanie.add(new THREE.Mesh(cuffGeo, cuffMat));
    // Woven tag on the cuff, front-left side (-z).
    const tagTex = canvasTex(64, 32, (g, w, h) => {
        g.fillStyle = hex(C.jacket).getStyle(); g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff'; g.fillRect(3, 3, w - 6, h - 6);
        g.fillStyle = hex(C.jacket).getStyle(); g.fillRect(6, 6, w - 12, h - 12);
        g.fillStyle = '#fff'; g.font = 'bold 15px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('BA99', w / 2, h / 2 + 1);
    });
    const jm = lam(C.jacket);
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.006), [jm, jm, jm, jm, lam(0xffffff, { map: tagTex }), jm]);
    {
        const a = -0.75;                            // angle round from the face toward -z
        tag.position.set(Math.cos(a) * 0.155, 0.068, Math.sin(a) * 0.155 * 0.94);
        tag.rotation.y = Math.PI / 2 - a;           // local +z (printed face) points outward
    }
    beanie.add(tag);
    beanie.userData.lettering = [tagTex];          // flipped by Rider.setGoofy
    beanie.position.set(-0.004, 0.008, 0);
    beanie.rotation.z = 0.16;                       // tipped back: cuff high on the brow, low at the nape
    head.add(beanie);

    // ------------------------------------------------------------- goggles
    const goggles = new THREE.Group();
    goggles.name = 'goggles';
    const GR = 0.152, GY = 0.012;                   // wrap radius round the head, centre height
    const bend = (sx, sy, r, out = new THREE.Vector3()) => {
        const a = sx / GR;
        return out.set(Math.cos(a) * r, GY + sy, Math.sin(a) * r);
    };
    // Frame: a fat tube round the lens outline.
    const N = 40, framePts = [];
    for (let i = 0; i < N; i++) {
        const [x, y] = goggleOutline((i / N) * Math.PI * 2);
        framePts.push(bend(x, y, GR));
    }
    const frameCurve = new THREE.CatmullRomCurve3(framePts, true, 'centripetal');
    const frameMat = lam(0x151618);                 // chunky black frame
    goggles.add(new THREE.Mesh(new THREE.TubeGeometry(frameCurve, 56, 0.016, 7, true), frameMat));
    // Foam backing: a second, softer tube behind the frame.
    const foamPts = framePts.map(p => new THREE.Vector3(p.x * 0.93, p.y, p.z * 0.93));
    goggles.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(foamPts, true, 'centripetal'), 36, 0.013, 4, true), lam(0x3a3d44)));
    // Lens: radial rings over the outline, bent onto the wrap, with a gradient
    // + highlight texture for the mirrored tint.
    {
        const K = 4, pos = [], uv = [], idx = [];
        pos.push(...bend(0, 0, GR + 0.004).toArray()); uv.push(0.5, 0.5);
        for (let k = 1; k <= K; k++) {
            const s = k / K;
            for (let i = 0; i < N; i++) {
                const [x, y] = goggleOutline((i / N) * Math.PI * 2, s * 1.0);
                const bulge = 0.004 * (1 - s * s);          // lens domes out a touch
                pos.push(...bend(x, y, GR + bulge).toArray());
                uv.push(0.5 + x / (2 * GW), 0.5 + y / (2 * GH));
            }
        }
        for (let i = 0; i < N; i++) idx.push(0, 1 + ((i + 1) % N), 1 + i);
        for (let k = 1; k < K; k++) {
            const a0 = 1 + (k - 1) * N, b0 = 1 + k * N;
            for (let i = 0; i < N; i++) {
                const i1 = (i + 1) % N;
                idx.push(a0 + i, a0 + i1, b0 + i1, a0 + i, b0 + i1, b0 + i);
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        // Dark smoky plum lens with a silvery sheen across the top.
        const gc = hex(C.lens ?? 0x4a2470);              // deep purple: the lens's dark glow
        const lensTex = canvasTex(128, 64, (ctx, w, h) => {
            // Purple-to-gold iridescent mirror: violet up top, running
            // through magenta into gold at the bottom.
            const gr = ctx.createLinearGradient(0, 0, 0, h);
            gr.addColorStop(0, '#b9a3e8');
            gr.addColorStop(0.3, '#6b2fb0');
            gr.addColorStop(0.58, '#a3407e');
            gr.addColorStop(0.8, '#e0a32c');
            gr.addColorStop(1, '#f3cf5a');
            ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
            ctx.globalAlpha = 0.35; ctx.fillStyle = '#e8e6f0';
            ctx.beginPath(); ctx.moveTo(w * 0.18, 0); ctx.lineTo(w * 0.32, 0); ctx.lineTo(w * 0.17, h); ctx.lineTo(w * 0.03, h); ctx.fill();
            ctx.globalAlpha = 0.45;
            ctx.beginPath(); ctx.moveTo(w * 0.38, 0); ctx.lineTo(w * 0.43, 0); ctx.lineTo(w * 0.28, h); ctx.lineTo(w * 0.23, h); ctx.fill();
            ctx.globalAlpha = 0.35;
            ctx.beginPath(); ctx.moveTo(w * 0.74, 0); ctx.lineTo(w * 0.8, 0); ctx.lineTo(w * 0.68, h); ctx.lineTo(w * 0.62, h); ctx.fill();
        });
        lensTex.wrapS = lensTex.wrapT = THREE.ClampToEdgeWrapping;
        const lens = new THREE.Mesh(g, lam(0xffffff, { map: lensTex, emissive: lerpC(gc, hex(0x000000), 0.7) }));
        goggles.add(lens);
    }
    // Strap: wide printed band round the back of the beanie, ending at the frame.
    // Wide black woven strap with chunky white block lettering.
    const strapTex = canvasTex(512, 40, (g, w, h) => {
        g.fillStyle = '#141416'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#f4f4f4'; g.font = 'bold 30px "Arial Black", Impact, sans-serif'; g.textBaseline = 'middle';
        for (let x = 8; x < w; x += 170) g.fillText('BIG AIR', x, h / 2 + 2);
        g.fillStyle = 'rgba(255,255,255,0.05)';
        for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);           // woven ridges
    });
    const SA = 0.86;                                // half-angle of the gap at the front
    const strapGeo = new THREE.CylinderGeometry(GR + 0.002, GR + 0.002, 0.05, 28, 1, true, Math.PI / 2 + SA, Math.PI * 2 - 2 * SA);
    strapGeo.scale(1, 1, 0.95);
    const strap = new THREE.Mesh(strapGeo, lam(0xffffff, { map: strapTex, side: THREE.DoubleSide }));
    strap.position.y = GY + 0.006;
    goggles.add(strap);
    goggles.userData.lettering = [strapTex];       // flipped by Rider.setGoofy
    // Hinge clips where the strap meets the frame.
    const clipGeo = new THREE.BoxGeometry(0.026, 0.07, 0.018);
    for (const s of [-1, 1]) {
        const clip = new THREE.Mesh(clipGeo, frameMat);
        const a = s * (GW / GR + 0.01);
        clip.position.set(Math.cos(a) * (GR + 0.003), GY + 0.004, Math.sin(a) * (GR + 0.003));
        clip.rotation.y = -a;
        goggles.add(clip);
    }
    head.add(goggles);

    // ------------------------------------------------------------- neck
    // Limb space: y 0..1 (collar to head centre). Real widths in x/z.
    const neck = new THREE.Group();
    neck.name = 'neck';
    const neckSkin = new THREE.LatheGeometry([[0.066, 0.2], [0.072, 0.38], [0.069, 0.5], [0.068, 0.75], [0.05, 0.9], [0.0, 0.92]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
    neckSkin.translate(-0.012, 0, 0);               // set back a little, under the skull rather than the chin
    neck.add(new THREE.Mesh(neckSkin, lam(lerpC(hex(C.skin), hex(C.hairDark), 0.16))));   // in the jaw's shade, so the chin stands out
    // Gaiter: fleece tube with a rolled top and a jacket-colour piping band.
    const gp = [[0.0, 0.0], [0.088, 0.0], [0.09, 0.08], [0.084, 0.16], [0.08, 0.24], [0.08, 0.26], [0.086, 0.31], [0.086, 0.33], [0.084, 0.37], [0.08, 0.4], [0.074, 0.4]];
    const gaiterGeo = new THREE.LatheGeometry(gp.map(([r, y]) => new THREE.Vector2(r, y)), 14);
    {
        const p = gaiterGeo.attributes.position, col = new Float32Array(p.count * 3);
        const base = hex(C.panel), pipe = hex(C.jacket), roll = lerpC(hex(C.panel), hex(0x000000), 0.15);
        for (let i = 0; i < p.count; i++) {
            const y = p.getY(i);
            const c = (y > 0.25 && y < 0.32) ? pipe : y >= 0.32 ? roll : base;
            col.set([c.r, c.g, c.b], i * 3);
        }
        gaiterGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    neck.add(new THREE.Mesh(gaiterGeo, lam(0xffffff, { vertexColors: true })));

    return { head, beanie, goggles, neck };
}
