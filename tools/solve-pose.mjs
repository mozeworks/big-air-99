// Solves rider poses against reference-photo targets using the same geometry
// and two-bone IK as src/rider.js, so legs really extend, knees bend over the
// toes and grab hands really reach the board.
//   node tools/solve-pose.mjs methodTweak
//   node tools/solve-pose.mjs indyGrab
// Prints a pose object to paste into POSES, plus the measured angles.
// Poses are designed regular (left foot forward); goofy mirrors them.

const THIGH = 0.46, SHIN = 0.46, UA = 0.33, FA = 0.32, ARM = UA + FA, SPINE = 0.52, STANCE = 0.27;

const rx = a => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const ry = a => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
const rz = a => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
const mul = (A, B) => A.map((r, i) => B[0].map((_, j) => r.reduce((s, _, k) => s + A[i][k] * B[k][j], 0)));
const app = (M, v) => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const scale = (a, s) => a.map(x => x * s);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const len = a => Math.hypot(...a);
const norm = a => scale(a, 1 / (len(a) || 1));
const deg = r => Math.round(r * 57.3);

function ik(a, target, l1, l2, pole) {
    let dir = sub(target, a);
    let d = len(dir); dir = scale(dir, 1 / (d || 1));
    d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const p = norm(sub(pole, scale(dir, dot(pole, dir))));
    return add(add(a, scale(dir, l1 * cosA)), scale(p, l1 * sinA));
}
const segDist = (p, a, b) => {
    const ab = sub(b, a);
    const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
    return len(sub(p, add(a, scale(ab, t))));
};

// x = [torsoX, twist, torsoZ, boardX, boardY, boardZ, boardRotX, boardRotY, boardRotZ]
function measure(x, cfg) {
    const [tx, twist, tz, bx, by, bz, brx, bry, brz] = x;
    const B = mul(mul(rx(brx), ry(bry)), rz(brz));          // Euler XYZ, like the board
    const T = mul(mul(rz(tz), rx(tx)), ry(twist));           // Euler YZX (y = 0) + spine twist
    const hip = cfg.hip;
    const bp = v => add(app(B, v), [bx, by, bz]), tp = v => add(app(T, v), hip);
    const up = app(T, [0, 1, 0]), fwd = app(T, [1, 0, 0]);
    const fFoot = bp([0, 0.12, -STANCE]), bFoot = bp([0, 0.12, STANCE]);
    const fHip = tp([0, -0.02, -0.11]), bHip = tp([0, -0.02, 0.11]);
    const fSh = tp([0, SPINE - 0.06, -0.2]), bSh = tp([0, SPINE - 0.06, 0.2]);
    const pole = norm(app(B, cfg.knee));                     // kneeBoard: knees over the toes
    const fKnee = ik(fHip, fFoot, THIGH, SHIN, pole), bKnee = ik(bHip, bFoot, THIGH, SHIN, pole);
    const leg = (h, k, f) => {
        const thigh = norm(sub(k, h)), shin = norm(sub(f, k));
        return {
            ext: len(sub(f, h)) / (THIGH + SHIN),
            bend: Math.acos(Math.max(-1, Math.min(1, dot(thigh, shin)))),   // 0 = straight
            overToes: dot(sub(k, scale(add(h, f), 0.5)), pole),             // knee out over the toes
            hipSwing: dot(thigh, fwd),                                      // < 0 = thigh behind the body
        };
    };
    // The grabbing arm, with the rig's elbow pole.
    const grabSide = cfg.hand === 'front' ? -1 : 1;
    const sh = grabSide < 0 ? fSh : bSh;
    const grab = bp(cfg.grabPt);
    const elbow = ik(sh, grab, UA, FA, app(T, cfg.elbow || [-0.2, -1, 0.5 * grabSide]));
    const hipToTail = len(sub(bp([0, 0, STANCE + 0.25]), hip));          // butt clearance from the tail
    const armClear = Math.min(...[fKnee, bKnee].map(k => Math.min(segDist(k, sh, elbow), segDist(k, elbow, grab))));
    // Where the arm sits along the board (board-local z; back binding at +STANCE).
    // A proper indy arm stays outside the back leg (z beyond the back knee) and
    // only wraps in around the ankle to the toe edge — never between the knees.
    const Bt = B[0].map((_, i) => B.map(r => r[i]));
    const localZ = v => app(Bt, sub(v, [bx, by, bz]))[2];
    const elbowZ = localZ(elbow), foreZ = localZ(scale(add(elbow, grab), 0.5)), backKneeZ = localZ(bKnee);
    const center = [bx, by, bz], chest = tp([0, SPINE * 0.6, 0]);
    return {
        f: leg(fHip, fKnee, fFoot), b: leg(bHip, bKnee, bFoot),
        reach: len(sub(grab, sh)) / ARM, armClear, elbowZ, foreZ, backKneeZ, hipToTail, elbowP: elbow,
        backKneeUp: bKnee[1] - hip[1],                                          // + = back knee pulled up toward the chest
        boardUpX: app(B, [0, 1, 0])[0],                                         // + = topsheet turned toward the toe side
        // Grab arm in front of (toe side of) the back knee, not between the legs.
        armInFront: Math.min(elbow[0], scale(add(elbow, grab), 0.5)[0]) - bKnee[0],
        arch: Math.atan2(-up[0], up[1]),                                       // + = leaning back
        boardTilt: Math.acos(Math.max(-1, Math.min(1, app(B, [0, 1, 0])[1]))), // 0 = flat
        noseUp: Math.asin(app(B, [0, 0, -1])[1]),
        noseZ: app(B, [0, 0, -1])[2],                                          // -1 = nose pointing forward (-Z)
        boardFwd: dot(sub(center, hip), fwd),                                  // < 0 = behind the back
        boardHigh: center[1] - hip[1],
        clear: Math.min(len(sub(center, chest)), len(sub(center, hip))),
        T, up, fwd, fSh, bSh, twist,
    };
}

const sq = v => v * v, over = (v, lim) => Math.max(0, v - lim), under = (v, lim) => Math.max(0, lim - v);
const D = Math.PI / 180;

function stiffy({ ext, tilt, noseUp, high, arch, armUp, fwd }) {
    return {
        hip: [0.02, 0.98, 0], knee: [1, 0.2, 0], hand: 'front', grabPt: [0.13, 0.04, -0.1],
        elbow: [0.6, -0.4, -0.7],                                             // grab elbow bows out over the nose side
        start: [0, 0, -0.4, 0.6, 0.9, -0.2, 0.6, 0, 1.2],
        cost: m => 400 * sq(m.f.ext - ext) + 400 * sq(m.b.ext - ext)          // both legs straight
            + 4000 * sq(under(m.f.overToes, 0.01)) + 4000 * sq(under(m.b.overToes, 0.01))
            + 60 * sq(m.reach - 0.95) + 300 * sq(over(m.reach, 0.99))
            + 400 * sq(under(m.armClear, 0.07))
            + 30 * sq(m.boardTilt - tilt * D)                                   // heels push down, toe edge pulled up:
            + 200 * sq(over(m.boardUpX, -0.5))                                  // topsheet turned toward the rider, base out
            + 20 * sq(m.noseUp - noseUp * D)                                    // nose up
            + 30 * sq(under(m.boardFwd, fwd))                                   // legs straight out in front
            + 30 * sq(m.boardHigh - high)
            + 30 * sq(m.arch - arch * D)                                        // leaning in to reach the toe edge
            + 30 * sq(under(m.clear, 0.3))
            + 3 * sq(m.twist),
        freeArm: m => norm(add(add(app(m.T, [0, 0, 1]), scale(m.fwd, -0.3)), scale(m.up, armUp))), // flung up and back
        freeShoulder: m => m.bSh,
    };
}

const CONFIGS = {
    // Method in full extension (reference: regular rider, orange jacket):
    // one long line from fingertips to feet — torso fairly upright, both legs
    // opened out and swung way back behind, board trailing behind, grab arm
    // straight, free arm straight up to the sky.
    methodTweak: {
        hip: [0.16, 0.86, 0], knee: [1, 0.15, 0], hand: 'front', grabPt: [-0.13, 0.04, -0.38],
        start: [0, 0, 0.6, -0.56, 0.76, -0.18, 1.84, 0.02, -1.14],
        cost: m => 40 * sq(m.f.bend - 55 * D) + 40 * sq(m.b.ext - 0.94)
            + 4000 * sq(under(m.f.overToes, 0.05)) + 4000 * sq(under(m.b.overToes, 0.02))
            + 25 * sq(m.f.hipSwing + 0.55) + 25 * sq(m.b.hipSwing + 0.8)       // legs swung way back: the sprawl
            + 80 * sq(m.reach - 0.97) + 300 * sq(over(m.reach, 0.99))           // grab arm straight
            + 400 * sq(under(m.armClear, 0.15))
            + 10 * sq(m.arch - 22 * D)                                          // torso fairly upright; the legs make the arch
            + 20 * sq(over(m.boardFwd, -0.35))                                  // board behind
            + 6 * sq(under(m.boardTilt, 80 * D))                                // rolled up, base out
            + 30 * sq(under(m.clear, 0.32)),
        freeArm: m => norm(add(m.up, scale(m.fwd, 0.35))),                   // straight up to the sky
        freeShoulder: m => m.bSh,
    },
    // Classic indy (reference: last shot): board pulled up level in front,
    // both knees tucked over the toes, back hand on the toe edge between the
    // feet, upright torso, front arm pointing out toward the nose.
    indyGrab: {
        hip: [0.02, 0.86, 0], knee: [1, 0.35, 0], hand: 'back', grabPt: [0.13, 0.04, 0.19],
        start: [0, 0, -0.2, 0.1, 0.4, 0, 0, 0, 0.2],
        cost: m => 30 * sq(m.f.ext - 0.5) + 30 * sq(m.b.ext - 0.5)
            + 4000 * sq(under(m.f.overToes, 0.08)) + 4000 * sq(under(m.b.overToes, 0.08))
            + 60 * sq(m.reach - 0.9) + 300 * sq(over(m.reach, 0.99))
            + 400 * sq(under(m.armClear, 0.08))
            + 10 * sq(m.arch + 12 * D)                                          // slightly forward
            + 8 * sq(m.boardTilt - 15 * D) + 6 * sq(m.noseUp + 8 * D)          // near level, nose a touch down
            + 20 * sq(under(m.boardFwd, 0.1))                                   // board out in front
            + 300 * sq(under(m.elbowZ, STANCE + 0.1)) + 300 * sq(under(m.foreZ, STANCE - 0.02)) // arm outside the back leg
            + 30 * sq(under(m.clear, 0.3)),
        freeArm: () => norm([0.35, 0.25, -0.9]),                              // pointing out over the nose
        freeShoulder: m => m.fSh,
    },
    // Boned indy (reference: textbook 90s indy, annotated by the user): front
    // leg straight down to a pushed-down nose, back knee pulled up to the chest
    // so the tail kicks up, back hand on the toe edge just in front of the back
    // boot with the arm coming down in front of the bent back knee, free arm
    // out to the side, torso upright, head down spotting the landing.
    indyTweak: {
        hip: [0.04, 0.95, 0.06], knee: [1, 0.3, 0], hand: 'back', grabPt: [0.13, 0.04, 0.17],
        elbow: [0.8, -0.5, 0.3],                                              // grab arm bends out in front
        start: [0, 0, 0, 0.25, 0.45, -0.1, -0.4, 0, 0.5],
        cost: m => 80 * sq(m.f.ext - 0.97) + 30 * sq(m.b.ext - 0.5)
            + 4000 * sq(under(m.f.overToes, 0.03)) + 4000 * sq(under(m.b.overToes, 0.08))
            + 40 * sq(under(m.backKneeUp, -0.15))                               // back knee pulled up toward the chest
            + 60 * sq(m.reach - 0.95) + 300 * sq(over(m.reach, 0.99))
            + 400 * sq(under(m.armClear, 0.08))
            + 300 * sq(under(m.armInFront, 0.06))                               // arm in front of the back knee
            + 15 * sq(m.noseUp + 35 * D)                                        // nose pushed down, tail up
            + 20 * sq(under(m.boardUpX, 0.4))                                   // topsheet turned toward the camera
            + 30 * sq(m.arch + 30 * D)                                          // leaning forward over the knee to reach
            + 10 * sq(over(m.boardFwd, 0.4))
            + 40 * sq(m.boardHigh + 0.4)                                        // legs hang down: board well below the hips
            + 200 * sq(over(m.noseZ, -0.6))
            + 30 * sq(under(m.clear, 0.3))
            + 3 * sq(m.twist),
        freeArm: m => norm(add(app(m.T, [0, 0, -1]), scale(m.fwd, 0.3))),     // out to the side over the nose
        freeShoulder: m => m.fSh,
    },
    // Stiffy (references: white-jacket rider, then pink-and-yellow 90s rider
    // the user picked as the look): both legs locked straight out in front,
    // heels pushing down and the toe edge pulled up toward the chest, so the
    // board rolls up on edge, base out, nose high; front hand on the toe edge
    // by the front binding; back arm flung up and back to counter.
    stiffyGrab: stiffy({ ext: 0.95, tilt: 60, noseUp: 25, high: -0.25, arch: -30, armUp: 1.2, fwd: 0.5 }),
    // Held: legs locked dead straight, board yanked further up on edge.
    stiffyTweak: stiffy({ ext: 0.985, tilt: 78, noseUp: 35, high: -0.15, arch: -30, armUp: 2, fwd: 0.55 }),

};

const name = process.argv[2];
const cfg = CONFIGS[name];
if (!cfg) { console.log('poses:', Object.keys(CONFIGS).join(', ')); process.exit(1); }
const cost = x => cfg.cost(measure(x, cfg)) + 6 * sq(x[0]) + 0.5 * sq(x[1]) + 0.3 * sq(x[7]);

let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let best = cfg.start.slice(), bestC = cost(best);
for (let restart = 0; restart < 12; restart++) {
    let cur = restart ? best.map(v => v + (rand() - 0.5) * 0.8) : best.slice(), curC = cost(cur);
    for (let it = 0; it < 100000; it++) {
        const step = 0.2 * (1 - it / 100000) ** 2 + 0.002;
        const cand = cur.map(v => v + (rand() - 0.5) * step);
        const c = cost(cand);
        if (c < curC) { cur = cand; curC = c; }
    }
    if (curC < bestC) { best = cur; bestC = curC; }
}

const m = measure(best, cfg);
const r = v => v.map(x => +x.toFixed(2));
console.log('cost', bestC.toFixed(4));
console.log({
    frontLeg: `${deg(m.f.bend)}° bend, ${(m.f.ext * 100).toFixed(0)}% ext, overToes ${m.f.overToes.toFixed(2)}`,
    backLeg: `${deg(m.b.bend)}° bend, ${(m.b.ext * 100).toFixed(0)}% ext, overToes ${m.b.overToes.toFixed(2)}`,
    grabReach: m.reach.toFixed(2), armClear: m.armClear.toFixed(2), hipToTail: m.hipToTail.toFixed(2), elbowZ: m.elbowZ.toFixed(2), forearmZ: m.foreZ.toFixed(2), backKneeZ: m.backKneeZ.toFixed(2),
    arch: deg(m.arch) + '°', boardTilt: deg(m.boardTilt) + '°', noseUp: deg(m.noseUp) + '°',
    boardFwd: m.boardFwd.toFixed(2), boardHigh: m.boardHigh.toFixed(2),
});
const hand = add(cfg.freeShoulder(m), scale(cfg.freeArm(m), ARM * 0.97));
const pose = {
    hip: cfg.hip, torso: r([best[0], 0, best[2]]), twist: +best[1].toFixed(2),
    board: r(best.slice(3, 6)), boardRot: r(best.slice(6, 9)),
    [cfg.hand === 'front' ? 'rHand' : 'lHand']: r(hand),
    [cfg.hand === 'front' ? 'grabPt' : 'rGrabPt']: cfg.grabPt, knee: cfg.knee, kneeBoard: 1,
};
console.log(JSON.stringify(pose));
