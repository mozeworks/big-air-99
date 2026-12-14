// Debug helper, loaded from the console in ?film mode:
//   const m = await import('/tools/contact.js'); await m.sheet({...})
// Steps the game and tiles frames from a close camera into one image.
export async function sheet({ skip = 300, every = 8, count = 12, cols = 4, side = 2.2, ahead = 1.6, up = 0.6, w = 320, h = 240, until = null } = {}) {
    const g = window.__game, p = g.player, V = g.camera.position.constructor;
    const f = new V(), r = new V();
    g.cam.fixed = pl => {
        pl.forward(f); f.y = 0; f.normalize();
        r.set(-f.z, 0, f.x);
        return new V().copy(pl.pos).addScaledVector(f, ahead).addScaledVector(r, side).add(new V(0, up, 0));
    };
    g.cam.fov = 40; g.cam.snap = true;
    for (let i = 0; i < skip; i++) { g.frame(1 / 60); if (until && until(p)) break; }
    const out = document.createElement('canvas');
    out.width = w * cols; out.height = h * Math.ceil(count / cols);
    const ctx = out.getContext('2d');
    ctx.font = '14px monospace'; ctx.fillStyle = '#000';
    for (let k = 0; k < count; k++) {
        for (let i = 0; i < every; i++) g.frame(1 / 60);
        g.cam.snap = true; g.frame(0.0001);
        const src = g.renderer.domElement;
        const x = (k % cols) * w, y = Math.floor(k / cols) * h;
        const sc = Math.max(w / src.width, h / src.height);
        ctx.drawImage(src, (src.width - w / sc) / 2, (src.height - h / sc) / 2, w / sc, h / sc, x, y, w, h);
        ctx.fillText(`${k} ${p.state} ${(p.speed * 3.6).toFixed(0)}`, x + 6, y + 16);
    }
    g.cam.fixed = null;
    let img = document.getElementById('__sheet');
    if (!img) { img = document.createElement('img'); img.id = '__sheet'; Object.assign(img.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', objectFit: 'contain', background: '#222', zIndex: 99 }); document.body.append(img); }
    img.src = out.toDataURL('image/jpeg', 0.85);
    return { state: p.state };
}
