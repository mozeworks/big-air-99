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
    [292, -1.05],
    [314, -0.10],   // runout flattens, then climbs to bleed off speed
    [326, 0.13],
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
export const SWEET_SPOT = [240, 285];
export const LIP2_S = 393;
export const CLIFF_S = 556;
// Left side of the run (x < CLIFF_X): instead of rolling into the chute,
// a flat ledge carries on until it ends in a rock face.
export const LEDGE_START_S = 545;
export const CLIFF_X = -3;
// Things worth announcing on the HUD and pointing the photo cam at.
// maxKmh is the fastest you can hit it and still land it (from the sim).
export const FEATURES = [
    { id: 'kicker', name: 'KICKER', lip: LIP_S, maxKmh: 70 },
    { id: 'stepdown', name: 'STEP-DOWN', lip: LIP2_S, maxKmh: 60 },
    { id: 'cliff', name: 'CLIFF', lip: CLIFF_S, maxKmh: 30, side: 'left' },
];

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
