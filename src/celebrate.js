import * as THREE from 'three';

// Finish line: two spring-break fans in bikinis and fuzzy snow boots run out,
// hug the rider, and hearts float up. Every few runs it's a happy border
// collie instead: gallops out barking, does a lap around him, then jumps up
// on him with its tail going. Played before the RUN COMPLETE screen.
const mat = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
const SKIN = [0xe8b896, 0xa86b45];
const SUITS = [[0xff2d8a, 0xffe14d], [0x19d3c5, 0xff7a1a]];      // bikini, then hair
const BOOT = 0xf4efe6;

function box(w, h, d, color, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    return m;
}

// Built facing +Z, feet at y = 0. Limbs hang from pivots so they can swing.
function buildFan(i) {
    const skin = SKIN[i], [suit, hair] = SUITS[i];
    const g = new THREE.Group();
    const limb = (x, y, parts) => {
        const p = new THREE.Group();
        p.position.set(x, y, 0);
        for (const m of parts) p.add(m);
        g.add(p);
        return p;
    };
    const legL = limb(-0.09, 0.82, [box(0.12, 0.62, 0.13, skin, 0, -0.31, 0), box(0.17, 0.26, 0.2, BOOT, 0, -0.7, 0.02)]);
    const legR = limb(0.09, 0.82, [box(0.12, 0.62, 0.13, skin, 0, -0.31, 0), box(0.17, 0.26, 0.2, BOOT, 0, -0.7, 0.02)]);
    g.add(box(0.3, 0.14, 0.17, suit, 0, 0.84, 0));                        // bottoms
    g.add(box(0.27, 0.42, 0.16, skin, 0, 1.12, 0));                       // torso
    g.add(box(0.29, 0.11, 0.18, suit, 0, 1.24, 0.005));                   // top
    g.add(box(0.06, 0.12, 0.17, skin, 0, 1.38, 0));                       // neck
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 0), mat(skin));
    head.position.set(0, 1.52, 0);
    g.add(head);
    g.add(box(0.27, 0.12, 0.26, hair, 0, 1.62, -0.02));                   // hair on top
    g.add(box(0.27, 0.42, 0.08, hair, 0, 1.38, -0.12));                   // and down the back
    g.add(box(0.2, 0.05, 0.04, 0x111111, 0, 1.54, 0.11));                 // shades
    const armL = limb(-0.18, 1.3, [box(0.08, 0.55, 0.09, skin, 0, -0.27, 0)]);
    const armR = limb(0.18, 1.3, [box(0.08, 0.55, 0.09, skin, 0, -0.27, 0)]);
    g.userData = { legL, legR, armL, armR };
    g.scale.setScalar(0.93);
    g.visible = false;
    return g;
}

// Border collie, built facing +Z with its feet at y = 0: black coat, white
// blaze, muzzle, ruff, legs and tail tip, tan eyebrows. The front half hangs
// off a pivot at the hips so it can rear up onto its back legs.
const DOG = { black: 0x17171a, white: 0xf3f1ec, tan: 0xc4823a, pink: 0xe8708a };
export function buildDog() {
    const root = new THREE.Group();
    const HIP = new THREE.Vector3(0, 0.36, -0.18);
    const body = new THREE.Group();
    body.position.copy(HIP);
    root.add(body);
    const onBody = (m) => { m.position.sub(HIP); body.add(m); return m; };
    onBody(box(0.2, 0.19, 0.5, DOG.black, 0, 0.42, 0.02));                // back and sides
    onBody(box(0.14, 0.05, 0.3, DOG.white, 0, 0.33, 0.06));               // belly
    onBody(box(0.22, 0.23, 0.15, DOG.white, 0, 0.44, 0.26));              // white ruff
    const neck = onBody(box(0.13, 0.17, 0.12, DOG.black, 0, 0.55, 0.3));
    neck.rotation.x = -0.5;
    const head = new THREE.Group();
    head.position.set(0, 0.64, 0.37).sub(HIP);
    body.add(head);
    head.add(box(0.15, 0.13, 0.15, DOG.black, 0, 0, 0.02));                // skull
    head.add(box(0.04, 0.02, 0.15, DOG.white, 0, 0.066, 0.02));            // blaze over the top
    head.add(box(0.04, 0.1, 0.02, DOG.white, 0, 0.01, 0.095));             // and down the face
    head.add(box(0.085, 0.07, 0.11, DOG.white, 0, -0.03, 0.13));           // muzzle
    head.add(box(0.04, 0.03, 0.03, DOG.black, 0, -0.008, 0.19));           // nose
    const tongue = box(0.04, 0.012, 0.07, DOG.pink, 0, -0.075, 0.15);
    tongue.rotation.x = 0.55;
    head.add(tongue);
    for (const sx of [-1, 1]) {
        head.add(box(0.026, 0.016, 0.01, DOG.tan, sx * 0.04, 0.035, 0.096));   // eyebrows
        head.add(box(0.018, 0.018, 0.01, 0x2a1a0e, sx * 0.04, 0.012, 0.097));  // eyes
        const ear = box(0.05, 0.075, 0.02, DOG.black, sx * 0.05, 0.095, -0.01);
        ear.rotation.set(0.35, 0, -sx * 0.3);                               // tips folded forward
        head.add(ear);
    }
    const leg = (parent, x, y, z, parts) => {
        const p = new THREE.Group();
        p.position.set(x, y, z);
        for (const m of parts) p.add(m);
        parent.add(p);
        return p;
    };
    const fl = [-1, 1].map(sx => leg(body, sx * 0.065, 0.36 - HIP.y, 0.24 - HIP.z, [
        box(0.055, 0.34, 0.06, DOG.white, 0, -0.17, 0), box(0.06, 0.03, 0.08, DOG.white, 0, -0.335, 0.012)]));
    const hl = [-1, 1].map(sx => leg(root, sx * 0.07, 0.36, -0.16, [
        box(0.075, 0.17, 0.11, DOG.black, 0, -0.06, 0), box(0.05, 0.24, 0.05, DOG.white, 0, -0.22, -0.01),
        box(0.06, 0.03, 0.08, DOG.white, 0, -0.345, 0.0)]));
    const tail = leg(body, 0, 0.45 - HIP.y, -0.22 - HIP.z, [
        box(0.07, 0.07, 0.3, DOG.black, 0, 0, -0.15), box(0.078, 0.078, 0.07, DOG.white, 0, 0, -0.32)]);
    root.userData = { body, head, fl, hl, tail };
    root.visible = false;
    return root;
}

function heartGeometry() {
    const s = new THREE.Shape();
    s.moveTo(0, -0.5);
    s.bezierCurveTo(-0.15, -0.3, -0.5, -0.1, -0.5, 0.15);
    s.bezierCurveTo(-0.5, 0.45, -0.1, 0.5, 0, 0.25);
    s.bezierCurveTo(0.1, 0.5, 0.5, 0.45, 0.5, 0.15);
    s.bezierCurveTo(0.5, -0.1, 0.15, -0.3, 0, -0.5);
    return new THREE.ShapeGeometry(s, 6);
}

const easeOut = t => 1 - (1 - t) * (1 - t);

export class Celebration {
    constructor(scene, hooks) {
        this.hooks = hooks;              // { groundAt, spray, sound }
        this.fans = [buildFan(0), buildFan(1)];
        scene.add(...this.fans);
        this.dog = buildDog();
        scene.add(this.dog);
        const geo = heartGeometry();
        this.hearts = Array.from({ length: 30 }, (_, i) => {
            const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
                color: i % 3 ? 0xff2d6f : 0xff8fb8, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
            m.visible = false;
            m.userData = { life: 0 };
            scene.add(m);
            return m;
        });
        this.active = false;
        this.duration = 6;
    }

    // at: where the rider stops; along: his direction of travel (unit, flat).
    start(at, along, done) {
        const g = this.hooks.groundAt;
        this.at = at.clone();
        this.done = done;
        this.t = 0;
        this.nextHeart = 0;
        this.active = true;
        const side = new THREE.Vector3(-along.z, 0, along.x);
        for (const h of this.hearts) h.visible = false;
        // Half the runs (or always with ?dog) the dog comes out instead.
        this.withDog = Math.random() < (this.hooks.dogOdds ?? 0.5);
        for (const f of this.fans) f.visible = !this.withDog;
        this.dog.visible = this.withDog;
        if (this.withDog) {
            const d = this.dog.userData;
            d.side = side.clone();
            d.near = at.clone().addScaledVector(side, 1.0);
            d.from = at.clone().addScaledVector(side, 12).addScaledVector(along, 3);
            d.from.y = g(d.from.x, d.from.z);
            d.barked = 0;
            this.dog.position.copy(d.from);
            this.hooks.sound?.bark(3);
            return;
        }
        // One hugs him from the front, one from behind (he rides sideways).
        this.fans.forEach((f, i) => {
            const s = i ? -1 : 1;
            f.userData.hug = at.clone().addScaledVector(side, 0.5 * s);
            f.userData.from = at.clone().addScaledVector(side, 13 * s).addScaledVector(along, 4 + i * 2);
            f.userData.from.y = g(f.userData.from.x, f.userData.from.z);
            f.position.copy(f.userData.from);
            f.visible = true;
        });
        for (const h of this.hearts) h.visible = false;
        this.hooks.sound?.cheer();
    }

    stop() {
        this.active = false;
        for (const f of this.fans) f.visible = false;
        this.dog.visible = false;
        for (const h of this.hearts) h.visible = false;
    }

    // The dog: gallop out, a lap around him, then up on its back legs with
    // its front paws on him, bouncing, tail wagging, barking now and then.
    updateDog(t, dt) {
        const dog = this.dog, d = dog.userData, g = this.hooks.groundAt, at = this.at;
        const RUN_END = 1.9, LAP_END = 3.3;
        let gallop = 0;
        d.tail.rotation.set(0.35, Math.sin(t * 19) * 0.7, 0);                 // happy tail, the whole time
        d.head.rotation.set(0, 0, Math.sin(t * 2.3) * 0.18);                  // a little head tilt
        if (t < RUN_END) {
            const k = Math.min(1, Math.max(0, (t - 0.25) / (RUN_END - 0.25)));
            dog.position.lerpVectors(d.from, d.near, easeOut(k));
            dog.lookAt(d.near.x + (d.near.x - d.from.x), dog.position.y, d.near.z + (d.near.z - d.from.z));
            gallop = k < 1 ? 1 : 0;
            if (k > 0 && k < 1) this.hooks.spray?.(dog.position, 1);
        } else if (t < LAP_END) {
            // One quick lap around him, starting and ending on his side.
            const u = (t - RUN_END) / (LAP_END - RUN_END), a = u * Math.PI * 2;
            const fwd = new THREE.Vector3(d.side.z, 0, -d.side.x);
            const r = 0.95;
            dog.position.copy(at).addScaledVector(d.side, Math.cos(a) * r).addScaledVector(fwd, Math.sin(a) * r);
            const tx = -Math.sin(a), tz = Math.cos(a);                        // tangent, in (side, fwd)
            dog.lookAt(dog.position.x + d.side.x * tx + fwd.x * tz, dog.position.y, dog.position.z + d.side.z * tx + fwd.z * tz);
            gallop = 0.8;
            if (d.barked < 1) { d.barked = 1; this.hooks.sound?.bark(2); }
        } else {
            // Up on him: hind feet planted beside him, front paws on his chest.
            const him = this.hooks.riderPos?.() || at;
            const spot = him.clone().addScaledVector(d.side, 0.52);
            dog.position.lerp(spot, Math.min(1, dt * 8));
            dog.lookAt(him.x, dog.position.y, him.z);
            const hop = Math.abs(Math.sin((t - LAP_END) * 6.5));
            d.body.rotation.x = -0.9 - hop * 0.12;
            d.fl.forEach((l, i) => { l.rotation.x = -0.75 + Math.sin(t * 13 + i * 2) * 0.3; });   // pawing at him
            d.hl.forEach(l => { l.rotation.x = 0.35; });
            d.head.rotation.x = 0.5;                                          // looking up at his face
            if (d.barked < 2 && t > LAP_END + 0.4) { d.barked = 2; this.hooks.sound?.bark(2); }
            if (d.barked < 3 && t > LAP_END + 1.7) { d.barked = 3; this.hooks.sound?.bark(1); }
        }
        dog.position.y = g(dog.position.x, dog.position.z);
        if (gallop) {
            // Bounding gallop: front pair, then back pair, body rocking.
            const ph = t * 16;
            d.fl.forEach((l, i) => { l.rotation.x = Math.sin(ph + i * 0.3) * 0.9 * gallop; });
            d.hl.forEach((l, i) => { l.rotation.x = Math.sin(ph + Math.PI + i * 0.3) * 0.9 * gallop; });
            d.body.rotation.x = Math.sin(ph + 0.6) * 0.1 * gallop;
            d.head.rotation.x = -Math.sin(ph) * 0.12;
            dog.position.y += Math.abs(Math.sin(ph)) * 0.07 * gallop;
        } else if (t < LAP_END) {
            d.fl.forEach(l => { l.rotation.x = 0; });
            d.hl.forEach(l => { l.rotation.x = 0; });
            d.body.rotation.x = 0;
        }
    }

    // camera: hearts turn to face it.
    update(dt, camera) {
        if (!this.active) return;
        this.t += dt;
        const t = this.t, g = this.hooks.groundAt;
        if (this.withDog) this.updateDog(t, dt);
        else this.fans.forEach((f, i) => {
            const u = f.userData;
            // Run in (staggered), then hold on with a little bounce.
            const k = Math.min(1, Math.max(0, (t - 0.3 - i * 0.25) / 1.7));
            f.position.lerpVectors(u.from, u.hug, easeOut(k));
            f.position.y = g(f.position.x, f.position.z);
            f.lookAt(u.hug.x + (this.at.x - u.hug.x) * 4, f.position.y, u.hug.z + (this.at.z - u.hug.z) * 4);
            if (k < 1) {
                const ph = t * 15 + i;
                u.legL.rotation.x = Math.sin(ph) * 0.8;
                u.legR.rotation.x = -Math.sin(ph) * 0.8;
                u.armL.rotation.set(-Math.sin(ph) * 0.9, 0, 0);
                u.armR.rotation.set(Math.sin(ph) * 0.9, 0, 0);
                f.position.y += Math.abs(Math.sin(ph)) * 0.08;
                if (k > 0) this.hooks.spray?.(f.position, 1);
            } else {
                // Arms wrapped around him, one heel kicked up.
                u.legL.rotation.x = 0;
                u.legR.rotation.x = 0.6 + Math.sin(t * 5 + i) * 0.15;     // foot popped up behind
                u.armL.rotation.set(-1.1, 0, 0.5);
                u.armR.rotation.set(-1.1, 0, -0.5);
                f.position.y += Math.abs(Math.sin(t * 5 + i)) * 0.03;
            }
        });

        // Hearts float up from the hug once they've arrived.
        if (t > 2.1 && t < this.duration - 1 && t >= this.nextHeart) {
            this.nextHeart = t + 0.14;
            const h = this.hearts.find(x => !x.visible);
            if (h) {
                h.visible = true;
                h.position.copy(this.at).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.3 + Math.random() * 0.4, (Math.random() - 0.5) * 1.2));
                h.userData = { life: 0, max: 1.6 + Math.random() * 0.8, sway: Math.random() * 6, size: 0.18 + Math.random() * 0.16 };
            }
        }
        for (const h of this.hearts) {
            if (!h.visible) continue;
            const u = h.userData;
            u.life += dt;
            if (u.life >= u.max) { h.visible = false; continue; }
            h.position.y += dt * 1.1;
            h.position.x += Math.sin(u.life * 4 + u.sway) * dt * 0.4;
            const pop = Math.min(1, u.life / 0.2);
            h.scale.setScalar(u.size * pop);
            h.material.opacity = Math.min(1, (u.max - u.life) / 0.5);
            h.quaternion.copy(camera.quaternion);
        }

        if (t >= this.duration) {
            this.active = false;          // fans stay posed behind the results screen
            for (const h of this.hearts) h.visible = false;
            this.done?.();
        }
    }
}
