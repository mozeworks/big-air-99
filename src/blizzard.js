import * as THREE from 'three';
import { campPose } from './offboard.js';
import { buildDog } from './celebrate.js';
import { IS_PIPE, IS_POWDER } from './level.js';

// Now and then the weather turns on him. The snow closes in until he's riding
// blind, so he digs in behind a wall of snow blocks with his little stove,
// eats an energy bar, sleeps it off with the dog curled up against him, and
// wakes up to a bluebird morning.
export const BLIZZARD_CHANCE = 0.08;                 // of a run having one
// (Deep powder: only in the open field up top. Blind in the redwoods is no fun.)
const FROM_S = IS_PIPE ? 60 : IS_POWDER ? 40 : 90, TO_S = IS_PIPE ? 170 : IS_POWDER ? 80 : 430;   // where it rolls in
const BUILD = 6;                                     // seconds from first flakes to blind
const BLIND = IS_PIPE ? 24 : IS_POWDER ? 20 : 13;                     // how far you can see at its worst (the pipe's camera hangs further back)
const CLOSE = 0.7;                                   // the last of it going white
const CLEAR = 2.5;                                   // and how fast it blows over

const clamp01 = k => Math.min(1, Math.max(0, k));
const ease = k => { k = clamp01(k); return k * k * (3 - 2 * k); };
const C = c => new THREE.Color(c);

// ---------------------------------------------------------------- the light
// Everything the storm does to the look of the place. white: 0 clear .. 1
// can't see your board. night: 0 day .. 1 dark. dawn: pink in the sky.
export class Weather {
    constructor(scene, { sky, hemi, sun, peaks }) {
        Object.assign(this, { scene, sky, hemi, sun, peaks });
        this.day = { near: scene.fog.near, far: scene.fog.far, fog: scene.fog.color.clone(), hemi: hemi.intensity, sun: sun.intensity };
        this.c = { storm: C(0xe4eaf1), night: C(0x1a2742), dawn: C(0xf3b79c), skyNight: C(0x1b2a4d), skyDawn: C(0xffc2ae) };
        this.clear = true;
        this.white = this.night = this.dawn = 0;
    }

    set(white, night = 0, dawn = 0) {
        const clear = !white && !night && !dawn;
        if (clear && this.clear) return;
        this.white = white; this.night = night; this.dawn = dawn;
        const { scene, day, c } = this, fog = scene.fog;
        fog.near = day.near * (1 - white) ** 2 + 0.5 * (1 - (1 - white) ** 2);
        fog.far = day.far * (BLIND / day.far) ** white;
        fog.color.copy(day.fog).lerp(c.storm, white).lerp(c.dawn, dawn * 0.6).lerp(c.night, night);
        this.hemi.intensity = day.hemi * (1 - 0.72 * night);
        this.sun.intensity = day.sun * (1 - 0.75 * white) * (1 - 0.94 * night);
        this.sky.material.color.setHex(0xffffff).lerp(c.skyDawn, dawn).lerp(c.skyNight, night);
        // The sky and the far peaks have no fog on them: fade them out into it.
        scene.background = clear ? null : fog.color;
        for (const m of [this.sky.material, ...this.peaks]) {
            if (m.transparent === clear) { m.transparent = !clear; m.needsUpdate = true; }
            m.opacity = m === this.sky.material ? 1 - white : Math.max(0, 1 - white / 0.7);
        }
        this.clear = clear;
    }
}

// ----------------------------------------------------------------- the camp
const mat = (color, emissive = 0) => new THREE.MeshLambertMaterial({ color, emissive, flatShading: true });
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };

// Built like the rig: he sits at the middle looking along +x.
function buildCamp() {
    const g = new THREE.Group(), snow = mat(0xf2f6fc), snow2 = mat(0xe2eaf5), metal = mat(0xb9c0c8), dark = mat(0x2a2d33);
    // A level floor dug into the slope.
    // (Its sides slope away into the hill like shovelled snow.)
    const floor = mesh(new THREE.CylinderGeometry(1.45, 3.9, 1.3, 28), new THREE.MeshLambertMaterial({ color: 0xf2f6fc }), 0.1, -0.65, 0);
    const fp = floor.geometry.attributes.position;
    for (let i = 0; i < fp.count; i++) {
        const a = Math.atan2(fp.getZ(i), fp.getX(i)), r = 1 + 0.06 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 7);
        if (Math.hypot(fp.getX(i), fp.getZ(i)) > 0.1) { fp.setX(i, fp.getX(i) * r); fp.setZ(i, fp.getZ(i) * r); }
    }
    g.add(floor);
    // Windbreak: courses of cut snow blocks round his back.
    for (let row = 0; row < 4; row++) {
        const n = 9 - row, span = 2.5 - row * 0.28, r = 1.35 - row * 0.05;
        for (let i = 0; i < n; i++) {
            const a = Math.PI + (i / (n - 1) - 0.5) * span;
            const b = mesh(new THREE.BoxGeometry(0.26, 0.3, span * r / (n - 1) * 0.97), (i + row) % 2 ? snow : snow2,
                Math.cos(a) * r, 0.14 + row * 0.29, Math.sin(a) * r);
            b.rotation.set(0, -a, 0.06 * row + Math.sin(i * 7 + row * 3) * 0.04);
            g.add(b);
        }
    }
    // Stove: gas can, burner, flame, pot.
    const stove = new THREE.Group();
    stove.add(mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.11, 10), mat(0xd8352a), 0, 0.055, 0));
    stove.add(mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.05, 8), dark, 0, 0.135, 0));
    const flame = mesh(new THREE.ConeGeometry(0.05, 0.1, 7), new THREE.MeshBasicMaterial({ color: 0x58b4ff, fog: false }), 0, 0.19, 0);
    const core = mesh(new THREE.ConeGeometry(0.028, 0.07, 6), new THREE.MeshBasicMaterial({ color: 0xffc860, fog: false }), 0, 0.185, 0);
    stove.add(flame, core);
    for (let i = 0; i < 3; i++) {
        const a = i * 2.1;
        stove.add(mesh(new THREE.BoxGeometry(0.012, 0.15, 0.012), metal, Math.cos(a) * 0.068, 0.175, Math.sin(a) * 0.068));
    }
    stove.add(mesh(new THREE.CylinderGeometry(0.1, 0.095, 0.11, 12), metal, 0, 0.3, 0));
    stove.add(mesh(new THREE.BoxGeometry(0.13, 0.015, 0.025), dark, 0.16, 0.32, 0));
    stove.position.set(0.98, 0, 0.1);
    // (Lights only exist while he's camping: they'd cost every frame otherwise.)
    const light = new THREE.PointLight(0xffa650, 2.2, 7, 1.4);
    light.position.set(0.02, 0.5, 0);
    stove.add(light);
    g.add(stove);
    g.userData = { flame, core, light, stove };
    return g;
}

function buildBar() {
    const g = new THREE.Group();
    const bar = mesh(new THREE.BoxGeometry(0.045, 0.13, 0.028).translate(0, 0.065, 0), mat(0x6b3f1f), 0, 0.02, 0);
    const wrap = mesh(new THREE.BoxGeometry(0.055, 0.1, 0.038), mat(0xffd21f, 0x3a2c00), 0, 0, 0);
    const stripe = mesh(new THREE.BoxGeometry(0.057, 0.03, 0.04), mat(0xe0341f, 0x300800), 0, 0, 0);
    g.add(bar, wrap, stripe);
    g.userData = { bar };
    // In his fist: across the palm, sticking out past the thumb (glove space).
    g.position.set(0.045, 0.1, -0.06);
    g.rotation.z = -Math.PI / 2;
    return g;
}

// Seconds into the camp: warm up, eat, nod off while the night goes by, morning.
export const CAMP = { eat: 2.8, bites: [3.7, 4.7, 5.7], sleep: 6.6, dawn: 8.6, up: 10.2, end: 11.8 };
const CLOCK = [[0, 21 * 60 + 14], [CAMP.sleep, 21 * 60 + 52], [CAMP.up, 24 * 60 + 6 * 60 + 41], [CAMP.end, 24 * 60 + 6 * 60 + 43]];

function clockAt(t) {
    let i = 0;
    while (i < CLOCK.length - 2 && t > CLOCK[i + 1][0]) i++;
    const [[t0, m0], [t1, m1]] = [CLOCK[i], CLOCK[i + 1]];
    const m = Math.floor(m0 + (m1 - m0) * clamp01((t - t0) / (t1 - t0))) % 1440;
    const h = Math.floor(m / 60);
    return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export class Blizzard {
    // hooks: { weather, flurries, groundAt, spotFor(player), puff(at, n), sound, veil(k), caption(clock, line) }
    constructor(scene, hooks) {
        this.scene = scene;
        this.h = hooks;
        this.camp = buildCamp();
        this.bar = buildBar();
        this.dog = buildDog();
        this.dog.visible = true;
        // Snow settling on his head, his shoulders and the dog's back.
        this.caps = [0.135, 0.09, 0.09, 0.12].map(r => {
            const m = mesh(new THREE.IcosahedronGeometry(r, 1), mat(0xffffff));
            m.visible = false;
            return m;
        });
        this.camPos = new THREE.Vector3();
        this.look = new THREE.Vector3();
        this.pose = null;
        this.at = null;
        this.phase = null;      // null | build | close | camp | clear
        this.k = 0;             // how bad it is, 0..1
    }

    get active() { return this.phase !== null; }       // any of it going on
    get camping() { return this.phase === 'camp'; }

    reset(chance = BLIZZARD_CHANCE) {
        if (this.camping) this.strike();
        this.at = Math.random() < chance ? FROM_S + Math.random() * (TO_S - FROM_S) : null;
        this.phase = null;
        this.k = 0;
        this.h.weather.set(0);
        this.h.flurries.gale = 0;
        this.h.veil(0);
        this.h.sound.storm(0);
    }

    // Every frame. canStart: riding along with nothing else going on.
    // Returns true on the frame it rolls in.
    update(dt, p, canStart) {
        if (this.phase === null) {
            if (this.at === null || p.s < this.at || !canStart) return false;
            this.at = null;
            this.phase = 'build';
            this.k = 0;
            return true;
        }
        if (this.camping) return false;
        const down = p.finished || p.state === 'crashed' || p.state === 'ready' || p.state === 'mount' || p.state === 'hike' || p.bearing;
        if (this.phase !== 'clear' && down) this.phase = 'clear';    // it's had its fun: blow over
        if (this.phase === 'clear') {
            this.k = Math.max(0, this.k - dt / CLEAR);
            this.veilK = Math.max(0, (this.veilK || 0) - dt / 0.5);
        } else {
            this.k = Math.min(1, this.k + dt / BUILD);
            // Blind: stop as soon as he's down on the snow.
            if (this.k >= 1 && this.phase === 'build' && canStart && p.state === 'ride') { this.phase = 'close'; this.veilK = 0; }
            if (this.phase === 'close') this.veilK = Math.min(1, this.veilK + dt / CLOSE);
        }
        this.show(dt);
        if (this.phase === 'close' && this.veilK >= 1) this.pitch(p);
        else if (this.phase === 'clear' && this.k <= 0) this.phase = null;
        return false;
    }

    show() {
        const w = ease(this.k);
        this.h.weather.set(w * 0.94);
        this.h.flurries.gale = w;
        if (w > 0) this.h.flurries.keep();
        this.h.veil(ease(this.veilK || 0));
        this.h.sound.storm(w);
    }

    // Behind the white: move him to a good spot and set up camp.
    pitch(p) {
        const spot = this.h.spotFor(p);
        p.campAt(spot.s, spot.x);
        this.phase = 'camp';
        this.t = 0;
        this.bite = 0;
        this.player = p;
        const { rig, root, goofy } = p.rider;
        // Looking down the hill and in toward the middle of the run.
        const f = new THREE.Vector3(spot.x > 0 ? -0.55 : 0.55, 0, -1).normalize();
        this.yaw = Math.atan2(-f.z, f.x);
        this.base = p.pos.clone();
        // The floor is level with the uphill side of the slope's middle.
        this.base.y += 0.16;
        this.camp.position.copy(this.base);
        this.camp.rotation.y = this.yaw;
        this.scene.add(this.camp);
        rig.add(this.dog, ...this.caps);
        this.barked = false;
        p.rider.rGlove.add(this.bar);
        root.position.copy(this.base);
        root.rotation.set(0, this.yaw + (goofy ? Math.PI : 0), 0);
        // Watched from the dog's side, whichever that is.
        const side = new THREE.Vector3(-f.z, 0, f.x).multiplyScalar(goofy ? 1 : -1);
        this.camp.userData.stove.position.z = goofy ? 0.1 : -0.1;
        this.from = this.base.clone().addScaledVector(f, 3.9).addScaledVector(side, 1.7);
        this.to = this.base.clone().addScaledVector(f, 3.2).addScaledVector(side, 1.15);
        for (const c of [this.from, this.to]) c.y = Math.max(this.base.y + 1.05, this.h.groundAt(c.x, c.z) + 0.7);
        this.look.copy(this.base).addScaledVector(f, 0.35).y += 0.58;
        this.stepCamp(0);
    }

    // Curled up on the snow against his leg, on the side away from the board
    // (rig space, so it swaps sides with his stance). Never takes his eyes off
    // the energy bar; sleeps with his head on him; up and wagging by morning.
    poseDog(t, { eating, asleep, shiver, wake }) {
        const dog = this.dog, { body, head, fl, hl, tail } = dog.userData, S = 1.1;
        const breath = Math.sin(t * 2.2) * 0.012, up = wake * 0.5;
        dog.scale.setScalar(S);
        dog.rotation.set(0, Math.PI / 2, Math.sin(t * 43) * 0.012 * shiver);
        dog.position.set(0.06, -0.315 * S + up * 0.12, DOG_Z);
        body.rotation.set(-0.35 * up, 0, 0);
        body.scale.set(1 + breath, 1 + breath, 1);
        // Front paws out ahead, back legs folded alongside.
        for (const l of fl) l.rotation.x = -1.5 + 1.0 * up;
        hl.forEach((l, i) => { l.position.x = (i ? 1 : -1) * 0.11; l.rotation.x = -1.5; });
        // His side is dog -x (rig +z). Look up at the bar, then flop onto his leg.
        const beg = eating * (1 - asleep);
        head.position.y = 0.28 - 0.1 * asleep;
        head.rotation.set(-0.35 * beg + 0.25 * asleep - 0.2 * wake, -0.75 * beg - 0.45 * asleep - 0.3 * wake + Math.sin(t * 0.9) * 0.15 * (1 - asleep) * (1 - beg),
            0.45 * asleep + Math.sin(t * 2.6) * 0.16 * beg);
        const wag = Math.max(beg * 0.6, wake);
        tail.rotation.set(-0.15 + 0.5 * wake, 0.9 * (1 - wag) + Math.sin(t * (12 + 8 * wake)) * 0.5 * wag, 0);
        if (wake > 0.6 && !this.barked) { this.barked = true; this.h.sound.bark(2); }
    }

    // Pack it all away.
    strike() {
        this.scene.remove(this.camp);
        this.bar.removeFromParent();
        this.dog.removeFromParent();
        for (const c of this.caps) c.removeFromParent();
        this.h.caption(null);
        this.phase = null;
        this.k = 0;
    }

    // Skipping goes to the morning, not past it.
    skip() { if (this.camping && this.t > 0.8 && this.t < CAMP.up) this.t = CAMP.up; }

    // True once he's up and it's time to ride.
    stepCamp(dt) {
        const t = this.t += dt, h = this.h, rider = this.player.rider;
        const dawn = ease((t - CAMP.dawn) / (CAMP.up - CAMP.dawn));
        const asleep = ease((t - CAMP.sleep) / 0.8) * (1 - ease((t - CAMP.up) / 0.4));
        const storm = 1 - ease((t - CAMP.sleep - 0.4) / 2);
        // The sky: a black howling night, then pink, then blue.
        const gone = ease((t - CAMP.dawn - 0.6) / 2);
        h.weather.set(0.8 * storm, 1 - dawn, Math.sin(Math.PI * clamp01(dawn * 0.5 + gone * 0.5)) * 0.9);
        h.flurries.gale = storm;
        if (storm > 0.02) h.flurries.keep();
        h.veil(1 - ease(t / 0.9));
        h.sound.storm(storm * 0.8);
        // Bites: hand up, chomp, a bit less bar.
        let up = 0;
        CAMP.bites.forEach((b, i) => {
            up = Math.max(up, ease(1 - Math.abs(t - b) / 0.42));
            if (t >= b && this.bite === i) { this.bite++; h.sound.munch(); }
        });
        const eating = ease((t - CAMP.eat) / 0.4) * (1 - ease((t - CAMP.sleep + 0.35) / 0.35));
        // Nothing left of it but the wrapper.
        this.bar.visible = eating > 0.5;
        this.bar.userData.bar.scale.y = 1 - this.bite * 0.3;
        const shiver = storm * (1 - asleep) * (1 - up * 0.7);
        this.pose = campPose(this.pose, t, { eating, up, asleep, shiver, hug: ease((t - CAMP.eat) / 0.5) * (1 - ease((t - CAMP.up - 0.5) / 0.4)), head: rider.head.position, wake: ease((t - CAMP.up) / 0.5) });
        rider.pose = this.pose;
        rider.flail = 0;
        rider.motion.lookW = 0;
        rider.update(t);
        this.poseDog(t, { eating, asleep, shiver, wake: ease((t - CAMP.up) / 0.5) });
        // Snow settles on him all night, and he shakes it off.
        const pile = ease((t - 1) / 8.5);
        const shook = t > CAMP.up + 0.35;
        if (shook && this.caps[0].visible) {
            h.puff(_v.copy(this.base).setY(this.base.y + 0.6), 40);
            h.sound.splat?.();
        }
        const hp = rider.head.position;
        this.caps.forEach((c, i) => {
            c.visible = !shook && pile > 0.05 && dt > 0;
            if (i === 0) c.position.copy(hp).add(_v.set(-0.02, 0.14, 0).applyQuaternion(rider.head.quaternion));
            else if (i === 3) c.position.set(0.02, 0.24, DOG_Z);
            else c.position.set(0, 0.5, i === 1 ? -0.19 : 0.19).applyQuaternion(rider.torso.quaternion).add(rider.torso.position);
            c.scale.set(pile, pile * 0.55, pile);
        });
        // The stove burns down by morning.
        const { flame, core, light } = this.camp.userData;
        const fire = (1 - dawn) * (0.85 + Math.sin(t * 23) * 0.08 + Math.sin(t * 37) * 0.07);
        flame.visible = core.visible = fire > 0.05;
        flame.scale.setScalar(Math.max(0.01, fire)); core.scale.setScalar(Math.max(0.01, fire));
        light.intensity = 2.2 * fire;
        this.camPos.lerpVectors(this.from, this.to, ease(t / CAMP.end));
        h.caption(clockAt(t), t < CAMP.eat ? 'WHITEOUT. DUG IN FOR THE NIGHT'
            : t < CAMP.sleep ? 'DINNER: ONE FROZEN ENERGY BAR'
            : t < CAMP.up - 0.4 ? 'Z'.repeat(1 + Math.floor(t * 2) % 3) : 'BLUEBIRD!');
        if (t < CAMP.end) return false;
        this.strike();
        h.weather.set(0);
        h.flurries.gale = 0;
        h.sound.storm(0);
        return true;
    }
}
const _v = new THREE.Vector3();
const DOG_Z = -0.43;      // how far over from him the dog lies
