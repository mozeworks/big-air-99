// Course centerline profile. Elevation is a function of downhill distance `s`
// (meters, s = -z in world space). It's built by integrating a grade curve, so
// every transition — the kicker ramp, the knuckle, the landing — is a smooth arc.

import { IS_BIGAIR, IS_PIPE, IS_POWDER, IS_WAREHOUSE } from './level.js';
import { POWDER_GRADES, POWDER_FEATURES, POWDER_HALF_WIDTH, POWDER_S_MAX } from './powder.js';
import { PARK_GRADES, PARK_FEATURES, PARK_HALF_WIDTH, PARK_S_MAX, PARK_FINISH, PARK_WALLS, EDGE_X } from './warehouse.js';

// A spot on no course: features this level doesn't have are parked here, so
// every range check against them just comes up empty.
const OFF = -1e4;

// [s, grade] control points. Grade is dy/ds: negative is downhill.
const BIGAIR_GRADES = [
    [-40, -0.04],
    [18, -0.04],    // start deck
    [42, -0.44],    // drop-in
    [128, -0.44],
    [140, -0.12],   // flatten for the approach
    [184, -0.12],
    [205, 0.24],    // kicker transition, lip ~14°
    [206.5, 0.24],  // LIP
    [207.0, -0.90], // back face of the kicker
    [208.5, -0.90],
    [209.5, -0.05], // table top
    [219, -0.05],
    [229, -1.05],   // knuckle -> landing, ~46°
    [326, -1.05],   // long landing: lands up to ~95 km/h off the lip
    [350, -0.10],   // runout flattens, then climbs to bleed off speed
    [360, 0.13],
    [374, 0.13],
    [384, 0.0],
    [390, 0.06],    // kicker 2: a big step-down. Nearly flat lip, so even
    [393, 0.06],    // fast riders fly low over a steep landing.
    [395, -0.8],    // landing starts right under the lip
    [450, -0.8],
    [466, -0.04],
    [535, -0.04],   // long flat runway: check your speed before the cliff
    [545, -0.06],   // ledge (left) or chute (right)?
    [552, -1.2],    // chute rolls over, ~50° under the cliff
    [592, -1.2],
    [625, -0.25],
    [650, -0.14],   // short runout with real pitch: the finish (S_MAX - 40)
    [695, -0.08],   // comes ~30 m after the chute, before you can slow down
];

// The halfpipe level: a start deck, a steep drop-in, then a long superpipe on
// a steady ~17° pitch (contest pipes run 16-18°), and a flat runout to the
// finish where the announcer waits.
const PIPE_GRADES = [
    [-40, -0.04],
    [10, -0.04],    // start deck
    [22, -0.38],    // drop-in
    [40, -0.38],
    [52, -0.30],    // into the pipe
    [292, -0.30],
    [308, -0.13],   // out the bottom: the finish, then a runout to stop in
    [350, -0.10],
    [380, -0.04],
];
export const GRADE_POINTS = IS_PIPE ? PIPE_GRADES : IS_POWDER ? POWDER_GRADES : IS_WAREHOUSE ? PARK_GRADES : BIGAIR_GRADES;

export const LIP_S = IS_BIGAIR ? 206.5 : OFF;
export const KICKER_START_S = IS_BIGAIR ? 184 : OFF;
export const KNUCKLE_S = IS_BIGAIR ? 224 : OFF;
export const SWEET_SPOT = IS_BIGAIR ? [240, 318] : [OFF, OFF];
export const LIP2_S = IS_BIGAIR ? 393 : OFF;
export const CLIFF_S = IS_BIGAIR ? 556 : OFF;
// Left side of the run (x < CLIFF_X): instead of rolling into the chute,
// a flat ledge carries on until it ends in a rock face.
export const LEDGE_START_S = IS_BIGAIR ? 545 : OFF;
export const CLIFF_X = -3;
// Things worth announcing on the HUD and pointing the photo cam at.
export const FEATURES = IS_PIPE ? [] : IS_POWDER ? POWDER_FEATURES : IS_WAREHOUSE ? PARK_FEATURES : [
    // Only in the middle of the run (x ± hw), and too small for the photo cam.
    { id: 'minikicker', name: 'MINI KICKER', lip: 58, x: 0, hw: 4.2, photo: false },
    { id: 'kicker', name: 'KICKER', lip: LIP_S },
    { id: 'stepdown', name: 'STEP-DOWN', lip: LIP2_S },
    { id: 'cliff', name: 'CLIFF', lip: CLIFF_S, side: 'left' },
];

// A quick little kicker on the drop-in hill, centered on the run: a ramp that
// curves up to the lip, then a short steep back face. Its sides ease off into
// the slope so it reads as a built jump, not a wall.
export const MINI = IS_BIGAIR ? { s0: 51, lip: 58, back: 2.2, x: 0, hw: 4.2, edge: 1.6, rise: 1.5 }
    : { s0: OFF, lip: OFF, back: 0, x: 0, hw: 0, edge: 1, rise: 0 };
export function miniKickerHeight(x, s) {
    if (s <= MINI.s0 || s >= MINI.lip + MINI.back) return 0;
    const side = Math.min(1, Math.max(0, (MINI.hw - Math.abs(x - MINI.x)) / MINI.edge));
    if (side <= 0) return 0;
    const u = s <= MINI.lip ? (s - MINI.s0) / (MINI.lip - MINI.s0) : 1 - (s - MINI.lip) / MINI.back;
    const h = s <= MINI.lip ? MINI.rise * u ** 1.7 : MINI.rise * u;
    return h * side * side * (3 - 2 * side);
}

// A straight rail on the run-in, right of center. Ollie onto it.
export const RAIL = { x: 7, s0: IS_BIGAIR ? 80 : OFF, s1: IS_BIGAIR ? 108 : OFF, height: 0.45 };

// Quarter pipe along the left side of the first hill. The wall starts at
// x0 and rises to the left: a circular transition of radius R up to maxDeg,
// then a flat deck you can ride along, then a back slope down into the
// trees. Height fades in over rampTop at the top end, so you can roll up onto
// the deck from the start, and fades out over rampBot at the bottom end.
// side -1: the wall rises toward -x (on the left); +1: toward +x.
function wall(w) {
    w.topD = w.R * Math.sin(w.maxDeg * Math.PI / 180);       // out to the coping
    w.height = w.R * (1 - Math.cos(w.maxDeg * Math.PI / 180)); // how tall
    return w;
}
export const QP = wall(IS_BIGAIR
    ? { side: -1, s0: 24, s1: 126, rampTop: 22, rampBot: 9, x0: -11, R: 4.5, maxDeg: 80, deck: 3.6, back: 0.75 }
    : { side: -1, s0: OFF, s1: OFF, rampTop: 1, rampBot: 1, x0: -11, R: 4.5, maxDeg: 80, deck: 3.6, back: 0.75 });  // ~4.4 m out to the coping, ~3.7 m tall
// The superpipe: two walls facing each other across a 17 m flat bottom,
// ~6.5 m (22 ft) tall, 84° at the coping, 4 m decks on top.
const PIPE_WALL = { s0: 48, s1: 300, rampTop: 12, rampBot: 16, R: 7.4, maxDeg: 84, deck: 4, back: 0.75 };
export const PIPE = { ...PIPE_WALL, flat: 8.5, ...wall({ ...PIPE_WALL }) };
// Every wall on this level, for the terrain and the wall physics.
export const WALLS = IS_PIPE
    ? [wall({ ...PIPE_WALL, side: -1, x0: -PIPE.flat }), wall({ ...PIPE_WALL, side: 1, x0: PIPE.flat })]
    : IS_BIGAIR ? [QP] : IS_WAREHOUSE ? PARK_WALLS.map(wall) : [];
// One spot where the wall keeps going up past the deck: a tombstone. The
// pipe has one twice as tall, on its right-hand wall.
export const TOMBSTONE = IS_PIPE
    ? { s: 175, halfW: 6, h: 4.4, top: 0.8, wall: 1 }
    : { s: IS_BIGAIR ? 100 : OFF, halfW: 5, h: 2.2, top: 0.6, wall: 0 };
// A rail on the deck, parallel to the coping.
export const DECK_RAIL = { x: QP.x0 - QP.topD - 1.8, s0: IS_BIGAIR ? 56 : OFF, s1: IS_BIGAIR ? 80 : OFF, height: 0.45 };

// Out of bounds. Between the groomed run and the rope line you can explore
// the trees; past the rope (or off either end of the course) is bear country.
export const S_MIN = -40;
export const S_MAX = IS_PIPE ? 380 : IS_POWDER ? POWDER_S_MAX : IS_WAREHOUSE ? PARK_S_MAX : 695;
export const BOUNDS = { x: IS_POWDER ? 45 : IS_WAREHOUSE ? EDGE_X : 40, sMin: -30, sMax: S_MAX - 10, warn: 6 };
// The pipe level's groomed width takes in both decks.
export const COURSE_HALF_WIDTH = IS_PIPE ? 21 : IS_POWDER ? POWDER_HALF_WIDTH : IS_WAREHOUSE ? PARK_HALF_WIDTH : 16;
// Untracked snow: anywhere off the groomed run, and the whole of the powder level.
export const inDeepSnow = x => IS_POWDER || Math.abs(x) > COURSE_HALF_WIDTH + 1;
// Cross this on your board and the run's complete.
// The pipe's finish is just past the bottom of the walls.
export const FINISH_S = IS_PIPE ? 304 : IS_WAREHOUSE ? PARK_FINISH : S_MAX - 40;

const STEP = 0.1;
const table = [];

function gradeAt(s) {
    const pts = GRADE_POINTS;
    if (s <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
        if (s <= pts[i][0]) {
            const [s0, g0] = pts[i - 1];
            const [s1, g1] = pts[i];
            const t = (s - s0) / (s1 - s0);
            return g0 + (g1 - g0) * t;
        }
    }
    return pts[pts.length - 1][1];
}

(function build() {
    let y = 0;
    for (let s = S_MIN; s <= S_MAX + STEP; s += STEP) {
        table.push(y);
        y += gradeAt(s + STEP / 2) * STEP;
    }
    // Put the lip (the pipe's top end) at a round elevation so numbers are readable.
    const lipY = table[Math.round(((IS_PIPE ? PIPE.s0 : IS_BIGAIR ? LIP_S : 0) - S_MIN) / STEP)];
    for (let i = 0; i < table.length; i++) table[i] -= lipY;
})();

export function profileHeight(s) {
    const f = (Math.min(Math.max(s, S_MIN), S_MAX) - S_MIN) / STEP;
    const i = Math.floor(f);
    const t = f - i;
    const a = table[i];
    const b = table[Math.min(i + 1, table.length - 1)];
    return a + (b - a) * t;
}

export function profileGrade(s) {
    return gradeAt(s);
}

// The tube: a culvert pipe through the first jump, on the right. A trench
// cuts into the run-in from s0 and deepens as the kicker rises over it; the
// pipe runs under the kicker and table from sIn, bends down under the knuckle
// so it comes out of the landing pointing down the hill, and at sOut the
// floor carries on as a short kicker that pops you out over the landing.
// grades: [s, grade] along the floor, eased between points.
export const TUBE = !IS_BIGAIR ? {
    x: 9, hw: 1.7, R: 2.1, roof: 3.7,
    s0: OFF, sIn: OFF, sOut: OFF, sLip: OFF,
    grades: [[OFF, 0]],
} : {
    x: 9, hw: 1.7, R: 2.1, roof: 3.7,
    s0: 160, sIn: 200, sOut: 236, sLip: 239.5,
    grades: [[160, -0.12], [170, -0.15], [214, -0.15], [236, -0.58], [239.5, -0.4]],
};
const TUBE_STEP = 0.05;
let tubeTable = null;
function tubeGrade(s) {
    const g = TUBE.grades;
    if (s <= g[0][0]) return g[0][1];
    for (let i = 1; i < g.length; i++) {
        if (s <= g[i][0]) {
            const t = (s - g[i - 1][0]) / (g[i][0] - g[i - 1][0]);
            return g[i - 1][1] + (g[i][1] - g[i - 1][1]) * t;
        }
    }
    return g[g.length - 1][1];
}
export function tubeFloor(s) {
    if (!tubeTable) {
        tubeTable = [];
        let y = profileHeight(TUBE.s0);
        for (let u = TUBE.s0; u <= TUBE.sLip + TUBE_STEP; u += TUBE_STEP) {
            tubeTable.push(y);
            y += tubeGrade(u + TUBE_STEP / 2) * TUBE_STEP;
        }
    }
    const f = (Math.min(Math.max(s, TUBE.s0), TUBE.sLip) - TUBE.s0) / TUBE_STEP;
    const i = Math.floor(f), k = f - i;
    const a = tubeTable[i], b = tubeTable[Math.min(i + 1, tubeTable.length - 1)];
    return a + (b - a) * k;
}

// Terrain height `h` at (x, s) as changed by the tube: the trench cut into
// the run-in, the snow mound over the pipe, the exit kicker on the landing.
export function tubeTerrain(x, s, h) {
    const t = TUBE;
    if (s < t.s0 || s > t.sLip + 3) return h;
    const dx = Math.abs(x - t.x);
    if (dx > t.R + 3) return h;
    const f = tubeFloor(s);
    if (s < t.sIn) {
        // Trench: flat floor, steep snow walls.
        if (f >= h || dx >= t.hw + 0.5) return h;
        return dx < t.hw ? f : f + (h - f) * ((dx - t.hw) / 0.5);
    }
    if (s <= t.sOut) {
        // Mound over the pipe: at least `roof` above the floor.
        return Math.max(h, f + t.roof - Math.max(0, dx - t.R) * 1.2);
    }
    // Exit kicker, built up on the landing face, sides sloping off, and a
    // sloped face under the lip (not a sheer drop: that reads as a cliff edge).
    const top = s <= t.sLip ? f : f - (s - t.sLip) * 1.5;
    return Math.max(h, top - Math.max(0, dx - t.hw - 0.3) * 1.2);
}

// Inside the pipe (not on the mound over it).
export function inTubePipe(x, s, y) {
    const t = TUBE;
    return s >= t.sIn - 0.3 && s <= t.sOut + 0.3 && Math.abs(x - t.x) < t.R && y < tubeFloor(s) + t.roof - 0.6;
}

const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const TAN_MAX = Math.tan(QP.maxDeg * Math.PI / 180);

// How far (x, s) is into wall w, past the foot of its transition.
export function wallDepth(w, x) { return w.side < 0 ? w.x0 - x : x - w.x0; }

// Height of the quarter pipe / halfpipe walls above the run at (x, s); 0 away from them.
export function qpHeight(x, s) {
    let h = 0;
    for (const w of WALLS) h = Math.max(h, wallHeight(w, x, s));
    return h;
}
function wallHeight(QP, x, s) {
    if (s <= QP.s0 || s >= QP.s1) return 0;
    const d = wallDepth(QP, x);  // how far into the wall
    if (d <= 0) return 0;
    let y;
    if (d < QP.topD) y = QP.R - Math.sqrt(QP.R * QP.R - d * d);
    else y = QP.height - Math.max(0, d - QP.topD - QP.deck) * QP.back;
    // Tombstone: the wall carries on at the same angle above the deck, a
    // thin slab with a rounded top, then drops back down to the deck.
    const u = (s - TOMBSTONE.s) / TOMBSTONE.halfW;
    if (QP === WALLS[TOMBSTONE.wall] && Math.abs(u) < 1 && d > QP.topD) {
        const tan = Math.tan(QP.maxDeg * Math.PI / 180);
        const e = TOMBSTONE.h * (1 - u ** 4) ** 2;
        const back = QP.topD + 2 * TOMBSTONE.h / tan + TOMBSTONE.top;
        const ext = Math.min(e, (d - QP.topD) * tan, (back - d) * tan);
        if (ext > 0) y += ext;
    }
    const env = smooth((s - QP.s0) / QP.rampTop) * smooth((QP.s1 - s) / QP.rampBot);
    return y * env;
}

// On a quarter pipe / halfpipe wall or deck, where steep ground is meant to be ridden.
export function inQuarterPipe(x, s) {
    return !!wallAt(x, s);
}
export function wallAt(x, s) {
    for (const w of WALLS) {
        if (s <= w.s0 || s >= w.s1) continue;
        const d = wallDepth(w, x);
        if (d > -0.5 && d < w.topD + w.deck + 1.5) return w;
    }
    return null;
}
// Inside the halfpipe (between or on its walls), on the pipe level.
export function inHalfpipe(x, s) {
    return IS_PIPE && s > PIPE.s0 && s < PIPE.s1 && Math.abs(x) < PIPE.flat + PIPE.topD + PIPE.deck;
}

// Extra height of the ledge above the chute at s (0 outside the ledge).
export function ledgeDelta(s) {
    if (s <= LEDGE_START_S || s >= CLIFF_S) return 0;
    const ledgeY = profileHeight(LEDGE_START_S) - 0.06 * (s - LEDGE_START_S);
    return Math.max(0, ledgeY - profileHeight(s));
}
