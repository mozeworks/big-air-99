// Sounds worked out sample by sample from how the real thing makes them, for
// what a filtered hiss can't fake: throats (a buzzing source through a moving
// vocal tract), wood (a knock ringing a handful of dying modes) and snow
// (hundreds of tiny fractures, most of them faint). audio.js plays them.
//
// render(name, variant, rate) -> Float32Array, peak 0.9. Pure and cached.

const TAU = Math.PI * 2;
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
// Piecewise curve through [t, value] points, eased between them.
const curve = pts => t => {
    if (t <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) {
        const [a, x] = pts[i - 1], [b, y] = pts[i];
        return x + (y - x) * smooth((t - a) / (b - a));
    }
    return pts[pts.length - 1][1];
};

class Take {
    constructor(secs, sr, seed) {
        this.sr = sr;
        this.d = new Float32Array(Math.ceil(secs * sr));
        this.s = (seed * 7919 + 12345) % 2147483647;
        for (let i = 0; i < 5; i++) this.rnd();
    }
    rnd() { return (this.s = (this.s * 16807) % 2147483647) / 2147483647; }
    range(a, b) { return a + (b - a) * this.rnd(); }
    white() { return this.rnd() * 2 - 1; }

    // Something with weight: a sine falling in pitch.
    thump(at, f0, f1, dur, g) {
        const { d, sr } = this, i0 = Math.floor(at * sr), n = Math.floor(dur * sr);
        let ph = 0;
        for (let i = 0; i < n && i0 + i < d.length; i++) {
            const t = i / sr;
            ph += TAU * (f1 + (f0 - f1) * Math.exp(-t * 28)) / sr;
            d[i0 + i] += Math.sin(ph) * g * Math.min(1, t / 0.002) * Math.exp(-t * 5 / dur) * (1 - i / n);
        }
        return this;
    }

    // A knock on something solid: modes [Hz, seconds to die, level]. `soft`
    // seconds of contact: a padded hit doesn't wake the high ones.
    knock(at, modes, g, soft = 0.0008) {
        const { d, sr } = this, i0 = Math.floor(at * sr);
        for (const [f0, dec, lv] of modes) {
            const f = f0 * this.range(0.985, 1.015), n = Math.floor(dec * 1.6 * sr), a = g * lv / (1 + (f * soft * 2.2) ** 2), ph = this.rnd() * 0.6;
            for (let i = 0; i < n && i0 + i < d.length; i++) {
                const t = i / sr;
                d[i0 + i] += Math.sin(TAU * f * t + ph) * a * Math.min(1, t / (soft + 0.0003)) * Math.exp(-t * 5 / dec);
            }
        }
        return this;
    }

    // Noise in a band that moves. env, lo, hi: functions of time.
    wind(at, dur, env, f, q = 0.9) {
        const { d, sr } = this, i0 = Math.floor(at * sr), n = Math.floor(dur * sr);
        let low = 0, band = 0, k = 0;
        const damp = 1 / q;
        for (let i = 0; i < n && i0 + i < d.length; i++) {
            const t = i / sr;
            if (i % 16 === 0) k = 2 * Math.sin(Math.PI * Math.min(f(t), sr / 7) / sr);
            const high = this.white() - low - damp * band;
            band += k * high; low += k * band;
            d[i0 + i] += band * env(t);
        }
        return this;
    }

    // A hawk or eagle: one note that never holds still. The pitch shivers, the
    // loudness flutters, the overtones come and go, and half of it is breath.
    cry(dur, f, amp) {
        const { d, sr } = this, w = [0, 0, 0, 0, 0];
        let ph = 0;
        for (let i = 0; i < dur * sr && i < d.length; i++) {
            const t = i / sr;
            for (let k = 0; k < 5; k++) w[k] += (this.white() - w[k]) * [0.012, 0.0012, 0.009, 0.003, 0.003][k];
            const hoarse = 0.5 + 0.5 * smooth((t - 0.15) / 0.7);
            ph += TAU * f(t) * (1 + w[0] * 0.75 * hoarse + w[1] * 0.7) / sr;
            const flutter = Math.max(0.15, 1 + w[2] * 5 * hoarse);
            d[i] += amp(t) * flutter * (Math.sin(ph) + (0.34 + w[3] * 4) * Math.sin(2 * ph + 0.6) + (0.14 + w[4] * 2.5) * Math.sin(3 * ph + 1.9));
        }
        this.wind(0, dur, t => 1.5 * amp(t) * (0.5 + 0.5 * smooth(t / 0.6)), f, 5);
        return this.wind(0, dur, t => 0.22 * amp(t), t => f(t) * 1.9, 2.5);
    }

    // Snow, ice or fibre giving way: `n` cracks over `dur`, thickest first
    // (skew > 1). Sizes follow a power law: many faint, a few that snap.
    cracks(at, dur, n, g, { bright = [0.1, 0.5], len = [0.0015, 0.008], skew = 1.7, wrap = false } = {}) {
        const { d, sr } = this;
        for (let k = 0; k < n; k++) {
            const u = this.rnd() ** skew, i0 = Math.floor((at + u * dur) * sr), m = Math.floor(this.range(...len) * sr);
            const a = g * Math.min(1, 0.09 / (this.rnd() + 0.05)) * (1 - 0.6 * u), c = this.range(...bright);
            let lp = 0, prev = 0;
            for (let i = 0; i < m; i++) {
                const j = wrap ? (i0 + i) % d.length : i0 + i;
                if (j >= d.length) break;
                lp += (this.white() - lp) * c;
                d[j] += (lp - prev * 0.6) * 1.5 * a * (1 - i / m) ** 2;
                prev = lp;
            }
        }
        return this;
    }

    // A throat. f0(t) Hz; amp(t); tract(t) -> [F1, F2, F3, F4]; breath 0..1;
    // rough: how unsteady each pulse is; sub: every other pulse weaker, the
    // rasp of an animal or a shout. scale > 1 is a smaller head.
    throat(at, dur, { f0, amp, tract, breath = () => 0.08, rough = 0.012, sub = 0, bw = [80, 100, 150, 230], tilt = 0.35, g = 1, bright = 3.5 }) {
        const { d, sr } = this, start = Math.floor(at * sr), n = Math.floor(dur * sr);
        const F = Array.from({ length: 4 }, () => ({ a: 0, b: 0, c: 0, y1: 0, y2: 0 }));
        let ph = 1, inc = 0, lv = 1, odd = 0, last = 0, lp = 0, nz = 0, was = 0;
        for (let i = 0; i < n && start + i < d.length; i++) {
            const t = i / sr;
            if (i % 24 === 0) {
                const fs = tract(t);
                for (let k = 0; k < 4; k++) {
                    const r = F[k], w = bw[k];
                    r.c = -Math.exp(-TAU * w / sr);
                    r.b = 2 * Math.exp(-Math.PI * w / sr) * Math.cos(TAU * Math.min(fs[k], sr * 0.45) / sr);
                    r.a = 1 - r.b - r.c;
                }
            }
            if (ph >= 1) {                      // a new pulse of the vocal folds
                ph -= 1; odd ^= 1;
                inc = f0(t) * (1 + rough * this.white() * 1.6) / sr;
                lv = (1 + rough * 4 * this.white()) * (odd ? 1 : 1 - sub);
            }
            const flow = ph < 0.42 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.42) : ph < 0.6 ? Math.cos(Math.PI / 2 * (ph - 0.42) / 0.18) : 0;
            const puff = (flow * lv - last) * sr / 9000;
            last = flow * lv;
            ph += inc;
            lp += (puff - lp) * (1 - tilt);
            nz += (this.white() - nz) * 0.6;
            const br = breath(t);
            let x = lp * (1 - br * 0.6) + nz * br * (0.25 + flow * 0.75) * 0.5;
            for (const r of F) { const y = r.a * x + r.b * r.y1 + r.c * r.y2; r.y2 = r.y1; r.y1 = y; x = y; }
            d[start + i] += (x + (x - was) * bright) * amp(t) * g; was = x;
        }
        return this;
    }

    // One pass of a gentle filter over everything so far.
    lowpass(f) { const k = 1 - Math.exp(-TAU * f / this.sr); let y = 0; for (let p = 0; p < 2; p++) { y = 0; for (let i = 0; i < this.d.length; i++) this.d[i] = y += (this.d[i] - y) * k; } return this; }
    highpass(f) { const k = 1 - Math.exp(-TAU * f / this.sr); let y = 0; for (let i = 0; i < this.d.length; i++) { y += (this.d[i] - y) * k; this.d[i] -= y; } return this; }
    level() { let p = 0; for (const v of this.d) p = Math.max(p, Math.abs(v)); for (let i = 0; i < this.d.length; i++) this.d[i] *= 1 / (p || 1); return this; }
    drive(k) { this.level(); for (let i = 0; i < this.d.length; i++) this.d[i] = Math.tanh(this.d[i] * k); return this; }
    echo(secs, g) { const n = Math.floor(secs * this.sr); for (let i = n; i < this.d.length; i++) this.d[i] += this.d[i - n] * g; return this; }
}

// A snowboard deck: wood core and fibreglass, damped by boots and snow.
const DECK = [[172, 0.07, 0.75], [318, 0.055, 0.8], [546, 0.045, 0.85], [905, 0.034, 0.85], [1480, 0.024, 0.8], [2350, 0.015, 0.7]];
const loose = k => DECK.map(([f, d, l]) => [f, d * k, l]);   // nobody standing on it: rings longer
// How snow squashes: a dull push of air and a crunch under it.
const whump = (x, at, g, dur = 0.16, f = 420) => x.wind(at, dur, t => g * Math.min(1, t / 0.004) * Math.exp(-t * 6 / dur), t => f * Math.exp(-t * 5) + 90, 0.7);

const V = { a: [730, 1090, 2440, 3400], e: [530, 1840, 2480, 3500], i: [290, 2250, 2950, 3600], o: [500, 860, 2410, 3300], u: [320, 880, 2240, 3200], A: [680, 1660, 2420, 3450], r: [480, 1300, 1700, 3200], U: [620, 1200, 2390, 3350] };
const morph = (...pts) => t => {
    if (t <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const k = smooth((t - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0])); return pts[i - 1][1].map((f, j) => f + (pts[i][1][j] - f) * k); }
    return pts[pts.length - 1][1];
};
const sized = (f, k) => f.map(x => x * k);

// name: [seconds, how many different takes, make(take, variant)]
export const FOLEY = {
    // The tail loads against the snow and lets go: scrape, crack of the deck,
    // snow spat out, legs driving off it.
    ollie: [0.5, 4, x => {
        x.wind(0, 0.075, t => 0.35 * (t / 0.075) ** 2, () => 1700, 0.8);
        x.cracks(0, 0.07, 60, 0.4, { skew: 0.7 });
        const at = 0.07;
        x.knock(at, DECK, 0.75, 0.0006); x.thump(at, 150, 70, 0.1, 0.42);
        whump(x, at, 1.1, 0.12, 900);
        x.cracks(at, 0.16, 190, 1.2);
        x.wind(at + 0.02, 0.34, t => 0.13 * Math.sin(Math.PI * clamp01(t / 0.34)), t => 500 + 1500 * t, 0.8);
        x.drive(1.6);
    }],
    tap: [0.28, 4, x => {
        x.cracks(0, 0.03, 20, 0.25, { skew: 0.7 });
        x.knock(0.025, DECK, 0.6, 0.0011); x.thump(0.025, 140, 80, 0.07, 0.25);
        x.cracks(0.025, 0.1, 70, 0.9);
    }],
    // A glove into a puffy jacket: cloth, a dull crack, meat behind it.
    punch: [0.4, 4, x => {
        x.wind(0, 0.05, t => 0.25 * t / 0.05, () => 1500, 1);
        const at = 0.045;
        x.knock(at, [[210, 0.05, 1], [390, 0.035, 0.8], [760, 0.022, 0.7], [1500, 0.012, 0.6]], 0.9, 0.0007);
        x.thump(at, 130, 62, 0.13, 0.75);
        whump(x, at, 1.4, 0.1, 1300);
        x.cracks(at, 0.05, 60, 0.7, { bright: [0.3, 0.8] });
        x.drive(2.2);
    }],
    // Air knocked out of somebody.
    oof: [0.42, 5, (x, n) => {
        const f = [150, 178, 132, 196, 164][n], k = [1, 1.06, 0.96, 1.12, 1.03][n];
        x.throat(0, 0.34, {
            f0: t => f * (1.18 - 0.75 * t), rough: 0.05, sub: 0.25, breath: t => 0.3 + t * 1.6,
            amp: t => Math.min(1, t / 0.012) * Math.exp(-t * 8),
            tract: morph([0, sized(V.U, k)], [0.12, sized(V.o, k)], [0.3, sized(V.u, k)]),
        });
        x.wind(0.03, 0.3, t => 0.12 * Math.exp(-t * 9), () => 900, 0.8);
    }],
    // Into the pond: a slap, a hole in the water closing, and it all coming back down.
    splash: [1.7, 3, x => {
        x.wind(0, 0.12, t => 1.5 * Math.min(1, t / 0.003) * Math.exp(-t * 28), t => 2600 - 9000 * t, 0.7);
        x.thump(0, 120, 48, 0.24, 0.6);
        x.wind(0.05, 0.9, t => 0.75 * Math.min(1, t / 0.06) * Math.exp(-t * 4.2), t => 2300 - 1300 * t, 0.6);
        x.thump(0.17, 190, 320, 0.09, 0.16); x.thump(0.27, 230, 420, 0.07, 0.11); x.thump(0.41, 260, 500, 0.06, 0.08);
        x.cracks(0.12, 1.4, 260, 0.35, { bright: [0.25, 0.8], skew: 1.2 });
        x.lowpass(6500);
    }],
    // Planing across it: a hiss, with the board slapping over the ripples.
    skim: [1.6, 3, x => {
        x.wind(0, 1.6, t => 0.5 * Math.min(1, t / 0.05) * Math.exp(-t * 1.5), t => 3400 - 1200 * t, 0.6);
        x.wind(0, 1.5, t => 0.3 * Math.min(1, t / 0.05) * Math.exp(-t * 1.8), () => 850, 0.7);
        for (let t = 0.02, k = 0; t < 1.2; t += x.range(0.07, 0.15), k++) { const g = 0.4 * Math.exp(-t * 1.5); x.thump(t, 170, 90, 0.06, g); x.wind(t, 0.07, u => 1.4 * g * Math.exp(-u * 45), () => 1700, 0.8); }
        x.cracks(0, 1.5, 200, 0.22, { bright: [0.3, 0.8], skew: 1.1 });
    }],
    // Tin mailbox.
    mail: [0.6, 4, x => {
        x.knock(0, [[330, 0.16, 0.8], [610, 0.2, 0.7], [1130, 0.13, 0.55], [1890, 0.1, 0.4], [3100, 0.05, 0.3]], 0.8, 0.0005);
        x.thump(0, 150, 80, 0.08, 0.4);
        x.knock(0.075, [[720, 0.07, 0.6], [1480, 0.05, 0.5], [2600, 0.03, 0.4]], 0.35, 0.0004);   // its door
        x.wind(0.04, 0.5, t => 0.12 * Math.sin(Math.PI * clamp01(t / 0.5)), () => 3600, 0.7);       // paper
        x.drive(1.3);
    }],
    // Flat and right: one deep, short "fmp", edges biting, snow settling.
    stomp: [0.75, 4, x => {
        x.thump(0, 140, 75, 0.13, 0.3); whump(x, 0, 1.9, 0.2, 950);
        x.knock(0.001, DECK, 0.42, 0.0016);
        x.knock(0.019, DECK, 0.2, 0.0016);                       // the other end, a hair later
        x.cracks(0, 0.13, 300, 1.3);
        x.cracks(0.1, 0.55, 170, 0.5, { bright: [0.2, 0.7] });
        x.wind(0.03, 0.6, t => 0.2 * Math.min(1, t / 0.05) * Math.exp(-t * 6), t => 3200 - 2500 * t, 0.7);
        x.drive(1.7);
    }],
    // A flat board turning over: each end shoves past, low and fluttery.
    twirl: [0.55, 3, x => {
        const beats = [0.12, 0.25, 0.37], env = t => beats.reduce((s, b, i) => s + [0.75, 1, 0.6][i] * Math.exp(-(((t - b) / 0.036) ** 2)), 0.05 * Math.sin(Math.PI * t / 0.55));
        x.wind(0, 0.55, t => env(t) * 0.9, t => 240 + 420 * Math.min(1, env(t)), 1.3);
        x.wind(0, 0.55, t => env(t) ** 2 * 0.3, t => 900 + 900 * Math.min(1, env(t)), 0.9);
    }],
    // A board breaking: stress, then one snap, then nothing. The deck creaks
    // tighter and higher as it bends, holds its breath, and goes all at once.
    snap: [0.75, 3, x => {
        const at = 0.36, hold = 0.03;
        for (let u = 0; u < at - hold;) {                                  // fibres gripping and slipping
            const k = u / (at - hold), g = 0.16 + 0.5 * k * k, b = 0.85 + 0.5 * k;
            x.knock(u, [[360 * b, 0.03, 1], [790 * b, 0.022, 0.9], [1460 * b, 0.014, 0.6], [2500 * b, 0.008, 0.4]], g * x.range(0.6, 1), 0.0003);
            u += x.range(0.75, 1.25) / (45 + 130 * k * k);
        }
        // The snap: two edges a hair apart, a hard dry crack with a body to it.
        x.cracks(at, 0.004, 70, 2.6, { bright: [0.5, 1], len: [0.001, 0.005], skew: 1 });
        x.cracks(at + 0.007, 0.005, 45, 1.7, { bright: [0.3, 0.9], len: [0.001, 0.006], skew: 1 });
        x.wind(at, 0.07, t => 2.4 * Math.min(1, t / 0.0005) * Math.exp(-t * 75), t => 2600 * Math.exp(-t * 22) + 500, 0.8);
        x.knock(at, [[260, 0.07, 0.45], [480, 0.055, 0.6], [870, 0.045, 1], [1540, 0.035, 1.2], [2700, 0.025, 1.2], [4300, 0.015, 1]], 1.1, 0.0001);
        x.thump(at, 230, 85, 0.1, 0.55);
        x.drive(2.4);
    }],
    logOn: [0.45, 3, x => {
        x.knock(0, [[118, 0.17, 1], [205, 0.12, 0.8], [352, 0.08, 0.5], [610, 0.045, 0.3]], 0.9, 0.0016); x.knock(0, DECK, 0.35);
        x.thump(0, 120, 70, 0.1, 0.3); x.cracks(0.005, 0.2, 110, 1.3, { bright: [0.2, 0.6], len: [0.002, 0.01] });
    }],
    logOff: [0.4, 3, x => {
        x.wind(0, 0.1, t => 0.4 * (1 - t / 0.1), t => 900 + 6000 * t, 0.9); x.cracks(0, 0.12, 50, 0.6, { bright: [0.2, 0.6], len: [0.002, 0.01] });
        x.knock(0.05, [[205, 0.09, 1], [352, 0.06, 0.6]], 0.35, 0.0016);
        x.wind(0.04, 0.34, t => 0.2 * Math.sin(Math.PI * clamp01(t / 0.34)), t => 500 + 1200 * t, 0.8);
    }],
    // Sliding along bark (a loop): it grabs and lets go, over and over, and
    // the hollow log answers.
    logDrag: [2, 1, x => {
        const n = x.d.length;
        for (let at = 0; at < 1.98; at += x.range(0.007, 0.026)) {
            const g = 0.1 + 0.35 * x.rnd() ** 3, i0 = Math.floor(at * x.sr);
            for (const [f0, dec, lv] of [[125, 0.07, 1], [214, 0.05, 0.9], [365, 0.035, 0.6], [640, 0.02, 0.45]]) {
                const f = f0 * x.range(0.94, 1.06), m = Math.floor(dec * 1.5 * x.sr);
                for (let i = 0; i < m; i++) x.d[(i0 + i) % n] += Math.sin(TAU * f * i / x.sr) * g * lv * Math.min(1, i / 60) * Math.exp(-i / x.sr * 5 / dec);
            }
        }
        x.cracks(0, 2, 2600, 0.8, { bright: [0.12, 0.5], len: [0.002, 0.009], skew: 1, wrap: true });
    }],
    // Packed snow hitting a jacket: a soft "pff", then it falls apart.
    snowball: [0.45, 4, x => {
        x.thump(0, 170, 95, 0.06, 0.6); whump(x, 0, 1.4, 0.075, 1000);
        x.cracks(0, 0.04, 130, 0.8, { bright: [0.12, 0.45], skew: 1 });
        x.cracks(0.05, 0.36, 60, 0.28, { bright: [0.2, 0.6], len: [0.001, 0.005] });
    }],
    // The whole slope dropping an inch: felt first, then the crack runs.
    slab: [3.2, 2, x => {
        x.thump(0, 74, 27, 1.5, 1.3); x.thump(0.05, 50, 21, 2.2, 0.8);
        x.wind(0, 1.1, t => 2.2 * Math.min(1, t / 0.02) * Math.exp(-t * 5), t => 260 * Math.exp(-t * 3) + 45, 0.7);
        for (let i = 0; i < 16; i++) {                         // away across the hill
            const u = i / 15, at = 0.16 + 0.95 * u ** 1.25, g = 0.75 * (1 - u) ** 1.2 + 0.05;
            x.cracks(at, 0.05, Math.round(50 - 25 * u), g, { bright: [0.5 - 0.35 * u, 0.9 - 0.6 * u], len: [0.002, 0.012] });
            x.knock(at, [[x.range(240, 520), 0.05, 1]], g * 0.3, 0.001);
        }
        x.wind(0.5, 2.7, t => 1.5 * smooth(t / 1.4) * (1 - smooth((t - 1.5) / 1.2)), t => 85 + 50 * Math.sin(t * 9) ** 2, 0.8);
        x.cracks(0.6, 2.4, 420, 0.22, { bright: [0.04, 0.2], len: [0.006, 0.03], skew: 1 });
    }],
    // Biting frozen toffee: the crack, then chewing with his mouth shut.
    munch: [1.7, 3, x => {
        x.knock(0.02, [[1350, 0.018, 1], [2300, 0.012, 0.9], [3900, 0.007, 0.6]], 0.6, 0.0002);
        x.cracks(0.02, 0.05, 55, 1.3, { bright: [0.35, 0.9], len: [0.0008, 0.004] });
        for (let i = 0; i < 4; i++) {
            const at = 0.36 + i * 0.31 + x.range(-0.02, 0.02), g = 1.15 - i * 0.17;
            x.cracks(at, 0.11, 60 - i * 8, g, { bright: [0.1, 0.34], len: [0.002, 0.008], skew: 1.1 });
            x.thump(at, 150, 105, 0.05, 0.16 * g);
            x.wind(at + 0.12, 0.07, t => 0.05 * Math.sin(Math.PI * t / 0.07), () => 900, 2);       // jaw opening again
        }
        x.drive(2.6);
    }],
    // A collie: a hard-edged yap. The mouth snaps open and shut on it.
    bark: [0.34, 5, (x, v) => {
        const p = x.range(0.9, 1.12), d = x.range(0.13, 0.17);
        x.throat(0.004, d + 0.05, {
            f0: curve([[0, 330 * p], [0.028, 640 * p], [d * 0.6, 560 * p], [d, 330 * p]]),
            amp: t => Math.min(1, t / 0.007) * (1 - smooth((t - d * 0.55) / (d * 0.55))),
            tract: morph([0, [480, 1250, 2500, 3700]], [0.04, [1020, 1720, 2850, 4100]], [d, [520, 1150, 2450, 3700]]),
            breath: t => 0.3 + 0.35 * (t / d), rough: 0.035, sub: v % 2 ? 0.4 : 0.22, bw: [170, 210, 280, 380], tilt: 0.12, bright: 6,
        });
        x.drive(1.8); x.thump(0, 190, 120, 0.06, 0.25);
        x.wind(d, 0.12, t => 0.03 * Math.sin(Math.PI * clamp01(t / 0.12)), () => 1500, 0.9);
    }],
    // The snowy owl, as the males really do it: deep gruff hoots in pairs, the
    // first a shade higher, from a big chest with the beak shut.
    owl: [2.1, 3, x => {
        const p = x.range(0.95, 1.05);
        for (const [at, f, d, g] of [[0, 318, 0.36, 0.85], [0.56 + x.range(-0.03, 0.03), 292, 0.62, 1]]) {
            const e = t => smooth(t / 0.05) * (1 - smooth((t - d * 0.5) / (d * 0.5)));
            x.throat(at, d + 0.04, {
                f0: curve([[0, f * p * 0.8], [0.06, f * p * 1.03], [d * 0.55, f * p], [d, f * p * 0.8]]), amp: e,
                tract: morph([0, [300, 620, 1350, 2500]], [0.09, [390, 780, 1500, 2650]], [d, [290, 600, 1300, 2450]]),
                breath: t => 0.2 + 0.4 * (t / d) + 0.35 * Math.exp(-t / 0.03), rough: 0.03, sub: 0.14, bw: [150, 190, 300, 420], tilt: 0.3, bright: 3.5, g,
            });
            x.wind(at, d, t => 0.05 * e(t), () => 700, 1.2);         // air in the chest
        }
    }],
    // Its other call, every second flight: the cry films use for an eagle, a
    // red-tailed hawk's, pitched for a bigger bird. Hoarse, sliding down.
    owlHawk: [1.9, 3, x => {
        const p = x.range(0.95, 1.05), D = 1.6;
        x.cry(D, curve([[0, 1350 * p], [0.07, 1960 * p], [0.22, 2060 * p], [0.7, 1840 * p], [1.2, 1530 * p], [D, 1230 * p]]),
            t => smooth(t / 0.03) * (1 - smooth((t - 0.45) / 1.12)));
        x.lowpass(4200);
    }],
    // It going over: the air folding round big wings, then two slow beats.
    wings: [1.7, 2, x => {
        x.wind(0, 0.8, t => 0.9 * Math.exp(-(((t - 0.34) / 0.14) ** 2)), t => 950 - 700 * smooth(t / 0.7), 1.1);
        x.wind(0, 0.8, t => 0.3 * Math.exp(-(((t - 0.3) / 0.1) ** 2)), t => 2600 - 1700 * smooth(t / 0.6), 0.8);
        for (const [at, g] of [[0.75, 0.55], [1.15, 0.35]]) x.wind(at, 0.4, t => g * Math.sin(Math.PI * clamp01(t / 0.3)) ** 2, t => 330 + 260 * Math.sin(Math.PI * clamp01(t / 0.3)), 1.2);
    }],
    // A whitetail blowing: air blasted out of the nose, then gone in bounds.
    deer: [2.1, 3, x => {
        for (const [at, g, d] of [[0, 1, 0.26], [0.34, 0.5, 0.17]]) {
            const e = t => g * Math.min(1, t / 0.006) * Math.exp(-t * 4.5 / d) * (0.75 + 0.25 * Math.sin(t * TAU * 58));
            x.wind(at, d * 1.5, t => e(t) * 0.8, t => 2300 - 1900 * t, 1.6); x.wind(at, d * 1.5, t => e(t) * 0.6, () => 4300, 1.4); x.wind(at, d * 1.5, t => e(t) * 0.5, () => 900, 2);
        }
        for (let i = 0; i < 4; i++) for (const [o, k] of [[0, 0.7], [0.055, 1], [0.13, 0.8], [0.17, 0.6]]) {
            const at = 0.5 + i * 0.36 + o, g = 0.5 * k * (1 - i * 0.21);
            x.thump(at, 120, 66, 0.08, g); x.cracks(at, 0.08, 34, g * 0.65, { bright: [0.08, 0.35], len: [0.002, 0.009] });
        }
    }],
    // A big animal hurt: a cracked howl from a deep chest, huffing after.
    bearYelp: [1.9, 3, x => {
        const p = x.range(0.93, 1.07);
        x.throat(0, 0.62, {
            f0: curve([[0, 170 * p], [0.07, 385 * p], [0.22, 330 * p], [0.6, 120 * p]]), amp: t => Math.min(1, t / 0.018) * (1 - smooth((t - 0.28) / 0.33)),
            tract: morph([0, [330, 800, 1650, 2500]], [0.09, [690, 1180, 1980, 2850]], [0.6, [360, 760, 1600, 2450]]),
            breath: t => 0.22 + 0.3 * t, rough: 0.05, sub: 0.45, bw: [120, 150, 220, 320], tilt: 0.3, g: 1.2,
        });
        for (const [at, g] of [[0.78, 0.42], [1.24, 0.3]]) x.throat(at, 0.4, {
            f0: curve([[0, 150 * p], [0.12, 128 * p], [0.4, 82 * p]]), amp: t => Math.sin(Math.PI * clamp01(t / 0.4)) ** 0.7,
            tract: () => [380, 820, 1650, 2500], breath: () => 0.62, rough: 0.06, sub: 0.35, bw: [130, 160, 230, 320], tilt: 0.45, g,
        });
    }],
    hey: [0.7, 3, x => {
        const p = x.range(0.95, 1.06);
        x.throat(0, 0.56, {
            f0: curve([[0, 165 * p], [0.12, 262 * p], [0.26, 248 * p], [0.54, 150 * p]]), amp: t => (t < 0.055 ? 0.35 * t / 0.055 : 0.35 + 0.65 * smooth((t - 0.055) / 0.035)) * (1 - smooth((t - 0.3) / 0.25)),
            tract: morph([0, [620, 1720, 2520, 3500]], [0.16, [640, 1800, 2560, 3550]], [0.36, [400, 2150, 2750, 3600]]),
            breath: t => t < 0.07 ? 1 : 0.1, rough: 0.018, sub: 0.1, tilt: 0.05,
        });
    }],
    // Pea whistle: two pitches beating, chopped by the pea rattling round.
    whistle: [1.15, 2, x => {
        for (const [at, dur] of [[0, 0.17], [0.25, 0.72]]) {
            const n = Math.floor(dur * x.sr), i0 = Math.floor(at * x.sr);
            let a = 0, b = 0, pea = 0;
            for (let i = 0; i < n; i++) {
                const t = i / x.sr, on = Math.min(1, t / 0.012) * smooth((dur - t) / 0.045), up = 1 - 0.13 * Math.exp(-t * 90) - 0.05 * (1 - smooth((dur - t) / 0.05));
                pea += TAU * (33 + 5 * Math.sin(t * 13) + 2 * x.white()) / x.sr;
                const chop = 0.5 + 0.5 * Math.sin(pea), f = 2870 * up * (1 + 0.022 * chop);
                a += TAU * f / x.sr; b += TAU * f * 1.083 / x.sr;
                x.d[i0 + i] += on * (0.42 + 0.58 * chop) * (0.6 * Math.sin(a) + 0.38 * Math.sin(b) + 0.09 * Math.sin(2 * a) + 0.05 * Math.sin(a + b));
            }
            x.wind(at, dur, t => 0.13 * Math.min(1, t / 0.01) * smooth((dur - t) / 0.04), () => 3300, 1.5);
        }
    }],
    // Tex on a cheap PA: running speech with no words in it. Stressed and
    // drawled syllables, real consonants, the tune falling through a phrase.
    tex: [2.6, 5, x => {
        const keys = [[0, V.U]], amps = [[0, 0]], pitch = [[0, 150]], hiss = [];
        const base = x.range(118, 136), vowels = ['a', 'e', 'i', 'o', 'u', 'A', 'r', 'U'];
        let t = 0.02;
        while (t < 2.35) {
            const stress = x.rnd() < 0.38, len = stress ? x.range(0.15, 0.27) : x.range(0.065, 0.12), v = V[vowels[Math.floor(x.rnd() * 8)]], c = x.rnd();
            const fall = 1.22 - 0.3 * ((t % 1.3) / 1.3), g = stress ? 1 : 0.62;
            let on = t;
            if (c < 0.34) { amps.push([t, 0.02], [t + 0.045, 0.03]); hiss.push([t + 0.04, 0.02, x.range(1300, 3800), 0.45]); on = t + 0.055; }          // p t k b d g
            else if (c < 0.52) { amps.push([t, 0.04], [t + 0.07, 0.05]); hiss.push([t, 0.085, x.range(2800, 4800), 0.3]); on = t + 0.08; }           // s sh f
            else if (c < 0.74) { keys.push([t + 0.005, [270, 1150, 2300, 3200]], [t + 0.045, [270, 1150, 2300, 3200]]); amps.push([t, 0.35 * g], [t + 0.045, 0.35 * g]); on = t + 0.06; }   // m n l
            else { keys.push([t + 0.01, x.rnd() < 0.5 ? V.u : V.r]); amps.push([t, 0.5 * g]); on = t + 0.04; }                                          // w y r
            keys.push([on + 0.02, v]);
            if (stress) keys.push([on + len * 0.6, v], [on + len, V[x.rnd() < 0.5 ? 'U' : 'i']]);                                                     // the drawl slides off
            amps.push([on + 0.015, g], [on + len * 0.75, g * 0.85], [on + len, 0.2 * g]);
            pitch.push([on, base * fall], [on + len * 0.4, base * fall * (stress ? x.range(1.25, 1.5) : x.range(0.96, 1.08))], [on + len, base * fall * 0.94]);
            t = on + len;
            if (x.rnd() < 0.12) { amps.push([t + 0.03, 0], [t + 0.15, 0]); t += 0.16; }
        }
        amps.push([t + 0.04, 0]);
        const A = curve(amps);
        x.throat(0, 2.55, { f0: curve(pitch), amp: A, tract: morph(...keys), breath: () => 0.07, rough: 0.014, sub: 0.06, tilt: 0.2 });
        x.level();
        for (const [at, d, f, g] of hiss) x.wind(at, d, u => g * Math.sin(Math.PI * clamp01(u / d)), () => f, 1.4);
        x.highpass(420).highpass(300).lowpass(3300).drive(2.6).echo(0.13, 0.3);
    }],
    // People in a crowd, one at a time. audio.js makes a crowd of them.
    woo: [1.1, 6, (x, v) => {
        const hi = v % 2, p = (hi ? 330 : 205) * x.range(0.88, 1.15), d = x.range(0.6, 0.95);
        x.throat(0, d, {
            f0: curve([[0, p * 0.85], [d * 0.3, p * 1.55], [d * 0.65, p * 1.45], [d, p * 0.95]]), amp: t => Math.min(1, t / 0.05) * smooth((d - t) / (d * 0.4)),
            tract: morph([0, sized(V.u, hi ? 1.15 : 1)], [d * 0.4, sized([430, 960, 2300, 3300], hi ? 1.15 : 1)], [d, sized(V.u, hi ? 1.15 : 1)]), breath: () => 0.12, rough: 0.015, sub: 0.05, tilt: 0.1,
        });
    }],
    yeah: [0.95, 6, (x, v) => {
        const hi = v % 2, p = (hi ? 300 : 175) * x.range(0.9, 1.15), d = x.range(0.45, 0.85), k = hi ? 1.15 : 1;
        x.throat(0, d, {
            f0: curve([[0, p], [d * 0.25, p * 1.4], [d * 0.6, p * 1.25], [d, p * 0.75]]), amp: t => Math.min(1, t / 0.03) * smooth((d - t) / (d * 0.45)),
            tract: morph([0, sized(V.i, k)], [0.12, sized(V.A, k)], [d, sized(V.a, k)]), breath: () => 0.14, rough: 0.03, sub: 0.18, tilt: 0.05,
        });
    }],
    clap: [0.09, 5, x => {
        const f = x.range(850, 1500);
        for (const [at, g] of [[0, 0.5], [x.range(0.004, 0.009), 1]]) x.wind(at, 0.06, t => g * Math.min(1, t / 0.0006) * Math.exp(-t * 95), () => f, 1.6);
        x.wind(0.004, 0.05, t => 0.35 * Math.exp(-t * 130), () => 3200, 0.9);
    }],
    // What everybody rings at a race.
    cowbell: [0.4, 4, x => {
        const f = x.range(0.9, 1.14);
        x.knock(0, [[587, 0.3, 1], [845, 0.26, 0.95], [1290, 0.16, 0.5], [1910, 0.13, 0.5], [2680, 0.09, 0.35], [3890, 0.05, 0.25]].map(([a, d, l]) => [a * f, d, l]), 0.6, 0.0001);
        x.cracks(0, 0.004, 6, 0.4, { bright: [0.6, 1] });
    }],
};

const done = new Map();
export function render(name, variant, rate) {
    const key = `${name}|${variant}|${rate}`;
    if (done.has(key)) return done.get(key);
    const [secs, , make] = FOLEY[name], x = new Take(secs, rate, variant + 1 + name.length * 31);
    make(x, variant);
    // Clean: no rumble under it, level, no click at the end.
    if (name !== 'slab') x.highpass(28);
    x.level();
    const n = x.d.length, tail = Math.min(n, Math.floor(rate * 0.012));
    for (let i = 0; i < n; i++) x.d[i] *= 0.9 * (name === 'logDrag' ? 1 : Math.min(1, (n - i) / tail));
    done.set(key, x.d);
    return x.d;
}
