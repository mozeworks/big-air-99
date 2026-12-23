import * as THREE from 'three';

// Where a rail goes. A straight one (or a log) is just its two ends; a bent
// one also has `path`: points along it, evenly spaced. t runs 0..1.
const spot = (r, t) => {
    const f = Math.min(Math.max(t, 0), 1) * (r.path.length - 1), i = Math.min(r.path.length - 2, Math.floor(f));
    return [i, f - i];
};

export function railAt(r, t, out) {
    if (!r.path) return out.copy(r.a).addScaledVector(r.dir, t * r.len);
    const [i, k] = spot(r, t);
    return out.lerpVectors(r.path[i], r.path[i + 1], k);
}

// The way it's heading there, eased from one stretch to the next.
const _d = new THREE.Vector3();
export function railDir(r, t, out) {
    if (!r.path) return out.copy(r.dir);
    const P = r.path, [i, k] = spot(r, t), at = j => Math.min(P.length - 1, Math.max(0, j));
    out.subVectors(P[at(i + 1)], P[at(i - 1)]).normalize();
    _d.subVectors(P[at(i + 2)], P[at(i)]).normalize();
    return out.lerp(_d, k).normalize();
}

// How far along it `pos` is, seen from above; null off either end.
export function railNear(r, pos) {
    if (!r.path) {
        const t = _d.subVectors(pos, r.a).dot(r.dir) / r.len;
        return t < 0 || t > 1 ? null : t;
    }
    const P = r.path, n = P.length - 1;
    if (-pos.z < -P[0].z || -pos.z > -P[n].z) return null;
    let best = Infinity, at = 0;
    for (let i = 0; i < n; i++) {
        const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z;
        const k = Math.min(1, Math.max(0, ((pos.x - a.x) * dx + (pos.z - a.z) * dz) / (dx * dx + dz * dz)));
        const d = (a.x + dx * k - pos.x) ** 2 + (a.z + dz * k - pos.z) ** 2;
        if (d < best) { best = d; at = (i + k) / n; }
    }
    return at;
}

// Where it is across the hill, this far down.
export function railX(r, s) {
    if (!r.path) return r.a.x;
    const P = r.path;
    for (let i = 1; i < P.length; i++) if (-P[i].z >= s) return P[i].x;
    return P[P.length - 1].x;
}

// A bent rail through pts ([s, x, height off the snow]): the pipe, its posts,
// and how to follow it.
export function buildBentRail(scene, { pts, color }, heightAt) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([s, x, h]) => new THREE.Vector3(x, heightAt(x, -s) + h, -s)), false, 'centripetal');
    const len = curve.getLength(), path = curve.getSpacedPoints(Math.ceil(len / 0.4));
    const paint = new THREE.MeshPhongMaterial({ color, specular: 0x888888, shininess: 60 });
    const steel = new THREE.MeshLambertMaterial({ color: 0x3a3f47 });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, path.length * 2, 0.06, 10).translate(0, -0.055, 0), paint));
    for (const p of [path[0], path[path.length - 1]]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), paint);
        cap.position.copy(p).y -= 0.055;
        g.add(cap);
    }
    // Posts, on a foot sunk in the snow.
    const n = Math.max(3, Math.round(len / 3.4));
    for (let i = 0; i <= n; i++) {
        const p = curve.getPointAt(0.03 + 0.94 * i / n), y = heightAt(p.x, p.z), h = p.y - y;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, h + 0.2, 8), steel);
        post.position.set(p.x, y + h / 2 - 0.12, p.z);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 10), steel);
        foot.position.set(p.x, y + 0.02, p.z);
        g.add(post, foot);
    }
    scene.add(g);
    const a = path[0], b = path[path.length - 1];
    return { a, b, dir: b.clone().sub(a).normalize(), len, path };
}
