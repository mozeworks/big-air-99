import * as THREE from 'three';
import { CLIFFS, cliffEdge, cliffDrop, LOG_R, STUMP_H } from './powder.js';

// What stands on the powder level: the redwoods, the fallen ones you can
// slide, the stumps, and the rock on the cliff bands.

function paint(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
}
// Deep furrowed bark: long upright strips, dark in the cracks.
const barkTexture = () => paint(128, 128, (g, w, h) => {
    g.fillStyle = '#7d4630'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 64; i++) {
        const x = (i * 37.3) % w, t = 1.5 + (i * 7 % 5);
        g.fillStyle = ['#5a2e1f', '#93573c', '#4a2519', '#a4674a', '#6b3a27'][i % 5];
        g.globalAlpha = 0.55;
        const y = (i * 53) % h, len = 40 + (i * 29) % 80;
        g.fillRect(x, y, t, len); g.fillRect(x, y - h, t, len);
    }
});
const ringTexture = () => paint(128, 128, (g, w) => {
    g.fillStyle = '#c98a5c'; g.fillRect(0, 0, w, w);
    for (let r = 60; r > 2; r -= 5) {
        g.strokeStyle = r % 2 ? '#a5663f' : '#b87648'; g.lineWidth = 2;
        g.beginPath(); g.arc(64, 64, r, 0, 7); g.stroke();
    }
    g.strokeStyle = '#8a5233'; g.lineWidth = 1.5;
    for (const a of [0.4, 2.3, 4.1]) { g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52); g.stroke(); }
});

// A crown one unit wide and one unit tall (0 the snow, 1 the top): ragged
// tiers of drooping boughs, with snow caught on some of them.
function crownGeometry() {
    const greens = [0x2c6a43, 0x1f5536, 0x357a4c, 0x194a30].map(c => new THREE.Color(c)), snow = new THREE.Color(0xf4f8ff);
    const pos = [], col = [];
    let seed = 5;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const tri = (a, b, d, c) => { pos.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b); };
    const N = 11, SIDES = 7;
    for (let i = 0; i < N; i++) {
        const u = i / (N - 1), y = 0.36 + u * 0.56, tall = 0.105 - u * 0.02;
        const r = (0.62 + 0.38 * Math.sin(Math.min(1, u * 2.4) * Math.PI / 2)) * (1 - u * 0.84);
        const cx = (rand() - 0.5) * 0.16 * (1 - u), cz = (rand() - 0.5) * 0.16 * (1 - u), turn = rand() * 6;
        const ring = (k, yk, rough) => Array.from({ length: SIDES }, (_, n) => {
            const a = turn + n / SIDES * Math.PI * 2, q = r * k * (1 - rough * rand());
            return [cx + Math.cos(a) * q, yk - rough * 0.03 * rand(), cz + Math.sin(a) * q];
        });
        const hem = ring(1, y - tall * 0.5, 0.42), mid = ring(0.52, y + tall * 0.12, 0.2), tip = [cx * 0.5, y + tall * 0.62, cz * 0.5];
        for (let n = 0; n < SIDES; n++) {
            const m = (n + 1) % SIDES, g = greens[Math.floor(rand() * 4)];
            tri(mid[m], mid[n], tip, rand() < 0.5 ? snow : g);
            const c = rand() < 0.3 ? snow : g;
            tri(hem[n], mid[n], mid[m], c); tri(hem[n], mid[m], hem[m], c);
        }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.computeVertexNormals();
    return out;
}

const UP = new THREE.Vector3(0, 1, 0);

// trees: [{ x, y, z, r, h }]
export function buildRedwoods(scene, trees) {
    const n = trees.length;
    const bark = barkTexture();
    bark.repeat.set(3, 7);
    const trunkMat = new THREE.MeshLambertMaterial({ map: bark });
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 1, 1, 12, 1, true).translate(0, 0.5, 0), trunkMat, n);
    // Roots swelling out at the snow.
    const flare = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.89, 1.5, 1, 12, 1, true).translate(0, 0.5, 0), trunkMat.clone(), n);
    flare.material.map = bark.clone(); flare.material.map.repeat.set(3, 1);
    const crown = new THREE.InstancedMesh(crownGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const SINK = 2.2;      // into the slope, so the downhill side never shows its foot
    trees.forEach((t, i) => {
        q.setFromAxisAngle(UP, t.x * 13.7);
        m.compose(p.set(t.x, t.y - SINK, t.z), q, s.set(t.r, t.h * 0.92 + SINK, t.r));
        trunk.setMatrixAt(i, m);
        m.compose(p, q, s.set(t.r, SINK + 1.9, t.r));
        flare.setMatrixAt(i, m);
        const w = 2.6 + t.r * 1.5;
        m.compose(p.set(t.x, t.y, t.z), q, s.set(w, t.h * 1.04, w));
        crown.setMatrixAt(i, m);
        const k = 0.82 + ((i * 7) % 10) * 0.03;
        c.setRGB(k, k, k);
        trunk.setColorAt(i, c); flare.setColorAt(i, c); crown.setColorAt(i, c);
    });
    for (const o of [trunk, flare, crown]) { o.frustumCulled = false; scene.add(o); }
}

// Fallen redwoods: bark, sawn ends, and snow along the top where you slide.
// Returns rails (see Player.checkRail), the line being the top of the snow.
export function buildLogs(scene, logs, heightAt) {
    const bark = barkTexture();
    bark.repeat.set(3, 5);
    const side = new THREE.MeshLambertMaterial({ map: bark }), end = new THREE.MeshLambertMaterial({ map: ringTexture() });
    const snow = new THREE.MeshLambertMaterial({ color: 0xf6faff });
    return logs.map(l => {
        const a = new THREE.Vector3(l.x0, heightAt(l.x0, -l.s0) + 0.72, -l.s0);
        const b = new THREE.Vector3(l.x1, heightAt(l.x1, -l.s1) + 0.72, -l.s1);
        // Never under the snow in between.
        let lift = 0;
        for (let k = 0.1; k < 1; k += 0.1) {
            const x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
            lift = Math.max(lift, heightAt(x, z) + 0.5 - (a.y + (b.y - a.y) * k));
        }
        a.y += lift * 0.6; b.y += lift;
        const d = b.clone().sub(a), len = d.length(), dir = d.clone().normalize();
        const g = new THREE.Group();
        const wood = new THREE.Mesh(new THREE.CylinderGeometry(LOG_R * 0.86, LOG_R * 1.08, len, 14), [side, end, end]);
        wood.position.y = -LOG_R;
        g.add(wood);
        wood.position.set(0, len / 2, 0);
        // Snow lying along the top.
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(LOG_R * 0.55, LOG_R * 0.62, len * 0.97, 10), snow);
        g.add(cap);
        // A couple of snapped-off branch stubs, low on the sides.
        for (const [k, s] of [[0.3, 1], [0.55, -1], [0.8, 1]]) {
            const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.5, 6), side);
            stub.position.set(s * (LOG_R + 0.12), len * k, 0);
            stub.rotation.z = -s * 1.15;
            g.add(stub);
        }
        // Along +y: lay it down the line, with local +z as near up as it goes.
        const up = UP.clone().addScaledVector(dir, -dir.y).normalize(), right = new THREE.Vector3().crossVectors(dir, up);
        g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, dir, up));
        g.position.copy(a).addScaledVector(up, -LOG_R - 0.06);
        cap.position.set(0, len / 2, LOG_R * 0.52);
        scene.add(g);
        return { a, b, dir, len, log: true };
    });
}

// Stumps: sawn off flat, half buried, a cushion of snow round the foot.
export function buildStumps(scene, stumps, heightAt) {
    const bark = barkTexture();
    bark.repeat.set(4, 1);
    const side = new THREE.MeshLambertMaterial({ map: bark }), top = new THREE.MeshLambertMaterial({ map: ringTexture() });
    const snow = new THREE.MeshLambertMaterial({ color: 0xf2f7ff });
    return stumps.map(({ x, s, r }, i) => {
        const y = heightAt(x, -s), up = y + STUMP_H + r * 0.25;      // clear of the snow on the uphill side
        const g = new THREE.Group();
        const wood = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.35, 3, 14), [side, top, top]);
        wood.position.y = -1.5;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.62, 10, 5, 0, 7, 0, 1.5), snow);
        cap.scale.y = 0.16;
        cap.position.set(r * 0.22, -0.01, r * 0.18);
        g.add(wood, cap);
        g.position.set(x, up, -s);
        g.rotation.y = i * 1.7;
        scene.add(g);
        return { x, z: -s, r, top: up };
    });
}

// Broken rock all over the face of each cliff band.
export function buildCliffRock(scene, heightAt, halfWidth) {
    const spots = [];
    let seed = 17;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const c of CLIFFS) {
        for (let x = Math.max(c.x0, -halfWidth - 22); x < Math.min(c.x1, halfWidth + 22); x += 0.95) {
            const drop = cliffDrop(c, x);
            if (drop < 0.7 || c.h < 3) continue;       // the pillows are all snow
            const s = cliffEdge(c, x), low = heightAt(x, -(s + 0.05));
            for (let y = 0.1; y < drop - 0.35; y += 0.95) {
                const size = 0.75 + rand() * 0.45;
                spots.push({ x: x + (rand() - 0.5) * 0.5, y: Math.min(low + y + rand() * 0.3, low + drop - size * 0.75), z: -(s - 0.38 + rand() * 0.25), size });
            }
        }
    }
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const rock = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    spots.forEach((t, i) => {
        q.setFromEuler(e.set(rand() * 6, rand() * 6, rand() * 6));
        m.compose(p.set(t.x, t.y, t.z), q, sc.set(t.size, t.size * 0.85, t.size * 0.7));
        rock.setMatrixAt(i, m);
        rock.setColorAt(i, col.setHex([0x5b5f6a, 0x4a4d57, 0x6c6f78, 0x57524f][Math.floor(rand() * 4)]));
    });
    rock.frustumCulled = false;
    scene.add(rock);
}
