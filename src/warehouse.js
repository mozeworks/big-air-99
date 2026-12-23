// The warehouse: an indoor snow park, one long shed on a slope. Its shape and
// what's in it. (The building itself is warehousebuild.js.)
// s = metres downhill, x across; heights are above the snow.

// [s, grade]: a drop-in, rails, a jump with a steep landing, quarter pipes,
// more rails, a second jump, then a run at the pond. The pond is dead level.
export const PARK_GRADES = [
    [-40, -0.02],
    [15, -0.02],    // start deck
    [27, -0.42],    // drop-in
    [44, -0.42],
    [54, -0.17],    // rails
    [108, -0.17],
    [118, -0.36],   // landing of the first jump
    [138, -0.36],
    [148, -0.16],   // between the quarter pipes
    [246, -0.17],
    [254, -0.38],   // landing of the second
    [276, -0.38],
    [291, -0.3],
    [293, 0],       // the pond
    [316, 0],
    [324, -0.12],   // the finish
    [350, -0.10],
    [380, -0.03],
];
export const PARK_S_MAX = 380;
export const PARK_HALF_WIDTH = 21;
export const PARK_FINISH = 340;
export const WALL_X = 23;            // the inside of the side walls
export const EDGE_X = 20.3;          // as far across as he can ride (padding and racks beyond)
export const BACK_S = -14, FRONT_S = 372;
export const ROOF = 14;              // above the snow

const bump = (lip, x, hw, len, rise, back, edge = 0.5) => ({ lip, x, hw, len, rise, back, edge });
// Snow ramps: a curve up to the lip and a short drop off the back of it.
export const RAMPS = [
    // Jumps.
    bump(106, 0, 4.6, 10, 2.5, 4, 1.4),
    bump(104, -13, 2.6, 7, 1.3, 2.5, 1),
    bump(104, 13, 2.6, 7, 1.3, 2.5, 1),
    bump(246, 0, 4.2, 10, 2.3, 4, 1.4),
    // Up onto the rails.
    bump(57.5, -7, 1.3, 4.5, 0.75, 1),
    bump(61.5, 6, 1.3, 4.5, 0.7, 1),
    bump(205.5, -1, 1.4, 4.5, 0.8, 1),
    bump(209.5, 11, 1.3, 4.5, 0.7, 1),
    bump(203.5, -12.5, 1.3, 4.5, 0.7, 1),
];

export const PARK_FEATURES = [
    { id: 'kicker', name: 'KICKER', lip: 106, x: 0, hw: 4.6 },
    { id: 'kicker', name: 'KICKER', lip: 246, x: 0, hw: 4.2 },
    { id: 'pond', name: 'POND · KEEP YOUR SPEED', lip: 293, photo: false },
];

// Quarter pipes down both walls (see WALLS in profile.js).
const side = { rampTop: 12, rampBot: 9, R: 3.9, maxDeg: 78, deck: 2.2, back: 0.75 };
export const PARK_WALLS = [
    { ...side, side: -1, x0: -11.5, s0: 146, s1: 194 },
    { ...side, side: 1, x0: 11.5, s0: 152, s1: 198 },
];

// Bent rails: [s, x, height off the snow] along each, smoothed into a curve.
export const PARK_RAILS = [
    { color: 0xff3b1f, pts: [[58, -7, 0.55], [64, -5.6, 0.8], [70, -6.4, 1.2], [76, -9, 1.0], [82, -10.4, 0.6], [87, -9.4, 0.5]] },      // the S
    { color: 0xffd21f, pts: [[62, 6, 0.5], [67, 6.4, 1.1], [73, 7.8, 1.9], [79, 9.8, 1.4], [85, 11.2, 0.55]] },                            // the rainbow
    { color: 0x19c3d6, pts: [[206, -1, 0.6], [212, 1.2, 1.1], [218, 0.6, 0.7], [224, -2.2, 1.5], [230, -2.6, 0.9], [235, -0.6, 0.55]] },   // the snake
    { color: 0xff2d8a, pts: [[210, 11, 0.5], [216, 11.2, 0.55], [220, 10.6, 1.4], [225, 8.6, 1.4], [231, 7.4, 0.5]] },                     // up and over
    { color: 0x7bd63b, pts: [[204, -12.5, 0.5], [211, -14, 0.9], [218, -13.4, 0.6], [225, -11, 1.0], [231, -9.8, 0.5]] },
];

// Mailboxes: [s, x, kind]. 'post': on a post, and it comes off if you ride
// into it. 'big': a fat steel one off a street corner, and it doesn't.
export const MAILBOXES = [
    [93, -4.5, 'post'], [93, 4.5, 'post'],
    [160, 0, 'big'], [170, -4.5, 'post'], [172, 4.5, 'post'], [184, 0, 'big'], [192, -5, 'post'],
    [238, 7, 'big'], [239, -7, 'post'],
    [326, -5, 'post'], [326, 5, 'post'],
];

// Other people: [s, x, how far they wander across, what they're here to hit].
// A number is a rail (its place in PARK_RAILS); a pair is a jump, [lip, x].
const JUMP1 = [106, 0], JUMP2 = [246, 0];
export const CREW_SPOTS = [
    [50, 3.5, 1, [1, JUMP1, 4, JUMP2]],
    [88, 1.5, 1, [JUMP1, 2, JUMP2]],
    [126, -8, 3, [4, JUMP2]],
    [156, 5, 3.5, [3]],
    [187, -3, 1.5, [2, JUMP2]],
    [227, 4, 1, [JUMP2]],
];
export const CREW_STOP = 284;        // they all pull up short of the pond

// The pond: rounded, and deepest in the middle.
export const POND = { s: 304.5, x: 0, hs: 10, hx: 9.5, depth: 0.75 };
// How deep the water is at (x, s): 0 on the snow round it.
export function pondDepth(x, s) {
    const r = Math.pow(Math.abs((x - POND.x) / POND.hx), 3) + Math.pow(Math.abs((s - POND.s) / POND.hs), 3);
    return r >= 1 ? 0 : POND.depth * Math.min(1, (1 - r) * 2.5);
}

// Height of the ramps above the run at (x, s).
export function parkRelief(x, s) {
    let h = 0;
    for (const b of RAMPS) {
        if (s <= b.lip - b.len || s >= b.lip + b.back) continue;
        const k = Math.min(1, Math.max(0, (b.hw - Math.abs(x - b.x)) / b.edge));
        if (!k) continue;
        const u = s <= b.lip ? (s - b.lip + b.len) / b.len : 1 - (s - b.lip) / b.back;
        h = Math.max(h, b.rise * (s <= b.lip ? u ** 1.7 : u) * k * k * (3 - 2 * k));
    }
    return h;
}
export const rampLip = (x, s) => RAMPS.some(b => s > b.lip - 0.4 && s < b.lip + 0.05 && Math.abs(x - b.x) < b.hw);
