// Keeps the motion even. Two things make a game look jittery that aren't slow
// code: measuring time with a clock that wobbles (so he moves unevenly over
// perfectly even frames), and a machine that almost keeps up (so some frames
// stay on screen twice as long as others).
//
// tick(t) takes the time the browser gives each frame, which is the screen's
// own, and returns the seconds since the last one, or null for a frame to sit
// out. Each WINDOW it looks at how it's going:
//  - a fast screen (120 Hz) it can't fill: draw every other frame, dead even,
//    rather than now one and now the other;
//  - under 60 or so: onCut(step) gives up some sharpness, then more. If all of
//    it made no difference the drawing wasn't the trouble (a 30 Hz screen, battery
//    saver): onUndo(0) puts it back, and leaves it.
const WINDOW = 1.5, GAP = 0.1, OK = 1 / 54;

export class Pace {
    // steps: how many cuts there are to make.
    constructor({ steps, onCut, onUndo }) {
        Object.assign(this, { steps, onCut, onUndo });
        this.last = null;
        this.half = false;
        this.cuts = 0;
        this.before = 0;        // how it ran before any cuts
        this.done = false;
        this.skip = 2;          // windows to let pass: still loading
        this.clear();
    }
    clear() { this.sum = this.n = 0; this.all = []; }

    tick(t) {
        if (this.last === null) { this.last = t; return 1 / 60; }
        const d = (t - this.last) / 1000;
        if (d <= 0 || this.half && d < 0.0115) return null;
        this.last = t;
        if (d < GAP) this.watch(d);          // (longer is a hidden tab or a load)
        return d;
    }

    watch(d) {
        this.sum += d; this.n++;
        this.all.push(d);
        if (this.sum < WINDOW) return;
        const mean = this.sum / this.n, quick = this.all.sort((a, b) => a - b)[Math.floor(this.n * 0.1)];
        this.clear();
        if (this.skip > 0) { this.skip--; return; }
        if (!this.half && quick < 0.0115 && mean > quick * 1.12) { this.half = true; this.skip = 1; return; }
        if (this.done || mean < OK) return;
        this.skip = 1;
        if (this.cuts < this.steps) {
            this.before ||= mean;
            return this.onCut(this.cuts++);
        }
        this.done = true;
        if (mean > this.before * 0.93) this.onUndo(this.cuts = 0);
    }
}
