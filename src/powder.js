// Level 3: deep powder through the redwoods. Everything that shapes the
// mountain and says what stands where, as plain numbers; redwoods.js builds
// the things you see from it. The ground is the grade curve below, plus
// rolling gullies to carve, cliff bands, wind lips, and logs and stumps.

// [s, grade]: steady steep powder, steeper under each cliff band.
export const POWDER_GRADES = [
    [-40, -0.04],
    [14, -0.04],    // start deck
    [34, -0.46],    // drop in
    [165, -0.46],   // open field: first turns
    [200, -0.46],
    [210, -0.82],   // under the first cliff band
    [245, -0.82],
    [268, -0.50],   // first grove
    [345, -0.50],
    [365, -0.40],   // second open field, logs
    [470, -0.44],
    [500, -0.46],
    [508, -1.0],    // the steeps, under the big cliff
    [556, -1.0],
    [590, -0.42],   // the cathedral: big trees, lanes between them
    [680, -0.44],
    [698, -0.56],   // pillow steps
    [760, -0.56],
    [790, -0.34],
    [850, -0.20],   // out through the arch
    [870, -0.10],
    [910, -0.06],
];
export const POWDER_HALF_WIDTH = 34;
export const POWDER_S_MAX = 900;

const clamp01 = k => Math.min(1, Math.max(0, k));
const smooth = k => { k = clamp01(k); return k * k * (3 - 2 * k); };

// Rock bands across part of the field: the ground above is carried out level
// over `run` metres to a lip, then drops `h`. Ride round the ends of any of them.
const TAPER = 8;
export const CLIFFS = [
    { s: 205, x0: -60, x1: -5, h: 5, run: 30 },
    { s: 213, x0: 9, x1: 60, h: 3.5, run: 26 },
    { s: 505, x0: -27, x1: 13, h: 9, run: 42 },
    // Pillows: three quick steps.
    { s: 702, x0: -22, x1: 22, h: 2.3, run: 11 },
    { s: 717, x0: -20, x1: 24, h: 2.3, run: 11 },
    { s: 732, x0: -24, x1: 20, h: 2.3, run: 11 },
];
const cliffWeight = (c, x) => smooth((x - c.x0) / TAPER) * smooth((c.x1 - x) / TAPER);
// Where cliff c's edge is at x: it wanders, like rock does.
export const cliffEdge = (c, x) => c.s + 1.3 * Math.sin(x * 0.35 + c.s) + 0.7 * Math.sin(x * 0.83 + 2);
export const cliffDrop = (c, x) => c.h * cliffWeight(c, x);

// Snow built up into something to pop off: wind lips, and drifts banked up
// against the logs so you can ride straight onto them.
const bump = (lip, x, hw, len, rise, back = 2.4) => ({ lip, x, hw, len, rise, back });
export const WIND_LIPS = [bump(118, 5, 5, 10, 1.5), bump(318, -9, 5, 11, 1.8), bump(428, 9, 5.5, 11, 2)];

// Fallen redwoods to slide, top ends uphill: [x, s] to [x, s].
export const LOGS = [
    { x0: -5, s0: 138, x1: -6.5, s1: 152 },
    { x0: 17, s0: 372, x1: 19, s1: 388 },
    { x0: -13, s0: 392, x1: -11, s1: 411 },
    { x0: -3, s0: 446, x1: -3, s1: 464 },
    { x0: 7, s0: 612, x1: 4.5, s1: 628 },
    { x0: -10, s0: 652, x1: -11, s1: 670 },
    { x0: 1, s0: 788, x1: 2, s1: 805 },
];
export const LOG_R = 0.5;
const DRIFTS = LOGS.map(l => bump(l.s0 - 0.6, l.x0, 1.6, 5, 0.85, 1));
const BUMPS = [...WIND_LIPS, ...DRIFTS];

// Sawn-off stumps to bonk: x, s, radius. Their tops stand STUMP_H off the snow.
export const STUMP_H = 0.6;
export const STUMPS = [
    [9, 88, 1.1], [-10, 104, 1.3], [17, 152, 1.2], [-21, 350, 1.4], [5, 366, 1.1], [24, 404, 1.2],
    [-20, 438, 1.4], [13, 588, 1.2], [-13, 602, 1.5], [0, 642, 1.1], [16, 676, 1.3], [-13, 776, 1.2], [10, 814, 1.3],
].map(([x, s, r]) => ({ x, s, r }));

export const POWDER_FEATURES = [
    ...WIND_LIPS.map(b => ({ id: 'windlip', name: 'WIND LIP', lip: b.lip, x: b.x, hw: b.hw, photo: false })),
    ...CLIFFS.map(c => {
        const x0 = Math.max(c.x0 + 2, -40), x1 = Math.min(c.x1 - 2, 40);
        const big = c.h > 3;
        return { id: big ? 'cliff' : 'pillow', name: c.h > 8 ? 'THE BIG CLIFF' : big ? 'CLIFF BAND' : 'PILLOWS', lip: c.s, x: (x0 + x1) / 2, hw: (x1 - x0) / 2, photo: big };
    }),
].sort((a, b) => a.lip - b.lip);

// Everything above the plain grade curve at (x, s). `noise`: smooth 0..1.
export function powderRelief(x, s, finish, noise) {
    let h = 0;
    for (const c of CLIFFS) {
        if (s < c.s - c.run - 3 || s > c.s + 3) continue;
        const edge = cliffEdge(c, x);
        if (s >= edge) continue;
        h += cliffDrop(c, x) * clamp01((s - edge + c.run) / c.run) ** 1.5;
    }
    let up = 0;
    for (const b of BUMPS) {
        if (s <= b.lip - b.len || s >= b.lip + b.back) continue;
        const side = smooth((b.hw - Math.abs(x - b.x)) / Math.min(2, b.hw));
        const u = s <= b.lip ? ((s - b.lip + b.len) / b.len) ** 1.7 : 1 - (s - b.lip) / b.back;
        up = Math.max(up, b.rise * u * side);
    }
    // Gullies that wander down the field, long rollers, and a little lumpiness.
    const env = smooth((s - 24) / 40) * smooth((finish - 10 - s) / 50);
    const roll = 1.15 * Math.sin(x / 7.5 + 1.4 * Math.sin(s / 38)) + 0.3 * Math.sin(s / 6.8 + x * 0.11) + (noise(x / 15, s / 15) - 0.5) * 0.7;
    return h + up + env * roll;
}

// How far out the trees stand on each side: wide open up top, closing in on
// the arch at the bottom.
const FUNNEL = [[740, 33], [800, 20], [900, 20]];
export function openHalf(s) {
    for (let i = FUNNEL.length - 1; i > 0; i--) {
        const [s0, w0] = FUNNEL[i - 1], [s1, w1] = FUNNEL[i];
        if (s >= s0) return w0 + (w1 - w0) * clamp01((s - s0) / (s1 - s0));
    }
    return 33;
}
// Trees out in the field, per 100 m²: a few loners, then the groves.
const GROVES = [[60, 0.06], [165, 0.02], [262, 0.4], [345, 0.14], [470, 0.04], [566, 0.05], [604, 0.55], [690, 0.1], [752, 0.28], [800, 0.05], [835, 0]];
const groveAt = s => { let d = 0; for (const [from, k] of GROVES) if (s >= from) d = k; return d; };

// Where nothing grows: start, drop-ins and landings, the ways onto and off
// the logs, the finish, and anywhere the billboard would be hidden.
function clear(x, s, finish, board) {
    if (s < 112 && Math.abs(x) < 15) return true;      // room for the first few turns
    if (s > finish - 22 && Math.abs(x) < 20) return true;
    for (const c of CLIFFS) if (x > c.x0 && x < c.x1 && s > c.s - 16 && s < c.s + (c.h > 8 ? 88 : c.h > 3 ? 46 : 16)) return true;
    for (const b of WIND_LIPS) if (Math.abs(x - b.x) < b.hw + 3 && s > b.lip - 18 && s < b.lip + 62) return true;
    for (const l of LOGS) if (s > l.s0 - 20 && s < l.s1 + 22 && x > Math.min(l.x0, l.x1) - 4 && x < Math.max(l.x0, l.x1) + 4) return true;
    for (const t of STUMPS) if (Math.abs(x - t.x) < t.r + 4 && s > t.s - 16 && s < t.s + 14) return true;
    const ahead = board[0] - s;      // uphill of the billboard, in front of it
    return ahead > -3 && ahead < 60 && x > board[1] - 8 && x < board[1] + 12;
}

// The trees: { x, s, r, h } for a redwood (trunk radius at the snow, height),
// { x, s, scale } for a young pine under them.
export function plantTrees(finish, board) {
    let seed = 41;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const out = [], cells = new Map();
    const key = (x, s) => `${Math.floor(x / 12)},${Math.floor(s / 12)}`;
    const roomFor = (x, s, gap) => {
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
            for (const t of cells.get(key(x + i * 12, s + j * 12)) || []) if (Math.hypot(t.x - x, t.s - s) < gap) return false;
        }
        return true;
    };
    const put = t => {
        out.push(t);
        const k = key(t.x, t.s);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(t);
    };
    const redwood = (x, s, big) => ({ x, s, r: 0.8 + rand() ** 1.5 * (big ? 1.2 : 0.8), h: 34 + rand() * 24 });
    for (let s = 45; s < finish; s += 2) {
        const w = openHalf(s) - 2;
        // 2 m strip of field.
        if (rand() < groveAt(s) * w * 4 / 100 * 1.6) {
            const x = (rand() * 2 - 1) * w, at = s + rand() * 2;
            if (!clear(x, at, finish, board) && roomFor(x, at, 9.5)) put(redwood(x, at, s > 560));
        }
    }
    // The forest down both sides.
    for (let s = -36; s < POWDER_S_MAX; s += 1.5) for (const side of [-1, 1]) {
        const x = side * (openHalf(s) + 1.5 + rand() ** 1.3 * 32), at = s + rand() * 1.5;
        if (clear(x, at, finish, board)) continue;
        if (rand() < 0.55) { if (roomFor(x, at, 5.5)) put(redwood(x, at, true)); }
        else if (roomFor(x, at, 3.5)) put({ x, s: at, scale: 0.5 + rand() * 0.6 });
    }
    return out;
}
