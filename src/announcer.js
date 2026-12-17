import * as THREE from 'three';

// Halfpipe finish: the contest announcer, a cowboy with a big hat, long
// hair and shades, and a handheld mic, walks out jabbering away, hands the rider a gold trophy and
// rolls out a giant novelty check. Somebody in the crowd keeps pegging him
// with snowballs. Same interface as Celebration (start / update / stop).
const mat = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
const C = {
    skin: 0xd99a6c, hat: 0x7a4a24, band: 0x2a1a10, shirt: 0xc4161c, yoke: 0xf2efe6, vest: 0x5a3a22,
    jeans: 0x2c4a7a, boot: 0x4a2a14, buckle: 0xf2c230, stache: 0x3a2414, mic: 0x1a1a1a, grille: 0x9aa0a8,
    gold: 0xf2c230, base: 0x15161a, hair: 0x6b4a2c, shades: 0x0c0c10,
};

function box(w, h, d, color, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    return m;
}

// Built facing +Z, feet at y = 0. Shoulders and elbows are pivots.
function buildCowboy() {
    const g = new THREE.Group();
    const body = new THREE.Group();            // everything above the hips leans
    body.position.y = 0.9;
    g.add(body);
    const leg = x => {
        const p = new THREE.Group();
        p.position.set(x, 0.9, 0);
        p.add(box(0.15, 0.62, 0.16, C.jeans, 0, -0.33, 0));
        p.add(box(0.16, 0.3, 0.18, C.boot, 0, -0.74, 0.01));          // boot shaft
        p.add(box(0.15, 0.09, 0.3, C.boot, 0, -0.86, 0.07));           // foot, pointy toe
        p.add(box(0.1, 0.06, 0.08, 0x2a160a, 0, -0.9, -0.06));          // heel
        g.add(p);
        return p;
    };
    const legL = leg(-0.1), legR = leg(0.1);
    body.add(box(0.36, 0.12, 0.22, C.jeans, 0, 0.02, 0));              // hips
    body.add(box(0.38, 0.06, 0.23, 0x3a2414, 0, 0.1, 0));              // belt
    body.add(box(0.13, 0.09, 0.02, C.buckle, 0, 0.1, 0.12));           // the buckle
    body.add(box(0.36, 0.46, 0.22, C.shirt, 0, 0.36, 0));              // shirt
    body.add(box(0.37, 0.1, 0.225, C.yoke, 0, 0.53, 0));               // white yoke
    for (const sx of [-1, 1]) body.add(box(0.11, 0.44, 0.23, C.vest, sx * 0.13, 0.34, 0.003));   // vest fronts
    body.add(box(0.03, 0.12, 0.02, 0x111111, 0, 0.52, 0.12));          // bolo tie
    body.add(box(0.05, 0.05, 0.025, C.buckle, 0, 0.55, 0.125));
    body.add(box(0.09, 0.08, 0.09, C.skin, 0, 0.63, 0));               // neck
    const head = new THREE.Group();
    head.position.y = 0.78;
    body.add(head);
    head.add(box(0.22, 0.25, 0.22, C.skin, 0, 0, 0));
    head.add(box(0.07, 0.06, 0.05, 0xc4845a, 0, -0.01, 0.125));        // nose
    head.add(box(0.2, 0.05, 0.04, C.stache, 0, -0.055, 0.115));        // big mustache
    for (const sx of [-1, 1]) {
        const tip = box(0.05, 0.08, 0.035, C.stache, sx * 0.105, -0.085, 0.11);
        tip.rotation.z = sx * 0.3;
        head.add(tip);
        head.add(box(0.03, 0.03, 0.01, 0x111111, sx * 0.055, 0.04, 0.112));   // eyes
        head.add(box(0.06, 0.015, 0.01, C.stache, sx * 0.055, 0.075, 0.112)); // brows
    }
    const mouth = box(0.07, 0.025, 0.01, 0x5a1a12, 0, -0.095, 0.112);
    head.add(mouth);
    // Long hair, down past his collar (a wig, as it turns out).
    const hair = new THREE.Group();
    hair.add(box(0.24, 0.05, 0.24, C.hair, 0, 0.125, 0));                // on top, under the hat
    hair.add(box(0.25, 0.46, 0.07, C.hair, 0, -0.1, -0.125));            // down the back
    for (const sx of [-1, 1]) {
        hair.add(box(0.045, 0.34, 0.16, C.hair, sx * 0.125, -0.04, -0.04));   // over the ears
        const tip = box(0.06, 0.12, 0.06, C.hair, sx * 0.1, -0.36, -0.12);   // flicked-out ends
        tip.rotation.z = sx * 0.4;
        hair.add(tip);
    }
    head.add(hair);
    // Aviator shades.
    const shades = new THREE.Group();
    for (const sx of [-1, 1]) {
        shades.add(box(0.09, 0.055, 0.02, C.shades, sx * 0.055, 0.035, 0.122));
        shades.add(box(0.012, 0.012, 0.2, C.shades, sx * 0.118, 0.048, 0.02));   // arms back to the ears
        shades.add(box(0.03, 0.008, 0.005, 0xb8c8ff, sx * 0.07, 0.05, 0.133));  // glint
    }
    shades.add(box(0.03, 0.012, 0.015, C.gold, 0, 0.055, 0.124));           // gold bridge
    head.add(shades);
    // The hat: wide brim curled up at the sides, tall dented crown.
    const hat = new THREE.Group();
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.025, 14), mat(C.hat));
    brim.scale.set(1, 1, 0.82);
    hat.add(brim);
    for (const sx of [-1, 1]) {
        const curl = box(0.1, 0.025, 0.42, C.hat, sx * 0.31, 0.05, 0);
        curl.rotation.z = sx * 0.75;
        hat.add(curl);
    }
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.22, 10), mat(C.hat));
    crown.position.y = 0.12;
    crown.scale.set(1, 1, 0.85);
    hat.add(crown);
    hat.add(Object.assign(box(0.05, 0.04, 0.2, 0x5e3818, 0, 0.225, 0), {}));   // crease on top
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.045, 10), mat(C.band));
    band.position.y = 0.04;
    band.scale.set(1, 1, 0.85);
    hat.add(band);
    hat.position.set(0, 0.14, 0);
    head.add(hat);
    // Arms: shoulder pivot, upper arm, elbow pivot, forearm and hand.
    const arm = sx => {
        const sh = new THREE.Group();
        sh.position.set(sx * 0.23, 0.53, 0);
        sh.add(box(0.11, 0.3, 0.12, C.shirt, 0, -0.15, 0));
        const el = new THREE.Group();
        el.position.y = -0.3;
        sh.add(el);
        el.add(box(0.1, 0.28, 0.11, C.shirt, 0, -0.14, 0));
        el.add(box(0.09, 0.03, 0.12, C.yoke, 0, -0.27, 0));            // cuff
        const hand = new THREE.Group();
        hand.position.y = -0.33;
        el.add(hand);
        hand.add(box(0.08, 0.09, 0.08, C.skin, 0, 0, 0));
        body.add(sh);
        return { sh, el, hand };
    };
    const armR = arm(-1), armL = arm(1);   // his right is on -x (he faces +z)
    // The mic, held up to his mouth.
    const mic = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.2, 8), mat(C.mic));
    mic.add(handle);
    const grille = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), mat(C.grille));
    grille.position.y = 0.12;
    mic.add(grille);
    mic.position.set(0, 0.04, 0.02);
    armR.hand.add(mic);
    // What the first snowball knocks off, and where each sits on his head.
    const loose = [hat, shades, hair].map(o => ({ obj: o, pos: o.position.clone(), rot: o.rotation.clone() }));
    g.userData = { body, head, hat, loose, mouth, legL, legR, armR, armL, mic };
    g.visible = false;
    return g;
}

// A gold cup on a black plinth, ~0.5 m tall. Base at y = 0.
function buildTrophy() {
    const g = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: C.gold, metalness: 0.85, roughness: 0.25, emissive: 0x3a2a00 });
    g.add(box(0.2, 0.1, 0.2, C.base, 0, 0.05, 0));
    g.add(box(0.14, 0.05, 0.14, C.base, 0, 0.125, 0));
    const pts = [[0.0, 0], [0.07, 0], [0.07, 0.02], [0.025, 0.05], [0.025, 0.16], [0.05, 0.19], [0.13, 0.26], [0.14, 0.38], [0.135, 0.39], [0.0, 0.3]]
        .map(([x, y]) => new THREE.Vector2(x, y));
    const cup = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), gold);
    cup.position.y = 0.15;
    g.add(cup);
    for (const sx of [-1, 1]) {
        const h = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI * 1.2), gold);
        h.position.set(sx * 0.14, 0.45, 0);
        h.rotation.z = sx > 0 ? -Math.PI * 0.6 : Math.PI * 0.4;
        g.add(h);
    }
    // A little snowboarder on the lid.
    const fig = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.03), gold);
    fig.position.y = 0.58;
    const brd = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.01, 0.035), gold);
    brd.position.y = 0.535;
    g.add(fig, brd);
    g.visible = false;
    return g;
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function words(n) {
    if (n === 0) return 'zero';
    const under1000 = k => {
        let s = '';
        if (k >= 100) { s += ONES[Math.floor(k / 100)] + ' hundred'; k %= 100; if (k) s += ' '; }
        if (k >= 20) { s += TENS[Math.floor(k / 10)]; if (k % 10) s += '-' + ONES[k % 10]; }
        else if (k) s += ONES[k];
        return s;
    };
    const parts = [];
    if (n >= 1e6) { parts.push(under1000(Math.floor(n / 1e6)) + ' million'); n %= 1e6; }
    if (n >= 1000) { parts.push(under1000(Math.floor(n / 1000)) + ' thousand'); n %= 1000; }
    if (n) parts.push(under1000(n));
    return parts.join(' ');
}

// The giant check on a stand, drawn for a given amount.
function drawCheck(canvas, amount, date) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    g.fillStyle = '#e9f2e4'; g.fillRect(0, 0, W, H);
    // Safety-paper wavy lines.
    g.strokeStyle = '#cfe0c8'; g.lineWidth = 2;
    for (let y = 10; y < H; y += 14) {
        g.beginPath();
        for (let x = 0; x <= W; x += 8) g.lineTo(x, y + Math.sin(x / 22 + y) * 3);
        g.stroke();
    }
    g.strokeStyle = '#2e6b3a'; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, H - 10);
    g.lineWidth = 2; g.strokeRect(16, 16, W - 32, H - 32);
    g.fillStyle = '#1d3d24'; g.textBaseline = 'alphabetic';
    g.font = "italic 900 34px Impact, 'Arial Black', sans-serif";
    g.textAlign = 'left'; g.fillText("FROSTBITE SAVINGS & LOAN", 34, 60);
    g.font = "bold 18px 'Courier New', monospace";
    g.fillText("SUPERPIPE PRIZE FUND · BIG AIR '99", 36, 84);
    g.textAlign = 'right'; g.fillText(`No. 0099      ${date}`, W - 34, 60);
    // Pay to the order of.
    g.textAlign = 'left'; g.font = "bold 20px 'Courier New', monospace";
    g.fillText('PAY TO THE', 36, 140); g.fillText('ORDER OF', 36, 162);
    g.fillRect(170, 164, 520, 3);
    g.font = "italic bold 44px 'Brush Script MT', 'Comic Sans MS', cursive";
    g.fillText('The Rider', 200, 158);
    // Amount box.
    g.fillStyle = '#fff'; g.fillRect(720, 118, 268, 58);
    g.strokeStyle = '#1d3d24'; g.lineWidth = 3; g.strokeRect(720, 118, 268, 58);
    g.fillStyle = '#1d3d24'; g.font = "900 40px 'Arial Black', Impact, sans-serif";
    g.textAlign = 'center'; g.fillText(`$${amount.toLocaleString()}.00`, 854, 162);
    // Amount in words.
    g.textAlign = 'left';
    g.font = "italic bold 30px 'Brush Script MT', 'Comic Sans MS', cursive";
    const w = words(amount);
    g.fillText(w.charAt(0).toUpperCase() + w.slice(1) + ' and 00/100', 40, 228);
    g.fillRect(36, 236, 800, 3);
    g.font = "bold 20px 'Courier New', monospace"; g.fillText('DOLLARS', 850, 236);
    // Memo and the signature.
    g.fillText('MEMO', 36, 300); g.fillRect(100, 302, 300, 2);
    g.font = "italic bold 26px 'Brush Script MT', 'Comic Sans MS', cursive";
    g.fillText('superpipe champ!', 112, 296);
    g.fillRect(620, 302, 360, 2);
    g.font = "italic bold 46px 'Brush Script MT', 'Comic Sans MS', cursive";
    g.fillText('Tex Hollister', 640, 294);
    g.font = "bold 16px 'Courier New', monospace";
    g.fillText('⑆0099⑆ 1999 ⑈ 00 22FT', 36, 350);
}
function buildCheck() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 380;
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    const g = new THREE.Group();
    const W = 2.9, H = W * 380 / 1024;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex }));
    face.position.y = 0.75 + H / 2;
    const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.04, H + 0.04, 0.03), mat(0xdedbd2));
    back.position.set(0, face.position.y, -0.02);
    g.add(face, back);
    for (const sx of [-1, 1]) {
        const leg = box(0.05, 0.9, 0.05, 0x3a2414, sx * W * 0.35, 0.45, -0.05);
        g.add(leg);
    }
    g.userData = { canvas, tex, face };
    g.visible = false;
    return g;
}

// A speech bubble sprite; text set per line.
function buildBubble() {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 256;
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.renderOrder = 10;
    sprite.scale.set(1.7, 0.85, 1);
    sprite.userData = { canvas, tex, text: null };
    sprite.visible = false;
    return sprite;
}
function drawBubble(b, text, shout) {
    if (b.userData.text === text) return;
    b.userData.text = text;
    const { canvas, tex } = b.userData, g = canvas.getContext('2d');
    g.clearRect(0, 0, 512, 256);
    // Words, wrapped to two or three lines.
    const size = shout ? 52 : 40;
    g.font = `italic 900 ${size}px Impact, 'Arial Black', sans-serif`;
    const lines = [], wordsIn = text.split(' ');
    let line = '';
    for (const w of wordsIn) {
        const t = line ? line + ' ' + w : w;
        if (g.measureText(t).width > 420 && line) { lines.push(line); line = w; } else line = t;
    }
    lines.push(line);
    const h = lines.length * (size + 6) + 34;
    const top = Math.max(4, 200 - h);
    g.fillStyle = shout ? '#ffd21f' : '#fff';
    g.strokeStyle = '#111'; g.lineWidth = 6;
    if (shout) {
        // A spiky burst.
        g.beginPath();
        const cx = 256, cy = top + h / 2, rx = 240, ry = h / 2 + 8;
        for (let i = 0; i <= 28; i++) {
            const a = i / 28 * Math.PI * 2, r = i % 2 ? 0.86 : 1;
            g.lineTo(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r);
        }
        g.closePath(); g.fill(); g.stroke();
    } else {
        g.beginPath();
        g.roundRect(20, top, 472, h, 30);
        g.fill(); g.stroke();
        // Tail down toward his mouth.
        g.beginPath();
        g.moveTo(130, top + h - 3); g.lineTo(96, 250); g.lineTo(180, top + h - 3);
        g.closePath(); g.fill();
        g.beginPath(); g.moveTo(130, top + h); g.lineTo(96, 250); g.lineTo(180, top + h); g.stroke();
    }
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, 256, top + 17 + (size + 6) * (i + 0.5)));
    tex.needsUpdate = true;
}

const JABBER = [
    'WELL HOWDY HOWDY FOLKS!',
    'WHAT A RUN, PARTNER!',
    'HIGHER THAN A HAWK ON PAYDAY!',
    'TWENTY-TWO FOOT WALLS AND HE MADE EM LOOK LIKE SPEED BUMPS!',
    'YEE-HAW! THAT KID IS BIGGER THAN TEXAS!',
    "I AIN'T SEEN AIR LIKE THAT SINCE THE '88 RODEO!",
    'GIVE IT UP FOR THE CHAMP!',
    'FROSTBITE SAVINGS & LOAN, FOLKS, THEY PAID FOR ALL THIS!',
    "LET'S SEE THAT BIG OL' CHECK!",
    'BACK TO YOU IN THE BOOTH, EARL!',
];
const easeOut = k => 1 - (1 - k) * (1 - k);

export class Announcer {
    constructor(scene, hooks) {
        this.hooks = hooks;
        this.man = buildCowboy();
        this.trophy = buildTrophy();
        this.check = buildCheck();
        this.bubble = buildBubble();
        this.balls = [0, 1, 2].map(() => {
            const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 1), mat(0xffffff));
            m.visible = false;
            scene.add(m);
            return m;
        });
        scene.add(this.man, this.trophy, this.check, this.bubble);
        this.active = false;
        this.duration = 11;
        this.payout = 500;
        this.look = new THREE.Vector3();
        this._v = new THREE.Vector3();
        this._w = new THREE.Vector3();
    }

    start(at, along, done) {
        this.at = at.clone();
        this.along = along.clone().setY(0).normalize();
        this.side = new THREE.Vector3(-this.along.z, 0, this.along.x);    // to his right as he faces down the hill
        this.done = done;
        this.t = 0;
        this.active = true;
        this.lingering = false;
        const g = this.hooks.groundAt;
        const m = this.man, u = m.userData;
        // He stands beside the rider, a little downhill, turned half to the camera.
        u.spot = at.clone().addScaledVector(this.side, 1.35).addScaledVector(this.along, 0.55);
        u.from = at.clone().addScaledVector(this.side, 11).addScaledVector(this.along, 2.5);
        u.from.y = g(u.from.x, u.from.z);
        m.position.copy(u.from);
        m.visible = true;
        for (const l of u.loose) {
            if (l.obj.parent !== u.head) { l.obj.removeFromParent(); u.head.add(l.obj); }
            l.obj.position.copy(l.pos); l.obj.rotation.copy(l.rot);
        }
        u.flying = null;
        u.hit = 0;
        this.trophy.visible = true;
        this.trophyHandedAt = null;
        // Check stand: behind them both, facing down the hill (the camera).
        const c = this.check;
        // Check stand: on the rider's other side, a pace back, turned to the camera.
        const cp = at.clone().addScaledVector(this.side, -2.3).addScaledVector(this.along, -1.5);
        c.position.set(cp.x, g(cp.x, cp.z), cp.z);
        const toCam = this.along.clone().addScaledVector(this.side, 0.55);
        c.lookAt(c.position.x + toCam.x, c.position.y, c.position.z + toCam.z);
        c.visible = false;
        c.userData.pop = null;
        drawCheck(c.userData.canvas, this.payout, 'JAN 31 1999');
        c.userData.tex.needsUpdate = true;
        this.bubble.visible = false;
        this.lineAt = 0; this.lineIdx = 0; this.line = null; this.shoutUntil = 0;
        // Snowballs at fixed beats (the first knocks his hat off).
        this.throws = [{ t: 4.0, at: 'hat', yell: 'NOT MY HAIR!' }, { t: 7.1, at: 'body', yell: 'HEY!' }, { t: 9.0, at: 'head', yell: 'WHO THREW THAT?!' }].map(x => ({ ...x, done: false, flying: null }));
        for (const b of this.balls) b.visible = false;
        this.hooks.sound?.cheer();
    }

    stop() {
        this.active = false;
        this.lingering = false;
        this.man.visible = false;
        // Hat, shades and wig back on his head (and out of the snow).
        const u = this.man.userData;
        for (const l of u.loose) {
            if (l.obj.parent !== u.head) { l.obj.removeFromParent(); u.head.add(l.obj); }
            l.obj.position.copy(l.pos); l.obj.rotation.copy(l.rot);
        }
        u.flying = null;
        this.trophy.visible = false;
        this.check.visible = false;
        this.bubble.visible = false;
        for (const b of this.balls) b.visible = false;
        this.hooks.sound?.babble?.(0);
        this.hooks.raiseArm?.(null);
    }

    say(text, shout = false) {
        this.line = text;
        drawBubble(this.bubble, text, shout);
        this.bubble.visible = true;
        if (shout) this.hooks.sound?.hey?.();
        else this.hooks.sound?.babble?.(Math.min(2.2, 0.5 + text.length * 0.045));
    }

    // After the scene (behind the results screen) he and the camera hold:
    // `lingering` keeps update running, with no more lines.
    update(dt, camera) {
        if (!this.active && !this.lingering) return;
        this.t += dt;
        const t = this.t, g = this.hooks.groundAt, m = this.man, u = m.userData;
        const WALK_END = 2.2;
        const facing = this._v;

        // Walk in, then stand beside the rider jabbering.
        let walk = 0;
        if (t < WALK_END) {
            const k = Math.min(1, Math.max(0, (t - 0.2) / (WALK_END - 0.2)));
            m.position.lerpVectors(u.from, u.spot, easeOut(k));
            walk = k < 1 ? 1 - k * 0.6 : 0;
            facing.copy(u.spot).sub(u.from).setY(0).normalize();
        } else {
            // Half to the rider, half to the camera.
            facing.copy(this.at).sub(m.position).setY(0).normalize()
                .add(this._w.copy(camera.position).sub(m.position).setY(0).normalize().multiplyScalar(1.3)).normalize();
        }
        m.position.y = g(m.position.x, m.position.z);
        m.rotation.set(0, Math.atan2(facing.x, facing.z), 0);
        const ph = t * 9;
        u.legL.rotation.x = Math.sin(ph) * 0.6 * walk;
        u.legR.rotation.x = -Math.sin(ph) * 0.6 * walk;
        if (walk) { m.position.y += Math.abs(Math.sin(ph)) * 0.04; if (Math.random() < 0.3) this.hooks.spray?.(m.position); }

        // Arms: mic up at the mouth (right), trophy out in the left until he
        // hands it over, then that arm waves around as he talks.
        const talk = t > WALK_END - 0.6;
        u.armR.sh.rotation.set(-1.0, 0, -0.35);
        u.armR.el.rotation.set(-1.55, 0, 0);
        u.armR.hand.rotation.set(0.55, 0, 0);
        const handing = t > 5.0 && t < 6.0;
        if (this.trophyHandedAt === null) {
            u.armL.sh.rotation.set(handing ? -1.25 : -0.55, 0, handing ? -0.35 : 0.15);
            u.armL.el.rotation.set(handing ? -0.3 : -1.0, 0, 0);
        } else {
            const wave = Math.sin(t * 4.2);
            u.armL.sh.rotation.set(-1.4 + wave * 0.35, 0, 0.5 + wave * 0.25);
            u.armL.el.rotation.set(-0.9 - wave * 0.4, 0, 0);
        }
        // Jaw flapping while a line is up, body bobbing with the talk.
        const speaking = talk && this.bubble.visible;
        u.mouth.scale.y = speaking ? 1 + Math.abs(Math.sin(t * 22)) * 2.8 : 1;
        u.body.rotation.x = speaking ? Math.sin(t * 5) * 0.05 : 0;

        // Hit reaction: a stagger that settles.
        if (u.hit > 0) {
            u.hit = Math.max(0, u.hit - dt * 1.6);
            u.body.rotation.z = Math.sin(t * 26) * 0.18 * u.hit;
            u.body.rotation.x -= 0.25 * u.hit;
        } else u.body.rotation.z = 0;

        // The trophy: in his hand, then in the rider's, hoisted up.
        m.updateMatrixWorld(true);
        const tro = this.trophy;
        if (t > 5.6 && this.trophyHandedAt === null) {
            this.trophyHandedAt = t;
            this.hooks.sound?.cheer();
            this.check.visible = true;
            this.check.userData.pop = 0;
        }
        if (this.trophyHandedAt === null) {
            u.armL.hand.getWorldPosition(this._w);
            tro.position.copy(this._w).add(new THREE.Vector3(0, -0.12, 0));
        } else {
            // In the rider's hand, which he hoists up over his head.
            const k = Math.min(1, (t - this.trophyHandedAt) / 0.35);
            this.hooks.raiseArm?.(Math.abs(Math.sin(t * 5)) * 0.06);
            const grip = this.hooks.riderHand(this._w);
            grip.y += 0.02;
            u.armL.hand.getWorldPosition(this._v);
            tro.position.lerpVectors(this._v, grip, easeOut(k));
        }
        tro.rotation.y = t * 0.8;

        // The check stand pops up out of the snow with a wobble.
        const cu = this.check.userData;
        if (cu.pop !== null) {
            cu.pop += dt;
            const k = Math.min(1, cu.pop / 0.5);
            const s = easeOut(k) * (1 + Math.sin(Math.min(cu.pop, 1.2) * 14) * 0.12 * (1 - Math.min(1, cu.pop / 1.2)));
            this.check.scale.set(1, Math.max(0.01, s), 1);
        }

        // Jibber-jabber: a new line every ~1.5 s once he's there, unless
        // he's busy yelling at whoever is throwing snowballs.
        if (talk && this.active && t >= this.lineAt && t >= this.shoutUntil) {
            let text = JABBER[this.lineIdx % JABBER.length];
            if (this.trophyHandedAt !== null && this.lineIdx < 6) this.lineIdx = 6;
            text = JABBER[this.lineIdx % JABBER.length];
            if (this.trophyHandedAt !== null && this.lineIdx === 8) text = `$${this.payout.toLocaleString()}! CASH MONEY, PARTNER!`;
            this.lineIdx++;
            this.say(text);
            this.lineAt = t + 1.1 + text.length * 0.028;
        }
        // Bubble floats over his hat.
        u.head.getWorldPosition(this.bubble.position);
        this.bubble.position.y += 0.75;
        this.bubble.position.addScaledVector(this.side, 0.35);

        // Snowballs: lobbed from off camera on the far side.
        for (const th of this.throws) {
            if (!th.done && !th.flying && t >= th.t) {
                const ball = this.balls.find(b => !b.visible);
                if (!ball) continue;
                const from = this.at.clone().addScaledVector(this.side, -9).addScaledVector(this.along, 3);
                from.y = g(from.x, from.z) + 1.4;
                th.flying = { ball, from, age: 0, T: 0.55 };
                ball.visible = true;
                this.hooks.sound?.swish?.(0.35);
            }
            if (th.flying) {
                const f = th.flying;
                f.age += dt;
                const target = this._w;
                if (th.at === 'body') u.body.getWorldPosition(target).add(new THREE.Vector3(0, 0.35, 0));
                else u.head.getWorldPosition(target).add(new THREE.Vector3(0, th.at === 'hat' ? 0.2 : 0, 0));
                const k = Math.min(1, f.age / f.T);
                f.ball.position.lerpVectors(f.from, target, k);
                f.ball.position.y += Math.sin(k * Math.PI) * 1.2;
                if (k >= 1) {
                    f.ball.visible = false;
                    th.flying = null;
                    th.done = true;
                    u.hit = 1;
                    this.hooks.splat?.(target);
                    this.say(th.yell, true);
                    this.shoutUntil = t + 1.1;
                    this.lineAt = Math.max(this.lineAt, this.shoutUntil);
                    if (th.at === 'hat' && !u.flying) {
                        // Hat, shades and hair (a wig!) all knocked clean
                        // off: they tumble away and land in the snow.
                        const yaw = m.rotation.y;
                        u.flying = u.loose.map((l, i) => {
                            const o = l.obj;
                            o.getWorldPosition(this._v);
                            o.removeFromParent();
                            m.parent.add(o);
                            o.position.copy(this._v);
                            o.rotation.set(0, yaw, 0);
                            const away = this.side.clone().multiplyScalar([1.6, 0.9, 1.2][i]).addScaledVector(this.along, [-0.6, 0.7, -0.1][i]);
                            return { o, v: new THREE.Vector3(away.x, [3.2, 2.4, 2.0][i], away.z),
                                spin: new THREE.Vector3([5, 9, 3][i], [2, 6, 4][i], [7, 3, 5][i]), landed: false, flip: i === 0 };
                        });
                    }
                }
            }
        }
        for (const f of u.flying || []) {
            if (f.landed) continue;
            const h = f.o;
            f.v.y -= 9.81 * dt;
            h.position.addScaledVector(f.v, dt);
            h.rotation.x += f.spin.x * dt; h.rotation.y += f.spin.y * dt; h.rotation.z += f.spin.z * dt;
            const gy = g(h.position.x, h.position.z) + (f.flip ? 0.02 : 0.12);
            if (h.position.y < gy && f.v.y < 0) {
                h.position.y = gy;
                f.landed = true;
                // The hat upside down in the snow, the rest flat.
                h.rotation.set(f.flip ? Math.PI : Math.PI / 2, h.rotation.y, 0.15);
                this.hooks.spray?.(h.position);
            }
        }

        // Camera framing: the cowboy and the rider, then (once it's out)
        // swing over a little to take in the check too.
        this.look.copy(this.at).lerp(m.position, 0.45);
        if (cu.pop !== null) this.look.lerp(this.check.position, Math.min(1, cu.pop / 1.2) * 0.3);
        this.look.y = this.at.y + 1.15;

        if (t >= this.duration && this.active) {
            this.active = false;          // he stays there behind the results screen
            this.lingering = true;
            this.bubble.visible = false;
            this.hooks.sound?.babble?.(0);
            this.done?.();
        }
    }
}
