// Speed lines: thin streaks rushing out from the point you're heading for,
// drawn on a 2D canvas over the game once you're really moving.

export class SpeedLines {
    constructor(after) {
        this.canvas = document.createElement('canvas');
        Object.assign(this.canvas.style, { pointerEvents: 'none', width: '100%', height: '100%' });
        after.after(this.canvas);
        this.ctx = this.canvas.getContext('2d');
        this.lines = [];
        this.k = 0;
        this.drawn = false;
    }

    // `amount` 0..1, (cx, cy) the vanishing point in 0..1 screen space,
    // `scale` the render's pixel ratio (the retro look draws at half res).
    update(dt, amount, cx, cy, scale = 1) {
        const c = this.canvas;
        const w = Math.round(innerWidth * scale), h = Math.round(innerHeight * scale);
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        c.classList.toggle('retro', scale < 1);
        this.k += (amount - this.k) * Math.min(1, dt * 4);
        if (this.k < 0.02 && !this.lines.length) {
            if (this.drawn) { this.ctx.clearRect(0, 0, w, h); this.drawn = false; }
            return;
        }
        const diag = Math.hypot(w, h);
        // Spawn more streaks the faster you go.
        let n = this.k * 140 * dt;
        while (n > 0) {
            if (Math.random() < n) this.lines.push({
                a: Math.random() * Math.PI * 2,
                r: diag * (0.16 + Math.random() * 0.1),
                v: diag * (0.7 + Math.random() * 0.6),
                len: diag * (0.06 + Math.random() * 0.1),
                life: 0,
            });
            n -= 1;
        }
        const ctx = this.ctx, x0 = cx * w, y0 = cy * h;
        ctx.clearRect(0, 0, w, h);
        const lw = Math.max(1, 2 * scale);
        ctx.lineCap = 'round';
        const keep = [];
        for (const l of this.lines) {
            l.r += l.v * dt;
            l.life += dt;
            if (l.r > diag * 0.6) continue;   // just past the corners
            keep.push(l);
            // Fade in from the middle, strongest out at the edges.
            const t = Math.min(1, (l.r / diag - 0.16) / 0.14);
            const alpha = Math.min(1, this.k * 1.1) * t * Math.min(1, l.life * 8);
            const ca = Math.cos(l.a), sa = Math.sin(l.a);
            // A blue-grey shadow under the white streak, so it reads on
            // snow as well as on sky.
            for (const [style, width, a] of [['#3a5a8c', lw * 2.2, alpha * 0.35], ['#ffffff', lw, alpha]]) {
                ctx.globalAlpha = a;
                ctx.strokeStyle = style;
                ctx.lineWidth = width;
                ctx.beginPath();
                ctx.moveTo(x0 + ca * l.r, y0 + sa * l.r);
                ctx.lineTo(x0 + ca * (l.r + l.len), y0 + sa * (l.r + l.len));
                ctx.stroke();
            }
        }
        this.lines = keep;
        ctx.globalAlpha = 1;
        this.drawn = true;
    }
}
