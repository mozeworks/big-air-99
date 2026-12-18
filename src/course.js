import * as THREE from 'three';
import { Barrels } from './barrels.js';
import {
    profileHeight, profileGrade, ledgeDelta, LIP_S, KICKER_START_S, KNUCKLE_S, SWEET_SPOT,
    COURSE_HALF_WIDTH, S_MIN, S_MAX, FINISH_S, LIP2_S, CLIFF_S, CLIFF_X, LEDGE_START_S, FEATURES, RAIL, BOUNDS,
    QP, TOMBSTONE, DECK_RAIL, MINI, miniKickerHeight, qpHeight, inQuarterPipe, TUBE, tubeFloor, tubeTerrain, inTubePipe,
    WALLS, PIPE, wallAt, wallDepth, inHalfpipe, inDeepSnow,
} from './profile.js';
import { IS_BIGAIR, IS_PIPE, IS_POWDER } from './level.js';
import { powderRelief, plantTrees, CLIFFS, cliffEdge, cliffDrop, LOGS, STUMPS } from './powder.js';
import { buildRedwoods, buildLogs, buildStumps, buildCliffRock } from './redwoods.js';
import { AD_ASPECT, drawAd } from './billboard.js';
import { SKY_LOW } from './fx.js';

const W = COURSE_HALF_WIDTH;
const X_EXTENT = 70;

// Cheap deterministic value noise so the mountain looks the same every run.
function hash(i, j) {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
function noise2(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// The run sits on a ridge: forested mountainside rising on the right (+X),
// and on the left a low snow berm, then the ground drops away to the valley.
function lateral(x, s) {
    const d = Math.abs(x) - W;
    if (d <= 0) return 0;
    const rough = noise2(x * 0.08, s * 0.05) * 2 + noise2(x * 0.25, s * 0.2) * 0.6;
    const k = Math.min(1, d / 8);
    if (IS_POWDER) return d * 0.28 + d * d * 0.008 + rough * k * 1.2;   // a wide gully: forest rising on both sides
    if (x > 0) return d * 0.32 + d * d * 0.012 + rough * k * 2.2;
    const berm = 1.6 * Math.exp(-((d - 2.5) ** 2) / 4);
    return berm - Math.max(0, d - 4) ** 1.35 * 0.35 + rough * k * 1.6;
}

// 0 on the chute side, 1 on the cliff ledge side, steep wall in between.
function ledgeWeight(x) {
    const t = Math.min(1, Math.max(0, (CLIFF_X - x) / 2.5));
    return t * t * (3 - 2 * t);
}

export function heightAt(x, z) {
    const s = -z;
    if (IS_POWDER) return profileHeight(s) + lateral(x, s) + powderRelief(x, s, FINISH_S, noise2);
    const h = profileHeight(s) + Math.max(lateral(x, s), qpHeight(x, s)) + ledgeWeight(x) * ledgeDelta(s) + miniKickerHeight(x, s);
    return tubeTerrain(x, s, h);
}

// The ground under something at height y: the pipe floor if it's inside the
// tube, otherwise the terrain surface.
export function groundAt(x, z, y) {
    return inTubePipe(x, -z, y) ? tubeFloor(-z) : heightAt(x, z);
}

const _gn = new THREE.Vector3();
export function groundNormal(x, z, y, out = _gn) {
    if (!inTubePipe(x, -z, y)) return normalAt(x, z, out);
    const e = 0.05;
    const hz = tubeFloor(-(z + e)) - tubeFloor(-(z - e));
    return out.set(0, 1, -hz / (2 * e)).normalize();
}

const _n = new THREE.Vector3();
export function normalAt(x, z, out = _n) {
    const e = 0.05;
    const hx = heightAt(x + e, z) - heightAt(x - e, z);
    const hz = heightAt(x, z + e) - heightAt(x, z - e);
    return out.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
}

export { QP, TOMBSTONE, DECK_RAIL, inQuarterPipe, TUBE, tubeFloor, inTubePipe, WALLS, PIPE, wallAt, wallDepth, inHalfpipe, inDeepSnow };
export { LIP_S, KICKER_START_S, KNUCKLE_S, SWEET_SPOT, W as COURSE_HALF_WIDTH, S_MIN, S_MAX, FINISH_S, profileGrade, LIP2_S, CLIFF_S, CLIFF_X, FEATURES, RAIL, BOUNDS };

// ---------------------------------------------------------------- mesh

const SNOW = new THREE.Color(0xf4f8ff);
const SNOW_SHADE = new THREE.Color(0xdde7f7);
const BERM = new THREE.Color(0xd2dcef);
const ROCK = new THREE.Color(0x4a4d57);
const LIP_DYE = new THREE.Color(0xff5a1f);
const BLUE_DYE = new THREE.Color(0x2f6bff);
const TOMB_ICE = new THREE.Color(0x9cc8f0);

// How far the tube's concrete headwalls reach past the pipe on each side.
const HEADWALL_SIDE = 0.8;

function buildTerrainMesh(trees) {
    const ds = 0.5;
    // Columns every 1.25 m, but much finer across the quarter pipe so the
    // transition, coping and tombstone are smooth and match the physics.
    // (On the pipe level: across both walls of the halfpipe.)
    const xs = [];
    const spans = [];   // [from, to, step], finest wins
    for (const w of WALLS) {
        const out = w.topD + w.deck + 6;
        const lo = w.side < 0 ? w.x0 - out : w.x0 - 1, hi = w.side < 0 ? w.x0 + 1 : w.x0 + out;
        spans.push([lo, hi, IS_PIPE ? 0.2 : 0.25]);
        const cope = w.side < 0 ? w.x0 - w.topD : w.x0 + w.topD;
        const extra = w !== WALLS[TOMBSTONE.wall] ? 0.3 : 2 * TOMBSTONE.h / Math.tan(w.maxDeg * Math.PI / 180) + TOMBSTONE.top + 0.3;
        spans.push(w.side < 0 ? [cope - extra, cope + 0.6, 0.08] : [cope - 0.6, cope + extra, 0.08]);
    }
    if (IS_BIGAIR) spans.push([TUBE.x - TUBE.R - 2.5, TUBE.x + TUBE.R + 2.5, 0.15]);
    if (IS_POWDER) spans.push([-X_EXTENT, X_EXTENT, 1]);
    if (IS_PIPE) spans.push([-PIPE.flat - 1, PIPE.flat + 1, 0.5]);   // flat bottom
    const stepAt = x => spans.reduce((st, [a, b, k]) => (x >= a && x <= b ? Math.min(st, k) : st), 1.25);
    for (let x = -X_EXTENT; x <= X_EXTENT + 1e-6; x += stepAt(x)) xs.push(x);
    xs.sort((a, b) => a - b);
    const cols = xs.length;
    const rows = Math.round((S_MAX - S_MIN) / ds) + 1;
    const pos = new Float32Array(cols * rows * 3);
    const col = new Float32Array(cols * rows * 3);
    const c = new THREE.Color();
    const shade = IS_POWDER ? treeShade(trees, cols, rows, ds) : null;

    for (let r = 0; r < rows; r++) {
        const s = S_MIN + r * ds;
        for (let k = 0; k < cols; k++) {
            const x = xs[k];
            const i = (r * cols + k) * 3;
            const y = heightAt(x, -s);
            pos[i] = x; pos[i + 1] = y; pos[i + 2] = -s;

            const d = Math.abs(x) - W;
            const qpH = qpHeight(x, s);
            const wl = qpH > 0.02 ? wallAt(x, s) : null;
            if (IS_POWDER) powderColor(c, x, s, ds, shade[r * cols + k]);
            else if (wl && qpH >= lateral(x, s)) {
                // Quarter pipe: smooth packed snow, a dyed coping line,
                // and a blue-ice tombstone with an orange top.
                const n = normalAt(x, -s);
                c.copy(SNOW).lerp(SNOW_SHADE, Math.min(1, (1 - n.y) * 1.4));
                const QP = wl, dd = wallDepth(wl, x);
                if (dd >= QP.topD - 0.05 && dd < QP.topD + 0.25) c.copy(LIP_DYE);
                const u = (s - TOMBSTONE.s) / TOMBSTONE.halfW;
                if (wl === WALLS[TOMBSTONE.wall] && Math.abs(u) < 1 && dd > QP.topD && qpH > QP.height + 0.15) {
                    c.copy(TOMB_ICE);
                    if (qpH > QP.height + TOMBSTONE.h * (1 - u ** 4) ** 2 - 0.12) c.copy(LIP_DYE);
                }
            } else if (s > TUBE.s0 && s < TUBE.sLip + 3 && Math.abs(x - TUBE.x) < TUBE.R + 3
                && Math.abs(y - (profileHeight(s) + lateral(x, s))) > 0.02) {
                // Cut and built snow around the tube: packed, shaded by slope.
                const n = normalAt(x, -s);
                c.copy(SNOW).lerp(SNOW_SHADE, Math.min(1, (1 - n.y) * 1.6));
                if (s > TUBE.sLip - 0.8 && s <= TUBE.sLip) c.copy(LIP_DYE);
            } else if (d > 0) {
                const n = normalAt(x, -s);
                c.copy(BERM);
                if (n.y < 0.62) c.lerp(ROCK, Math.min(1, (0.62 - n.y) * 4));
            } else {
                // Groomed corduroy: alternate faint bands every couple meters.
                c.copy(Math.floor(s / 2) % 2 ? SNOW : SNOW_SHADE);
                const n = normalAt(x, -s);
                if (n.y < 0.5) c.copy(ROCK);
                if (s > LIP_S - 0.9 && s < LIP_S + 0.05) c.copy(LIP_DYE);
                if (s > LIP2_S - 0.9 && s < LIP2_S + 0.05) c.copy(LIP_DYE);
                // Just the lip row: vertex colours blend half a row each way,
                // and a wider band filled the low chase cam as it crossed the jump.
                if (s > MINI.lip - 0.3 && s < MINI.lip + 0.05 && Math.abs(x - MINI.x) < MINI.hw) c.copy(LIP_DYE);
                if (ledgeWeight(x) > 0.5) {
                    if (s > CLIFF_S - 1.8 && s < CLIFF_S - 0.8) c.copy(LIP_DYE);
                    if (s > CLIFF_S - 0.75 && s <= CLIFF_S) c.copy(ROCK); // top of the rock face
                }
                if (Math.abs(s - LEDGE_START_S) < 0.35 && ledgeWeight(x) < 0.1) c.copy(BLUE_DYE);
                if (Math.abs(s - KNUCKLE_S) < 0.35) c.copy(BLUE_DYE);
                if (Math.abs(s - SWEET_SPOT[0]) < 0.3 || Math.abs(s - SWEET_SPOT[1]) < 0.3) c.copy(BLUE_DYE);
                if (Math.abs(Math.abs(x) - W) < 0.7) c.lerp(BLUE_DYE, 0.35);
                // Pipe: a blue line down the middle of the flat bottom.
                if (inHalfpipe(x, s) && Math.abs(x) < 0.12) c.lerp(BLUE_DYE, 0.6);
            }
            col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b;
        }
    }

    const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let p = 0;
    // Leave the strip of snow across each tube mouth out: it would stretch
    // from the trench floor up to the mound and plug the opening. The
    // headwalls (buildTube) close the gap round the pipe.
    const mouth = (r, k) => {
        const s0 = S_MIN + r * ds, s1 = s0 + ds;
        if (!((s0 < TUBE.sIn && s1 >= TUBE.sIn) || (s0 <= TUBE.sOut && s1 > TUBE.sOut))) return false;
        return Math.max(Math.abs(xs[k] - TUBE.x), Math.abs(xs[k + 1] - TUBE.x)) < TUBE.R + HEADWALL_SIDE;
    };
    for (let r = 0; r < rows - 1; r++) {
        for (let k = 0; k < cols - 1; k++) {
            if (mouth(r, k)) continue;
            const a = r * cols + k, b = a + 1, d = a + cols, e = d + 1;
            idx[p++] = a; idx[p++] = b; idx[p++] = d;
            idx[p++] = b; idx[p++] = e; idx[p++] = d;
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, p), 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: !IS_POWDER, emissive: IS_POWDER ? 0x1c222c : 0 });   // deep snow: soft curves, and bright
    return new THREE.Mesh(geo, mat);
}

const POWDER_SHADE = new THREE.Color(0x9fb4dc);
function powderColor(c, x, s, ds, shade) {
    const n = normalAt(x, -s);
    c.copy(SNOW).lerp(SNOW_SHADE, Math.min(1, (1 - n.y) * 1.5 + noise2(x * 0.15, s * 0.1) * 0.3)).lerp(POWDER_SHADE, shade);
    // Just under a cliff's edge: rock.
    for (const cl of CLIFFS) {
        const d = s - cliffEdge(cl, x);
        if (d >= 0 && d < ds && cliffDrop(cl, x) > 0.7) c.copy(cl.h < 3 ? POWDER_SHADE : ROCK);
    }
}

// How much each bit of snow is in the shade of the redwoods, 0..1: the long
// shadows they throw back up the hill, and the hollow round each trunk.
function treeShade(trees, cols, rows, ds) {
    const out = new Float32Array(cols * rows);
    const SX = -0.54, SZ = -0.84;      // away from the sun, in (x, s)
    const dab = (x, s, r, k) => {
        const c0 = Math.ceil(x - r + X_EXTENT), c1 = Math.floor(x + r + X_EXTENT);
        for (let c = Math.max(0, c0); c <= Math.min(cols - 1, c1); c++) for (let i = Math.max(0, Math.ceil((s - r - S_MIN) / ds)); i <= Math.min(rows - 1, (s + r - S_MIN) / ds); i++) {
            const d = Math.hypot(c - X_EXTENT - x, S_MIN + i * ds - s) / r;
            if (d < 1) out[i * cols + c] = Math.max(out[i * cols + c], k * Math.min(1, (1 - d) * 2.2));
        }
    };
    for (const t of trees) {
        if (!t.r) { dab(t.x, -t.z, 2.2 * t.scale, 0.5); continue; }
        dab(t.x, -t.z, t.r + 1.5, 0.75);
        const len = t.h * 0.7;
        for (let d = t.r; d < len; d += 0.6) {
            const u = d / len, crown = u > 0.42;
            dab(t.x + SX * d, -t.z + SZ * d, crown ? (2.6 + t.r * 1.5) * (1.25 - u) * 1.1 + 0.4 : t.r * (1 - u * 0.5) + 0.6, crown ? 0.42 : 0.6);
        }
    }
    return out;
}

// Where the trees are: { x, y, z, scale } for a pine, plus { r, h } for a redwood.
function placeTrees() {
    if (IS_POWDER) return plantTrees(FINISH_S, BILLBOARD).map(t => ({ ...t, z: -t.s, y: heightAt(t.x, -t.s), scale: t.scale ?? t.r }));
    const trees = [];
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let s = S_MIN + 10; s < S_MAX; s += 3.2) {
        for (const side of [-1, 1]) {
            if (rand() < (side > 0 ? 0.3 : 0.7)) continue;
            const x = side * (W + (side > 0 ? 4 : 8) + Math.pow(rand(), 1.6) * 48);
            const zz = -(s + rand() * 3);
            const scale = 0.8 + rand() * 0.9;
            // Nothing growing on the billboard, or in front of it.
            const ahead = zz + BILLBOARD[0];
            if (ahead > -3 && ahead < 45 && Math.abs(x - BILLBOARD[1]) < 8) continue;
            trees.push({ x, z: zz, y: heightAt(x, zz), scale });
        }
    }
    return trees;
}

// Low-poly pines, instanced.
function buildTrees(scene, trees) {
    const foliageGeo = new THREE.BufferGeometry();
    const parts = [
        new THREE.ConeGeometry(1.9, 3.2, 6).translate(0, 2.8, 0),
        new THREE.ConeGeometry(1.5, 2.8, 6).translate(0, 4.4, 0),
        new THREE.ConeGeometry(1.0, 2.4, 6).translate(0, 5.9, 0),
    ];
    const merged = mergeGeometries(parts);
    foliageGeo.copy(merged);
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.3, 1.6, 5).translate(0, 0.8, 0);

    const foliage = new THREE.InstancedMesh(foliageGeo, new THREE.MeshLambertMaterial({ color: 0x1f4a33, flatShading: true }), trees.length);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4a3222, flatShading: true }), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    trees.forEach((t, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.x * 13.7);
        sc.setScalar(t.scale);
        m.compose(new THREE.Vector3(t.x, t.y - 0.3, t.z), q, sc);
        foliage.setMatrixAt(i, m);
        trunks.setMatrixAt(i, m);
    });
    scene.add(foliage, trunks);
}

function mergeGeometries(geos) {
    const out = new THREE.BufferGeometry();
    const nonIndexed = geos.map(g => g.toNonIndexed());
    const total = nonIndexed.reduce((n, g) => n + g.attributes.position.count, 0);
    const pos = new Float32Array(total * 3);
    let o = 0;
    for (const g of nonIndexed) {
        pos.set(g.attributes.position.array, o);
        o += g.attributes.position.array.length;
    }
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.computeVertexNormals();
    return out;
}

function buildFlags(scene) {
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 3, 5).translate(0, 1.5, 0);
    const flagGeo = new THREE.PlaneGeometry(1.1, 0.7).translate(0.55, 2.6, 0);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
    const orange = new THREE.MeshLambertMaterial({ color: 0xff5a1f, side: THREE.DoubleSide });
    const blue = new THREE.MeshLambertMaterial({ color: 0x2f6bff, side: THREE.DoubleSide });
    const spots = [
        [LIP_S - 0.4, orange], [KICKER_START_S, blue],
        [SWEET_SPOT[0], blue], [SWEET_SPOT[1], blue],
        [LIP2_S - 0.4, orange], [CLIFF_S - 0.8, orange],
    ];
    for (const [s, mat] of spots) {
        for (const side of [-1, 1]) {
            const x = side * (W + 0.6);
            const g = new THREE.Group();
            g.add(new THREE.Mesh(poleGeo, poleMat));
            const f = new THREE.Mesh(flagGeo, mat);
            f.rotation.y = side > 0 ? Math.PI : 0;
            g.add(f);
            g.position.set(x, heightAt(x, -s), -s);
            scene.add(g);
        }
    }
}

// Roadside signs: chunky 90s course boards.
function buildSigns(scene, out) {
    for (const [s, side, lines, at = W - 1.2] of IS_POWDER ? [
        [18, 1, ['DEEP POWDER', 'NO GROOMERS'], 8],
        [18, -1, ['TREE WELLS', 'RIDE SMART'], 8],
        [172, -1, ['CLIFF', '↓ 5 M'], 14],
        [182, 1, ['CLIFF', '↓ 3 M'], 20],
        [458, -1, ['BIG CLIFF', '↓ 9 M'], 9],
        [458, 1, ['EASY WAY', 'ROUND →'], 18],
        [676, -1, ['PILLOWS', 'HOP HOP HOP'], 4],
    ] : [
        [65, 1, ['RAIL →', 'OLLIE ON']],
        [138, 1, ['TUBE →', 'STAY RIGHT']],
        [16, -1, ['← QUARTER', 'PIPE + RAIL']],
    ]) {
        const grp = courseBoard(lines), x = side * at;
        grp.position.set(x, heightAt(x, -s), -s);
        grp.rotation.y = -side * 0.35;
        scene.add(grp);
        out.push({ group: grp, r: 1.3, h: 3.3 });
    }
}

function canvasTexture(canvas) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}

// The big MOSELEY ad, one per level, off to the side where you can't miss it:
// [how far down the run, x, turned toward the run by].
export const BILLBOARD = IS_PIPE ? [40, -25, 0.45] : IS_POWDER ? [112, -29, 0.4] : [172, -24.5, 0.4];
function buildBillboard(scene, out) {
    const [s, bx, turn] = BILLBOARD, w = 10, h = w * 400 / 1024, z = -s;
    const grp = new THREE.Group();
    // Clear of the snow at both ends.
    const ends = [-1, 1].map(k => [k * w / 2 * Math.cos(turn), -k * w / 2 * Math.sin(turn)]);
    const ground = ends.map(([dx, dz]) => heightAt(bx + dx, z + dz));
    const base = Math.max(...ground, heightAt(bx, z)) + 1.5;
    const steel = new THREE.MeshLambertMaterial({ color: 0x33373d });
    const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.16), steel);
    back.position.y = h / 2;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: canvasTexture(drawAd()) }));
    face.position.set(0, h / 2, 0.1);
    grp.add(back, face);
    for (const k of [-1, 1]) {
        const drop = base - Math.min(...ground) + 0.6;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, drop + h, 8), steel);
        post.position.set(k * w * 0.36, (h - drop) / 2, -0.2);
        grp.add(post);
    }
    // Him: a cutout standing proud of the board, head and arm over the top.
    const cw = 6.5, ch = cw * AD_ASPECT;
    const him = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }));
    him.visible = false;
    him.position.set(w / 2 - cw / 2 + 0.15, ch / 2 + 0.06, 0.28);
    new THREE.TextureLoader().load('assets/moseley-method.webp', tex => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        him.material.map = tex;
        him.material.needsUpdate = true;
        him.visible = true;
    });
    grp.add(him);
    grp.position.set(bx, base, z);
    grp.rotation.y = turn;
    scene.add(grp);
    out.push({ group: grp, r: 5.2, h: 5.7 });
}

// A yellow course board on two posts (see buildSigns).
function courseBoard(lines) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffd21f'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#111'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 118);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = lines.length > 2 ? 30 : 38;
    g.font = `italic 900 ${size}px Impact, 'Arial Black', sans-serif`;
    lines.forEach((l, i) => g.fillText(l, 128, 64 + (i - (lines.length - 1) / 2) * (size + 4)));
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ map: tex }));
    board.position.y = 2.6;
    const post = new THREE.CylinderGeometry(0.06, 0.06, 2.6, 5).translate(0, 1.3, 0);
    const postMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    const grp = new THREE.Group();
    const p1 = new THREE.Mesh(post, postMat); p1.position.x = -0.9;
    const p2 = new THREE.Mesh(post, postMat); p2.position.x = 0.9;
    grp.add(board, p1, p2);
    return grp;
}

// The superpipe: signs at the top and orange flags all down both decks.
function buildPipeDressing(scene, out) {
    // [s, side, lines, distance out from the centre line]
    for (const [s, side, lines, d = 9] of [
        [2, 1, ['SUPERPIPE', '22 FT WALLS']], [2, -1, ['AIR OUT', 'BOTH WALLS']],
        // At the drop-in, just before the walls rise.
        [PIPE.s0 - 6, 1, ['PIPE', 'NO SKIERS!'], PIPE.flat + 2],
    ]) {
        const grp = courseBoard(lines);
        const x = side * d;
        grp.position.set(x, heightAt(x, -s), -s);
        grp.rotation.y = -side * 0.35;
        scene.add(grp);
        out.push({ group: grp, r: 1.3, h: 3.3 });
    }
    // Flags on the decks, a pace back from each coping.
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 3, 5).translate(0, 1.5, 0);
    const flagGeo = new THREE.PlaneGeometry(1.1, 0.7).translate(0.55, 2.6, 0);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
    const mats = [0xff5a1f, 0x2f6bff].map(c => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide }));
    let i = 0;
    for (let s = PIPE.s0 + 14; s < PIPE.s1 - 6; s += 16, i++) {
        for (const side of [-1, 1]) {
            const x = side * (PIPE.flat + PIPE.topD + 2.6);
            const g = new THREE.Group();
            g.add(new THREE.Mesh(poleGeo, poleMat));
            const f = new THREE.Mesh(flagGeo, mats[i % 2]);
            f.rotation.y = side > 0 ? Math.PI : 0;
            g.add(f);
            g.position.set(x, heightAt(x, -s), -s);
            scene.add(g);
        }
    }
}

// The pipe's finish: a checkered line across the snow right past the bottom
// of the walls, and a tall feather banner on each side.
function buildPipeFinish(scene) {
    const z = -FINISH_S, span = 13;
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 512;
    const g = canvas.getContext('2d');
    g.fillStyle = '#c4161c'; g.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 512 / 16; i++) for (const col of [0, 1]) {
        g.fillStyle = (i + col) % 2 ? '#111' : '#fff';
        g.fillRect(col * 16, i * 16, 16, 16);
    }
    g.save();
    g.translate(76, 256); g.rotate(-Math.PI / 2);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = "italic 900 64px Impact, 'Arial Black', sans-serif";
    g.fillStyle = '#7a0d10'; g.fillText('FINISH', 3, 3);
    g.fillStyle = '#ffd21f'; g.fillText('FINISH', 0, 0);
    g.restore();
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    const flagMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
    for (const side of [-1, 1]) {
        const x = side * span, y = heightAt(x, z);
        const grp = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.2, 6), poleMat);
        pole.position.y = 2.6;
        // Feather banner: hangs off the pole on the side toward the run.
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 4.4), flagMat);
        flag.position.set(-side * 0.6, 2.9, 0);
        grp.add(pole, flag);
        grp.position.set(x, y, z);
        grp.rotation.y = side * 0.35;        // turned a little toward the rider coming down
        scene.add(grp);
    }
    // Checkered line across the snow, draped over the terrain.
    const lineTex = checkerTexture();
    lineTex.repeat.set(span * 2 / 1.5, 1);
    const line = new THREE.PlaneGeometry(span * 2, 1.5, 48, 1).rotateX(-Math.PI / 2);
    const pos = line.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), pz = z + pos.getZ(i);
        pos.setXYZ(i, px, heightAt(px, pz) + 0.04, pz);
    }
    line.computeVertexNormals();
    scene.add(new THREE.Mesh(line, new THREE.MeshLambertMaterial({ map: lineTex })));
}

// Rope line with bamboo posts along the out-of-bounds edge, plus warning signs.
function buildBoundary(scene, out) {
    const postGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.3, 5).translate(0, 0.65, 0);
    const postMat = new THREE.MeshLambertMaterial({ color: 0xd9b45a });
    const ropeMat = new THREE.LineBasicMaterial({ color: 0xff5a1f });
    const step = 6;
    for (const side of [-1, 1]) {
        const x = side * BOUNDS.x;
        const pts = [];
        for (let s = BOUNDS.sMin; s <= BOUNDS.sMax; s += step) {
            const y = heightAt(x, -s);
            const post = new THREE.Mesh(postGeo, postMat);
            post.position.set(x, y, -s);
            scene.add(post);
            pts.push(new THREE.Vector3(x, y + 1.1, -s));
        }
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
    }
    // Across the top and bottom of the course too.
    for (const s of [BOUNDS.sMin, BOUNDS.sMax]) {
        const pts = [];
        for (let x = -BOUNDS.x; x <= BOUNDS.x; x += step) pts.push(new THREE.Vector3(x, heightAt(x, -s) + 1.1, -s));
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
    }
    // AREA CLOSED on the rope; BEAR COUNTRY where the trees start.
    const signs = [];
    for (let s = 40; s < BOUNDS.sMax; s += 90) {
        signs.push([s, -1, BOUNDS.x - 1.5, '#c4161c', 'AREA CLOSED', ['ROPE LINE', 'STAY IN BOUNDS']]);
        signs.push([s + 45, 1, BOUNDS.x - 1.5, '#c4161c', 'AREA CLOSED', ['ROPE LINE', 'STAY IN BOUNDS']]);
        signs.push([s + 20, -1, W + 2.5, '#1d1d1d', 'BEAR COUNTRY', ['OFF TRAIL AT', 'YOUR OWN RISK']]);
        signs.push([s + 65, 1, W + 2.5, '#1d1d1d', 'BEAR COUNTRY', ['OFF TRAIL AT', 'YOUR OWN RISK']]);
    }
    for (const [s, side, dist, bg, title, lines] of signs) {
        if (s > BOUNDS.sMax - 5) continue;
        if (inQuarterPipe(side * dist, s)) continue;
        const canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 160;
        const g = canvas.getContext('2d');
        g.fillStyle = bg; g.fillRect(0, 0, 256, 160);
        g.strokeStyle = bg === '#1d1d1d' ? '#ffd21f' : '#fff'; g.lineWidth = 8; g.strokeRect(8, 8, 240, 144);
        g.fillStyle = bg === '#1d1d1d' ? '#ffd21f' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = "italic 900 32px Impact, 'Arial Black', sans-serif";
        g.fillText(title, 128, 50);
        g.font = "bold 20px Verdana, sans-serif";
        g.fillText(lines[0], 128, 98);
        g.fillText(lines[1], 128, 124);
        const tex = new THREE.CanvasTexture(canvas);
        tex.magFilter = THREE.NearestFilter;
        const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
        board.position.y = 1.9;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 5).translate(0, 1.0, 0), new THREE.MeshLambertMaterial({ color: 0x333333 }));
        const grp = new THREE.Group();
        grp.add(board, post);
        const x = side * dist;
        grp.position.set(x, heightAt(x, -s), -s);
        grp.rotation.y = -side * Math.PI / 2;  // face back toward the run
        scene.add(grp);
        out.push({ group: grp, r: 0.9, h: 2.5 });
    }
}

// Checkerboard texture, `n` squares across one repeat.
function checkerTexture(n = 2) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16 * n;
    const g = canvas.getContext('2d');
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        g.fillStyle = (i + j) % 2 ? '#111' : '#fff';
        g.fillRect(i * 16, j * 16, 16, 16);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
}

// Finish arch across the run: checkered pillars, a FINISH banner (readable
// from both sides), checkered flags on top and a checkered line in the snow.
function buildFinish(scene) {
    const z = -FINISH_S, span = IS_POWDER ? 13 : W + 0.8, height = 6;
    const y = Math.max(heightAt(-span, z), heightAt(span, z));
    const group = new THREE.Group();

    const pillarTex = checkerTexture();
    pillarTex.repeat.set(1, 6);
    const pillarMat = new THREE.MeshLambertMaterial({ map: pillarTex });
    for (const side of [-1, 1]) {
        const x = side * span;
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, height + 1.2, 0.7), pillarMat);
        pillar.position.set(x, heightAt(x, z) + (height + 1.2) / 2 - 0.3, z);
        group.add(pillar);
        // Flag pole on top with a checkered flag flying outward.
        const top = heightAt(x, z) + height + 0.9;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 5), new THREE.MeshLambertMaterial({ color: 0x222222 }));
        pole.position.set(x, top + 1.1, z);
        const flagTex = checkerTexture(4);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0), new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide }));
        flag.position.set(x + side * 0.8, top + 1.7, z);
        flag.rotation.y = side * 0.25;
        group.add(pole, flag);
    }

    // The banner: checkered edges, red middle, FINISH in big italic caps.
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 96;
    const g = canvas.getContext('2d');
    g.fillStyle = '#c4161c'; g.fillRect(0, 0, 1024, 96);
    for (let i = 0; i < 1024 / 12; i++) for (const row of [0, 1]) {
        g.fillStyle = (i + row) % 2 ? '#111' : '#fff';
        g.fillRect(i * 12, row * 12, 12, 12);
        g.fillRect(i * 12, 72 + row * 12, 12, 12);
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = "italic 900 46px Impact, 'Arial Black', sans-serif";
    g.fillStyle = '#7a0d10'; g.fillText('F I N I S H', 515, 51);
    g.fillStyle = '#ffd21f'; g.fillText('F I N I S H', 512, 48);
    g.font = "italic 900 22px Impact, 'Arial Black', sans-serif";
    g.fillStyle = '#fff';
    for (const x of [140, 884]) g.fillText("BIG AIR '99", x, 48);
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    const bannerGeo = new THREE.PlaneGeometry(span * 2, span * 2 * 96 / 1024);
    for (const back of [false, true]) {
        const banner = new THREE.Mesh(bannerGeo, new THREE.MeshBasicMaterial({ map: tex }));
        banner.position.set(0, y + height, z + (back ? -0.02 : 0.02));
        if (back) banner.rotation.y = Math.PI;
        group.add(banner);
    }

    // Checkered line across the snow, draped over the terrain.
    const lineTex = checkerTexture();
    lineTex.repeat.set(span * 2 / 1.5, 1);
    const line = new THREE.PlaneGeometry(span * 2, 1.5, 32, 1).rotateX(-Math.PI / 2);
    const pos = line.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), pz = z + pos.getZ(i);
        pos.setXYZ(i, px, heightAt(px, pz) + 0.04, pz);
    }
    line.computeVertexNormals();
    group.add(new THREE.Mesh(line, new THREE.MeshLambertMaterial({ map: lineTex })));
    scene.add(group);
}

function buildRail(scene, RAIL, color = 0xff3b1f) {
    const a = new THREE.Vector3(RAIL.x, heightAt(RAIL.x, -RAIL.s0) + RAIL.height, -RAIL.s0);
    const b = new THREE.Vector3(RAIL.x, heightAt(RAIL.x, -RAIL.s1) + RAIL.height, -RAIL.s1);
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, len, 8).translate(0, len / 2, 0),
        new THREE.MeshLambertMaterial({ color }),
    );
    tube.position.copy(a);
    tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    scene.add(tube);
    const postGeo = new THREE.CylinderGeometry(0.04, 0.04, RAIL.height, 5).translate(0, RAIL.height / 2, 0);
    const postMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    for (let k = 0; k <= len; k += 3.5) {
        const p = a.clone().addScaledVector(d, k / len);
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(p.x, p.y - RAIL.height, p.z);
        scene.add(post);
    }
    return { a, b, dir: d.clone().normalize(), len };
}

// The tube: a corrugated steel culvert pipe, a painted rim at each end, a
// snow floor inside, and a TUBE board over the way in.
function buildTube(scene) {
    const t = TUBE;
    const lift = Math.sqrt(t.R * t.R - t.hw * t.hw);  // the floor is a chord below the centre
    const c = document.createElement('canvas');
    c.width = 4; c.height = 16;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 16);
    grad.addColorStop(0, '#7d8794'); grad.addColorStop(0.5, '#c9d0d8'); grad.addColorStop(1, '#7d8794');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 16);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const floorMat = new THREE.MeshLambertMaterial({ color: 0xe8eef8 });
    const rimMat = new THREE.MeshLambertMaterial({ color: 0xff5a1f });

    // Short straight sections following the floor (it bends near the end),
    // overlapping a little so there are no gaps. Pokes out of both faces.
    const a = t.sIn - 0.6, b = t.sOut + 0.6, n = Math.ceil((b - a) / 1.5);
    const pts = [];
    for (let i = 0; i <= n; i++) {
        const s = a + (b - a) * i / n;
        // The pipe's centre is `lift` above the floor square to the pipe:
        // where it tilts nose-down that's up and a little downhill.
        const th = Math.atan((tubeFloor(s - 0.25) - tubeFloor(s + 0.25)) / 0.5);
        pts.push(new THREE.Vector3(t.x, tubeFloor(s) + lift * Math.cos(th), -(s + lift * Math.sin(th))));
    }
    const segs = [];
    for (let i = 0; i < n; i++) {
        const p0 = pts[i], p1 = pts[i + 1];
        const d = new THREE.Vector3().subVectors(p1, p0);
        const len = d.length() + 0.12;
        const seg = new THREE.Group();
        const geo = new THREE.CylinderGeometry(t.R, t.R, len, 28, 1, true).rotateX(Math.PI / 2);
        const segTex = tex.clone();
        segTex.repeat.set(1, len / 0.45);
        segTex.needsUpdate = true;
        seg.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: segTex, side: THREE.DoubleSide })));
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(t.hw * 2 + 0.1, len).rotateX(-Math.PI / 2), floorMat);
        floor.position.y = -lift + 0.02;
        seg.add(floor);
        seg.position.copy(p0).add(p1).multiplyScalar(0.5);
        seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), d.normalize());
        scene.add(seg);
        segs.push(seg);
    }
    // Painted rims at each mouth.
    for (const [seg, end] of [[segs[0], 1], [segs[segs.length - 1], -1]]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(t.R + 0.06, 0.14, 8, 28), rimMat);
        rim.position.z = end * (seg.children[0].geometry.parameters.height / 2);
        seg.add(rim);
    }

    // Concrete headwalls at both ends, with the pipe's opening cut out down to
    // the floor. Where the pipe tilts, its opening in an upright wall is an
    // ellipse, taller than it is wide.
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x8d939b, side: THREE.DoubleSide });
    for (const [at, facing] of [[t.sIn - 0.5, 1], [t.sOut + 0.5, -1]]) {
        const grade = (tubeFloor(at - 0.25) - tubeFloor(at + 0.25)) / 0.5;
        const c = Math.cos(Math.atan(grade));
        const b = t.R / c, y0 = lift / c;          // opening: semi-axes R across, b up; centre y0 above the floor
        const w = t.R + HEADWALL_SIDE;
        const shape = new THREE.Shape();
        shape.moveTo(-w, -1.3); shape.lineTo(w, -1.3); shape.lineTo(w, t.roof + 0.25); shape.lineTo(-w, t.roof + 0.25); shape.lineTo(-w, -1.3);
        const t0 = Math.asin(-y0 / b);
        const hole = new THREE.Path();
        hole.absellipse(0, y0, t.R, b, t0, Math.PI - t0, false);
        hole.lineTo(t.R * Math.cos(t0), 0);
        shape.holes.push(hole);
        const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), wallMat);
        wall.position.set(t.x, tubeFloor(at), -at);
        if (facing < 0) wall.rotation.y = Math.PI;
        scene.add(wall);
    }

    // The board over the way in.
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 96;
    const sg = cv.getContext('2d');
    sg.fillStyle = '#ffd21f'; sg.fillRect(0, 0, 256, 96);
    sg.strokeStyle = '#111'; sg.lineWidth = 8; sg.strokeRect(4, 4, 248, 88);
    sg.fillStyle = '#111'; sg.textAlign = 'center'; sg.textBaseline = 'middle';
    sg.font = "italic 900 58px Impact, 'Arial Black', sans-serif";
    sg.fillText('↓ TUBE ↓', 128, 50);
    const st = new THREE.CanvasTexture(cv);
    st.magFilter = THREE.NearestFilter;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.2), new THREE.MeshBasicMaterial({ map: st, side: THREE.DoubleSide }));
    const top = tubeFloor(t.sIn) + t.roof;
    board.position.set(t.x, top + 1.1, -(t.sIn - 0.4));
    scene.add(board);
    const postMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 5), postMat);
        post.position.set(t.x + side * 1.4, top + 0.6, -(t.sIn - 0.4));
        scene.add(post);
    }
}

function buildBackdrop(sky) {
    // Distant peaks in a ring around the camera. They hang on the sky, which
    // travels with it: the run drops far enough that peaks left in place end up
    // floating overhead. Not fogged, so they read through the haze.
    const mat = new THREE.MeshLambertMaterial({ color: 0x8fa3c4, flatShading: true, fog: false });
    const cap = new THREE.MeshLambertMaterial({ color: 0xf4f8ff, flatShading: true, fog: false });
    // Their feet fade into the bottom of the sky, so no edge shows below them.
    const haze = { value: new THREE.Color(SKY_LOW) }, tint = { value: sky.material.color };   // tint: the weather's
    for (const m of [mat, cap]) m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { haze, tint });
        sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying float vUp;\nvoid main() {')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvUp = (modelMatrix * vec4(transformed, 1.0)).y - cameraPosition.y;');
        sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 haze, tint;\nvarying float vUp;\nvoid main() {')
            .replace('#include <opaque_fragment>', 'outgoingLight = mix(haze * tint, outgoingLight, smoothstep(-100.0, 25.0, vUp));\n#include <opaque_fragment>');
    };
    let seed = 3;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const SNOW = 0.36;   // how much of each peak, from the top, is snow
    for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + rand() * 0.2;
        const dist = 620 + rand() * 260;
        const h = 140 + rand() * 220;
        const r = 120 + rand() * 120;
        const cx = Math.sin(a) * dist, cz = Math.cos(a) * dist;
        const sides = 5 + Math.floor(rand() * 3), capH = h * SNOW, rockH = h - capH;
        // The rock stops where the snow starts. Overlapping them, this far off,
        // speckles: the two surfaces land on the same depth.
        const base = new THREE.Mesh(new THREE.CylinderGeometry(r * SNOW, r, rockH, sides).translate(0, -capH / 2, 0), mat);
        base.position.set(cx, -160 + h / 2, cz);
        base.rotation.y = rand() * 6;
        base.add(new THREE.Mesh(new THREE.ConeGeometry(r * SNOW, capH, sides, 1, true).translate(0, rockH / 2, 0), cap));
        sky.add(base);
    }
    return [mat, cap];
}

export function buildCourse(scene, sky) {
    const trees = placeTrees();
    const terrain = buildTerrainMesh(trees);
    scene.add(terrain);
    buildTrees(scene, trees.filter(t => !t.r));
    if (IS_POWDER) { buildRedwoods(scene, trees.filter(t => t.r)); buildCliffRock(scene, heightAt, W); }
    const signs = [];
    if (IS_PIPE) buildPipeDressing(scene, signs);
    else { if (IS_BIGAIR) buildFlags(scene); buildSigns(scene, signs); }
    buildBoundary(scene, signs);
    buildBillboard(scene, signs);
    if (IS_PIPE) buildPipeFinish(scene); else buildFinish(scene);
    const stumps = IS_POWDER ? buildStumps(scene, STUMPS, heightAt) : [];
    const rails = IS_PIPE ? [] : IS_POWDER ? buildLogs(scene, LOGS, heightAt) : [buildRail(scene, RAIL), buildRail(scene, DECK_RAIL, 0xffd21f)];
    const barrels = new Barrels(scene, heightAt, normalAt, BOUNDS);
    if (IS_BIGAIR) buildTube(scene);
    const peaks = buildBackdrop(sky);

    // Bucket trees by downhill distance for cheap collision checks.
    const buckets = new Map();
    for (const t of trees) {
        const b = Math.floor(-t.z / 10);
        if (!buckets.has(b)) buckets.set(b, []);
        buckets.get(b).push(t);
    }
    return {
        terrain,
        signs,
        peaks,           // their materials, for the weather
        rails,
        stumps,
        barrels,
        // Is (x, z) among a tree's branches? For placing cameras.
        inBranches(x, z, margin = 0.5) {
            return trees.some(t => Math.hypot(t.x - x, t.z - z) < (t.r ? t.r * 1.2 : 1.9 * t.scale) + margin)
                || stumps.some(t => Math.hypot(t.x - x, t.z - z) < t.r + margin);
        },
        // Nearest x to this one where he can stand at s with clear snow ahead.
        clearX(x, s, edge) {
            for (let d = 0; d < edge * 2; d += 0.5) for (const at of [x - d, x + d]) {
                if (Math.abs(at) > edge) continue;
                let ok = true;
                for (let a = -1; ok && a < 14; a += 1) ok = !this.inBranches(at, -(s + a), 0.9);
                if (ok && !rails.some(r => s > -r.a.z - 8 && s < -r.b.z + 1 && Math.abs(at - r.a.x) < 2.2)) return at;
            }
            return x;
        },
        // Slide a camera at p sideways out of any trunk it has ended up in.
        clearOfTrunks(p, gap = 0.8) {
            const b = Math.floor(-p.z / 10);
            for (const k of [b - 1, b, b + 1]) for (const t of buckets.get(k) || []) {
                if (!t.r) continue;
                const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || 1e-3, r = t.r * 1.5 + gap;
                if (d < r) { p.x = t.x + dx / d * r; p.z = t.z + dz / d * r; }
            }
        },
        treeNear(x, y, z) {
            const b = Math.floor(-z / 10);
            for (const k of [b - 1, b, b + 1]) {
                for (const t of buckets.get(k) || []) {
                    const dx = t.x - x, dz = t.z - z;
                    const r = t.r ? t.r * 1.1 + 0.25 : 0.75 * t.scale + 0.35;
                    if (dx * dx + dz * dz < r * r && y < t.y + (t.h ?? 6 * t.scale)) return t;
                }
            }
            return null;
        },
    };
}
