import * as THREE from 'three';

// Rider rig. Everything lives in the root's local space:
//   board long axis = Z (nose toward -Z, the travel direction),
//   rider faces +X (toeside), regular stance: left foot forward at -Z.
// Each frame a pose (plain numbers) is blended toward a target pose, then
// legs and arms are solved with two-bone IK so the feet stay in the bindings
// and a grabbing hand stays on the board edge no matter how hard it's tweaked.

const UP = new THREE.Vector3(0, 1, 0);
const THIGH = 0.46, SHIN = 0.46, UPPER_ARM = 0.33, FOREARM = 0.32, SPINE = 0.52;
const STANCE = 0.27;

const COLORS = {
    jacket: 0xe8532b, panel: 0x8a8f99, pants: 0x17181c, glove: 0x111111,
    skin: 0xe0b48f, hair: 0x5b3a1f, hairDark: 0x3f2814, beanie: 0x141414, goggle: 0xf2e019, board: 0xf3f1ea,
    boardGraphic: 0x1c1c1c, binding: 0x222428, boot: 0x2b2d33,
};

const mat = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
// Cloth and skin: smooth shading so limbs read as soft fabric, not tin pipes.
const soft = c => new THREE.MeshLambertMaterial({ color: c });

// Secondary motion: each body part chases the posed target on its own damped
// spring ([frequency Hz, damping ratio]). Hips react first, the torso a beat
// later, head and hands last with a little overshoot. That overlap is what
// keeps the rider from moving like one rigid block.
const SPRINGS = {
    hip: [4.2, 0.5], torso: [3.0, 0.42], twist: [2.6, 0.4], head: [2.4, 0.42],
    lHand: [1.9, 0.34], rHand: [2.0, 0.36],
};

// The board: one piece with a slight sidecut and round nose and tail that
// curve up off the snow. Built as a grid so the kick bends smoothly.
// z0..z1 picks a section along the length (a snapped half uses one side).
export const BOARD_HALF_LEN = 0.8;
const BOARD_T = 0.035;
function boardHalfWidth(z) {
    const a = Math.abs(z), tip = 0.64, L = BOARD_HALF_LEN;
    const w = 0.135 - 0.008 * Math.cos(Math.PI * Math.min(a, tip) / (2 * tip));   // sidecut: waist a touch narrower
    if (a <= tip) return w;
    const u = Math.min(1, (a - tip) / (L - tip));
    return w * Math.pow(Math.max(0, 1 - u ** 2.6), 1 / 2.6);                      // blunt round tip
}
function boardKick(z) {
    const u = Math.max(0, (Math.abs(z) - 0.56) / (BOARD_HALF_LEN - 0.56));
    return 0.12 * u * u;
}
export function boardGeometry(z0 = -BOARD_HALF_LEN, z1 = BOARD_HALF_LEN) {
    const N = Math.max(4, Math.round((z1 - z0) / 0.02)), M = 8;
    const pos = [], idx = [];
    // Rows along z; each row: M+1 top vertices, then M+1 bottom vertices.
    for (let i = 0; i <= N; i++) {
        const z = z0 + (z1 - z0) * i / N;
        const w = boardHalfWidth(z), y = boardKick(z);
        for (const side of [1, -1]) {
            for (let j = 0; j <= M; j++) pos.push(-w + 2 * w * j / M, y + side * BOARD_T / 2, z);
        }
    }
    const R = 2 * (M + 1), top = (i, j) => i * R + j, bot = (i, j) => i * R + M + 1 + j;
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < M; j++) {
            idx.push(top(i, j), top(i + 1, j), top(i, j + 1), top(i, j + 1), top(i + 1, j), top(i + 1, j + 1));
            idx.push(bot(i, j), bot(i, j + 1), bot(i + 1, j), bot(i, j + 1), bot(i + 1, j + 1), bot(i + 1, j));
        }
        // Edges: toe side (j = M) and heel side (j = 0).
        idx.push(top(i, M), top(i + 1, M), bot(i, M), bot(i, M), top(i + 1, M), bot(i + 1, M));
        idx.push(top(i, 0), bot(i, 0), top(i + 1, 0), bot(i, 0), bot(i + 1, 0), top(i + 1, 0));
    }
    // Close the ends (only matters for a snapped half: a round tip has zero width).
    for (const [i, flip] of [[0, false], [N, true]]) {
        for (let j = 0; j < M; j++) {
            const a = top(i, j), b = top(i, j + 1), c = bot(i, j), d = bot(i, j + 1);
            if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

// Base graphic, 90s style: "Moze" in a big slanted brush script, hot pink,
// running down the board, with a long swoosh that sweeps up under it from
// the tail end and trails off past the last letter.
const BASE_PINK = '#e8197d', BASE_INK = '#7a0c3f';
function baseTexture() {
    const W = 1024, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');

    // The swoosh: a tapered stroke, thin at the start, fat in the middle,
    // thinning to a point at the far end.
    const swoosh = (grow) => {
        const pts = [];
        for (let i = 0; i <= 64; i++) {
            const t = i / 64;
            const x = 8 + t * 1010;
            const y = 236 - 150 * t * t + 22 * Math.sin(t * Math.PI);
            const w = (3 + 18 * Math.sin(Math.PI * Math.pow(t, 0.7))) + grow;
            pts.push([x, y, w]);
        }
        g.beginPath();
        pts.forEach(([x, y, w], i) => i ? g.lineTo(x, y - w / 2) : g.moveTo(x, y - w / 2));
        for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], pts[i][1] + pts[i][2] / 2);
        g.closePath();
        g.fill();
    };

    const word = 'Moze';
    const font = '260px "Brush Script MT", "Segoe Script", "Snell Roundhand", cursive';
    g.font = font;
    g.textBaseline = 'alphabetic';
    const tw = g.measureText(word).width;
    const sx = 950 / tw;
    const text = (stroke) => {
        g.save();
        g.translate(14, 196);
        g.transform(1, 0, -0.22, 1, 0, 0);   // extra slant
        g.scale(sx, 1);
        g.font = font;
        if (stroke) g.strokeText(word, 0, 0); else g.fillText(word, 0, 0);
        g.restore();
    };

    g.lineJoin = 'round';
    // Thin dark outline under everything, then the pink on top. Keep the
    // strokes light so the counters (the hole in the o) stay open.
    g.fillStyle = BASE_INK; g.strokeStyle = BASE_INK;
    swoosh(5);
    g.lineWidth = 7; text(true);
    g.fillStyle = BASE_PINK; g.strokeStyle = BASE_PINK;
    swoosh(0);
    g.lineWidth = 1.5; text(true); text(false);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
}

// --------------------------------------------------------------- poses
// v3 arrays are [x, y, z]; rotations are Euler [x, y, z] radians.
export const POSES = {
    ride: {
        hip: [0.03, 0.80, 0], torso: [0, 0.35, -0.14], head: [0, 0.95, -0.15],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.22, 0.86, -0.52], rHand: [0.16, 0.74, 0.48],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.35, 0],
    },
    crouch: {
        hip: [0.08, 0.56, 0], torso: [0, 0.3, -0.42], head: [0, 0.9, -0.05],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.38, 0.55, -0.42], rHand: [0.3, 0.5, 0.42],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.35, 0],
    },
    tuck: {
        hip: [0.06, 0.58, 0.02], torso: [0, 0.75, -0.5], head: [0, 1.05, 0.05],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.32, 0.6, -0.5], rHand: [0.32, 0.58, -0.25],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.2, -0.2],
    },
    brake: {
        hip: [-0.08, 0.66, 0], torso: [0, 0.1, 0.22], head: [0, 0.9, -0.2],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.05, 0.85, -0.55], rHand: [0.0, 0.8, 0.55],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.3, 0],
    },
    air: {
        hip: [0.02, 0.70, 0], torso: [0, 0.3, -0.1], head: [0, 1.0, -0.3],
        board: [0, 0.05, 0], boardRot: [0, 0, 0],
        lHand: [0.1, 1.08, -0.72], rHand: [0.05, 1.02, 0.72],
        lGrab: 0, grabPt: [-0.13, 0.05, -0.1], knee: [1, 0.45, 0],
    },
    // Hand on the heel edge, knees up, board starting to come up behind.
    methodGrab: {
        hip: [0.1, 0.84, 0], torso: [0, 0.25, 0.15], head: [0, 0.9, -0.55],
        board: [-0.22, 0.5, 0], boardRot: [0.08, 0, -0.75],
        lHand: [0, 0.7, -0.2], rHand: [-0.05, 1.6, 0.6],
        lGrab: 1, grabPt: [-0.13, 0.04, -0.08], knee: [1, -0.2, 0],
    },
    // Method in full extension (reference: a regular rider fully sprawled
    // out): one long line from fingertips to feet — torso fairly upright
    // (~22° back), both legs opened out and swung way back behind (front knee
    // ~55°, back leg ~94% straight), board trailing behind, grab arm straight
    // to the heel edge just in front of the front foot, free arm straight up
    // to the sky. Knees track over the toes. Solved with tools/solve-pose.mjs.
    methodTweak: {
        hip: [0.16, 0.86, 0], torso: [0, 0, 0.39], twist: 0.03, head: [0.15, -0.9, -0.3],
        board: [-0.71, 0.97, -0.24], boardRot: [1.21, -0.2, -1.61],
        lHand: [0, 0.7, -0.2], rHand: [-0.04, 1.86, 0.19],
        lGrab: 1, grabPt: [-0.13, 0.04, -0.38], knee: [1, 0.15, 0], kneeBoard: 1,
    },
    // Indy, rebuilt simple (2026-12-05, after the cranked versions looked
    // bad): a plain classic indy close to the air pose. Board level under the
    // feet, both knees bent over the toes, front knee splayed toward the nose
    // so the chest can fold down to the board without hitting it, back hand
    // on the toe edge just in front of the back boot with the arm coming down
    // OUTSIDE the back leg, front arm out over the nose. Knees stay above the
    // deck and clear of the chest. Hand-posed in the ?pose viewer.
    indyGrab: {
        hip: [0.02, 0.86, 0], torso: [0.25, 0, -0.6], twist: 0.4, head: [0, 0.3, -0.3],
        board: [0.15, 0.5, 0.08], boardRot: [0.1, 0, 0.25],
        lHand: [0.35, 1.35, -0.75], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, rGrabPt: [0.13, 0.04, 0.17], knee: [1, 0.35, 0], kneeBoard: 1, kneeSplay: [0.6, -0.2], rElbow: [0.3, -0.5, 1],
    },
    // Held: front leg boned out straight (~94%), pushing the board down and
    // out below him (nose ~6° down), back knee still bent with the arm around
    // the outside. To reach the board he leans toward the tail and twists into
    // the grab hand; front arm lifts. Found with a search in the ?pose viewer
    // against the live rig (hand on board, knees clear of deck and chest).
    indyTweak: {
        hip: [0.02, 0.86, 0], torso: [0.42, 0, -0.76], twist: 0.88, head: [0, 0.3, -0.3],
        board: [0.61, 0.4, -0.18], boardRot: [-0.1, -0.16, 0.65],
        lHand: [0.3, 1.6, -0.7], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, rGrabPt: [0.13, 0.04, 0.17], knee: [1, 0.35, 0], kneeBoard: 1, kneeSplay: [0.6, -0.2], rElbow: [0.3, -0.5, 1],
    },
    // Tail grab (replaced the stalefish on K, 2026-12-05): back hand clamps
    // the very tip of the tail, thumb on top and fingers under (the grab point
    // sits right at the tip edge, arm coming in from above and along the
    // board, never through it), knees bent over the toes, leaning a little toward the tail to
    // reach it, front arm out over the nose. Posed against the live rig in
    // the ?pose viewer (hand on the tail, knees clear of deck, chest and arm).
    tailGrab: {
        hip: [0.02, 0.86, 0], torso: [0.5, 0, -0.43], twist: -0.01, head: [0, 0.3, -0.3],
        board: [0.37, 0.43, 0.01], boardRot: [-0.12, -0.14, -0.1],
        lHand: [0.3, 1.5, -0.75], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, rGrabPt: [0, 0.12, 0.81], knee: [1, 0.35, 0], kneeBoard: 1,
    },
    // Held: the board twists ~45° back (tail swung behind him, nose out in
    // front), not cranked further; front arm lifts a little.
    tailTweak: {
        hip: [0.02, 0.86, 0], torso: [0.66, 0, -0.29], twist: -0.25, head: [0, 0.3, -0.3],
        board: [0.27, 0.46, 0.27], boardRot: [-0.21, -0.76, -0.31],
        lHand: [0.3, 1.6, -0.7], rHand: [0.3, 0.6, 0.1],
        rGrab: 1, rGrabPt: [0, 0.12, 0.81], knee: [1, 0.35, 0], kneeBoard: 1,
    },
    // Stiffy (reference: 90s rider in pink and neon yellow): both legs locked
    // straight out in front, heels pushing down and the toe edge pulled up
    // toward the chest, so the board rolls up on edge, base out, nose high.
    // Front hand on the toe edge by the front binding, back arm flung up and
    // back to counter. Solved with tools/solve-pose.mjs.
    stiffyGrab: {
        hip: [0.02, 0.98, 0], torso: [-0.3, 0, -0.59], twist: -0.2, head: [0, 0.4, 0.25],
        board: [0.65, 0.8, -0.68], boardRot: [0.49, 0.39, 0.81],
        lHand: [0.6, 0.9, -0.5], rHand: [0.41, 1.99, 0.26],
        lGrab: 1, grabPt: [0.13, 0.04, -0.1], knee: [1, 0.2, 0], kneeBoard: 1, lElbow: [0.6, -0.4, -0.7],
    },
    // Held: legs locked dead straight, board yanked further up on edge.
    stiffyTweak: {
        hip: [0.02, 0.98, 0], torso: [-0.21, 0, -0.57], twist: -0.16, head: [0, 0.4, 0.25],
        board: [0.72, 0.87, -0.68], boardRot: [0.66, 0.29, 1.12],
        lHand: [0.6, 0.9, -0.5], rHand: [0.48, 1.98, 0.24],
        lGrab: 1, grabPt: [0.13, 0.04, -0.1], knee: [1, 0.2, 0], kneeBoard: 1, lElbow: [0.6, -0.4, -0.7],
    },
    // Balled up for flips.
    flipTuck: {
        hip: [0.04, 0.72, 0], torso: [0, 0.2, -0.5], head: [0, 0.8, -0.4],
        board: [0, 0.32, 0], boardRot: [0, 0, 0],
        lHand: [0.4, 0.8, -0.3], rHand: [0.4, 0.8, 0.3],
        knee: [1, 0.6, 0],
    },
    // Locked in on a rail: arms out for balance.
    slide: {
        hip: [0.02, 0.76, 0], torso: [0, 0.6, -0.15], head: [0, 1.1, -0.2],
        board: [0, 0, 0], boardRot: [0, 0, 0],
        lHand: [0.1, 1.15, -0.85], rHand: [0.1, 1.15, 0.85],
        knee: [1, 0.35, 0],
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
    stiffy: ['stiffyGrab', 'stiffyTweak'],
};

export function clonePose(p) {
    const o = {};
    for (const k in p) o[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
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
function limbMesh(r1, r2, color, sides = 10) {
    const g = new THREE.CylinderGeometry(r1, r2, 1, sides).translate(0, 0.5, 0);
    return new THREE.Mesh(g, soft(color));
}

// An elliptical, tapered tube for the jacket: depth (x) / width (z) at the
// bottom and top, so shoulders are broad and the waist is narrower.
function jacketTube(h, bx, bz, tx, tz, color, y0 = 0) {
    const g = new THREE.CylinderGeometry(1, 1, h, 12, 2);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
        const t = (a.getY(i) + h / 2) / h;
        a.setX(i, a.getX(i) * (bx + (tx - bx) * t));
        a.setZ(i, a.getZ(i) * (bz + (tz - bz) * t));
        a.setY(i, a.getY(i) + h / 2 + y0);
    }
    g.computeVertexNormals();
    return new THREE.Mesh(g, soft(color));
}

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
    constructor() {
        this.root = new THREE.Group();
        // Everything hangs off `rig` so the whole rider can be mirrored for
        // a goofy stance (right foot forward) without touching the poses.
        this.rig = new THREE.Group();
        this.root.add(this.rig);
        this.pose = clonePose(POSES.ride);

        // Board + bindings + boots: rigid group that the pose moves around.
        this.board = new THREE.Group();
        const deck = new THREE.Mesh(boardGeometry(), mat(COLORS.board));
        const graphic = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.01, 0.16), mat(COLORS.boardGraphic));
        graphic.position.set(0, 0.022, -0.45);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.01, 0.3), mat(0xd8261e));
        stripe.position.set(0.05, 0.022, 0.42);
        this.board.add(deck, graphic, stripe);
        // Base graphic, facing out of the base and running along the board
        // with the tops of the letters toward the heel edge: that edge is up
        // when you grab a method, so the name reads upright for a goofy rider.
        // setGoofy() keeps it from reading mirrored.
        this.baseLabel = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.26), new THREE.MeshLambertMaterial({ map: baseTexture(), transparent: true }));
        this.baseLabel.position.y = -0.0185;
        this.baseLabel.rotation.set(Math.PI / 2, 0, Math.PI / 2);
        this.board.add(this.baseLabel);
        for (const z of [-STANCE, STANCE]) {
            const binding = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.13), mat(COLORS.binding));
            binding.position.set(0, 0.04, z);
            const boot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.13, 0.12), mat(COLORS.boot));
            boot.position.set(0.02, 0.1, z);
            binding.rotation.y = boot.rotation.y = z < 0 ? -0.25 : 0.2;
            this.board.add(binding);
            // Boots live on the rig, not the board, so they can step out of
            // the bindings (pose.free); update() puts them on the feet.
            this.rig.add(boot);
            (this.boots ||= []).push(boot);
        }
        this.rig.add(this.board);

        const pants = COLORS.pants, jacket = COLORS.jacket;
        this.parts = {
            // Baggy 90s pants: fitted at the waist, then straight wide legs
            // that stack over the boots.
            lThigh: limbMesh(0.125, 0.095, pants, 8), lShin: limbMesh(0.14, 0.125, pants, 8),
            rThigh: limbMesh(0.125, 0.095, pants, 8), rShin: limbMesh(0.14, 0.125, pants, 8),
            lUpper: limbMesh(0.055, 0.058, jacket), lFore: limbMesh(0.048, 0.052, jacket),
            rUpper: limbMesh(0.055, 0.058, jacket), rFore: limbMesh(0.048, 0.052, jacket),
        };
        for (const k in this.parts) this.rig.add(this.parts[k]);
        // Fill the knee so wide legs don't show a gap when they bend.
        const kneeGeo = new THREE.SphereGeometry(0.127, 12, 8);
        this.lKnee = new THREE.Mesh(kneeGeo, soft(pants));
        this.rKnee = new THREE.Mesh(kneeGeo, soft(pants));
        // Elbows: fill the bend so arms flex instead of hinging like pipes.
        const elbowGeo = new THREE.SphereGeometry(0.054, 10, 6);
        this.lElbowCap = new THREE.Mesh(elbowGeo, soft(COLORS.jacket));
        this.rElbowCap = new THREE.Mesh(elbowGeo, soft(COLORS.jacket));
        this.rig.add(this.lElbowCap, this.rElbowCap);
        this.rig.add(this.lKnee, this.rKnee);

        this.lGlove = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.09), mat(COLORS.glove));
        this.rGlove = this.lGlove.clone();
        this.rig.add(this.lGlove, this.rGlove);

        // Torso: three segments so the spine can bend and twist. The pelvis
        // follows the torso frame only partly (it stays square to the board),
        // the waist most of the way, and the chest fully, so a spin wind-up or
        // a counter-rotated carve shows as a twist through the body.
        this.torso = new THREE.Group();          // chest: full torso frame
        this.waist = new THREE.Group();          // ~70% of it
        this.pelvisG = new THREE.Group();        // ~40% of it
        const chest = jacketTube(SPINE * 0.62, 0.12, 0.165, 0.125, 0.2, jacket, SPINE * 0.3);
        const panel = jacketTube(0.17, 0.127, 0.198, 0.128, 0.203, COLORS.panel, SPINE * 0.56);
        const collar = jacketTube(0.07, 0.1, 0.12, 0.075, 0.085, jacket, SPINE - 0.03);
        this.torso.add(chest, panel, collar);
        // Baggy 90s jacket: the hem flares out over the pants.
        const belly = jacketTube(SPINE * 0.42, 0.14, 0.2, 0.12, 0.17, jacket, 0.02);
        this.waist.add(belly);
        const pelvis = jacketTube(0.17, 0.125, 0.19, 0.12, 0.18, pants, -0.1);
        this.pelvisG.add(pelvis);
        this.rig.add(this.torso, this.waist, this.pelvisG);

        this.head = new THREE.Group();
        const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.115, 0), mat(COLORS.skin));
        const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.125, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(COLORS.beanie));
        beanie.position.y = 0.02;
        const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.2), mat(COLORS.goggle));
        goggles.position.set(0.095, 0.01, 0);
        const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.122, 0.035, 8), mat(0x111111));
        strap.position.y = 0.01;
        this.head.add(skull, beanie, strap, goggles);
        // Grunge hair: shaggy brown chunks hanging out from under the back of
        // the beanie to about the neck, uneven ends, nothing framing the face.
        // A cap of hair under the beanie shows if the beanie gets knocked off.
        const hair = new THREE.Group();
        const hairMat = [mat(COLORS.hair), mat(COLORS.hairDark)];
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.117, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat[0]);
        cap.position.set(-0.008, 0.012, 0);
        hair.add(cap);
        // [angle round the head (0 = face, PI = back), length, width, flare, splay]
        // Uneven, piecey and flicking out at the ends: grunge, not a bob.
        const strands = [
            [2.15, 0.09, 0.035, 0.45, 0.2], [2.4, 0.14, 0.04, 0.3, -0.1], [2.62, 0.11, 0.035, 0.42, 0.15],
            [2.85, 0.16, 0.042, 0.28, -0.12], [3.05, 0.12, 0.038, 0.4, 0.1], [3.25, 0.17, 0.04, 0.25, -0.05],
            [3.45, 0.11, 0.036, 0.45, 0.18], [3.67, 0.15, 0.042, 0.3, -0.15], [3.9, 0.1, 0.035, 0.42, 0.12],
            [4.12, 0.13, 0.038, 0.35, -0.2],
            [2.75, 0.1, 0.04, 0.15, 0.05], [3.35, 0.12, 0.045, 0.12, -0.05],
        ];
        strands.forEach(([a, l, w, flare, splay], i) => {
            const chunk = new THREE.Mesh(new THREE.BoxGeometry(0.02, l + 0.035, w).translate(0, -(l + 0.035) / 2, 0), hairMat[i % 3 === 1 ? 1 : 0]);
            const r = i >= 10 ? 0.095 : 0.106;                               // a second layer just inside
            chunk.position.set(Math.cos(a) * r, 0.03, Math.sin(a) * r);       // roots tucked under the beanie
            chunk.rotation.y = -a;                                           // face outward
            chunk.rotateZ(flare);                                            // flick out
            chunk.rotateX(splay);                                            // messy
            hair.add(chunk);
        });
        this.head.add(hair);
        // Gear that can come off in a crash (see Debris).
        this.gogglesSet = new THREE.Group();
        this.head.remove(strap, goggles);
        this.gogglesSet.add(strap, goggles);
        this.head.add(this.gogglesSet);
        this.gear = { beanie, goggles: this.gogglesSet, lGlove: this.lGlove, rGlove: this.rGlove, board: this.board };
        this.rig.add(this.head);
        // Bridges the collar and the skull so the head never floats.
        this.neck = limbMesh(0.05, 0.062, COLORS.skin, 7);
        this.rig.add(this.neck);

        for (const o of this.rig.children) o.traverse(m => { m.castShadow = false; });
        this.goofy = false;

        // Scratch vectors.
        this._v = Array.from({ length: 16 }, () => new THREE.Vector3());
        this._q = new THREE.Quaternion();
        this._e = new THREE.Euler();
        this._m = new THREE.Matrix4();
        this.flail = 0;

        // Secondary motion state. `motion` is filled in by the player each
        // frame (ground contact, spin rate, ollie charge, steer).
        this.motion = { ground: 0, spinVel: 0, charge: 0, steer: 0 };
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
        const root = this.root;
        root.updateMatrixWorld();
        const pos = root.position;
        if (p.rag > 0.5 || !(dt > 0) || dt > 0.25) {
            // Ragdoll owns the body, or time jumped: no springs this frame.
            for (const k in p) s[k] = Array.isArray(p[k]) ? p[k].slice() : p[k];
            for (const k in this._springV) this._springV[k].fill(0);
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
        // Carve angulation: sink the hips, fold at the waist against the lean,
        // and edge the board harder than the body leans.
        const ax = Math.abs(ux);
        t.hip[1] -= Math.min(0.24, ax * 0.8);
        t.hip[0] -= ux * 0.2;
        t.torso[2] -= ux * 1.35;
        t.boardRot[2] += ux * 0.45;
        // Arms come out for balance in a carve: the leading arm reaches out
        // over the nose and the inside of the turn, the back arm drops
        // toward the snow on the inside.
        t.lHand[1] += ax * 0.2; t.lHand[0] -= ux * 0.5; t.lHand[2] -= ax * 0.25;
        t.rHand[1] -= ax * 0.45; t.rHand[0] -= ux * 0.6; t.rHand[2] += ax * 0.1;
        // Never perfectly still while riding: chatter from the snow scales
        // with speed, arms drift, the head bobs a touch.
        const sp = Math.min(1, this._vel.length() / 18) * g;
        t.hip[1] += (Math.sin(time * 23.1) + Math.sin(time * 31.7 + 1.3)) * 0.008 * sp;
        t.torso[0] += Math.sin(time * 1.9) * 0.04 * g;
        t.head[2] += Math.sin(time * 2.3 + 0.7) * 0.05 * g;
        t.lHand[0] += Math.sin(time * 1.3) * 0.09 * g; t.lHand[1] += Math.sin(time * 1.7 + 1) * 0.07 * g;
        t.rHand[0] += Math.sin(time * 1.1 + 2) * 0.09 * g; t.rHand[1] += Math.sin(time * 1.5 + 3) * 0.07 * g;
        // Shoulders lead spins; wind up the other way while loading an ollie.
        const mir = this.goofy ? -1 : 1;
        const lead = THREE.MathUtils.clamp(m.spinVel * 0.12, -0.6, 0.6) * (1 - g);
        const wind = -m.steer * m.charge * 0.55 * g;
        // On snow the shoulders turn into the carve before the board does.
        const steerTwist = m.steer * 0.32 * g * (1 - m.charge);
        t.twist += (lead + wind + steerTwist) * mir;
        // Head keeps looking where we're going, a little ahead of the body.
        t.head[1] += lead * mir * 0.6;

        // External pushes from the root's acceleration (inertia).
        const e = this._ext;
        e.hip[0] = -acc.x * 1.6; e.hip[1] = -acc.y * 5.0; e.hip[2] = -acc.z * 1.6;
        e.torso[0] = -acc.z * 3.5; e.torso[1] = 0; e.torso[2] = acc.x * 3.5 - acc.y * 2.6;
        e.head[0] = -acc.z * 2.5; e.head[1] = 0; e.head[2] = acc.x * 2.0 - acc.y * 2.2;
        for (const h of ['lHand', 'rHand']) { e[h][0] = -acc.x * 1.2; e[h][1] = -acc.y * 1.4; e[h][2] = -acc.z * 1.2; }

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
            const w = 2 * Math.PI * f, w2 = w * w, c = 2 * z * w;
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
        return s;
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
        this.baseLabel.scale.x = goofy ? -1 : 1;   // un-mirror the lettering
    }

    // Blend toward a target pose; rate is 1/seconds.
    blendTo(target, rate, dt) {
        blendPose(this.pose, this.pose, target, 1 - Math.exp(-rate * dt));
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
        this.torso.position.copy(hip);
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
        this.waist.position.copy(hip);
        this.waist.quaternion.copy(I).slerp(tq, rag ? 1 : 0.7);
        this.pelvisG.position.copy(hip);
        this.pelvisG.quaternion.copy(I).slerp(tq, rag ? 1 : 0.4);
        const pq = this.pelvisG.quaternion;

        // Legs: hip joints -> ankles on the bindings.
        // Knee direction: in root space, or (kneeLocal = 1) relative to the
        // pelvis, so knees still point over the toes when the body twists.
        pole.set(p.knee[0], p.knee[1], p.knee[2]).normalize();
        if (p.kneeLocal > 0) pole.lerp(tmp.copy(pole).applyQuaternion(tq), p.kneeLocal).normalize();
        // Or (kneeBoard = 1) along the board's toe edge: the feet are strapped
        // in, so knees track over the toes however the board is cranked.
        if (p.kneeBoard > 0) pole.lerp(tmp.set(p.knee[0], p.knee[1], p.knee[2]).normalize().applyQuaternion(this.board.quaternion), p.kneeBoard).normalize();
        // kneeSplay [front, back] spreads a knee along the board (front knee
        // toward the nose, back knee toward the tail) so a deep tuck folds the
        // chest down between them instead of through them.
        const legPole = this._v[13];
        for (const [sideZ, thigh, shin, kneeCap] of [[-1, this.parts.lThigh, this.parts.lShin, this.lKnee], [1, this.parts.rThigh, this.parts.rShin, this.rKnee]]) {
            legPole.copy(pole);
            const spl = p.kneeSplay[sideZ < 0 ? 0 : 1];
            if (spl) legPole.add(tmp.set(0, 0, sideZ * spl).applyQuaternion(this.board.quaternion)).normalize();
            const j = tmp.set(0, -0.02, 0.11 * sideZ).applyQuaternion(pq).add(hip);
            foot.set(0, 0.12, STANCE * sideZ).applyMatrix4(this.board.matrix);
            const boot = this.boots[sideZ < 0 ? 0 : 1], by = sideZ < 0 ? -0.25 : 0.2;
            boot.position.set(0.02, 0.1, STANCE * sideZ).applyMatrix4(this.board.matrix);
            boot.quaternion.copy(this.board.quaternion).multiply(this._q.setFromAxisAngle(UP, by));
            if (p.free > 0) {
                const f = sideZ < 0 ? p.lFoot : p.rFoot, k = Math.min(1, p.free);
                foot.lerp(grabW.set(f[0], f[1], f[2]), k);
                boot.position.lerp(grabW.set(f[0] + 0.03, f[1] - 0.02, f[2]), k);
                boot.quaternion.slerp(this._q.setFromAxisAngle(UP, by), k);
            }
            solveIK(j, foot, THIGH, SHIN, legPole, knee, jEnd);
            placeLimb(thigh, j, knee);
            placeLimb(shin, knee, jEnd);
            kneeCap.position.copy(knee);
        }

        // Head.
        neck.set(0, SPINE + 0.04, 0).applyQuaternion(tq).add(hip);
        if (rag) {
            this.head.quaternion.set(p.headQ[0], p.headQ[1], p.headQ[2], p.headQ[3]).normalize();
            this.head.position.copy(neck).add(tmp.set(0, 0.13, 0).applyQuaternion(this.head.quaternion));
        } else {
            this.head.position.copy(neck).add(tmp.set(0, 0.13, 0).applyQuaternion(tq));
            this._e.set(p.head[0], p.head[1], p.head[2], 'YZX');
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
                grabW.set(grabPt[0], grabPt[1], grabPt[2]).applyMatrix4(this.board.matrix);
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
        }
    }
}
