import { steerOf } from './gamepad.js';
import { FOLEY, render } from './foley.js';
import { IS_POWDER } from './level.js';

// All sound is synthesized with WebAudio — no sample files. Continuous
// layers (snow hiss, wind, rail grind) are driven every frame from the
// player's state; one-shots (pop, landing slap, crash, bear…) fire on events.
// The rider can't actually talk, so his swearing comes out as a 90s TV bleep.

export class Sound {
    constructor() {
        this.ctx = null;
        this.muted = false;
        try { this.muted = localStorage.getItem('snowboard.muted') === '1'; } catch { }
    }

    // While the game is loading: opening the sound card takes a tenth of a
    // second or two, which the first key he pressed used to pay for. It stays
    // silent until unlock().
    prepare() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC || this.ctx || this.early) return;
        this.early = new AC();
        this.warm(this.early);
    }

    // Browsers only allow audio after a user gesture.
    unlock() {
        if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const early = this.early;
        this.init(early || new AC());
        if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    // Separated from unlock() so an OfflineAudioContext can be used in tests.
    init(ctx) {
        this.ctx = ctx;
        const c = ctx;
        // When the tab is hidden the game stops updating, so stop the sound too
        // (otherwise the last snow hiss would play on forever).
        if (typeof document !== 'undefined' && ctx.suspend) {
            document.addEventListener('visibilitychange', () => {
                if (ctx.state === 'closed') return;
                if (document.hidden) ctx.suspend(); else ctx.resume();
            });
        }
        if (c !== this.early) this.buffers = {};
        this.takes = {};      // foley.js sounds, and which take played last
        this.master = c.createGain();
        this.master.gain.value = this.muted ? 0 : 0.8;
        // Gentle limiter so stacked hits don't clip.
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -10; comp.ratio.value = 6;
        this.master.connect(comp).connect(c.destination);

        const len = c.sampleRate * 2;
        this.noise = c.createBuffer(1, len, c.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

        // Snow under the board: bandpassed noise.
        this.snow = this.loop('bandpass', 900, 0.8);
        // Carving: the edge cutting into snow. A crisp "shhhh" band, a lower
        // crunch of packed snow, and (only on hard fast turns) a faint chatter.
        this.edge = this.loop('bandpass', 2600, 1.1);
        this.crunch = this.loop('bandpass', 520, 1.6);
        this.chatter = this.loop('bandpass', 3400, 9);
        // Snow breaking under a flat board: a loop of thousands of tiny
        // cracks, not a hiss.
        this.grit = this.loop('highpass', 900, 0.5, this.grains(c));
        this.lastTurn = 0;
        // Wind: lowpassed noise.
        this.wind = this.loop('lowpass', 500, 0.7);
        // Rail grind: steel on steel. Noise run through a bank of narrow
        // resonances (the rail and the board edge ringing), a gritty chatter
        // layer, a low rumble through the board, and a thin stick-slip screech.
        this.grindBank = [1250, 2150, 3300, 5100].map((f, i) => ({ ...this.loop('bandpass', f, 14 + i * 4), f }));
        this.grindGrit = this.loop('highpass', 3800, 0.7);
        this.grindRumble = this.loop('lowpass', 260, 0.9);
        this.screech = ['sawtooth', 'square'].map((type, i) => {
            const o = c.createOscillator();
            o.type = type; o.frequency.value = 1900 + i * 37;
            const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 4;
            const g = c.createGain(); g.gain.value = 0;
            o.connect(f).connect(g).connect(this.master); o.start();
            return { o, g };
        });
        this.grindPhase = 0;
        // Avalanche: a deep rumble with a roar on top.
        this.rumble = this.loop('lowpass', 120, 0.9);
        // Blizzard: wind howling, its pitch wandering with the gusts.
        this.gale = this.loop('bandpass', 420, 2.2);
        this.roar = this.loop('bandpass', 420, 0.5);
        this.hill();
        if (!c.startRendering && c !== this.early) this.warm(c);      // not for an offline render
    }

    // Three seconds of dry cracks, each a few milliseconds of dying noise,
    // most of them faint and a few sharp.
    grains(c) {
        const n = c.sampleRate * 3, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
        for (let k = 0; k < 1500; k++) {
            const at = Math.floor(Math.random() * n), len = Math.floor(c.sampleRate * (0.002 + Math.random() * 0.009)), a = 0.08 + 0.8 * Math.random() ** 5;
            let lp = 0;
            const soft = 0.25 + Math.random() * 0.6;
            for (let i = 0; i < len; i++) { lp += ((Math.random() * 2 - 1) - lp) * soft; d[(at + i) % n] += lp * a * (1 - i / len) ** 2; }
        }
        return buf;
    }

    loop(type, freq, q, buffer = this.noise) {
        const c = this.ctx;
        const src = c.createBufferSource();
        src.buffer = buffer; src.loop = true;
        const filter = c.createBiquadFilter();
        filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
        const gain = c.createGain(); gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(this.master);
        src.start();
        return { filter, gain };
    }

    setMuted(m) {
        this.muted = m;
        try { localStorage.setItem('snowboard.muted', m ? '1' : '0'); } catch { }
        if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
    }

    // Smoothly steer a continuous layer.
    set(layer, gain, freq) {
        const t = this.ctx.currentTime;
        layer.gain.gain.setTargetAtTime(gain, t, 0.06);
        if (freq) layer.filter.frequency.setTargetAtTime(freq, t, 0.08);
    }

    // Called every frame.
    update(p, input, quiet = false) {
        if (!this.ctx) return;
        const speed = p.speed, kmh = speed * 3.6;
        const onSnow = p.state === 'ride' && !quiet;
        const steer = steerOf(input);
        // How hard the edge is biting: the board's lean eases in and out, so
        // the sound swells through a turn instead of switching on with the key.
        const bite = onSnow ? Math.max(Math.min(1, Math.abs(p.lean) / 0.42), p.butter?.held ? p.butter.k * 0.6 : 0) : 0;
        const carve = onSnow ? Math.max(bite, Math.abs(steer) * 0.5) : 0;
        const brake = onSnow && input.down ? 1 : 0;
        const sp = Math.min(1, kmh / 90);
        const t = this.ctx.currentTime;
        // Gliding: a soft low hush, quieter than the carve itself.
        this.set(this.snow,
            onSnow ? (IS_POWDER ? 0.05 + bite * sp * 0.14 : 0.025) + sp * 0.1 + brake * 0.25 * Math.min(1, kmh / 30) : 0,
            (500 + sp * 1000 + brake * 1800) * (IS_POWDER ? 0.6 : 1));
        // Edge hiss: louder and brighter with speed and lean, with a little
        // random flutter so it sounds like snow being cut, not a steady tone.
        const cut = carve * Math.min(1, 0.15 + sp * 1.1) * (IS_POWDER ? 0.3 : 1);   // deep snow hushes it
        const flutter = 0.85 + Math.random() * 0.3;
        this.edge.gain.gain.setTargetAtTime(cut * 0.34 * flutter, t, 0.05);
        this.edge.filter.frequency.setTargetAtTime(1900 + sp * 2400 + bite * 900, t, 0.08);
        this.crunch.gain.gain.setTargetAtTime(cut * 0.3 * (0.6 + Math.random() * 0.8), t, 0.04);
        this.crunch.filter.frequency.setTargetAtTime(380 + sp * 500, t, 0.08);
        // The breaking snow: only while he's running straight. Carving and
        // braking are better without it (Jeremy's pick, 2026-12-22).
        this.set(this.grit, onSnow ? 0.1 * sp * Math.max(0, 1 - carve * 4) * (1 - brake) * (IS_POWDER ? 0.45 : 1) : 0, (700 + sp * 900) * (IS_POWDER ? 0.5 : 1));
        // Fast, hard turn: the edge starts to chatter.
        const chat = Math.max(0, bite * sp - 0.45) * 2;
        this.chatter.gain.gain.setTargetAtTime(onSnow && !IS_POWDER ? chat * 0.05 * (0.4 + Math.random()) : 0, t, 0.05);
        // Switching edges: a quick "shk" swish as the board rolls over.
        const turn = onSnow && bite > 0.35 ? Math.sign(p.lean) : 0;
        if (turn && this.lastTurn && turn !== this.lastTurn && kmh > 15) {
            this.burst(t, 0.16, 0.12 + sp * 0.2, 'bandpass', 1500, 1.2, 4200);
        }
        if (turn) this.lastTurn = turn; else if (!onSnow) this.lastTurn = 0;
        const air = p.state === 'air';
        this.set(this.wind, quiet ? 0 : Math.min(0.35, sp * sp * 0.25 + (air ? 0.1 : 0)), 300 + sp * 900);
        this.updateGrind(p, p.state === 'rail' && !quiet);
    }

    // Metal-on-metal grinding. Speed raises the pitch and brightness; the
    // random per-frame gain jitter is what makes it a scrape instead of a tone.
    updateGrind(p, on) {
        const t = this.ctx.currentTime;
        const sp = on ? Math.min(1, p.rail.speed / 18) : 0;
        const bal = on ? Math.abs(p.rail.balance) : 0;           // scraping harder when you're off-balance
        const wood = on && p.rail.r.log;                          // a log: no ring to it, just bark catching and a hollow knock
        const level = on ? 0.5 + sp * 0.4 + bal * 0.3 : 0;
        if (wood || this.logDrag) {
            this.logDrag ??= this.loop('lowpass', 4200, 0.5, this.foleyBuffer('logDrag', 0));
            this.set(this.logDrag, wood ? level * (0.45 + Math.random() * 0.15) : 0, 2200 + sp * 2600);
        }
        this.grindPhase += 0.016 * (3 + sp * 5);
        this.grindBank.forEach((b, i) => {
            const chatter = 0.45 + Math.random() * 0.9;
            b.gain.gain.setTargetAtTime(level * (wood ? 0 : 0.28 - i * 0.04) * chatter, t, 0.025);
            b.filter.frequency.setTargetAtTime(b.f * (0.85 + sp * 0.5) * (1 + Math.sin(this.grindPhase + i * 1.7) * 0.04), t, 0.05);
        });
        this.grindGrit.gain.gain.setTargetAtTime(level * (wood ? 0 : 0.1) * (0.3 + Math.random()), t, 0.02);
        this.grindRumble.gain.gain.setTargetAtTime(level * (wood ? 0.08 : 0.28) * (0.7 + Math.random() * 0.6), t, 0.04);
        // Stick-slip screech: wavers in and out, a touch sharper when balance is shaky.
        const slip = Math.max(0, Math.sin(this.grindPhase * 1.3) + Math.sin(this.grindPhase * 3.1 + 1) * 0.6);
        this.screech.forEach((o, i) => {
            o.g.gain.setTargetAtTime(on && !wood ? level * 0.012 * slip * (0.6 + Math.random() * 0.8) : 0, t, 0.03);
            o.o.frequency.setTargetAtTime((1700 + sp * 1300 + bal * 400 + i * 41) * (1 + Math.sin(this.grindPhase * 2 + i) * 0.015), t, 0.04);
        });
    }

    // A sound from foley.js. at: seconds from now; rate: speed and pitch;
    // pan -1..1; low: muffled above this many Hz;
    // from: seconds to skip; echo: off the mountain. Returns its gain node.
    foley(name, gain, { at = 0, rate = 1, pan = 0, low = 0, from = 0, echo = false } = {}) {
        if (!this.ctx) return null;
        const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
        // Any take but the last one.
        const n = FOLEY[name][1], last = this.takes[name] ?? -1;
        const v = this.takes[name] = n > 1 ? (last + 1 + Math.floor(Math.random() * (n - 1))) % n : 0;
        src.buffer = this.foleyBuffer(name, v);
        src.playbackRate.value = rate;
        g.gain.value = gain;
        let out = src.connect(g);
        if (low) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = low; f.Q.value = 0.5; out = out.connect(f); }
        if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; out = out.connect(p); }
        out.connect(echo ? this.hill() : this.master);
        src.start(this.now + at, from);
        return g;
    }

    foleyBuffer(name, v) {
        return this.buffers[name + v] || this.keep(name, v, render(name, v, (this.ctx || this.early).sampleRate));
    }
    keep(name, v, d) {
        const c = this.ctx || this.early, b = c.createBuffer(1, d.length, c.sampleRate);
        b.copyToChannel(d, 0);
        return this.buffers[name + v] ||= b;
    }

    // Work them all out ahead of time in a worker, so none of them costs the
    // game a frame. No worker? Then here, a few milliseconds at a time.
    warm(c) {
        this.buffers ||= {};
        const todo = Object.entries(FOLEY).flatMap(([name, [, n]]) => Array.from({ length: n }, (_, v) => [name, v]));
        try {
            const w = new Worker(new URL('./foleyworker.js', import.meta.url), { type: 'module' });
            let left = todo.length;
            w.onmessage = ({ data: { name, v, d } }) => {
                this.keep(name, v, d);
                if (!--left) w.terminate();
            };
            w.onerror = () => { w.terminate(); this.warmHere(todo); };
            w.postMessage({ rate: c.sampleRate, todo });
        } catch { this.warmHere(todo); }
    }
    warmHere(todo) {
        const next = () => {
            if (!todo.length) return;
            this.foleyBuffer(...todo.shift());
            setTimeout(next, 30);
        };
        setTimeout(next, 30);
    }

    // ---------------------------------------------------------------- one-shots

    // Noise burst through a filter with a quick envelope.
    burst(when, dur, gain, type, freq, q = 1, freqEnd) {
        const c = this.ctx;
        const src = c.createBufferSource(); src.buffer = this.noise;
        const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, when); f.Q.value = q;
        if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, when + dur);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(gain, when + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        src.connect(f).connect(g).connect(this.master);
        src.start(when, Math.random()); src.stop(when + dur + 0.05);
    }

    tone(when, dur, gain, type, f0, f1 = f0, attack = 0.005) {
        const c = this.ctx;
        const o = c.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f0, when);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, when + dur);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(gain, when + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        o.connect(g).connect(this.master);
        o.start(when); o.stop(when + dur + 0.05);
    }

    // A vocal-ish sound: sawtooth through two vowel formants with a pitch glide.
    voice(when, dur, gain, p0, p1, vowel = 'o') {
        const c = this.ctx;
        const F = { o: [500, 900], a: [800, 1200], e: [450, 1900] }[vowel];
        const o = c.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(p0, when);
        o.frequency.exponentialRampToValueAtTime(p1, when + dur);
        const env = c.createGain();
        env.gain.setValueAtTime(0.0001, when);
        env.gain.exponentialRampToValueAtTime(gain, when + 0.03);
        env.gain.setValueAtTime(gain, when + dur * 0.6);
        env.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        for (const [fr, q] of [[F[0], 6], [F[1], 8]]) {
            const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fr; bp.Q.value = q;
            o.connect(bp).connect(env);
        }
        env.connect(this.master);
        o.start(when); o.stop(when + dur + 0.05);
    }

    // The warehouse: a swing, a punch landing, water, a mailbox, a crash pad.
    swing() { if (this.ctx) this.burst(this.now, 0.13, 0.16, 'bandpass', 700, 1.2, 2100); }
    punch(k = 1) { this.foley('punch', 0.95 * k); this.foley('oof', 0.6, { at: 0.06, rate: 0.94 + Math.random() * 0.14 }); }
    skim() { this.foley('skim', 0.55); }
    splash() { this.foley('splash', 0.85); }
    mail(k = 1) { this.foley('mail', 0.35 + 0.3 * k); }
    pad(k = 1) { if (this.ctx) { this.burst(this.now, 0.16, 0.5 * k, 'lowpass', 520, 0.8, 140); this.tone(this.now, 0.12, 0.35 * k, 'sine', 120, 60); } }

    // The censor bleep — what the rider "said".
    // Flat, like the real thing on TV.
    bleep(when, dur) {
        const c = this.ctx;
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 1000;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.linearRampToValueAtTime(0.25, when + 0.01);
        g.gain.setValueAtTime(0.25, when + dur - 0.01);
        g.gain.linearRampToValueAtTime(0.0001, when + dur);
        o.connect(g).connect(this.master);
        o.start(when); o.stop(when + dur + 0.02);
    }

    get now() { return this.ctx.currentTime; }

    // The ollie: tail loading, deck cracking off the snow, legs driving.
    // `power` 0..1 is how loaded it was; a quick tap is its own, smaller sound.
    pop(power = 0.5) {
        const k = Math.min(1, Math.max(0, power));
        if (k < 0.35) this.foley('tap', 0.75 + k * 0.9);
        else this.foley('ollie', 0.6 + k * 0.45, { rate: 1.08 - k * 0.12 });
    }

    // vn = m/s into the slope. A clean one is a single recording-like stomp
    // (foley.js); the rest are layered like the real thing: the board slapping
    // down, the snow compressing under it (fwump), a puff of spray, and a
    // scatter of ice crunches. Harder landings are deeper and crunchier;
    // sloppy ones add the edge scrubbing and the rider's grunt.
    land(vn, quality) {
        if (!this.ctx) return;
        const t = this.now, k = Math.min(1, vn / 14);
        if (quality === 'clean') return this.foley('stomp', 0.72 + k * 0.6, { rate: 1.1 - k * 0.2, low: IS_POWDER ? 2200 : 0 });
        const r = (a, b) => a + Math.random() * (b - a);
        // Board deck slapping the snow: a tight knock plus a body thud.
        this.burst(t, 0.05, 0.5 + k * 0.3, 'bandpass', r(900, 1300), 2);
        this.tone(t, 0.07, 0.25 + k * 0.2, 'triangle', r(300, 360), 170);
        this.tone(t, 0.2 + k * 0.2, 0.45 + k * 0.4, 'sine', 150, 45);
        // Snow compressing: a dull "fwump" that dies away.
        this.burst(t, 0.22 + k * 0.25, 0.55 + k * 0.45, 'lowpass', 1500 + k * 900, 0.8, 220);
        // Spray thrown up: a soft sweep that lingers a beat after the impact.
        this.burst(t + 0.02, 0.3 + k * 0.3, 0.22 + k * 0.3, 'bandpass', 3600, 0.8, 1300);
        // Crunchy snow: a handful of tiny ice clicks, more of them on harder hits.
        const clicks = 2 + Math.round(k * 7);
        for (let i = 0; i < clicks; i++) this.burst(t + 0.015 + Math.random() * 0.16, 0.025, 0.12 + k * 0.15, 'highpass', r(2200, 4800), 1);
        if (quality === 'sketchy') {
            // Edge catching and scrubbing as it settles.
            this.burst(t + 0.03, 0.28, 0.22, 'bandpass', 3000, 5, 1400);
            this.voice(t + 0.06, 0.18, 0.2, 180, 140, 'o');
        } else if (quality === 'heavy') {
            this.tone(t, 0.55, 0.55, 'sine', 75, 28);                  // the boom
            this.burst(t + 0.02, 0.35, 0.5, 'bandpass', 700, 1.5);     // legs and board taking the hit
            this.burst(t + 0.04, 0.2, 0.3, 'bandpass', 2400, 4, 900);  // board rattling
            this.voice(t + 0.05, 0.25, 0.35, 160, 110, 'o');           // "oof"
        }
    }

    // ---- scoring: no tunes. What sells a trick is air, weight and snow,
    // recorded closer than you'd ever hear it (Riders Republic scratched foam
    // for its skis: the real thing is too quiet to feel like anything).

    // Out in the open: a dry path plus a long, dark echo off the mountain.
    hill() {
        if (this._hill) return this._hill;
        const c = this.ctx, dry = c.createGain(), len = Math.floor(c.sampleRate * 1.8), ir = c.createBuffer(2, len, c.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            let lp = 0;
            for (let i = 0; i < len; i++) { const u = i / len; lp += ((Math.random() * 2 - 1) - lp) * (0.35 - 0.28 * u); d[i] = lp * (1 - u) ** 2.6; }
        }
        const room = c.createConvolver(), wet = c.createGain();
        room.buffer = ir; wet.gain.value = 0.45;
        dry.connect(this.master); dry.connect(room); room.connect(wet).connect(this.master);
        return this._hill = dry;
    }

    // Noise through a filter. `rise` seconds to swell in, then dies away.
    air(when, dur, gain, type, f0, f1, q = 0.7, rise = 0.004) {
        const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
        src.buffer = this.noise; src.loop = true;
        f.type = type; f.Q.value = q;
        f.frequency.setValueAtTime(f0, when); f.frequency.exponentialRampToValueAtTime(f1, when + dur);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(gain, when + rise);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        src.connect(f).connect(g).connect(this.hill());
        src.start(when, Math.random()); src.stop(when + dur + 0.02);
    }

    // Weight: a low hit you feel more than hear.
    weight(when, f, dur, gain) {
        const c = this.ctx, o = c.createOscillator(), g = c.createGain();
        o.frequency.setValueAtTime(f * 2.1, when); o.frequency.exponentialRampToValueAtTime(f, when + 0.07);
        g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(gain, when + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        o.connect(g).connect(this.hill());
        o.start(when); o.stop(when + dur + 0.02);
    }

    // Snow breaking up: a scatter of tiny dry cracks, thick then thinning.
    crackle(when, dur, count, gain) {
        for (let i = 0; i < count; i++) {
            const u = Math.random() ** 1.8;
            this.air(when + u * dur, 0.008 + Math.random() * 0.02, gain * (0.4 + Math.random() * 0.6) * (1 - u * 0.7), 'bandpass',
                1400 + Math.random() * 3800, 900 + Math.random() * 1500, 2.5, 0.001);
        }
    }

    // The crowd going off: a roar that swells and falls, with whoops in it.
    crowd(when, dur, gain) {
        const c = this.ctx;
        for (const [fr, q, lv] of [[650, 0.8, 1], [1250, 1.2, 0.7], [2500, 1.5, 0.3]]) {
            const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
            src.buffer = this.noise; src.loop = true; f.type = 'bandpass'; f.Q.value = q;
            f.frequency.setValueAtTime(fr * 0.8, when); f.frequency.linearRampToValueAtTime(fr * 1.15, when + dur * 0.3); f.frequency.linearRampToValueAtTime(fr * 0.85, when + dur);
            g.gain.setValueAtTime(0.0001, when);
            g.gain.exponentialRampToValueAtTime(gain * lv, when + dur * 0.22);
            g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
            src.connect(f).connect(g).connect(this.master);
            src.start(when, Math.random()); src.stop(when + dur + 0.02);
        }
        for (let i = 0; i < 4; i++) {
            const p = 330 + Math.random() * 260;
            this.voice(when + 0.08 + Math.random() * dur * 0.4, 0.3 + Math.random() * 0.25, gain * 0.3, p, p * 1.5, i % 2 ? 'e' : 'a');
        }
    }

    // A trick pays. Small: a snap of cloth and snow. Good: a thud with some
    // depth and the snow breaking. Huge: the air sucks in, the hill booms,
    // and people lose it. A combo keeps the same hit and wakes the hill up:
    // the thud comes back off the far side, then bells, claps and yells.
    trick(points, combo = 1) {
        if (!this.ctx || !points) return;
        const t = this.now + 0.03, c = Math.min(4, Math.max(0, combo - 1)), j = 0.92 + Math.random() * 0.16;
        if (points < 700) {
            this.air(t, 0.07, 0.4, 'bandpass', 1900 * j, 700, 1.1);
            this.weight(t, 78 * j, 0.14, 0.14);
            this.crackle(t + 0.01, 0.14, 6, 0.3);
            if (c > 1) this.fans(t + 0.12, 0.7, c - 1);
        } else if (points < 2500) {
            this.air(t, 0.16, 0.22, 'bandpass', 500, 2600, 0.9, 0.13);
            const at = t + 0.14;
            this.weight(at, 62 * j, 0.28, 0.24);
            this.air(at, 0.2, 0.42, 'lowpass', 1700 * j, 420);
            this.air(at + 0.02, 0.55, 0.26, 'bandpass', 3200, 1100, 0.7, 0.05);
            this.crackle(at, 0.38, 20, 0.5);
            for (let i = 1; i <= Math.ceil(c / 2); i++) {              // the hill answering
                this.weight(at + i * 0.27, (54 - i * 5) * j, 0.26, 0.12 / i);
                this.air(at + i * 0.27, 0.22, 0.2 / i, 'lowpass', 700 / i, 160);
            }
            if (c) this.fans(at + 0.18, 0.7 + c * 0.25, c);
        } else {
            this.air(t, 0.36, 0.34, 'bandpass', 300, 3400, 0.9, 0.33);
            const at = t + 0.35;
            this.weight(at, 52 * j, 0.5, 0.3);
            this.air(at, 0.34, 0.48, 'lowpass', 2100, 380);
            this.air(at + 0.03, 1.2, 0.32, 'bandpass', 2800, 600, 0.6, 0.08);
            this.crackle(at, 0.7, 34, 0.5);
            this.crowd(at + 0.12, 2.6, 0.19);
        }
    }

    // A plastic construction barrel getting hit: a hollow drum thunk with
    // the skin slapping. `k` 0..1 is how hard; `heavy` adds the clatter of it
    // going over and bouncing.
    bonk(k = 1, heavy = false) {
        if (!this.ctx || k < 0.03) return;
        const t = this.now, j = 0.9 + Math.random() * 0.2;
        this.tone(t, 0.22 + 0.12 * k, 0.6 * k, 'sine', 205 * j, 140 * j, 0.002);
        this.tone(t, 0.1, 0.25 * k, 'triangle', 430 * j, 300 * j, 0.002);
        this.burst(t, 0.05, 0.55 * k, 'bandpass', 950 * j, 3);
        if (heavy) {
            this.burst(t + 0.01, 0.2, 0.3 * k, 'lowpass', 700, 1);
            this.tone(t + 0.11 * j, 0.14, 0.3 * k, 'sine', 185 * j, 130 * j, 0.002);
            this.burst(t + 0.11 * j, 0.04, 0.3 * k, 'bandpass', 800 * j, 3);
        }
    }

    // A ringing metal partial: sine with a slow decay.
    ring(when, f, dur, gain) {
        this.tone(when, dur, gain, 'sine', f, f * 0.995, 0.002);
    }

    // Landing on the rail: a sharp steel clank that rings, then the scrape takes over.
    railOn(log = false) {
        if (!this.ctx) return;
        const t = this.now;
        if (log) return void this.foley('logOn', 0.7);          // a hollow knock, bark crunching
        this.burst(t, 0.07, 0.7, 'highpass', 2500, 1);
        this.burst(t, 0.25, 0.35, 'bandpass', 1800, 6, 900);
        [[930, 0.5], [1470, 0.4], [2310, 0.3], [3720, 0.2]].forEach(([f, d], i) => this.ring(t, f, d, 0.1 - i * 0.015));
        this.tone(t, 0.12, 0.35, 'sine', 180, 70);                // the thud of the board dropping on it
    }

    // Coming off the rail: a swoosh of air, then a bright shwiiing as the steel rings out.
    railOff(log = false) {
        if (!this.ctx) return;
        if (log) return void this.foley('logOff', 0.42);
        const t = this.now;
        // Swoosh: air whipping past, rising and falling.
        const src = this.ctx.createBufferSource(); src.buffer = this.noise;
        const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.6;
        f.frequency.setValueAtTime(500, t);
        f.frequency.exponentialRampToValueAtTime(4200, t + 0.3);
        f.frequency.exponentialRampToValueAtTime(1500, t + 0.55);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.16);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        src.connect(f).connect(g).connect(this.master);
        src.start(t, Math.random()); src.stop(t + 0.65);
        // Shwiiing: the grind whistles upward and dies away with a shimmering ring.
        const o = this.ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(900, t);
        o.frequency.exponentialRampToValueAtTime(4800, t + 0.28);
        o.frequency.exponentialRampToValueAtTime(3600, t + 0.8);
        const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5;
        bp.frequency.setValueAtTime(1500, t);
        bp.frequency.exponentialRampToValueAtTime(5200, t + 0.28);
        const lfo = this.ctx.createOscillator(); lfo.frequency.value = 34;
        const lfoGain = this.ctx.createGain(); lfoGain.gain.value = 120;
        lfo.connect(lfoGain).connect(o.frequency);
        const og = this.ctx.createGain();
        og.gain.setValueAtTime(0.0001, t);
        og.gain.exponentialRampToValueAtTime(0.09, t + 0.05);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
        o.connect(bp).connect(og).connect(this.master);
        o.start(t); lfo.start(t); o.stop(t + 0.9); lfo.stop(t + 0.9);
        [2300, 3100, 4700].forEach((fr, i) => this.ring(t + 0.1 + i * 0.03, fr, 0.7, 0.045));
    }

    // severity 0..1; hospital = the big one.
    crash(type, severity, hospital) {
        if (!this.ctx) return;
        const t = this.now;
        // Body and board hitting the snow.
        this.burst(t, 0.5, 0.9, 'lowpass', 1800, 0.7, 150);
        this.tone(t, 0.3, 0.7, 'sine', 90, 35);
        this.burst(t + 0.12, 0.35, 0.5, 'bandpass', 900, 1.2);
        if (type === 'tree') this.burst(t, 0.15, 0.9, 'highpass', 3000, 1);  // branches cracking
        // The rider: a yell, then what he said about it.
        if (hospital) {
            this.voice(t + 0.05, 0.9, 0.5, 420, 180, 'a');                     // scream
            this.bleep(t + 1.1, 0.75);                                         // BEEEEEEP
            this.voice(t + 1.85, 0.3, 0.3, 200, 150, 'a');                     // "…-ah!"
        } else if (severity > 0.4) {
            this.voice(t + 0.05, 0.45, 0.45, 300, 160, 'a');                   // "aaagh"
            this.bleep(t + 0.7, 0.45);
        } else {
            this.voice(t + 0.05, 0.3, 0.4, 200, 120, 'o');                     // "oof"
            if (Math.random() < 0.5) this.bleep(t + 0.5, 0.28);
        }
    }

    // The board snapping: stress, one hard crack, done.
    // In a crash the break has to land with the hit, so most of the creak goes.
    snap(crashing = false) {
        this.foley('snap', 0.6, { from: crashing ? 0.26 : 0 });
    }

    bear() {
        if (!this.ctx) return;
        const t = this.now;
        // Roar: low growling voice with rough noise on top.
        this.voice(t, 1.0, 0.6, 110, 70, 'a');
        this.voice(t + 0.02, 1.0, 0.35, 165, 95, 'o');
        this.burst(t, 1.0, 0.35, 'bandpass', 400, 1.5, 200);
        // Rider: "oh no".
        this.voice(t + 0.15, 0.4, 0.3, 260, 360, 'o');
    }

    // The board turning over on a twirl: a flat plank shoving air, end after
    // end, low and fluttery. k 0..1 is how fast it's spinning.
    swish(k = 0.5) {
        this.foley('twirl', 0.16 + k * 0.2, { rate: 0.75 + k * 0.65 });
    }

    // The board slapping flat onto the snow: a dull wooden whack and a crunch.
    boardDown() {
        if (!this.ctx) return;
        const t = this.now;
        this.tone(t, 0.12, 0.6, 'sine', 140, 55);
        this.burst(t, 0.07, 0.55, 'bandpass', 900, 1.8);
        this.burst(t + 0.01, 0.2, 0.35, 'lowpass', 2200, 0.8, 500);
    }

    // A blizzard, 0..1, called every frame while it blows (and with 0 to end it).
    storm(k) {
        if (!this.ctx || (!k && !this.storming)) return;
        this.storming = k > 0;
        const t = this.ctx.currentTime, gust = 0.6 + 0.25 * Math.sin(t * 1.1) + 0.15 * Math.sin(t * 2.7 + 1);
        this.set(this.gale, k * 1.1 * gust, 300 + 420 * gust);
    }

    // Biting a frozen energy bar, and chewing it.
    munch() {
        this.foley('munch', 0.3);
    }

    // Stepping in and ratcheting the straps: a quick run of plastic clicks
    // on each binding, then a final snap.
    strapIn() {
        if (!this.ctx) return;
        const t = this.now;
        for (let i = 0; i < 4; i++) this.burst(t + i * 0.035, 0.018, 0.4, 'bandpass', 3200 + i * 150, 6);
        for (let i = 0; i < 3; i++) this.burst(t + 0.2 + i * 0.035, 0.018, 0.35, 'bandpass', 3000 + i * 150, 6);
        this.burst(t + 0.34, 0.03, 0.55, 'bandpass', 2400, 4);
        this.tone(t + 0.34, 0.04, 0.25, 'square', 1800, 1200);
    }

    // Winding up a swing of the board at the bear: a whoosh and an effort grunt.
    struggle() {
        if (!this.ctx) return;
        const t = this.now, j = 0.9 + Math.random() * 0.25;
        this.burst(t, 0.12, 0.25, 'bandpass', 900 * j, 1.5, 2600 * j);
        if (Math.random() < 0.6) this.voice(t, 0.16, 0.28, 230 * j, 150, Math.random() < 0.5 ? 'a' : 'o');
    }

    // The board landing on its head: a hard wooden THWACK with a meaty thud under it.
    clobber() {
        if (!this.ctx) return;
        const t = this.now, j = 0.9 + Math.random() * 0.2;
        this.burst(t, 0.05, 1.0, 'highpass', 1800 * j, 0.8);
        this.burst(t, 0.09, 0.8, 'bandpass', 700 * j, 2.5);
        this.tone(t, 0.07, 0.5, 'triangle', 420 * j, 180);
        this.tone(t, 0.18, 0.7, 'sine', 120 * j, 45);
        // The bear's hurt grunt.
        if (Math.random() < 0.7) this.voice(t + 0.03, 0.2, 0.3, 190 * j, 120, 'a');
    }

    // The bear going down for good: a long, deep, falling groan, then the
    // thump of it hitting the snow.
    bearDeath() {
        if (!this.ctx) return;
        const t = this.now;
        this.voice(t, 2.2, 0.75, 170, 48, 'o');
        this.voice(t + 0.04, 2.2, 0.45, 112, 36, 'a');
        this.burst(t, 2.0, 0.3, 'lowpass', 500, 1.2, 90);
        // Last breath out.
        this.burst(t + 2.0, 0.9, 0.22, 'bandpass', 700, 1.5, 250);
        // Thud as it lands on its back.
        this.tone(t + 0.62, 0.45, 0.9, 'sine', 75, 28);
        this.burst(t + 0.62, 0.3, 0.6, 'lowpass', 400, 1, 120);
    }

    // The bear giving up: a cracked howl, then huffing off.
    bearYelp() {
        this.foley('bearYelp', 0.36);
    }

    // How close the avalanche is, 0 (none) .. 1 (on top of you).
    avalanche(k) {
        if (!this.ctx) return;
        this.set(this.rumble, k ? (0.35 + k * 0.9) * (0.8 + Math.random() * 0.4) : 0, 90 + k * 90);
        this.set(this.roar, k * k * 0.45 * (0.8 + Math.random() * 0.4), 300 + k * 500);
    }

    // The slab letting go: a "whumpf" you feel, a crack running off across
    // the hill, and the first of it starting to slide.
    slab() {
        this.foley('slab', 0.8);
    }

    // A startled deer: it blows through its nose, then bounds off.
    deer() {
        this.foley('deer', 0.4);
    }

    // Rescue vehicles: a two-stroke snowmobile buzz or a helicopter's rotor
    // chop. engine(kind) starts one (null stops it); engineLevel(k) sets how
    // loud it is (0..1, by distance) and how hard it's working.
    engine(kind) {
        if (!this.ctx) return;
        const c = this.ctx, t = this.now;
        if (this.eng) {
            const old = this.eng;
            old.out.gain.setTargetAtTime(0, t, 0.15);
            setTimeout(() => old.nodes.forEach(n => n.stop()), 800);
            this.eng = null;
        }
        if (!kind) return;
        const out = c.createGain(); out.gain.value = 0;
        out.connect(this.master);
        const nodes = [];
        if (kind === 'snowmobile') {
            // Buzzy sawtooth pair through a lowpass, wobbling like a two-stroke.
            const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 2;
            lp.connect(out);
            const oscs = [95, 97.5].map(f => {
                const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
                o.connect(lp); o.start(); nodes.push(o);
                return o;
            });
            const lfo = c.createOscillator(); lfo.frequency.value = 18;
            const lfoGain = c.createGain(); lfoGain.gain.value = 6;
            lfo.connect(lfoGain);
            for (const o of oscs) lfoGain.connect(o.frequency);
            lfo.start(); nodes.push(lfo);
            this.eng = { kind, out, nodes, oscs, lp, base: 0.22 };
        } else {
            // Rotor chop: low noise and a thump, amplitude-gated ~11 times a second.
            const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
            const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 1;
            const chop = c.createGain(); chop.gain.value = 0.5;
            const thump = c.createOscillator(); thump.type = 'sine'; thump.frequency.value = 55;
            src.connect(lp).connect(chop);
            thump.connect(chop);
            chop.connect(out);
            const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 11;
            const depth = c.createGain(); depth.gain.value = 0.5;
            lfo.connect(depth).connect(chop.gain);
            // Turbine whine on top.
            const whine = c.createOscillator(); whine.type = 'sine'; whine.frequency.value = 3100;
            const wg = c.createGain(); wg.gain.value = 0.02;
            whine.connect(wg).connect(out);
            for (const n of [src, thump, lfo, whine]) { n.start(); nodes.push(n); }
            this.eng = { kind, out, nodes, base: 0.9 };
        }
    }

    engineLevel(k, rev = 0) {
        const e = this.eng;
        if (!e) return;
        const t = this.now;
        e.out.gain.setTargetAtTime(e.base * k * k, t, 0.08);
        if (e.oscs) {
            for (const [i, o] of e.oscs.entries()) o.frequency.setTargetAtTime((95 + i * 2.5) * (1 + rev * 0.6), t, 0.2);
            e.lp.frequency.setTargetAtTime(900 + rev * 900, t, 0.2);
        }
    }

    // Finish line: a real little crowd, everybody in it their own person.
    cheer() {
        if (!this.ctx) return;
        const t = this.now;
        this.weight(t + 0.05, 48, 0.6, 0.45);
        this.fans(t + 0.1, 3.6, 10);
        this.crowd(t + 0.15, 3.4, 0.05);
    }

    // People watching: `n` 1..10 is how many. Yells first, claps all the way
    // through, cowbells ringing. Spread out left to right, some far off.
    fans(when, dur, n) {
        if (!this.ctx) return;
        const r = (a, b) => a + Math.random() * (b - a), at0 = when - this.now;
        const each = (count, name, gain, spread, opts = {}) => {
            for (let i = 0; i < count; i++) {
                const far = Math.random();
                this.foley(name, gain * (1 - far * 0.65), { at: at0 + Math.random() ** 1.4 * dur * spread, rate: r(0.88, 1.14), pan: r(-0.8, 0.8), low: 6000 - far * 3800, ...opts });
            }
        };
        each(Math.ceil(n * 0.8), 'woo', 0.27, 0.55);
        each(Math.ceil(n * 0.7), 'yeah', 0.27, 0.5);
        // Clappers: each keeps their own time, and tires.
        for (let p = 0; p < n * 1.3; p++) {
            const gap = r(0.19, 0.29), far = r(0.3, 1), pan = r(-0.9, 0.9), rate = r(0.85, 1.2);
            for (let u = r(0, 0.4); u < dur * r(0.7, 1); u += gap * r(0.92, 1.08)) this.foley('clap', 0.28 * far * (1 - 0.6 * u / dur), { at: at0 + u, pan, rate });
        }
        for (let b = 0; b < Math.ceil(n / 4); b++) {
            const gap = r(0.13, 0.17), pan = r(-0.7, 0.7), rate = r(0.9, 1.12);
            for (let u = r(0, 0.2), i = 0; u < dur * 0.8; u += gap * r(0.93, 1.07), i++) this.foley('cowbell', (i % 2 ? 0.055 : 0.09) * (1 - 0.5 * u / dur), { at: at0 + u, pan, rate });
        }
    }

    // The announcer on the PA for about `dur` seconds: speech with no words
    // in it. 0 cuts him off.
    babble(dur) {
        if (!this.ctx) return;
        const t = this.now;
        if (this.talking) { this.talking.gain.setTargetAtTime(0, t, 0.03); this.talking = null; }
        if (!dur) return;
        const g = this.talking = this.foley('tex', 0.17, { rate: 0.96 + Math.random() * 0.08 });
        g.gain.setTargetAtTime(0, t + Math.min(dur, 2.5), 0.05);
    }

    // Him yelling at whoever threw that.
    hey() {
        this.babble(0);
        this.foley('hey', 0.27);
    }

    // A snowball hitting someone's jacket and falling apart.
    splat() {
        this.foley('snowball', 0.75);
    }

    // The snowy owl. k 0..1 is how close: the call right over you, or the
    // last of it from off in the trees. name: 'owl' hoots, 'owlHawk' cries.
    owl(k = 1, pan = 0, name = 'owl') {
        this.foley(name, (0.1 + k * 0.24) * (name === 'owl' ? 1.6 : 1), { echo: true, pan, rate: 0.97 + Math.random() * 0.06, low: k < 0.6 ? 3200 : 0 });
    }

    wings() {
        this.foley('wings', 0.5);
    }

    // The dog: n barks, never evenly spaced, never the same one twice.
    bark(n = 2) {
        for (let i = 0, at = 0; i < n; i++) {
            this.foley('bark', 0.2 + Math.random() * 0.05, { at, rate: 0.95 + Math.random() * 0.12 });
            at += 0.27 + Math.random() * 0.16;
        }
    }

    // Ski patrol: a pea whistle, one short and one long.
    patrol() {
        this.foley('whistle', 0.3);
    }
}
