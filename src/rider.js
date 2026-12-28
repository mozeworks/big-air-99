import * as THREE from 'three';
// The body is built from chunky SSX-style parts (src/riderparts/); this file
// owns the rig, the poses and the motion.
import { buildTorso } from './riderparts/torso.js';
import { buildBinding, mirrorBindings } from './riderparts/binding.js';
import { buildArm } from './riderparts/arms.js';
import { buildLeg, placeLeg } from './riderparts/legs.js';
import { buildHead } from './riderparts/head.js';
const HEAD_UP = 0.193;  // head centre above the neck point: the chin clears the collar, so his neck shows

// Rider rig. Everything lives in the root's local space:
//   board long axis = Z (nose toward -Z, the travel direction),
//   rider faces +X (toeside), regular stance: left foot forward at -Z.
// Each frame a pose (plain numbers) is blended toward a target pose, then
// legs and arms are solved with two-bone IK so the feet stay in the bindings
// and a grabbing hand stays on the board edge no matter how hard it's tweaked.

const UP = new THREE.Vector3(0, 1, 0);
const THIGH = 0.46, SHIN = 0.46, UPPER_ARM = 0.33, FOREARM = 0.32, SPINE = 0.52;
const STANCE = 0.27;
// Strapped in, a knee can bend this far at most and the shin can tilt this
// far off the board (the binding holds the foot flat, so the ankle stops it).
// Measured from the back leg of the full indy tweak, about as deep as a
// rider's knee ever really goes.
const KNEE_MAX_BEND = 110 * Math.PI / 180, SHIN_MAX_TILT = 40 * Math.PI / 180;
const HIP_AZ = [0, -Math.PI / 4, Math.PI / 4, -Math.PI / 2, Math.PI / 2], HIP_TURN_COST = 0.08;
// Binding angles, front / back (both positive: toes turned toward the nose,
// which is -z). Rotating about +y by a positive angle swings the toes (+x)
// toward -z.
const FRONT_ANGLE = 27 * Math.PI / 180, BACK_ANGLE = 12 * Math.PI / 180;
// The boot mesh reaches further toward the toes than the heel, so the ankle
// sits a little toward the heel edge to centre the boot across the board.
const ANKLE_X = -0.048;

const COLORWAY = {
    jacket: 0xb8432b, panel: 0x8a8f99, stripe: 0xc9d6a6, stripeEdge: 0x15161a, pants: 0x5f6e3a, glove: 0x111111,
    skin: 0xe0b48f, hair: 0x5b3a1f, hairDark: 0x3f2814, beanie: 0x3c4431, goggle: 0xf2e019, board: 0xf3f1ea,
    boardGraphic: 0x1c1c1c, boardBase: 0x111214, binding: 0x222428, boot: 0x2b2d33,
};

const mat = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
// Cloth and skin: smooth shading so limbs read as soft fabric, not tin pipes.

// Secondary motion: each body part chases the posed target on its own damped
// spring ([frequency Hz, damping ratio]). Hips react first, the torso a beat
// later, head and hands last with a little overshoot. That overlap is what
// keeps the rider from moving like one rigid block.
// Strong, not floppy: quick enough that he drives into each move and
// damped so nothing bounces or dangles after it (soft, bouncy springs made
// him look like a puppet on strings).
const SPRINGS = {
    // (2026-12-22: spread further apart. All near 4 Hz, the parts arrived
    // together and he read as one stiff piece.)
    hip: [4.8, 0.7], torso: [3.4, 0.72], twist: [2.6, 0.7], head: [4.0, 0.8],
    // Arms settle into place through a turn without snapping or bouncing.
    lHand: [2.5, 0.72], rHand: [2.2, 0.72],
};

// Arms wrapped in on a spin (see _spinWrap). Chest frame, metres from the
// hips: x out of his chest, y up the spine, z out to the arm's own side.
// `hand` as they come in, `tightHand` once he's cinched down. Both forearms
// lie flat across his chest, each hand clamped on the other arm, elbows down
// and in, trailing arm on top. Wrists stay in line with the forearms (update).
const WRAP = {
    trail: { hand: [0.34, 0.33, -0.05], tightHand: [0.29, 0.39, -0.14], elbow: [0.7, -1, 0.7] },
    lead: { hand: [0.29, 0.2, -0.03], tightHand: [0.27, 0.19, -0.07], elbow: [0.6, -1, 0.8] },
};
const FIST = 1.35, FIST_PALM = [-1, 0, 0];      // how far the fingers close (radians), palm to his chest
// Seconds to the snow: fully open by the first, still wrapped at the second.
const WRAP_OPEN = [0.12, 0.42];

// The board: one piece with a slight sidecut and round nose and tail that
// curve up off the snow. Built as a grid so the kick bends smoothly.
// z0..z1 picks a section along the length (a snapped half uses one side).
// 158 cm (2026-12-16: tried 194, too long). The shape and the prints are
// laid out for 162 and scaled by ART.
export const BOARD_HALF_LEN = 0.79;
const ART = BOARD_HALF_LEN / 0.81;
const BOARD_T = 0.013;          // real boards are about a centimetre thick
const DECK_TOP = BOARD_T / 2;
// Half-width at the waist. Poses were authored for 0.135 with hands at the
// edge (|x| ~0.13), so grab points are pushed out by the difference.
export const BOARD_HALF_W = 0.165, GRAB_EDGE_SHIFT = BOARD_HALF_W - 0.135;
// Shape after a classic all-mountain board: round nose, a slightly blunter
// round tail, and a real sidecut. Widest at the contact points (where the
// tips start) at BOARD_HALF_W, curving in to a waist SIDECUT narrower.
const NOSE_TIP = 0.62 * ART, TAIL_TIP = 0.65 * ART, SIDECUT = 0.027;
// Stance setback: the deck sits 2 cm toward the nose under the bindings,
// so the feet ride just behind centre, toward the tail.
const SETBACK = 0.02, TAIL_KICK = 0.69 * ART;
function boardHalfWidth(z) {
    const a = Math.abs(z), L = BOARD_HALF_LEN, tip = z < 0 ? NOSE_TIP : TAIL_TIP;
    const k = Math.min(a, tip) / tip;
    const w = BOARD_HALF_W - SIDECUT * (1 - k * k);                               // sidecut arc
    if (a <= tip) return w;
    const u = Math.min(1, (a - tip) / (L - tip)), e = z < 0 ? 2.0 : 3.2;          // nose an ellipse, tail blunter
    return w * Math.pow(Math.max(0, 1 - u ** e), 1 / e);
}
// Camber: the deck arches up between the contact points, highest in the
// middle (1.2 cm), so an unweighted board touches the snow only near the tips.
const CAMBER = 0.012;
function boardCamber(z) {
    const k = Math.min(1, Math.abs(z) / (z < 0 ? NOSE_TIP : TAIL_KICK));
    return CAMBER * (1 - k * k);
}
function boardKick(z) {
    // Short, tight kicks: the nose rises 9 cm over its last 19 cm (from the
    // contact point); the tail is shorter and tighter, 6 cm over 12 cm.
    if (z < 0) {
        const u = Math.max(0, (-z - NOSE_TIP) / (BOARD_HALF_LEN - NOSE_TIP));
        return 0.09 * u * u + boardCamber(z);
    }
    const u = Math.max(0, (z - TAIL_KICK) / (BOARD_HALF_LEN - TAIL_KICK));
    return 0.06 * u * u + boardCamber(z);
}
// How far the camber lifts the deck under each binding (deck geometry is
// shifted by SETBACK, so binding z maps to z + SETBACK along the shape).
const BIND_LIFT = [boardCamber(-STANCE + SETBACK), boardCamber(STANCE + SETBACK)];
export function boardGeometry(z0 = -BOARD_HALF_LEN, z1 = BOARD_HALF_LEN) {
    const N = Math.max(4, Math.round((z1 - z0) / 0.01)), M = 8;
    const pos = [], idx = [], uv = [];
    // Rows along z; each row: M+1 top vertices, then M+1 bottom vertices.
    for (let i = 0; i <= N; i++) {
        const z = z0 + (z1 - z0) * i / N;
        const w = boardHalfWidth(z), y = boardKick(z);
        for (const side of [1, -1]) {
            for (let j = 0; j <= M; j++) {
                const x = -w + 2 * w * j / M;
                pos.push(x, y + side * BOARD_T / 2, z - SETBACK);
                // u runs nose -> tail, v across the board (not stretched at the
                // tips), toe edge at v = 0 so the print reads right from below.
                uv.push((z + BOARD_HALF_LEN) / (2 * BOARD_HALF_LEN), 0.5 - x / (2 * BOARD_HALF_W));
            }
        }
    }
    const R = 2 * (M + 1), top = (i, j) => i * R + j, bot = (i, j) => i * R + M + 1 + j;
    // Index lists per material group: 0 = topsheet + sidewalls, 1 = base.
    const base = [];
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < M; j++) {
            idx.push(top(i, j), top(i + 1, j), top(i, j + 1), top(i, j + 1), top(i + 1, j), top(i + 1, j + 1));
            base.push(bot(i, j), bot(i, j + 1), bot(i + 1, j), bot(i, j + 1), bot(i + 1, j + 1), bot(i + 1, j));
        }
        // Edges: toe side (j = M) and heel side (j = 0).
        idx.push(top(i, M), top(i + 1, M), bot(i, M), bot(i, M), top(i + 1, M), bot(i + 1, M));
        idx.push(top(i, 0), bot(i, 0), top(i + 1, 0), bot(i, 0), bot(i + 1, 0), top(i + 1, 0));
    }
    // Close the ends (a snapped half; the round nose and tail have zero width).
    for (const [i, flip] of [[0, false], [N, true]]) {
        for (let j = 0; j < M; j++) {
            const a = top(i, j), b = top(i, j + 1), c = bot(i, j), d = bot(i, j + 1);
            if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx.concat(base));
    g.addGroup(0, idx.length, 0);
    g.addGroup(idx.length, base.length, 1);
    g.computeVertexNormals();
    return g;
}

// Base graphic, after a late-80s pro model: the rider's name in huge bold
// speckled block letters running down the board from the nose, a small
// hand signature, and a square "AIR" block on the tail. The canvas covers
// the whole base: x runs nose -> tail, y runs across the board.
const BASE_FILL = '#f4f2ec', BASE_INK = '#000000';
function baseTexture() {
    const W = 2048, H = Math.round(W * BOARD_HALF_W / BOARD_HALF_LEN);   // board's own aspect
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#111214';
    g.fillRect(0, 0, W, H);
    // Board length in canvas px per metre, and a helper to place by metres
    // from the nose.
    const px = W / (2 * BOARD_HALF_LEN), at = m => m * ART * px;

    // MOSELEY: tall bold letters along the length, light grey with a dark
    // speckle and a thin black keyline, like screen-printed glitter ink.
    const word = 'MOSELEY';
    g.font = '900 300px "Arial Black", Impact, sans-serif';
    g.textBaseline = 'middle';
    const tw = g.measureText(word).width;
    // Runs straight down the board, parallel to the edges.
    const x0 = at(0.15), len = at(0.68), hy = H * 0.5 + 25;   // +25: centres the caps across the board
    const place = (ctx) => {
        ctx.translate(x0, hy); ctx.scale(len / tw, (H * 0.78) / 300);
    };
    g.save();
    place(g);
    g.lineJoin = 'round';
    g.lineWidth = 14; g.strokeStyle = '#000'; g.strokeText(word, 0, 0);
    g.fillStyle = '#c9cbcf'; g.fillText(word, 0, 0);
    g.restore();
    // Speckle only inside the letters.
    g.save();
    g.globalCompositeOperation = 'source-atop';
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const txt = document.createElement('canvas'); txt.width = W; txt.height = H;
    const t = txt.getContext('2d');
    place(t);
    t.font = g.font; t.textBaseline = 'middle'; t.fillText(word, 0, 0);
    const mask = t.getImageData(0, 0, W, H).data;
    g.restore();
    for (let i = 0; i < 26000; i++) {
        const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H);
        if (mask[(y * W + x) * 4 + 3] < 200) continue;
        g.fillStyle = rnd() < 0.55 ? '#55585e' : '#f2f3f5';
        g.fillRect(x, y, 2 + rnd() * 3, 2 + rnd() * 3);
    }

    // Signature: hand-written in hot pink-red, "Jeremy" stacked over
    // "Moseley" and staggered, the pair turned to 45 degrees.
    g.save();
    g.translate(at(1.05), H * 0.5 + 34);   // +34: centres the pair across the board
    g.rotate(Math.PI / 4);
    g.font = '86px "Snell Roundhand", "Brush Script MT", "Segoe Script", cursive';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const [word, dx, dy] of [['Jeremy', -30, -52], ['Moseley', -38, 54]]) {
        g.lineWidth = 5; g.strokeStyle = '#000'; g.strokeText(word, dx, dy);
        g.fillStyle = '#e8456b'; g.fillText(word, dx, dy);
    }
    g.restore();

    // AIR: a navy block across the tail with a torn right edge and tall
    // yellow condensed letters standing across the board.
    const bx0 = at(1.17), bx1 = at(1.57), by0 = H * 0.18, by1 = H * 0.82;   // about 2x as long as it is wide, out toward the tail end
    g.fillStyle = '#16244f';
    g.beginPath();
    g.moveTo(bx0, by0); g.lineTo(bx1, by0);
    for (let y = by0; y <= by1; y += 10) g.lineTo(bx1 + (rnd() - 0.5) * 12, y);   // ragged edge
    g.lineTo(bx0, by1); g.closePath(); g.fill();
    g.save();
    g.translate((bx0 + bx1) / 2, (by0 + by1) / 2);
    g.rotate(-Math.PI / 2);                      // letter tops toward the nose
    g.font = '200px Impact, "Arial Narrow", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const aw = g.measureText('AIR').width;
    g.scale((by1 - by0) * 0.78 / aw, (bx1 - bx0) * 0.86 / 200);
    g.fillStyle = '#f5d22e'; g.fillText('AIR', 0, 6);
    g.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    return tex;
}

// Goofy copy of the base print: MOSELEY and the signature turned 180 degrees
// where they sit, so that in a goofy method, with the board held nose-up,
// they read the right way round. The AIR block stays as it is: turned, it
// read upside down (user, 2026-12-16).
function goofyBaseTexture(src) {
    const from = src.image, W = from.width, H = from.height;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.drawImage(from, 0, 0);
    const px = W / (2 * BOARD_HALF_LEN) * ART;
    for (const [m0, m1] of [[0.1, 0.88], [0.9, 1.155]]) {
        const x0 = Math.round(m0 * px), w = Math.round((m1 - m0) * px);
        g.save();
        g.translate(x0 + w, H); g.scale(-1, -1);                 // 180 degrees about the piece's centre
        g.drawImage(from, x0, 0, w, H, 0, 0, w, H);
        g.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    return tex;
}

// Topsheet: Jackson Pollock style drip-and-splatter in red, yellow and
// black, poured over a red ground (mostly red and black, yellow accents), with a black box up on the nose carrying the
// name. Same canvas layout as the base: x runs nose -> tail.
function topTexture() {
    const W = 2048, H = Math.round(W * BOARD_HALF_W / BOARD_HALF_LEN);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    let seed = 1999; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // The topsheet shares the base's UVs but is seen from the other side,
    // so draw it flipped across the width to read the right way round.
    g.translate(0, H); g.scale(1, -1);
    // Red ground, so no white shows through the pour.
    g.fillStyle = '#d4231c';
    g.fillRect(0, 0, W, H);
    const COLS = { red: '#d4231c', yellow: '#f6c917', black: '#141414' };
    g.lineCap = 'round'; g.lineJoin = 'round';
    // A poured drip line: a long wandering stroke whose width swells and
    // thins as the paint runs out, with blobs where it pooled.
    const drip = (col, wMax) => {
        let x = rnd() * W, y = rnd() * H, a = rnd() * Math.PI * 2;
        const n = 40 + rnd() * 90;
        g.strokeStyle = col; g.fillStyle = col;
        for (let i = 0; i < n; i++) {
            a += (rnd() - 0.5) * 0.9;
            const step = 10 + rnd() * 26, nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step * 0.6;
            g.lineWidth = Math.max(0.8, wMax * (0.25 + 0.75 * Math.abs(Math.sin(i * 0.21 + rnd()))));
            g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
            if (rnd() < 0.05) { g.beginPath(); g.arc(nx, ny, wMax * (0.8 + rnd()), 0, Math.PI * 2); g.fill(); }
            x = nx; y = ny;
            if (y < -20 || y > H + 20) a = -a;
        }
    };
    // A splat: a blob with a ring of flung drops around it.
    const splat = (col, r) => {
        const x = rnd() * W, y = rnd() * H;
        g.fillStyle = col;
        g.beginPath();
        for (let i = 0; i <= 24; i++) {
            const a = i / 24 * Math.PI * 2, rr = r * (0.7 + rnd() * 0.5);
            const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
            i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.fill();
        for (let i = 0; i < 14; i++) {
            const a = rnd() * Math.PI * 2, d = r * (1.3 + rnd() * 2.5);
            g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 1 + rnd() * r * 0.18, 0, Math.PI * 2); g.fill();
        }
    };
    // A fine spray of specks flicked off the stick.
    const flick = (col) => {
        const x = rnd() * W, y = rnd() * H, a = rnd() * Math.PI * 2;
        g.fillStyle = col;
        for (let i = 0; i < 40; i++) {
            const d = rnd() * 140, sp = (rnd() - 0.5) * 0.5;
            g.beginPath(); g.arc(x + Math.cos(a + sp) * d * 1.6, y + Math.sin(a + sp) * d * 1.1, 1.5 + rnd() * 5, 0, Math.PI * 2); g.fill();
        }
    };
    // Build it up in layers like a real pour: fat black and red first,
    // yellow through the middle, then a web of thin black on top.
    for (let i = 0; i < 30; i++) drip(COLS.black, 22);               // heavy black pours
    for (let i = 0; i < 22; i++) splat(COLS.black, 16 + rnd() * 30);
    for (let i = 0; i < 26; i++) drip(COLS.red, 22);                 // red back over the black
    for (let i = 0; i < 16; i++) splat(COLS.red, 14 + rnd() * 26);
    for (let i = 0; i < 12; i++) drip(COLS.yellow, 10);              // yellow as accents only
    for (let i = 0; i < 6; i++) splat(COLS.yellow, 8 + rnd() * 14);
    for (let i = 0; i < 70; i++) flick([COLS.black, COLS.red, COLS.black, COLS.yellow][i % 4]);
    for (let i = 0; i < 36; i++) drip(COLS.black, 6);                // thin black web on top
    for (let i = 0; i < 8; i++) drip(COLS.yellow, 4);

    // Name box on the nose: a black rectangle along the right-hand edge
    // (looking down at the top, nose up) with the name in white.
    const px = W / (2 * BOARD_HALF_LEN), at = m => m * ART * px;
    const bx0 = at(0.14), bx1 = at(0.41), by0 = H * 0.11, by1 = H * 0.36;   // clear of the nose curve and front binding
    g.fillStyle = COLS.black;
    g.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
    g.font = '900 200px "Arial Black", Impact, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText('MOSELEY').width;
    g.save();
    g.translate((bx0 + bx1) / 2, (by0 + by1) / 2);
    g.scale((bx1 - bx0) * 0.86 / tw, (by1 - by0) * 0.72 / 200);
    g.fillStyle = '#ffffff'; g.fillText('MOSELEY', 0, 0);
    g.restore();

    // AIR across the tail, read with the nose up: tall white letters on a
    // rough black block, two pulls of ink that didn't quite line up.
    // Drawn in metres from its middle, x across the board, y down to the tail.
    g.save();
    g.translate((BOARD_HALF_LEN + 0.598) * px, H / 2);
    g.rotate(-Math.PI / 2);
    g.scale(px, px);
    g.fillStyle = COLS.black;
    const block = (x0, y0, x1, y1, rough) => {
        const edge = (ax, ay, bx, by, n) => {
            for (let i = 0; i < n; i++) {
                const k = i / n, r = (rnd() - 0.5) * rough;
                g.lineTo(ax + (bx - ax) * k + (ay === by ? 0 : r), ay + (by - ay) * k + (ay === by ? r : 0));
            }
        };
        g.beginPath(); g.moveTo(x0, y0);
        edge(x0, y0, x1, y0, 14); edge(x1, y0, x1, y1, 26); edge(x1, y1, x0, y1, 14); edge(x0, y1, x0, y0, 26);
        g.fill();
    };
    block(-0.098, -0.116, 0.092, 0.122, 0.003);
    block(-0.076, -0.132, 0.112, 0.092, 0.007);
    for (let i = 0; i < 26; i++) {                                  // dry brush dragging off one side
        const y = -0.12 + rnd() * 0.2, l = 0.006 + rnd() * 0.02;
        g.fillRect(0.106, y, l, 0.0012 + rnd() * 0.0035);
    }
    g.font = '900 200px Impact, "Arial Black", sans-serif';
    g.textBaseline = 'alphabetic';
    const m = g.measureText('AIR'), tall = m.actualBoundingBoxAscent;
    g.scale(0.158 / m.width, 0.2 / tall);
    g.fillStyle = '#f7f5ee'; g.fillText('AIR', 0, tall / 2);
    g.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    return tex;
}

// --------------------------------------------------------------- poses
// v3 arrays are [x, y, z]; rotations are Euler [x, y, z] radians.
// Indy grip (back hand clamps the toe edge): thumb pressed on the topsheet
// just inside the edge, knuckles round the outside, fingers curled under
// onto the base. Found with a search in tools/grab-studio.html.
const INDY_GRIP = { rHandAim: 1, rFingers: [0.06, -1.05, -0.06], rPalm: [-1.05, -0.04, 0.63], rCurl: 1.06, rGrabPt: [0.158, 0.112, 0.1] };

// Tail grab grip (back hand clamps the tail end): thumb on the topsheet just
// in from the end of the kicked-up tail, knuckles wrapped round the end,
// fingers curled under onto the base. Found with a search in tools/grab-studio.html.
const TAIL_GRIP = { rHandAim: 1, rFingers: [0.742, -2.621, 1.295], rPalm: [0.041, -1.285, -0.519], rCurl: 1.122, rGrabPt: [-0.074, 0.142, 0.752] };
// Stalefish grip: back hand reaches behind the back leg and clamps the heel
// edge just inside the back binding, thumb on the topsheet, fingers under.
const STALE_GRIP = { rHandAim: 1, rFingers: [0.662, -4.358, -1.287], rPalm: [0.495, 0.917, -0.49], rCurl: 0.72, rGrabPt: [-0.172, 0.109, 0.17] };

export const POSES = {
    // Athletic stance, strong and loaded: sat down into the board with the
    // knees properly bent over the toes (hips a touch toward the tail), chest
    // up and proud, chin up, arms up and working out in front of the body
    // with the elbows bent and out, like he's ready to take a hit.
    ride: {
        hip: [-0.003, 0.906, 0.05], torso: [0, 0.3, 0.02], head: [0, 0.95, 0.08],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.34, 1.08, -0.46], rHand: [0.24, 1.0, 0.46],
        lElbow: [-0.6, -0.7, -0.7], rElbow: [-0.6, -0.7, 0.7],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.35, 0], kneeSplay: [-0.2, -0.45],
    },
    // Loading an ollie: sink, but stay off the snow. Hips sit back toward
    // the heels to get low: the bindings stop the shins tilting further.
    crouch: {
        hip: [-0.12, 0.82, 0.04], torso: [0, 0.3, -0.36], head: [0, 0.9, -0.05],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.36, 0.7, -0.4], rHand: [0.3, 0.66, 0.4],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.35, 0], kneeSplay: [-0.15, -0.35],
    },
    tuck: {
        hip: [-0.031, 0.901, 0.03], torso: [0, 0.75, -0.48], head: [0, 1.05, 0.05],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.34, 0.74, -0.46], rHand: [0.34, 0.72, -0.22],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.2, -0.2], kneeSplay: [-0.1, -0.3],
    },
    brake: {
        hip: [-0.142, 0.901, 0.03], torso: [0, 0.1, 0.22], head: [0, 0.9, -0.2],
        board: [0, 0, 0], boardRot: [0, 0.8, 0],
        lHand: [0.05, 0.95, -0.5], rHand: [0.0, 0.9, 0.5],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.3, 0], kneeSplay: [-0.15, -0.35],
    },
    // Riding fakie (switch, tail first): the same stance mirrored end for
    // end, so he looks, opens up and leads with his arms toward the tail,
    // where he's going. Picked by the player when switchStance is on.
    rideFakie: {
        hip: [-0.003, 0.906, -0.05], torso: [0, -0.3, 0.02], head: [0, -1.74, 0.08],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.24, 1, -0.46], rHand: [0.34, 1.08, 0.46],
        lElbow: [-0.6, -0.7, -0.7], rElbow: [-0.6, -0.7, 0.7],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.35, 0], kneeSplay: [-0.45, -0.2],
    },
    crouchFakie: {
        hip: [-0.12, 0.82, -0.04], torso: [0, -0.3, -0.36], head: [0.03, -1.23, -0.05],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.3, 0.66, -0.4], rHand: [0.36, 0.7, 0.4],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.35, 0], kneeSplay: [-0.35, -0.15],
    },
    tuckFakie: {
        hip: [-0.031, 0.901, -0.03], torso: [0, -0.75, -0.48], head: [0, -1.54, 0.05],
        board: [0, -0.03, 0], boardRot: [0, 0, 0],
        lHand: [0.34, 0.72, 0.22], rHand: [0.34, 0.74, 0.46],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.2, 0.2], kneeSplay: [-0.3, -0.1],
    },
    brakeFakie: {
        hip: [-0.146, 0.908, -0.029], torso: [0.08, -0.24, -0.38], head: [0, -0.9, -0.29],
        board: [0, -0.04, 0.01], boardRot: [0.03, 0.93, 0.17],
        lHand: [0, 0.9, -0.5], rHand: [0.05, 0.95, 0.5],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.3, 0], kneeSplay: [-0.35, -0.15],
    },
    // Ollie / jump: compact and level, knees up a touch, looking where
    // he's going. The board's tip-up off the lip and levelling out for the
    // landing come from the player (airPitch), not the pose.
    air: {
        hip: [-0.128, 0.81, 0], torso: [0, 0.3, -0.1], head: [0, 1.0, -0.3],
        board: [0, 0.05, 0], boardRot: [0, 0, 0],
        lHand: [0.1, 1.08, -0.72], rHand: [0.05, 1.02, 0.72],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.45, 0],
    },
    // The same in the air riding fakie: mirrored end for end, so he opens up
    // and looks toward the tail, the way he's going.
    airFakie: {
        hip: [-0.128, 0.81, 0], torso: [0, -0.3, -0.1], head: [0, -1.0, -0.3],
        board: [0, 0.05, 0], boardRot: [0, 0, 0],
        lHand: [0.05, 1.02, -0.72], rHand: [0.1, 1.08, 0.72],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.45, 0],
    },
    // Method, plain (start of the hold): knees pulled up, board about level
    // under him, front hand clamped on the heel edge just in front of the
    // front boot, back arm up for balance. Solved in the grab studio.
    methodGrab: {
        hip: [-0.351, 0.877, 0.04], torso: [-0.52, -0.162, 0.056], twist: 0.11, head: [0, 0.9, -0.35],
        board: [0.078, 0.371, -0.02], boardRot: [0.192, -0.005, -0.149],
        lHand: [0, 0.7, -0.2], rHand: [0.12, 1.27, 0.263],
        lGrab: 1, grabPt: [-0.161, 0.105, -0.372], knee: [1, 0.2, 0], kneeBoard: 1,
        lHandAim: 1,
        lFingers: [-0.106, -3.027, -0.325],
        lPalm: [0.847, -1, 0.468],
        lCurl: 1.161,
        kneeSplay: [-0.1, 0.1],
        lElbow: [-1.2, -1, -0.5],
        rElbow: [0.25, -0.95, 0.83],
        rHandAim: 1,
        rFingers: [1.07, 0.1, 0],
        rPalm: [0.89, 0.03, -0.02],
        rCurl: 1.05,
    },
    // Method in full tweak (from the user's reference photos): board swung
    // across the hill, heel edge up, base facing straight DOWN the hill so a
    // camera looking up the hill sees the whole base graphic. He looks down
    // the hill over the heel edge, grab arm straight to the heel edge by the
    // front boot, free arm up counterbalancing.
    methodTweak: {
        hip: [0.24, 1.082, 0.724], torso: [-0.469, -0.441, -0.478], twist: 0.725, head: [0.206, 0.857, -0.051],
        board: [0.12, 0.69, 0.08], boardRot: [1.44, -1.33, -0.28],
        lHand: [0, 0.68, -0.2], rHand: [1.03, 1.77, 0.7],
        lGrab: 1, grabPt: [-0.14, 0.1, -0.375], knee: [1, -0.192, 0],
        rGrabPt: [0.11, 0.04, 0.05],
        kneeSplay: [-0.58, 0.856],
        lElbow: [-1.27, -1, -0.5],
        rElbow: [-0.18, 0.33, 0.47],
        lHandAim: 1,
        // Free arm: yoga side-bend arc up beside the head and over the top
        // toward the grab side, soft elbow, hand open flat, palm down.
        rFingers: [0.48, 0.81, -0.43],
        rPalm: [0.09, -0.53, -0.1],
        rCurl: 0.15,
        lFingers: [-0.02, -2.796, -0.7],
        lPalm: [1.23, -0.73, 0.2],
        lCurl: 1.205,
        rHandAim: 1,
    },
    // Indy, rebuilt simple (2026-12-05, after the cranked versions looked
    // bad): a plain classic indy close to the air pose. Board level under the
    // feet, both knees bent over the toes, front knee splayed toward the nose
    // so the chest can fold down to the board without hitting it, back hand
    // on the toe edge just in front of the back boot with the arm coming down
    // OUTSIDE the back leg, front arm out over the nose. Knees stay above the
    // deck and clear of the chest. Hand-posed in the ?pose viewer.
    indyGrab: {
        hip: [-0.293, 0.987, 0.013], torso: [0.25, 0, -0.739], twist: 0.433, head: [0, 0.3, -0.3],
        board: [0.15, 0.5, 0.08], boardRot: [0.1, 0, 0.25],
        lHand: [0, 1.04, -0.54], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, knee: [0.86, 0.3, -0.01], kneeBoard: 1, kneeSplay: [-0.17, -0.22], rElbow: [0.3, -0.5, 1],
        ...INDY_GRIP,
        lElbow: [0.03, -0.6, -0.08],
    },
    // Held (from the user's reference photos): board shoved out to the toe
    // side, front leg boned near straight, back knee tucked and driven toward
    // the nose so the grab arm passes BEHIND it (tail side) -- an arm ahead
    // of the back knee is bad style. Hips back, chest upright and twisted
    // against the board, free arm straight up and back on the far side.
    indyTweak: {
        hip: [-0.341, 0.397, -0.045], torso: [0.413, 0.084, 0.061], twist: 0.658, head: [-0.25, 0.35, -0.25],
        board: [0.45, 0.285, 0.199], boardRot: [0.182, -0.698, 1.132],
        lHand: [-0.964, 1.95, -0.07], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, knee: [0.682, 0.35, 0], kneeBoard: 1, kneeSplay: [-0.583, -0.943], rElbow: [0.3, -0.5, 1],
        ...INDY_GRIP,
        lElbow: [-0.03, -0.99, -0.53],
        lFingers: [-0.03, 0.44, 0],
        lPalm: [0.62, 0, 0],
        lHandAim: 1,
    },
    // Tail grab (replaced the stalefish on K, 2026-12-05): back hand clamps
    // the very tip of the tail, thumb on top and fingers under (the grab point
    // sits right at the tip edge, arm coming in from above and along the
    // board, never through it), knees bent over the toes, leaning a little toward the tail to
    // reach it, front arm out over the nose. Posed against the live rig in
    // the ?pose viewer (hand on the tail, knees clear of deck, chest and arm).
    tailGrab: {
        hip: [-0.262, 1.031, 0.044], torso: [0.994, 0.186, -0.602], twist: 0.169, head: [-0.34, 0.31, -0.25],
        board: [0.23, 0.53, -0.08], boardRot: [-0.04, -0.14, -0.1],
        lHand: [0.3, 1.5, -0.75], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, knee: [1, 0.35, 0], kneeBoard: 1,
        ...TAIL_GRIP,
    },
    // Held: the board twists ~45° back (tail swung behind him, nose out in
    // front), not cranked further; front arm lifts a little.
    tailTweak: {
        hip: [-0.09, 0.989, -0.276], torso: [1.021, -0.251, -0.248], twist: -0.234, head: [0, 0.3, -0.3],
        board: [0.27, 0.46, 0.27], boardRot: [-0.62, -1.27, 0.01],
        lHand: [0.92, 2.15, -0.7], rHand: [0.6, 0.17, 0.12],
        rGrab: 1, knee: [0.77, 0.53, 0.32], kneeBoard: 1,
        ...TAIL_GRIP,
        kneeSplay: [-1, -0.26],
        rElbow: [-0.15, -0.43, 0.15],
    },
    // Shifty (replaced the stiffy on L, 2026-12-15; reference: 90s rider
    // shot from behind): no hands on the board. The board twists one way
    // under him while the upper body counter-rotates the other, back up the
    // hill; front leg boned out, back knee bent, arms out counterbalancing.
    shiftyGrab: {
        hip: [-0.073, 0.897, 0.1], torso: [-0.09, 0.69, -0.56], twist: -0.04, head: [0, 0.3, -0.3],
        board: [-0.37, 0.05, -0.06], boardRot: [-0.04, -0.38, -0.35],
        lHand: [0.375, 0.895, -0.065], rHand: [-0.038, 0.958, 0.42],
        knee: [1, 0.35, 0], kneeBoard: 1,
        lElbow: [-0.6, -0.7, -0.7],
        rElbow: [-0.6, -0.7, 0.7],
    },
    // Held: board shifted round about 90° from the body, chest twisted back
    // the other way, front leg locked straight, nose dipped.
    shiftyTweak: {
        hip: [-0.168, 0.886, -0.248], torso: [0.07, -0.29, -0.15], twist: -0.45, head: [-0.09, 0.82, -0.54],
        board: [0.08, -0.03, -0.22], boardRot: [-0.73, 0.46, 0.4],
        lHand: [1.62, 0.06, 0.18], rHand: [-1.32, 1.43, 0.8],
        knee: [1.5, -0.26, -0.16], kneeBoard: 0.93,
        grabPt: [-0.34, -0.19, -0.12],
        kneeSplay: [0.07, 0.39],
        lElbow: [-0.39, -0.47, -0.21],
        lFingers: [-0.02, 0.48, 0],
        lPalm: [0.56, 0.13, -0.1],
        lCurl: 0.83,
    },
    // Stalefish: back hand reaches round BEHIND the back leg to the heel
    // edge just inside the back binding; front hand free. Grab: the plain
    // version, knees bent. Tweak (from the user's photo): body upright, board
    // kicked out with the TAIL pulled up high (~46 deg) so the back foot comes
    // up to the hand, back leg long, front knee bent, free arm straight up.
    stalefishGrab: {
        hip: [-0.1, 0.949, -0.09], torso: [0.873, 0.237, 0.26], twist: -0.207, head: [0, 0.9, -0.3],
        board: [0.1, 0.34, 0.095], boardRot: [-0.109, 0, -0.143],
        lHand: [0.5, 1.3, -0.6], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, knee: [1, 0.35, 0], kneeBoard: 1, kneeSplay: [0, 0],
        ...STALE_GRIP,
    },
    stalefishTweak: {
        hip: [-0.093, 0.84, -0.162], torso: [0.302, -0.065, -0.164], twist: 0.03, head: [0, 0.9, -0.3],
        board: [0.248, 0.64, 0.566], boardRot: [-0.81, 0.12, 0.29],
        lHand: [0.3, 2.25, -0.35], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, knee: [1, 0.35, 0], kneeBoard: 1, kneeSplay: [-0.741, 0.425],
        ...STALE_GRIP,
    },
    // Balled up for flips.
    flipTuck: {
        hip: [-0.175, 0.976, 0], torso: [0, 0.2, -0.5], head: [0, 0.8, -0.4],
        board: [0, 0.32, 0], boardRot: [0, 0, 0],
        lHand: [0.4, 0.8, -0.3], rHand: [0.4, 0.8, 0.3],
        knee: [1, 0.6, 0],
    },
    // Locked in on a rail: arms out for balance.
    slide: {
        hip: [-0.054, 0.848, 0], torso: [0, 0.6, -0.15], head: [0, 1.1, -0.2],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.1, 1.15, -0.85], rHand: [0.1, 1.15, 0.85],
        knee: [1, 0.35, 0],
    },
    // Butter (hold B): weight over the nose, tail up off the snow. First the
    // press, board still pointing down the hill...
    nosePress: {
        hip: [-0.11, 0.893, -0.354], torso: [-0.02, 0.3, -0.2], head: [0, 0.95, 0.08],
        board: [0, 0.226, 0.138], boardRot: [-0.34, 0, 0],
        lHand: [0.3, 0.95, -1], rHand: [0.05, 1.45, 0.35],
        lElbow: [-0.6, -0.7, -0.7], rElbow: [-0.6, -0.7, 0.7],
        knee: [1, 0.35, 0], kneeBoard: 1, kneeSplay: [-0.2, 0],
    },
    // ...then held: the board swung out sideways with the tail in front of
    // him, shoulders staying back against it, arms out for balance.
    noseButter: {
        hip: [-0.12, 0.92, -0.22], torso: [0.02, 0.05, -0.16], twist: -0.5, head: [0, 1.5, 0.05],
        board: [0.439, 0.225, -0.235], boardRot: [-0.615, 1.014, 0.67],
        lHand: [-0.1, 1, -1.1], rHand: [-0.55, 1.6, 0.4],
        lElbow: [-0.6, -0.7, -0.7], rElbow: [-0.6, -0.7, 0.7],
        knee: [1, 0.35, 0], kneeBoard: 1, kneeSplay: [-0.1, 0],
    },
    crash: {
        hip: [0, 0.45, 0], torso: [0, 0, 0.9], head: [0, 0, 0.6],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [-0.3, 0.9, -0.8], rHand: [-0.3, 0.9, 0.8],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.2, 0],
    },
};

// Every pose gets every key so poses can be blended into each other.
// free: 0 strapped in, 1 off the board standing on lFoot / rFoot (rig
// space), with the board wherever board / boardRot put it, e.g. in the hands.
const POSE_DEFAULTS = { free: 0, lFoot: [0, 0.07, -0.17], rFoot: [0, 0.07, 0.17], lGrab: 0, grabPt: [-0.13, 0.05, -0.1], rGrab: 0, rGrabPt: [0.13, 0.04, 0.05], twist: 0, kneeLocal: 0, kneeBoard: 0, kneeSplay: [0, 0],
    lElbow: [-0.2, -1, -0.5], rElbow: [-0.2, -1, 0.5],
    // Left-hand shape: with lHandAim at 1 the glove turns so the fingers
    // point along lFingers and the palm faces lPalm, instead of just carrying
    // on along the forearm. Board space while grabbing (lets a hand wrap round
    // an edge), torso space when the hand is free (x forward, y up the spine,
    // z toward the back foot). lCurl closes the fingers from the knuckles (radians).
    lHandAim: 0, lFingers: [0, 1, 0], lPalm: [1, 0, 0], lCurl: 0,
    // Same for the right (back) hand.
    rHandAim: 0, rFingers: [0, 1, 0], rPalm: [1, 0, 0], rCurl: 0,
    // Ragdoll: when rag > 0.5 the torso / head / board orientations come from
    // these quaternions [x, y, z, w] instead of the Euler angles (see ragdoll.js).
    rag: 0, torsoQ: [0, 0, 0, 1], headQ: [0, 0, 0, 1], boardQ: [0, 0, 0, 1] };
for (const p of Object.values(POSES)) {
    for (const [k, v] of Object.entries(POSE_DEFAULTS)) if (!(k in p)) p[k] = Array.isArray(v) ? v.slice() : v;
}

// Grab name -> [pose when first grabbed, pose fully tweaked].
export const GRABS = {
    method: ['methodGrab', 'methodTweak'],
    indy: ['indyGrab', 'indyTweak'],
    tail: ['tailGrab', 'tailTweak'],
    shifty: ['shiftyGrab', 'shiftyTweak'],
    stalefish: ['stalefishGrab', 'stalefishTweak'],
};

export function clonePose(p) {
    const o = {};
    for (const k in p) o[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
    return o;
}

// The same pose end for end: what the nose did the tail does, left and right
// swapped. Turns a nose butter into a tail butter.
export function flipEnds(p) {
    const o = clonePose(p);
    for (const k of ['Hand', 'Elbow', 'Foot', 'Grab', 'HandAim', 'Fingers', 'Palm', 'Curl']) [o['l' + k], o['r' + k]] = [o['r' + k], o['l' + k]];
    [o.grabPt, o.rGrabPt] = [o.rGrabPt, o.grabPt];
    o.kneeSplay.reverse();
    for (const k of ['hip', 'board', 'lHand', 'rHand', 'lElbow', 'rElbow', 'lFoot', 'rFoot', 'knee', 'grabPt', 'rGrabPt', 'lFingers', 'rFingers', 'lPalm', 'rPalm']) o[k][2] *= -1;
    for (const k of ['torso', 'head', 'boardRot']) { o[k][0] *= -1; o[k][1] *= -1; }
    o.twist *= -1;
    return o;
}

export function blendPose(out, a, b, t) {
    for (const k in out) {
        if (Array.isArray(out[k])) for (let i = 0; i < out[k].length; i++) out[k][i] = a[k][i] + (b[k][i] - a[k][i]) * t;
        else out[k] = a[k] + (b[k] - a[k]) * t;
    }
    return out;
}

// --------------------------------------------------------------- rig

// r1 = radius at the limb's far end, r2 = at its start (hip, knee, shoulder...).
function placeLimb(mesh, a, b) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    mesh.position.copy(a);
    mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len || 1));
    mesh.scale.set(1, len, 1);
}

// Two-bone IK: returns the joint (knee/elbow) position.
const _dir = new THREE.Vector3(), _pole = new THREE.Vector3();
function solveIK(a, target, l1, l2, poleDir, outJoint, outEnd) {
    _dir.subVectors(target, a);
    let d = _dir.length();
    _dir.divideScalar(d || 1);
    d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _pole.copy(poleDir).addScaledVector(_dir, -poleDir.dot(_dir)).normalize();
    outJoint.copy(a).addScaledVector(_dir, l1 * cosA).addScaledVector(_pole, l1 * sinA);
    outEnd.copy(a).addScaledVector(_dir, d);
}

export class Rider {
    // look: other colours than his (the crew in the warehouse), and `deck` for a
    // plain board instead of the printed one.
    constructor(look = null) {
        const COLORS = look ? { ...COLORWAY, ...look } : COLORWAY;
        this.root = new THREE.Group();
        // Everything hangs off `rig` so the whole rider can be mirrored for
        // a goofy stance (right foot forward) without touching the poses.
        this.rig = new THREE.Group();
        this.root.add(this.rig);
        this.pose = clonePose(POSES.ride);

        // Board + bindings + boots: rigid group that the pose moves around.
        this.board = new THREE.Group();
        if (!look) {
            this.baseTexRegular = this.baseTex = baseTexture();
            this.baseTexGoofy = goofyBaseTexture(this.baseTex);
            this.topTex = topTexture();
        }
        const deck = new THREE.Mesh(boardGeometry(), look ? [mat(look.deck), mat(0x1a1c20)] : [new THREE.MeshLambertMaterial({ map: this.topTex }), new THREE.MeshLambertMaterial({ map: this.baseTex })]);
        this.board.add(deck);
        this.deck = deck;
        // Bindings, built in the boot's frame and placed exactly where the
        // boots sit, so they line up with the feet.
        this.highbacks = [];
        for (const z of [-STANCE, STANCE]) {
            const { group, highback } = buildBinding(COLORS, z < 0 ? -1 : 1);
            group.position.set(0.02 + ANKLE_X, 0.09 + BIND_LIFT[z < 0 ? 0 : 1], z);
            group.rotation.y = z < 0 ? FRONT_ANGLE : BACK_ANGLE;
            this.board.add(group);
            this.highbacks.push(highback);
        }
        this.rig.add(this.board);

        // Arms and legs: limb meshes placed joint to joint each frame.
        const LA = buildArm(COLORS), RA = buildArm(COLORS);
        const LL = buildLeg(COLORS, -1), RL = buildLeg(COLORS, 1);
        this.parts = {
            lThigh: LL.thigh, lShin: LL.shin, rThigh: RL.thigh, rShin: RL.shin,
            lUpper: LA.upper, lFore: LA.fore, rUpper: RA.upper, rFore: RA.fore,
        };
        for (const k in this.parts) this.rig.add(this.parts[k]);
        this.lKnee = LL.knee; this.rKnee = RL.knee;
        this.lElbowCap = LA.elbow; this.rElbowCap = RA.elbow;
        this.rig.add(this.lElbowCap, this.rElbowCap, this.lKnee, this.rKnee);
        // Boots live on the rig, not the board, so they can step out of the
        // bindings (pose.free); update() puts them on the feet.
        this.boots = [LL.boot, RL.boot];
        this.rig.add(...this.boots);
        this.lGlove = LA.glove; this.rGlove = RA.glove;
        // Both arms share one glove model, built as a left hand (thumb on
        // +x). Mirror the right one so it's a real right hand with its thumb
        // on the other side. (Goofy mirrors the whole rig, which swaps them.)
        this.rGlove.scale.x = -1;
        this.rig.add(this.lGlove, this.rGlove);

        // Torso: three segments so the spine can bend and twist. The pelvis
        // follows the torso frame only partly (it stays square to the board),
        // the waist most of the way, and the chest fully, so a spin wind-up or
        // a counter-rotated carve shows as a twist through the body.
        this.torso = new THREE.Group();          // chest: full torso frame
        this.waist = new THREE.Group();          // ~70% of it
        this.pelvisG = new THREE.Group();        // ~40% of it
        const T = buildTorso(COLORS);
        this.torso.add(T.chest); this.waist.add(T.belly); this.pelvisG.add(T.pelvis);
        this.rig.add(this.torso, this.waist, this.pelvisG);

        // Head, with the beanie and goggles as gear that can come off in a crash (see Debris).
        const H = buildHead(COLORS);
        this.head = H.head;
        this.gogglesSet = H.goggles;
        this.gear = { beanie: H.beanie, goggles: H.goggles, lGlove: this.lGlove, rGlove: this.rGlove, board: this.board };
        this.rig.add(this.head);
        this.neck = H.neck;
        this.rig.add(this.neck);

        for (const o of this.rig.children) o.traverse(m => { m.castShadow = false; });
        this.goofy = false;

        // Scratch vectors.
        this._v = Array.from({ length: 16 }, () => new THREE.Vector3());
        this._q = new THREE.Quaternion();
        this._m4 = new THREE.Matrix4();
        this._e = new THREE.Euler();
        this._m = new THREE.Matrix4();
        this._wv2 = new THREE.Vector3();
        this.flail = 0;

        // Secondary motion state. `motion` is filled in by the player each
        // frame (ground contact, spin rate, ollie charge, steer).
        this.motion = { ground: 0, air: false, grab: false, spinVel: 0, coming: 9, charge: 0, steer: 0, fakie: false, look: null, lookW: 0 };
        this._shown = clonePose(POSES.ride);
        this._springV = {};
        for (const k in SPRINGS) this._springV[k] = Array.isArray(this._shown[k]) ? [0, 0, 0] : [0];
        this._lastT = null;
        this._prevPos = new THREE.Vector3();
        this._vel = new THREE.Vector3();
        this._accLP = new THREE.Vector3();
        this._groundW = 0;
        this._inv = new THREE.Matrix4();
        this._ext = { hip: [0, 0, 0], torso: [0, 0, 0], twist: [0], head: [0, 0, 0], lHand: [0, 0, 0], rHand: [0, 0, 0] };
    }

    // Snap the springs to the current pose (respawns, teleports, ragdoll).
    settle() {
        this._shown = clonePose(this.pose);
        for (const k in this._springV) this._springV[k].fill(0);
        this._lastT = null;
    }

    // Build the pose actually drawn this frame: the target pose plus carve
    // angulation, spin lead, and spring lag driven by how the root moves.
    _secondary(time) {
        const p = this.pose, s = this._shown, m = this.motion;
        let dt = this._lastT === null ? 0 : time - this._lastT;
        this._lastT = time;
        this._dt = dt;
        const root = this.root;
        root.updateMatrixWorld();
        const pos = root.position;
        if (p.rag > 0.5 || !(dt > 0) || dt > 0.25) {
            // Ragdoll owns the body, or time jumped: no springs this frame.
            for (const k in p) s[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
            for (const k in this._springV) this._springV[k].fill(0);
            this._fist = this._wrapW = this._wrapT = this._wrapTight = this._wrapDir = 0;
            this._prevPos.copy(pos);
            this._vel.set(0, 0, 0);
            this._accLP.set(0, 0, 0);
            return s;
        }
        dt = Math.min(dt, 1 / 20);

        // Root acceleration, high-passed so only changes register (landing,
        // pop, carve onset, a hard stop), not steady gravity or a long carve.
        const v = this._a1 || (this._a1 = new THREE.Vector3());
        v.subVectors(pos, this._prevPos).divideScalar(dt);
        this._prevPos.copy(pos);
        if (v.lengthSq() > 80 * 80) { this._vel.set(0, 0, 0); return this._copyTarget(); }  // teleport
        const acc = this._a2 || (this._a2 = new THREE.Vector3());
        acc.subVectors(v, this._vel).divideScalar(dt);
        this._vel.copy(v);
        this._accLP.lerp(acc, 1 - Math.exp(-4 * dt));
        acc.sub(this._accLP);
        if (acc.length() > 60) acc.setLength(60);
        // Into rig space (handles the goofy mirror too).
        this._inv.copy(this.rig.matrixWorld).invert();
        const aLen = acc.length();
        acc.transformDirection(this._inv).multiplyScalar(aLen);

        // Which way is world-up from the rider's point of view? Leaning back
        // on the heel edge makes it point toward the toes (+x).
        const up = this._a3 || (this._a3 = new THREE.Vector3());
        up.set(0, 1, 0).transformDirection(this._inv);
        this._groundW += (m.ground - this._groundW) * (1 - Math.exp(-8 * dt));
        const g = this._groundW;
        const ux = THREE.MathUtils.clamp(up.x, -0.6, 0.6) * g;

        // Targets: start from the pose, then layer on the procedural bits.
        const t = this._tgt || (this._tgt = clonePose(p));
        for (const k in p) {
            if (Array.isArray(p[k])) { if (!t[k]) t[k] = []; for (let i = 0; i < p[k].length; i++) t[k][i] = p[k][i]; }
            else t[k] = p[k];
        }
        // Carving, Craig Kelly style: the whole body leans into the turn as
        // one piece (inclination) with only a little bend at the waist, the
        // chest stays square to where he's going, and he sinks low into the
        // carve and rises again between turns. ux > 0 is heelside (inside of
        // the turn is the heel side, -x); ux < 0 is toeside.
        const ax = Math.abs(ux), c = Math.min(1, ax / 0.45);  // 0..1 carve amount
        const hs = Math.min(1, Math.max(0, ux) / 0.45);         // heelside share
        t.hip[1] -= 0.1 * c * c + 0.15 * hs;      // sink in; sit down on heelside
        t.hip[0] -= ux * 0.45;                    // hips well inside, over the edge
        t.torso[2] -= ux * 0.24;                  // a little bend: lean, not fold
        t.boardRot[2] += ux * 0.3;
        // Arms like a tightrope walker's pole: the front arm leads out ahead
        // over the nose and the inside of the turn at chest height, pointing
        // where he's going; the back hand trails low on the inside, down by
        // the back knee, almost brushing the snow in a deep carve.
        // Riding fakie the back hand leads, out over the tail.
        const leadH = m.fakie ? t.rHand : t.lHand, trailH = m.fakie ? t.lHand : t.rHand, zs = m.fakie ? -1 : 1;
        leadH[0] -= ux * 0.5; leadH[1] += c * 0.1 - hs * 0.06; leadH[2] -= (c * 0.18 + hs * 0.1) * zs;
        trailH[0] -= ux * 0.45; trailH[1] -= c * 0.36 + hs * 0.18; trailH[2] += c * 0.14 * zs;
        // Edge to edge he comes up off the old turn and drops into the new
        // one: hips rise and arms float as the board rolls through flat.
        const rate = dt > 0 ? (ux - (this._uxPrev ?? ux)) / dt : 0;
        this._uxPrev = ux;
        this._roll = (this._roll || 0) + (rate - (this._roll || 0)) * (1 - Math.exp(-9 * dt));
        const over = Math.min(1, Math.abs(this._roll) / 1.6) * (1 - c * 0.8) * g;
        t.hip[1] += 0.05 * over;
        t.lHand[1] += 0.12 * over; t.rHand[1] += 0.1 * over;
        // The chest goes first, the hips and board follow it round.
        t.torso[2] -= THREE.MathUtils.clamp(this._roll * 0.07, -0.16, 0.16) * g;
        // Going straight he's still riding: weight working heel to toe and
        // nose to tail, knees pumping, shoulders rolling against the hips.
        // Slow, unevenly timed and strong, never a jiggle. Fades in a carve.
        const flow = Math.min(1, this._vel.length() / 9) * g * (1 - c * 0.7) * (1 - m.charge);
        const w1 = Math.sin(time * 1.55) + 0.5 * Math.sin(time * 2.43 + 1), w2 = Math.sin(time * 1.13 + 2) + 0.5 * Math.sin(time * 2.9);
        t.hip[0] += w1 * 0.026 * flow; t.hip[2] += w2 * 0.028 * flow;
        t.hip[1] -= (0.5 + 0.5 * Math.sin(time * 3.1 + w1)) * 0.035 * flow;
        t.boardRot[2] -= w1 * 0.022 * flow;
        t.torso[2] -= w1 * 0.045 * flow; t.torso[0] += w2 * 0.03 * flow;
        t.twist += Math.sin(time * 1.55 - 0.7) * 0.085 * flow;
        t.lHand[1] += w1 * 0.05 * flow; t.rHand[1] -= w1 * 0.055 * flow;
        t.lHand[0] += w2 * 0.035 * flow; t.rHand[2] += w2 * 0.04 * flow;
        // In the air: folds up as he floats over the top, reaches down for the
        // snow on the way in. Arms work to hold him level, and wrap in on a
        // spin (see below). (Grabs, flips and spins off an ollie set their own shape.)
        this._airW = (this._airW || 0) + ((m.air ? 1 : 0) - (this._airW || 0)) * (1 - Math.exp(-7 * dt));
        const aw = this._airW * (m.air ? 1 : 0);
        if (aw > 0.01) {
            const vy = this._vel.y, float = Math.max(0, 1 - Math.abs(vy) / 5), drop = Math.min(1, Math.max(0, -vy - 3) / 6);
            const spin = Math.min(1, Math.abs(m.spinVel) / 5), free = 1 - spin;
            if (!m.grab) {
                this._holdT = 0;
                t.board[1] += 0.07 * float * aw;
                t.hip[1] += 0.05 * drop * aw;
                t.boardRot[1] += 0.2 * float * free * aw * (m.fakie ? -1 : 1);      // a little style over the top
                t.torso[2] -= 0.12 * float * aw;
                const paddle = Math.sin(time * 5.2);
                t.lHand[1] += (paddle * 0.09 * free + 0.12 * drop) * aw;
                t.rHand[1] += (-paddle * 0.09 * free + 0.14 * drop) * aw;
                t.lHand[0] += Math.cos(time * 5.2) * 0.07 * free * aw; t.rHand[0] -= Math.cos(time * 5.2) * 0.07 * free * aw;
            } else {
                // Holding a grab: he pulls on it, and the hand that's free sweeps.
                // It builds from the moment he has hold of it, bones it out over
                // the top, and eases as the snow comes up.
                this._holdT = (this._holdT || 0) + dt;
                const inn = Math.min(1, this._holdT / 0.35), pull = Math.sin(this._holdT * 3.4), sweep = Math.cos(this._holdT * 3.4);
                const k = aw * inn;
                t.torso[0] += pull * 0.09 * k; t.torso[2] -= (0.1 * float + pull * 0.05) * k;
                t.twist += (0.14 * float - 0.1 * drop + sweep * 0.05) * k;
                t.boardRot[1] += (0.16 * float + pull * 0.07) * k; t.boardRot[2] += sweep * 0.05 * k;
                t.board[1] += (0.05 * float + pull * 0.015) * k;
                for (const [hand, held] of [[t.lHand, p.lGrab], [t.rHand, p.rGrab]]) {
                    if (held > 0.3) continue;
                    hand[0] += sweep * 0.16 * k; hand[1] += (pull * 0.14 - 0.22 * drop) * k; hand[2] += pull * 0.12 * k;
                }
            }
        }
        // Never perfectly still while riding: chatter from the snow scales
        // with speed, arms drift, the head bobs a touch.
        const sp = Math.min(1, this._vel.length() / 18) * g;
        t.hip[1] += (Math.sin(time * 23.1) + Math.sin(time * 31.7 + 1.3)) * 0.008 * sp;
        t.torso[0] += Math.sin(time * 1.9) * 0.02 * g;
        t.head[2] += Math.sin(time * 2.3 + 0.7) * 0.025 * g;
        t.lHand[0] += Math.sin(time * 1.3) * 0.012 * g; t.lHand[1] += Math.sin(time * 1.7 + 1) * 0.01 * g;
        t.rHand[0] += Math.sin(time * 1.1 + 2) * 0.012 * g; t.rHand[1] += Math.sin(time * 1.5 + 3) * 0.01 * g;
        // Shoulders lead spins; wind up the other way while loading an ollie.
        const mir = this.goofy ? -1 : 1;
        const lead = THREE.MathUtils.clamp(m.spinVel * 0.12, -0.6, 0.6) * (1 - g);
        const wind = -m.steer * m.charge * 0.55 * g;
        // On snow the shoulders turn into the carve before the board does.
        // Just a touch: the chest stays square down the line of travel.
        const steerTwist = m.steer * 0.16 * g * (1 - m.charge);
        t.twist += (lead + wind + steerTwist) * mir;
        this._spinWrap(t, m, mir, dt);
        // Head keeps looking where we're going, a little ahead of the body,
        // and turns to look through the carve.
        t.head[1] += (lead * 0.6 + m.steer * 0.22 * g) * mir;

        // External pushes from the root's acceleration (inertia). Kept modest:
        // he's strong, so he soaks up a landing in his legs rather than being
        // thrown around by it.
        const e = this._ext;
        e.hip[0] = -acc.x * 1.6; e.hip[1] = -acc.y * 5.0; e.hip[2] = -acc.z * 1.6;
        e.torso[0] = -acc.z * 2.0; e.torso[1] = 0; e.torso[2] = acc.x * 2.0 - acc.y * 1.4;
        e.head[0] = -acc.z * 0.5; e.head[1] = 0; e.head[2] = acc.x * 0.4 - acc.y * 0.4;   // calm: eyes stay on the hill
        for (const h of ['lHand', 'rHand']) { e[h][0] = -acc.x * 0.45; e[h][1] = -acc.y * 0.7; e[h][2] = -acc.z * 0.45; }

        // Copy everything that isn't sprung straight through.
        for (const k in t) {
            if (k in SPRINGS) continue;
            if (Array.isArray(t[k])) { for (let i = 0; i < t[k].length; i++) s[k][i] = t[k][i]; }
            else s[k] = t[k];
        }
        // Integrate the springs (fixed substeps keep it stable at low fps).
        const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
        const h = dt / steps;
        for (const k in SPRINGS) {
            const [f, z] = SPRINGS[k];
            // Pulling in on a spin the arms are all muscle: quick, no bounce.
            const pull = k === 'lHand' || k === 'rHand' ? this._wrapW || 0 : 0;
            const w = 2 * Math.PI * (f + 2.6 * pull), w2 = w * w, c = 2 * (z + (0.95 - z) * pull) * w;
            const vel = this._springV[k], ext = e[k];
            if (Array.isArray(t[k])) {
                for (let i = 0; i < t[k].length; i++) {
                    let x = s[k][i], vv = vel[i];
                    for (let n = 0; n < steps; n++) { vv += (w2 * (t[k][i] - x) - c * vv + ext[i]) * h; x += vv * h; }
                    s[k][i] = x; vel[i] = vv;
                }
            } else {
                let x = s[k], vv = vel[0];
                for (let n = 0; n < steps; n++) { vv += (w2 * (t[k] - x) - c * vv + ext[0]) * h; x += vv * h; }
                s[k] = x; vel[0] = vv;
            }
        }
        if (this._wrapW > 0.005) this._handsRound(s);
        return s;
    }

    // Arms wrapping in or opening out go round his chest, not through it: a
    // hand that would be inside the jacket slides round its outside.
    _handsRound(s) {
        const tq = this._wq, v = this._wv, out = this._wv2;
        tq.setFromEuler(this._e.set(s.torso[0], s.torso[1], s.torso[2], 'YZX')).multiply(this._q.setFromAxisAngle(UP, s.twist));
        const k = Math.min(1, this._wrapW * 5);
        for (const S of ['l', 'r']) {
            if (s[S + 'Grab'] > 0.05) continue;
            const h = s[S + 'Hand'];
            v.set(h[0] - s.hip[0], h[1] - s.hip[1], h[2] - s.hip[2]).applyQuaternion(this._q.copy(tq).invert());
            const d = Math.hypot(v.x / 0.25, v.z / 0.36);
            if (d >= 1 || d < 0.05) continue;
            out.set(v.x * (1 / d - 1), 0, v.z * (1 / d - 1)).multiplyScalar(k).applyQuaternion(tq);
            h[0] += out.x; h[1] += out.y; h[2] += out.z;
        }
    }

    // Spinning with his hands free he snaps his arms in like a figure skater
    // and hugs himself hard, the way he's turning: the trailing arm over the
    // top toward the far shoulder, the other clamped under it, elbows down.
    // It cinches tighter as he keeps turning, shoulders cranked further round,
    // then lets go back into his riding stance as the snow comes up.
    _spinWrap(t, m, mir, dt) {
        const rate = Math.abs(m.spinVel);
        const spinning = m.air && !m.grab && rate > 1.5;
        // Which way round, in rig space: +1 turns his chest toward the front hand.
        const dir = Math.sign(m.spinVel) * mir;
        // Changing direction, the arms come open before they wrap the other way.
        const same = !this._wrapDir || this._wrapDir === dir;
        const sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
        const goal = spinning && same ? sm((rate - 1.5) / 3) * sm((m.coming - WRAP_OPEN[0]) / (WRAP_OPEN[1] - WRAP_OPEN[0])) : 0;
        const w0 = this._wrapW || 0;
        const w = this._wrapW = w0 + (goal - w0) * (1 - Math.exp(-(goal > w0 ? 20 : m.grab ? 22 : 13) * dt));
        if (spinning && (same || w < 0.15)) this._wrapDir = dir;
        this._wrapT = spinning && same ? (this._wrapT || 0) + dt : 0;
        const tight0 = this._wrapTight || 0;
        const tight = this._wrapTight = tight0 + (sm((this._wrapT - 0.08) / 0.4) - tight0) * (1 - Math.exp(-10 * dt));
        // Going in and coming out he keeps his riding stance, hands low in
        // front and closed: no flinging the arms wide on takeoff or landing.
        const f0 = this._fist || 0, fGoal = m.grab || !m.air ? 0 : Math.max(w, f0, sm(rate / 1.5));
        const fist = this._fist = f0 + (fGoal - f0) * (1 - Math.exp(-(fGoal > f0 ? 25 : 7) * dt));
        if (fist > 0.005) {
            const st = POSES[m.fakie ? 'rideFakie' : 'ride'];
            for (const k of ['lHand', 'rHand', 'lElbow', 'rElbow']) {
                const up = k.endsWith('Hand') ? t.hip[1] - st.hip[1] : 0;     // as high on his body as when he's riding
                for (let i = 0; i < 3; i++) t[k][i] += (st[k][i] + (i === 1 ? up : 0) - t[k][i]) * fist;
            }
            const curl = FIST - 0.7 * w;     // gripping his own arms, then fists as they open
            t.lCurl += (curl - t.lCurl) * fist * (1 - t.lGrab); t.rCurl += (curl - t.rCurl) * fist * (1 - t.rGrab);
        }
        if (w < 0.005) return;
        const d = this._wrapDir;
        t.twist += 0.3 * tight * w * d;
        t.torso[2] -= 0.06 * tight * w;        // curls in over his arms a touch
        // Hand spots are in the chest's own frame, so they stay on his body
        // however it twists.
        const tq = this._wq || (this._wq = new THREE.Quaternion()), v = this._wv || (this._wv = new THREE.Vector3());
        tq.setFromEuler(this._e.set(t.torso[0], t.torso[1], t.torso[2], 'YZX')).multiply(this._q.setFromAxisAngle(UP, t.twist));
        for (const L of [true, false]) {
            const own = L ? -1 : 1, leads = (d > 0) === L;
            const { hand, tightHand, elbow } = leads ? WRAP.lead : WRAP.trail;
            const h = L ? t.lHand : t.rHand, e = L ? t.lElbow : t.rElbow;
            v.set(...hand).lerp(this._wv2.set(...tightHand), tight);
            v.z *= own;                        // written with + as the arm's own side
            v.applyQuaternion(tq);
            h[0] += (v.x + t.hip[0] - h[0]) * w; h[1] += (v.y + t.hip[1] - h[1]) * w; h[2] += (v.z + t.hip[2] - h[2]) * w;
            // Elbow hangs straight down till the hand is round in front, so it
            // never wings up and out on the way.
            const ek = sm((w - 0.7) / 0.28);
            e[0] += (elbow[0] * ek - e[0]) * w; e[1] += (elbow[1] - e[1]) * w; e[2] += ((0.15 + (elbow[2] - 0.15) * ek) * own - e[2]) * w;
        }
    }

    _copyTarget() {
        const p = this.pose, s = this._shown;
        for (const k in p) s[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
        return s;
    }

    gearState() {
        const s = {};
        for (const k in this.gear) s[k] = this.gear[k].visible;
        return s;
    }

    setGear(state) {
        for (const k in this.gear) this.gear[k].visible = state ? state[k] : true;
    }

    setGoofy(goofy) {
        this.goofy = goofy;
        this.rig.scale.x = goofy ? -1 : 1;
        // Goofy gets its own base print (pieces turned to read in a goofy
        // method), then un-mirror the prints (mapped across the board's width).
        this.baseTex = goofy ? this.baseTexGoofy : this.baseTexRegular;
        this.deck.material[1].map = this.baseTex;
        this.deck.material[1].needsUpdate = true;
        for (const t of [this.baseTex, this.topTex]) {
            t.repeat.y = goofy ? -1 : 1;
            t.offset.y = goofy ? 1 : 0;
        }
        mirrorBindings(goofy);
        // Same for the printed goggle strap and the beanie tag.
        for (const gear of [this.gear?.goggles, this.gear?.beanie]) {
            for (const t of gear?.userData.lettering || []) {
                t.repeat.x = goofy ? -1 : 1;
                t.offset.x = goofy ? 1 : 0;
            }
        }
    }

    // Blend toward a target pose; rate is 1/seconds.
    blendTo(target, rate, dt) {
        blendPose(this.pose, this.pose, target, 1 - Math.exp(-rate * dt));
    }

    // Knee direction for one leg: in root space, or (kneeLocal = 1) relative
    // to the pelvis, so knees still point over the toes when the body twists,
    // or (kneeBoard = 1) along the board's toe edge: the feet are strapped in,
    // so knees track over the toes however the board is cranked. kneeSplay
    // [front, back] spreads a knee along the board (front knee toward the
    // nose, back knee toward the tail) so a deep tuck folds the chest down
    // between them instead of through them.
    _legPole(p, tq, sideZ, out) {
        const t = this._v[14], bq = this.board.quaternion;
        out.set(p.knee[0], p.knee[1], p.knee[2]).normalize();
        if (p.kneeLocal > 0) out.lerp(t.copy(out).applyQuaternion(tq), p.kneeLocal).normalize();
        if (p.kneeBoard > 0) out.lerp(t.set(p.knee[0], p.knee[1], p.knee[2]).normalize().applyQuaternion(bq), p.kneeBoard).normalize();
        const spl = p.kneeSplay[sideZ < 0 ? 0 : 1];
        if (spl) out.add(t.set(0, 0, sideZ * spl).applyQuaternion(bq)).normalize();
        return out;
    }

    // How a strapped-in leg sits with the hips at `hip`: knee bend and how
    // far the shin tilts off the board (the boot and binding hold the foot
    // flat, so the ankle can only flex so far).
    _legLimits(p, hip, pq, tq, sideZ) {
        const [j, foot, knee, end, pole, a, b, up] = this._lv || (this._lv = Array.from({ length: 8 }, () => new THREE.Vector3()));
        j.set(0, -0.02, 0.11 * sideZ).applyQuaternion(pq).add(hip);
        foot.set(ANKLE_X, 0.11 + BIND_LIFT[sideZ < 0 ? 0 : 1], STANCE * sideZ).applyMatrix4(this.board.matrix);
        solveIK(j, foot, THIGH, SHIN, this._legPole(p, tq, sideZ, pole), knee, end);
        a.subVectors(j, knee).normalize();
        b.subVectors(end, knee).normalize();
        const bend = Math.PI - Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
        up.set(0, 1, 0).applyQuaternion(this.board.quaternion);
        const tilt = Math.acos(THREE.MathUtils.clamp(-b.dot(up), -1, 1));
        return bend <= KNEE_MAX_BEND && tilt <= SHIN_MAX_TILT;
    }

    // Move the hips the shortest way that keeps both knees within
    // KNEE_MAX_BEND and both shins within SHIN_MAX_TILT. In bindings a deep
    // squat comes from sitting back toward the heel edge (shins stay fairly
    // upright), so the moves tried run from straight off the board to nearly
    // straight back, and also toward the nose or tail for a leg leaning along
    // the board. Directions close to last frame's are favoured a little
    // (HIP_TURN_COST metres per unit of turn), so when two ways nearly tie the
    // body glides from one to the other instead of hopping.
    // Returns the move (rig space) in `out`, zero if none needed.
    _limitHips(p, hip, pq, tq, out) {
        out.set(0, 0, 0);
        const prev = this._hipDirPrev || (this._hipDirPrev = new THREE.Vector3());
        const ok = h => this._legLimits(p, h, pq, tq, -1) && this._legLimits(p, h, pq, tq, 1);
        if (ok(hip)) { prev.set(0, 0, 0); return out; }
        const bq = this.board.quaternion, hasPrev = prev.lengthSq() > 0.5;
        const up = this._hu || (this._hu = new THREE.Vector3()), side = this._hs || (this._hs = new THREE.Vector3());
        const dir = this._hd || (this._hd = new THREE.Vector3()), h = this._hh || (this._hh = new THREE.Vector3());
        up.set(0, 1, 0).applyQuaternion(bq);
        let bestScore = Infinity, bestD = 0;
        const tryDir = () => {
            const turn = hasPrev ? HIP_TURN_COST * (1 - dir.dot(prev)) : 0;
            let lo = 0, hi = Math.min(bestScore - turn, 0.7);
            if (hi <= 0 || !ok(h.copy(hip).addScaledVector(dir, hi))) return;
            for (let i = 0; i < 12; i++) {
                const mid = (lo + hi) / 2;
                if (ok(h.copy(hip).addScaledVector(dir, mid))) hi = mid; else lo = mid;
            }
            if (hi + turn < bestScore) { bestScore = hi + turn; bestD = hi; out.copy(dir); }
        };
        if (hasPrev) { dir.copy(prev); tryDir(); }
        dir.copy(up); tryDir();
        // Azimuths around the board normal: back (heel), back toward the
        // nose / tail, and straight toward the nose / tail.
        for (const az of HIP_AZ) {
            side.set(-Math.cos(az), 0, Math.sin(az)).applyQuaternion(bq);
            for (let k = 1; k <= 6; k++) {
                const a = k / 6 * 1.4;   // tilt from straight up, to ~80°
                dir.copy(up).multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
                tryDir();
            }
        }
        if (bestScore === Infinity) { bestD = 0.7; out.copy(up); }
        prev.copy(out);
        return out.multiplyScalar(bestD);
    }

    // Glove orientation with the fingers along `fing` and the palm facing
    // `palm`, both given in the frame `frameQ` (board or torso).
    _handBasis(fing, palm, frameQ, out) {
        const [fy, fz, fx] = [this._v[13], this._v[14], this._v[15]];
        fy.set(fing[0], fing[1], fing[2]).applyQuaternion(frameQ).normalize();
        fz.set(-palm[0], -palm[1], -palm[2]).applyQuaternion(frameQ);
        fz.addScaledVector(fy, -fz.dot(fy)).normalize();
        fx.crossVectors(fy, fz);
        return out.setFromRotationMatrix(this._m4.makeBasis(fx, fy, fz));
    }

    update(time = 0) {
        const p = this._secondary(time);
        const [hip, foot, knee, jEnd, sh, elbow, hand, tgt, tmp, pole, neck, grabW, side] = this._v;

        // Board transform.
        this.board.position.set(p.board[0], p.board[1], p.board[2]);
        const rag = p.rag > 0.5;
        if (rag) this.board.quaternion.set(p.boardQ[0], p.boardQ[1], p.boardQ[2], p.boardQ[3]).normalize();
        else this.board.rotation.set(p.boardRot[0], p.boardRot[1], p.boardRot[2]);
        this.board.updateMatrix();

        // Torso frame.
        hip.set(p.hip[0], p.hip[1], p.hip[2]);
        if (rag) this.torso.quaternion.set(p.torsoQ[0], p.torsoQ[1], p.torsoQ[2], p.torsoQ[3]).normalize();
        else {
            this._e.set(p.torso[0], p.torso[1], p.torso[2], 'YZX');
            this.torso.quaternion.setFromEuler(this._e);
        }
        // Twist the shoulders around the spine itself (not the world vertical).
        if (p.twist) this.torso.quaternion.multiply(this._q.setFromAxisAngle(UP, p.twist));
        const tq = this.torso.quaternion;
        // Lower segments follow the chest only part of the way.
        const I = this._qI || (this._qI = new THREE.Quaternion());
        this.waist.quaternion.copy(I).slerp(tq, rag ? 1 : 0.7);
        this.pelvisG.quaternion.copy(I).slerp(tq, rag ? 1 : 0.4);
        const pq = this.pelvisG.quaternion;
        // Strapped in, the knees can only bend so far: lift the hips off the
        // board until both legs are within the limits (see limitHips).
        // The move eases in over a few frames when time runs on, so a change
        // in which way is shortest can't pop the body; snaps when settled.
        const hipGoal = this._hipGoal || (this._hipGoal = new THREE.Vector3());
        const hipOff = this._hipOff || (this._hipOff = new THREE.Vector3());
        if (!rag && p.free < 0.5) this._limitHips(p, hip, pq, tq, hipGoal);
        else hipGoal.set(0, 0, 0);
        const sdt = this._dt;
        if (sdt > 0 && sdt < 0.25) hipOff.lerp(hipGoal, 1 - Math.exp(-sdt / 0.06));
        else hipOff.copy(hipGoal);
        hip.add(hipOff);
        this.hipLift = hipOff.length();
        this.torso.position.copy(hip);
        this.waist.position.copy(hip);
        this.pelvisG.position.copy(hip);

        // Legs: hip joints -> ankles on the bindings.
        // Knee direction: in root space, or (kneeLocal = 1) relative to the
        // pelvis, so knees still point over the toes when the body twists.
        const legPole = this._v[13];
        for (const [sideZ, thigh, shin, kneeCap] of [[-1, this.parts.lThigh, this.parts.lShin, this.lKnee], [1, this.parts.rThigh, this.parts.rShin, this.rKnee]]) {
            this._legPole(p, tq, sideZ, legPole);
            const j = tmp.set(0, -0.02, 0.11 * sideZ).applyQuaternion(pq).add(hip);
            foot.set(ANKLE_X, 0.11 + BIND_LIFT[sideZ < 0 ? 0 : 1], STANCE * sideZ).applyMatrix4(this.board.matrix);
            const boot = this.boots[sideZ < 0 ? 0 : 1], by = sideZ < 0 ? FRONT_ANGLE : BACK_ANGLE;
            boot.position.set(0.02 + ANKLE_X, 0.09 + BIND_LIFT[sideZ < 0 ? 0 : 1], STANCE * sideZ).applyMatrix4(this.board.matrix);
            boot.quaternion.copy(this.board.quaternion).multiply(this._q.setFromAxisAngle(UP, by));
            if (p.free > 0) {
                const f = sideZ < 0 ? p.lFoot : p.rFoot, k = Math.min(1, p.free);
                foot.lerp(grabW.set(f[0], f[1], f[2]), k);
                boot.position.lerp(grabW.set(f[0] + 0.03, f[1] - 0.02, f[2]), k);
                boot.quaternion.slerp(this._q.setFromAxisAngle(UP, by), k);
            }
            solveIK(j, foot, THIGH, SHIN, legPole, knee, jEnd);
            placeLeg(thigh, j, knee);
            placeLeg(shin, knee, jEnd);
            kneeCap.position.copy(knee);
            // The highback stands in its heel cup at a set forward lean and
            // gives only a little as the shin comes back against it.
            const hb = this.highbacks[sideZ < 0 ? 0 : 1];
            let lean = 0.15;
            if (p.free < 0.5) {
                tmp.subVectors(knee, jEnd).applyQuaternion(this._q.copy(this.board.quaternion).invert())
                    .applyAxisAngle(UP, -by);
                lean = THREE.MathUtils.clamp(Math.atan2(tmp.x, tmp.y) * 0.4, 0.06, 0.17);
            }
            hb.rotation.z = -lean;
            hb.userData.wear(!(p.free > 0.02));
        }

        // Head.
        neck.set(0, SPINE + 0.04, 0).applyQuaternion(tq).add(hip);
        if (rag) {
            this.head.quaternion.set(p.headQ[0], p.headQ[1], p.headQ[2], p.headQ[3]).normalize();
            this.head.position.copy(neck).add(tmp.set(0, HEAD_UP, 0).applyQuaternion(this.head.quaternion));
        } else {
            this.head.position.copy(neck).add(tmp.set(0, HEAD_UP, 0).applyQuaternion(tq));
            // Look down the hill: when the player gives a travel direction
            // (motion.look, world space, weight motion.lookW), the head turns
            // to face it whatever the body is doing, forward or fakie.
            let hy = p.head[1];
            const sdt2 = this._dt, lwT = this.motion.lookW || 0;
            this._lookW = (sdt2 > 0 && sdt2 < 0.25) ? (this._lookW || 0) + (lwT - (this._lookW || 0)) * (1 - Math.exp(-sdt2 / 0.12)) : lwT;
            if (this._lookW > 0.001 && this.motion.look) {
                const l = this._lookV || (this._lookV = new THREE.Vector3());
                const inv = this._lookM || (this._lookM = new THREE.Matrix4());
                l.copy(this.motion.look).transformDirection(inv.copy(this.rig.matrixWorld).invert());
                l.applyQuaternion(this._lookQ ? this._lookQ.copy(tq).invert() : (this._lookQ = tq.clone().invert()));
                const want = THREE.MathUtils.clamp(Math.atan2(-l.z, l.x), -1.9, 1.9);
                hy += (want - hy) * this._lookW;
            }
            this._e.set(p.head[0], hy, p.head[2], 'YZX');
            this.head.quaternion.copy(tq).multiply(this._q.setFromEuler(this._e));
        }

        // Neck: from just inside the top of the jacket to the middle of the head.
        placeLimb(this.neck, tmp.set(0, SPINE - 0.03, 0).applyQuaternion(tq).add(hip), this.head.position);

        // Arms. Left (front) hand can be pulled onto the board's heel edge.
        const flail = this.flail;
        for (const [sideZ, upper, fore, glove, free, grabWeight, grabPt, elbowCap] of [
            [-1, this.parts.lUpper, this.parts.lFore, this.lGlove, p.lHand, p.lGrab, p.grabPt, this.lElbowCap],
            [1, this.parts.rUpper, this.parts.rFore, this.rGlove, p.rHand, p.rGrab, p.rGrabPt, this.rElbowCap],
        ]) {
            sh.set(0, SPINE - 0.06, 0.2 * sideZ).applyQuaternion(tq).add(hip);
            tgt.set(free[0], free[1], free[2]);
            if (flail > 0) tgt.add(tmp.set(Math.sin(time * 17 + sideZ) * 0.4, Math.cos(time * 13 * sideZ) * 0.4, Math.sin(time * 11) * 0.3).multiplyScalar(flail));
            if (grabWeight > 0) {
                const gx = grabPt[0] + (Math.abs(grabPt[0]) > 0.1 ? Math.sign(grabPt[0]) * GRAB_EDGE_SHIFT : 0);
                grabW.set(gx, grabPt[1], grabPt[2]).applyMatrix4(this.board.matrix);
                tgt.lerp(grabW, grabWeight);
            }
            // Elbow direction (torso frame). A pose can override it per arm,
            // e.g. so an indy's grab arm bends out in front where it's seen.
            const ep = sideZ < 0 ? p.lElbow : p.rElbow;
            side.set(ep[0], ep[1], ep[2]).applyQuaternion(tq);
            solveIK(sh, tgt, UPPER_ARM, FOREARM, side, elbow, hand);
            placeLimb(upper, sh, elbow);
            placeLimb(fore, elbow, hand);
            elbowCap.position.copy(elbow);
            glove.position.copy(hand);
            glove.quaternion.copy(fore.quaternion);
            // Hand shape (glove: fingers +y, palm -z). With HandAim on, the
            // glove turns so the fingers point along Fingers and the palm faces
            // Palm: in board space on a grabbing hand (so it can wrap round an
            // edge), in body (torso) space on a free hand, blended by the grab.
            const L = sideZ < 0, aimW = L ? p.lHandAim : p.rHandAim;
            if (aimW > 0) {
                const fing = L ? p.lFingers : p.rFingers, palm = L ? p.lPalm : p.rPalm;
                const qBody = this._handBasis(fing, palm, tq, this._qa || (this._qa = new THREE.Quaternion()));
                if (grabWeight > 0) qBody.slerp(this._handBasis(fing, palm, this.board.quaternion, this._q), grabWeight);
                glove.quaternion.slerp(qBody, aimW);
            }
            // In a spin: palm to his chest, knuckles in line with the forearm.
            const fist = (this._wrapW || 0) * (1 - Math.min(1, grabWeight * 4));
            if (fist > 0.005) {
                const f = this._ff || (this._ff = [0, 0, 0]), l = tmp.subVectors(hand, elbow).applyQuaternion((this._lq || (this._lq = new THREE.Quaternion())).copy(tq).invert());
                l.normalize(); f[0] = l.x - 0.3; f[1] = l.y; f[2] = l.z;
                glove.quaternion.slerp(this._handBasis(f, FIST_PALM, tq, this._qa || (this._qa = new THREE.Quaternion())), Math.min(1, fist * 1.5));
            }
            const curl = L ? p.lCurl : p.rCurl;
            for (const f of glove.userData.fingers || []) f.rotation.x = -curl;
        }
    }
}
