// Course centerline profile. Elevation is a function of downhill distance `s`
// (meters, s = -z in world space). It's built by integrating a grade curve, so
// every transition — the kicker ramp, the knuckle, the landing — is a smooth arc.

// [s, grade] control points. Grade is dy/ds: negative is downhill.
export const GRADE_POINTS = [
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

export const LIP_S = 206.5;
export const KICKER_START_S = 184;
export const KNUCKLE_S = 224;
export const SWEET_SPOT = [240, 318];
export const LIP2_S = 393;
export const CLIFF_S = 556;
// Left side of the run (x < CLIFF_X): instead of rolling into the chute,
// a flat ledge carries on until it ends in a rock face.
export const LEDGE_START_S = 545;
export const CLIFF_X = -3;
// Things worth announcing on the HUD and pointing the photo cam at.
// maxKmh is the fastest you can hit it and still land it (from the sim).
export const FEATURES = [
    // Only in the middle of the run (x ± hw), and too small for the photo cam.
    { id: 'minikicker', name: 'MINI KICKER', lip: 58, maxKmh: 80, x: 0, hw: 4.2, photo: false },
    { id: 'kicker', name: 'KICKER', lip: LIP_S, maxKmh: 95 },
    { id: 'stepdown', name: 'STEP-DOWN', lip: LIP2_S, maxKmh: 60 },
    { id: 'cliff', name: 'CLIFF', lip: CLIFF_S, maxKmh: 30, side: 'left' },
];

// A quick little kicker on the drop-in hill, centered on the run: a ramp that
// curves up to the lip, then a short steep back face. Its sides ease off into
// the slope so it reads as a built jump, not a wall.
export const MINI = { s0: 51, lip: 58, back: 2.2, x: 0, hw: 4.2, edge: 1.6, rise: 1.5 };
export function miniKickerHeight(x, s) {
    if (s <= MINI.s0 || s >= MINI.lip + MINI.back) return 0;
    const side = Math.min(1, Math.max(0, (MINI.hw - Math.abs(x - MINI.x)) / MINI.edge));
    if (side <= 0) return 0;
    const u = s <= MINI.lip ? (s - MINI.s0) / (MINI.lip - MINI.s0) : 1 - (s - MINI.lip) / MINI.back;
    const h = s <= MINI.lip ? MINI.rise * u ** 1.7 : MINI.rise * u;
    return h * side * side * (3 - 2 * side);
}

// A straight rail on the run-in, right of center. Ollie onto it.
export const RAIL = { x: 7, s0: 80, s1: 108, height: 0.45 };

// Quarter pipe along the left side of the first hill. The wall starts at
// x0 and rises to the left: a circular transition of radius R up to maxDeg,
// then a flat deck you can ride along, then a back slope down into the
// trees. Height fades in over rampTop at the top end, so you can roll up onto
// the deck from the start, and fades out over rampBot at the bottom end.
export const QP = { s0: 24, s1: 126, rampTop: 22, rampBot: 9, x0: -11, R: 4.5, maxDeg: 80, deck: 3.6, back: 0.75 };
QP.topD = QP.R * Math.sin(QP.maxDeg * Math.PI / 180);      // ~4.4 m out to the coping
QP.height = QP.R * (1 - Math.cos(QP.maxDeg * Math.PI / 180)); // ~3.7 m tall
// One spot where the wall keeps going up past the deck: a tombstone.
export const TOMBSTONE = { s: 100, halfW: 5, h: 2.2, top: 0.6 };
// A rail on the deck, parallel to the coping.
export const DECK_RAIL = { x: QP.x0 - QP.topD - 1.8, s0: 56, s1: 80, height: 0.45 };

// Out of bounds. Between the groomed run and the rope line you can explore
// the trees; past the rope (or off either end of the course) is bear country.
export const BOUNDS = { x: 40, sMin: -30, sMax: 685, warn: 6 };
export const COURSE_HALF_WIDTH = 16;
export const S_MIN = -40;
export const S_MAX = 695;
// Cross this on your board and the run's complete.
export const FINISH_S = S_MAX - 40;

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
    // Put the lip at a round elevation so numbers are readable.
    const lipY = table[Math.round((LIP_S - S_MIN) / STEP)];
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
export const TUBE = {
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

// Height of the quarter pipe above the run at (x, s); 0 away from it.
export function qpHeight(x, s) {
    if (s <= QP.s0 || s >= QP.s1) return 0;
    const d = QP.x0 - x;  // how far into the wall
    if (d <= 0) return 0;
    let y;
    if (d < QP.topD) y = QP.R - Math.sqrt(QP.R * QP.R - d * d);
    else y = QP.height - Math.max(0, d - QP.topD - QP.deck) * QP.back;
    // Tombstone: the wall carries on at the same angle above the deck, a
    // thin slab with a rounded top, then drops back down to the deck.
    const u = (s - TOMBSTONE.s) / TOMBSTONE.halfW;
    if (Math.abs(u) < 1 && d > QP.topD) {
        const e = TOMBSTONE.h * (1 - u ** 4) ** 2;
        const back = QP.topD + 2 * TOMBSTONE.h / TAN_MAX + TOMBSTONE.top;
        const ext = Math.min(e, (d - QP.topD) * TAN_MAX, (back - d) * TAN_MAX);
        if (ext > 0) y += ext;
    }
    const env = smooth((s - QP.s0) / QP.rampTop) * smooth((QP.s1 - s) / QP.rampBot);
    return y * env;
}

// On the quarter pipe (wall or deck), where steep ground is meant to be ridden.
export function inQuarterPipe(x, s) {
    return s > QP.s0 && s < QP.s1 && x < QP.x0 + 0.5 && x > QP.x0 - QP.topD - QP.deck - 1.5;
}

// Extra height of the ledge above the chute at s (0 outside the ledge).
export function ledgeDelta(s) {
    if (s <= LEDGE_START_S || s >= CLIFF_S) return 0;
    const ledgeY = profileHeight(LEDGE_START_S) - 0.06 * (s - LEDGE_START_S);
    return Math.max(0, ledgeY - profileHeight(s));
}
