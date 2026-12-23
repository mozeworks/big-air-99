// Frame timing, for finding jitters. In the console, or from a test:
//   const perf = await import('/tools/perf.js');
//   await perf.live(20)      on a normal page (?demo): the real frame gaps
//   perf.step(1500)          with &film: steps the run, waits for the GPU after
//                            each frame, and lists every slow one and what was new in it
const stats = a => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y), at = q => +s[Math.min(s.length - 1, Math.floor(s.length * q))].toFixed(1);
    return { n: s.length, mean: +(a.reduce((x, y) => x + y, 0) / s.length).toFixed(1), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
};

export function live(secs) {
    const G = window.__game, gaps = [], late = [], tasks = [];
    let po;
    try { po = new PerformanceObserver(l => l.getEntries().forEach(e => tasks.push(Math.round(e.duration)))); po.observe({ entryTypes: ['longtask'] }); } catch { }
    return new Promise(done => {
        let last = null, t0 = null;
        requestAnimationFrame(function tick(t) {
            if (last !== null) { gaps.push(t - last); if (t - last > 25) late.push([Math.round(t - last), G.player.state, Math.round(G.player.s)]); }
            last = t; t0 ??= t;
            if (t - t0 < secs * 1000) return requestAnimationFrame(tick);
            po?.disconnect();
            done({ fps: +(1000 * gaps.length / (last - t0)).toFixed(1), gaps: stats(gaps), late: late.length, worst: late.sort((a, b) => b[0] - a[0]).slice(0, 12), longtasks: tasks, ratio: G.renderer.getPixelRatio(), size: [G.renderer.domElement.width, G.renderer.domElement.height], hidden: document.hidden });
        });
    });
}

export function step(frames, { ms = 24000, gpu = true, over = 2.5 } = {}) {
    const G = window.__game, R = G.renderer, P = G.player, gl = R.getContext(), px = new Uint8Array(4), real = R.render;
    const total = [], logic = [], draw = [], calls = [], tris = [], log = [];
    let inDraw = 0, sounds = 0, soundMs = 0;
    R.render = function (...a) { const t = performance.now(); real.apply(this, a); inDraw += performance.now() - t; };
    const f0 = G.sound.foley, S = G.sound;
    S.foley = function (...a) { const t = performance.now(), r = f0.apply(this, a); soundMs += performance.now() - t; sounds++; return r; };
    const start = performance.now(), info = R.info;
    let was = [info.programs.length, info.memory.geometries, info.memory.textures], state = P.state;
    for (let i = 0; i < frames && !P.finished && performance.now() - start < ms; i++) {
        inDraw = soundMs = sounds = 0;
        const t = performance.now();
        G.frame(1 / 60);
        const js = performance.now() - t;
        if (gpu) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const all = performance.now() - t, now = [info.programs.length, info.memory.geometries, info.memory.textures];
        total.push(all); logic.push(js - inDraw); draw.push(inDraw); calls.push(info.render.calls); tris.push(info.render.triangles);
        log.push({ i, all, js: js - inDraw, draw: inDraw, soundMs, s: Math.round(P.s), state: P.state + (P.state !== state ? ' (new)' : ''), shaders: now[0] - was[0], geos: now[1] - was[1], tex: now[2] - was[2] });
        was = now; state = P.state;
    }
    R.render = real; delete S.foley;
    const mid = stats(total).p50, r1 = x => +x.toFixed(1);
    return {
        end: P.state + ' s' + Math.round(P.s), total: stats(total), logic: stats(logic), draw: stats(draw), calls: stats(calls).max, tris: stats(tris).max,
        slow: log.filter(f => f.all > Math.max(mid * over, mid + 6)).sort((a, b) => b.all - a.all).slice(0, 16)
            .map(f => `#${f.i} ${r1(f.all)}ms = logic ${r1(f.js)}${f.soundMs > 0.5 ? ` (sound ${r1(f.soundMs)})` : ''} + draw ${r1(f.draw)} | s${f.s} ${f.state}${f.shaders ? ` | +${f.shaders} shaders` : ''}${f.tex > 0 ? ` +${f.tex} textures` : ''}${f.geos > 0 ? ` +${f.geos} shapes` : ''}`),
    };
}
