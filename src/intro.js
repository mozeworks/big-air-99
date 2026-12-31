import * as THREE from 'three';
import { LIP_S, CLIFF_S } from './course.js';

// The title sequence: a loop of flyovers round the mountain (the range, the
// deer, a rider off the kicker, a bear, the cliff) behind the logo, until
// somebody presses something. The page around it is #intro in index.html.
// It borrows the game's own deer, bear and rider; finish() hands them back.
const CUT = 0.45;                 // seconds of white either side of a cut
const G = 9.81;
const STAND_OFF = 6;              // how far the camera is from the bear at the end
// The deer: [x, s] of the middle of them, then [across, down, facing, a buck?] for each.
const DEER_AT = [-19.5, 487], DEER_GROUP = 99;
const DEER = [[-1.4, -1.6, 0.9, true], [-0.6, 1.4, 2.1, false], [1.4, 2.9, 0.2, false], [1, 6.2, 1.4, false]];

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const curve = pts => new THREE.CatmullRomCurve3(pts, false, 'centripetal');

// ---------------------------------------------------------------- clouds
// Fair-weather cumulus: soft balls heaped on a flat base, grey underneath.
function cloudTexture(seed) {
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const puff = (x, y, r, rgb, a) => {
        const k = g.createRadialGradient(x, y, 0, x, y, r);
        k.addColorStop(0, `rgba(${rgb},${a})`);
        k.addColorStop(0.45, `rgba(${rgb},${a * 0.7})`);
        k.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = k;
        g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const balls = Array.from({ length: 46 }, () => {
        const u = rand() * 2 - 1, tall = Math.pow(1 - u * u, 0.8);
        const r = 20 + 34 * tall * (0.5 + rand() * 0.5);
        return [256 + u * 185, 178 - rand() * 95 * tall, r];
    });
    for (const [x, y, r] of balls) puff(x, y + r * 0.35, r * 1.15, '176,196,226', 0.42);
    for (const [x, y, r] of balls) puff(x - r * 0.1, y - r * 0.12, r, '255,255,255', 0.6);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class Intro {
    // deps: { player, herd, course, heightAt, normalAt, flurries, powder, camera, veil(k) }
    constructor(scene, deps) {
        Object.assign(this, { scene }, deps);
        this.active = true;
        this.look = V();
        this.shots = [this.range(), this.deer(), this.jump(), this.bear(), this.cliff()];
        this.buildClouds();
        this.i = -1;
        this.next();
    }

    buildClouds() {
        this.clouds = new THREE.Group();
        const maps = [11, 47, 83].map(cloudTexture);
        this.mats = maps.map(map => new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, opacity: 0.92 }));
        // [x, height over the top of the run, s, width]: a bank to come down
        // through at the start, then a few over the trees all the way down.
        const spots = [
            [-34, 62, 62, 70], [30, 70, 78, 80], [-6, 52, 96, 60], [56, 50, 120, 85], [-70, 48, 130, 95],
            [-110, 40, 210, 120], [105, 30, 250, 125], [-95, 5, 360, 120], [120, -5, 420, 140], [-130, -40, 520, 150], [85, -45, 600, 120], [-50, -62, 720, 130], [60, -70, 780, 150],
        ];
        const top = this.heightAt(0, 0);
        this.drift = spots.map(([x, h, s, w], i) => {
            const c = new THREE.Sprite(this.mats[i % 3]);
            c.position.set(x, top + h, -s);
            c.scale.set(w * (i % 2 ? -1 : 1), w * 0.5, 1);
            this.clouds.add(c);
            return x;
        });
        this.scene.add(this.clouds);
    }

    // A point over the snow: x across, s down the run, h up.
    at(x, s, h) { return V(x, this.heightAt(x, -s) + h, -s); }

    // -------------------------------------------------------------- shots
    // Each: { secs, start?(), step(t, u, dt) }, which sets camera, look and fov.

    // Out of the clouds, over the top of the run, with the range beyond.
    range() {
        const path = curve([this.at(-26, -26, 74), this.at(-12, 20, 52), this.at(4, 70, 25), this.at(2, 122, 9)]);
        const aim = curve([this.at(20, 330, 150), this.at(8, 330, 112), this.at(0, 300, 62), this.at(0, 250, 20)]);
        return {
            secs: 8, fov: 60, big: true,
            step: (t, u) => { path.getPoint(ease(u) * 0.35 + u * 0.65, this.camera.position); aim.getPoint(u, this.look); },
        };
    }

    // Slowly past some deer. They look up, and then they're off.
    // (Put where the hill levels out: on the steeps everything looks tipped over.)
    deer() {
        const c = V();
        let cast = [], bolted = false;
        return {
            secs: 6.5, fov: 34,
            start: () => {
                bolted = false;
                this.herd.reset();
                cast = this.herd.deer.slice(0, DEER.length);
                DEER.forEach(([dx, ds, yaw, buck], i) => {
                    const d = cast[i];
                    if (!d) return;
                    const s = DEER_AT[1] + ds;
                    let x = DEER_AT[0] + dx;
                    while (x < -17.5 && this.course.inBranches(x, -s, 0.4)) x += 0.5;
                    d.place(x, this.heightAt(x, -s), -s, -1, DEER_GROUP, buck);
                    d.yaw = yaw;
                    d.t = i * 1.7;
                });
                c.copy(this.at(DEER_AT[0], DEER_AT[1], 1.35));
            },
            step: (t, u) => {
                const k = ease(u);
                this.camera.position.copy(this.at(-7.5 - 2.5 * k, DEER_AT[1] - 13 + 5 * u, 3 + 2 * k));
                this.look.copy(c);
                this.look.z += 1.6;           // them to the right, clear of the logo
                if (t > 4.6 && !bolted) { bolted = true; if (cast[0]) this.herd.bolt(cast[0]); }
            },
        };
    }

    // Someone goes off the kicker with a method, seen from down beside the gap.
    jump() {
        const p = this.player, RUN = 1.7, SPEED = 17.5;
        const s0 = LIP_S - RUN * SPEED, off = V(0, 0, 0);
        let left = false, rise = 0;
        return {
            secs: 5.3, fov: 50,
            start: () => {
                p.reset();
                left = false;
                p.rider.settle();
                rise = Math.atan2(this.heightAt(0, -LIP_S + 0.3) - this.heightAt(0, -LIP_S + 1.3), 1);
            },
            step: (t, u, dt) => {
                if (t < RUN) {
                    const s = s0 + SPEED * t;
                    p.state = 'ride';
                    p.pos.copy(this.at(0, s, 0));
                    p.vel.set(0, 0, -SPEED);
                    this.normalAt(0, -s, p.normal);
                    p.charge = ease((t - RUN + 0.9) / 0.6);
                } else {
                    if (!left) {
                        left = true;
                        p.state = 'air';
                        p.charge = 0; p.airTime = 0; p.popped = false;
                        p.takeoff = { nearLip: true, y: p.pos.y, feature: {} };
                        off.copy(this.at(0, LIP_S, 0));
                        this.powder.emit(off, { x: 0, y: 1, z: -3 }, 22, 2.2, 1.4, 0.7);
                    }
                    // Slowed a touch, so he hangs there.
                    const a = (t - RUN) * 0.82, vy = Math.sin(rise + 0.12) * SPEED + 2.2;
                    p.airTime = a;
                    p.vel.set(0, vy - G * a, -SPEED);
                    p.pos.set(0, off.y + vy * a - G * a * a / 2, off.z - SPEED * a);
                    // The board stays out until it would be time to land.
                    const held = a > 0.3 && a < 2.1;
                    if (held && !p.grab.held) Object.assign(p.grab, { held: true, type: 'method', time: 0 });
                    if (held) p.grab.time = a - 0.3;
                    else p.grab.held = false;
                }
                p.syncVisual(dt, {}, this.time);
                // From out by the side of the gap, low, then going along with him.
                const s = -p.pos.z, k = ease(u);
                const cs = LIP_S + 13 + 15 * k, side = p.rider.goofy ? -1 : 1;    // his front
                this.camera.position.copy(this.at(side * (10.5 - 2 * k), cs, 2.4));
                // On him, and zoomed to keep him about the same size; just over
                // to one side of the middle, clear of the logo.
                const gap = this.camera.position.distanceTo(p.pos), out = ease((t - RUN + 0.2) / 0.7);
                this.look.set(p.pos.x, p.pos.y + 0.9 + 0.35 * out, p.pos.z);
                this.zoom = Math.min(46, 2 * Math.atan((4.6 - 1.7 * out) / gap) * 180 / Math.PI);
            },
        };
    }

    // A bear comes out of the trees, has a look at you, and stands up.
    bear() {
        const b = this.player.bear, from = V(), dir = V(), WALK = 3.1, PACE = 1.25;
        let spot = null;
        // Level-ish open snow between the trees and the run, with nothing in the way.
        const find = () => {
            for (let n = 0; n < 400; n++) {
                const x = -(20.5 + (n * 0.37) % 5), s = n % 2 ? 136 + (n * 1.3) % 24 : 474 + (n * 1.3) % 20;
                let ok = true;
                for (let k = 0; ok && k < 12; k += 0.8) ok = !this.course.inBranches(x + k, -s - k * 0.35, k < 6 ? 1 : 0.6);
                if (ok && !this.course.signs.some(({ group: g, r }) => Math.hypot(g.position.x - x, g.position.z + s) < r + 5)) return { x, s, side: -1 };
            }
            return { x: -20, s: 482, side: -1 };
        };
        return {
            secs: 6.6, fov: 42,
            start: () => {
                this.player.reset();                    // (hides the bear, and puts the rider away)
                spot ??= find();
                b.charge(from.copy(this.at(spot.x, spot.s, 0)), 1);
                b.active = false;                       // ours to move, not the game's
                dir.set(-spot.side, 0, -0.35).normalize();
                b.body.position.set(0, 0, 0);
                b.root.rotation.set(0, Math.atan2(dir.x, dir.z), 0);
            },
            step: (t, u, dt) => {
                const gone = Math.min(t, WALK) * PACE, r = b.root.position;
                r.copy(from).addScaledVector(dir, gone);
                r.y = this.heightAt(r.x, r.z);
                const up = ease((t - WALK - 0.3) / 0.55), walking = 1 - ease((t - WALK + 0.3) / 0.4);
                // Four legs, diagonal pairs, and the head low and swinging.
                const step = Math.sin(t * 5.2);
                b.legs.forEach((leg, i) => { leg.rotation.x = (i === 0 || i === 3 ? 1 : -1) * step * 0.42 * walking; });
                b.body.rotation.x = -1.1 * up + Math.sin(t * 9) * 0.03 * up;
                b.body.rotation.z = Math.sin(t * 5.2) * 0.03 * walking + Math.sin(t * 2.4) * 0.06 * up;
                b.head.rotation.x = (0.3 + Math.sin(t * 2.6) * 0.08) * walking + (0.55 + Math.sin(t * 15) * 0.14) * up;
                b.head.rotation.y = Math.sin(t * 1.7) * 0.35 * walking;
                if (up > 0) { b.legs[0].rotation.x = (-0.8 + Math.sin(t * 8) * 0.35) * up; b.legs[1].rotation.x = (-0.8 - Math.sin(t * 8) * 0.35) * up; }
                // Standing on his hind legs, not sat in the snow.
                b.legs[2].rotation.x += 1.1 * up; b.legs[3].rotation.x += 1.1 * up;
                b.body.position.set(0, 0.97 * up, 0.5 * up);
                // Backing off in front of him, and round a little.
                const d = STAND_OFF + 3.4 * (1 - ease(u * 1.3)), a = Math.atan2(dir.x, dir.z) - 0.95 + 0.45 * u;
                const x = r.x + Math.sin(a) * d, z = r.z + Math.cos(a) * d;
                this.camera.position.set(x, Math.max(r.y + 0.9, this.heightAt(x, z) + 0.8), z);
                this.look.set(r.x, r.y + 1.05 + 0.8 * up, r.z);
                const shake = up * (1 - ease((t - WALK - 1) / 1.6)) * 0.05;
                this.look.x += Math.sin(t * 47) * shake; this.look.y += Math.sin(t * 61) * shake;
            },
        };
    }

    // Fast and low at the cliff, out over the edge, and up into the clouds.
    cliff() {
        const s = CLIFF_S;
        const edge = this.heightAt(-9, -(s - 1));
        const path = curve([this.at(-6, s - 92, 5), this.at(-8, s - 45, 2.6), V(-9, edge + 2.2, -(s - 3)), V(-7, edge + 6, -(s + 38)), V(-2, edge + 26, -(s + 84))]);
        const aim = curve([V(-7, edge + 4, -(s - 10)), V(-4, edge - 24, -(s + 36)), V(0, edge - 66, -(s + 78)), V(4, edge - 30, -(s + 170)), V(20, edge + 74, -(s + 270))]);
        return {
            secs: 7, fov: 66,
            start: () => { this.player.reset(); },
            step: (t, u) => { path.getPoint(u, this.camera.position); aim.getPoint(u, this.look); },
        };
    }

    // --------------------------------------------------------------- loop
    next() {
        this.i = (this.i + 1) % this.shots.length;
        this.t = 0;
        this.shot = this.shots[this.i];
        this.zoom = null;
        this.shot.start?.();
        document.body.classList.toggle('intro-big', !!this.shot.big);
    }

    // Moves the camera on. The game draws the frame.
    step(dt, time) {
        this.time = time;
        this.t += dt;
        if (this.t >= this.shot.secs) this.next();
        const { secs, fov } = this.shot, cam = this.camera;
        this.shot.step(this.t, this.t / secs, dt);
        this.herd.update(dt, cam.position, 0);
        // Never under the snow, whatever the hill does.
        cam.position.y = Math.max(cam.position.y, this.heightAt(cam.position.x, cam.position.z) + 0.7);
        cam.lookAt(this.look);
        // Upright phones see as much across as they would down.
        const f = this.zoom ?? fov;
        cam.fov = cam.aspect >= 1.2 ? f : Math.min(88, 2 * Math.atan(Math.tan(f * Math.PI / 360) * Math.min(1.8, 1.2 / cam.aspect)) * 180 / Math.PI);
        cam.updateProjectionMatrix();
        // Snow in the air all the way through.
        this.flurries.keep();
        this.flurries.target = 0.55;
        this.clouds.children.forEach((c, i) => { c.position.x = this.drift[i] + Math.sin(time * 0.03 + i) * 9; });
        this.veil(Math.max(1 - ease(this.t / CUT), ease((this.t - secs + CUT) / CUT)));
    }

    // Everything back where the game expects it.
    finish() {
        this.active = false;
        this.scene.remove(this.clouds);
        for (const m of this.mats) { m.map.dispose(); m.dispose(); }
        document.body.classList.remove('intro', 'intro-big');
        this.veil(0);
        this.player.bear.body.position.set(0, 0, 0);
        this.player.bear.head.rotation.y = 0;
        this.player.reset();
        this.herd.reset();
    }
}
