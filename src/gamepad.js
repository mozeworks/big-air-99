// PlayStation controllers (PS3, and PS4 / PS5 / anything else the browser
// reports in its standard layout). The pad presses keys: each button sends
// the key it stands for, so everything that listens for keys just works.
// What a button means depends on what's on screen (MAPS). The left stick also
// says how far it's pushed (onTilt), so half a push is half a carve.

// Buttons, in the browser's standard order.
const B = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, l2: 6, r2: 7, select: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };
const COUNT = 16;

const MAPS = {
    ride: {
        [B.cross]: 'Space', [B.square]: 'KeyH', [B.circle]: 'KeyJ', [B.triangle]: 'KeyK', [B.l1]: 'KeyL', [B.r1]: 'Semicolon',
        [B.l2]: 'KeyB', [B.r2]: 'ShiftLeft', [B.select]: 'Backspace', [B.l3]: 'KeyC', [B.r3]: 'KeyE',
        [B.up]: 'KeyW', [B.down]: 'KeyS', [B.left]: 'KeyA', [B.right]: 'KeyD',
    },
    // Stood at the top (or just got up), waiting to drop in.
    ready: {
        [B.cross]: 'KeyW', [B.start]: 'KeyW', [B.up]: 'KeyW', [B.triangle]: 'KeyG', [B.select]: 'Backspace', [B.l3]: 'KeyC',
        [B.l1]: 'prev', [B.r1]: 'next',
    },
    // A replay, a rescue, the finish: anything you can skip.
    scene: { [B.cross]: 'Space', [B.start]: 'Enter', [B.select]: 'Backspace' },
    panel: { [B.cross]: 'Enter', [B.start]: 'Enter', [B.triangle]: 'KeyE', [B.square]: 'again', [B.select]: 'Backspace', [B.l1]: 'prev', [B.r1]: 'next' },
};
// Already held down as the ride begins, these count straight away.
const CARRY = [B.l2, B.r2, B.up, B.down, B.left, B.right];
const PANEL_WAIT = 400;   // ms: a press meant for the ride doesn't close a panel that just came up

// Browsers that don't know the PS3 pad (Firefox on a Mac) hand over its
// buttons in its own order: this is where each standard button sits.
const PS3_RAW = [14, 13, 15, 12, 10, 11, 8, 9, 0, 3, 1, 2, 4, 6, 7, 5];
const isRawPS3 = pad => pad.mapping !== 'standard' && /54c\D+0?268/i.test(pad.id) && /Mac/.test(navigator.platform);

const HELD_KEY = 'snowboard.pad';   // buttons down as one level's page gives way to the next

export class Gamepads {
    // context(): 'ride' | 'ready' | 'scene' | 'panel'. level('prev' | 'next' |
    // 'again'): the key for that level, or null. onTilt(k): how far over the
    // stick is, 0..1 (1 on the d-pad). onUse(): first touch of the pad.
    constructor({ context, level, onTilt, onUse }) {
        Object.assign(this, { context, level, onTilt, onUse });
        this.held = new Map();      // button -> the key it's holding down (null: nothing)
        this.index = null;
        this.ctx = null;
        this.ctxAt = 0;
        this.stale = [];
        this.active = false;
        this.dirs = { up: false, down: false, side: 0 };
        this.flicked = false;
        try {
            const was = JSON.parse(sessionStorage.getItem(HELD_KEY));
            sessionStorage.removeItem(HELD_KEY);
            if (Array.isArray(was)) { this.stale = was; this.show(true); }
        } catch { }
        addEventListener('pagehide', () => {
            if (!this.active) return;
            try { sessionStorage.setItem(HELD_KEY, JSON.stringify([...this.held.keys()])); } catch { }
        });
        // Back to the keyboard: back to the keyboard's prompts.
        addEventListener('keydown', e => { if (e.isTrusted) this.show(false); });
    }

    // Swaps the prompts on screen between keys and buttons (see index.html).
    show(on) {
        this.active = on;
        document.body.classList.toggle('pad', on);
    }

    send(type, code) {
        document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
    }
    press(button, name) {
        const code = name === 'prev' || name === 'next' || name === 'again' ? this.level(name) : name;
        this.held.set(button, code || null);
        if (code) this.send('keydown', code);
    }
    release(button) {
        const code = this.held.get(button);
        this.held.delete(button);
        if (code) this.send('keyup', code);
    }

    // Every button and the sticks, in standard order.
    read(pad) {
        const raw = isRawPS3(pad);
        const down = [];
        for (let i = 0; i < COUNT; i++) {
            const b = pad.buttons[raw ? PS3_RAW[i] : i];
            down[i] = !!b && (b.pressed || b.value > 0.4);
        }
        return { down, x: pad.axes[0] || 0, y: pad.axes[1] || 0, rx: pad.axes[2] || 0, ry: pad.axes[3] || 0 };
    }

    // Called every display frame.
    poll() {
        const pads = [...(navigator.getGamepads?.() ?? [])].filter(p => p && p.connected);
        // With more than one plugged in, whichever was touched last.
        const busy = pads.find(p => p.buttons.some(b => b.pressed));
        const pad = pads.find(p => p.index === this.index) ?? busy ?? pads[0];
        if (busy && busy !== pad && !this.held.size) { this.index = busy.index; return; }
        if (!pad) {                              // unplugged, or the battery died
            if (this.index !== null) { for (const b of [...this.held.keys()]) this.release(b); this.onTilt(1); }
            this.index = null;
            return;
        }
        this.index = pad.index;
        const { down, x, y, rx, ry } = this.read(pad);

        // The left stick works the d-pad. Tucking, braking and flipping take a
        // real push, and pushing up or down doesn't leak into a turn.
        const d = this.dirs, ax = Math.abs(x), ay = Math.abs(y);
        d.up = y < (d.up ? -0.45 : -0.55);
        d.down = y > (d.down ? 0.45 : 0.55);
        const dead = 0.22 + 0.2 * Math.min(1, ay);
        d.side = ax > dead ? Math.sign(x) : 0;
        const onPad = down[B.left] || down[B.right];
        this.onTilt(d.side && !onPad ? Math.min(1, 0.1 + 0.9 * (ax - dead) / Math.max(0.2, 0.92 - dead)) : 1);
        down[B.up] ||= d.up;
        down[B.down] ||= d.down;
        if (!onPad) { down[B.left] = d.side < 0; down[B.right] = d.side > 0; }
        // A flick of the right stick, any way, is a punch.
        const push = Math.hypot(rx, ry);
        this.flicked = push > (this.flicked ? 0.4 : 0.7);
        down[B.r3] ||= this.flicked;

        // Held since the last page: not a press on this one.
        for (const b of this.stale) if (down[b]) this.held.set(b, null);
        this.stale = [];

        if (!this.active && down.some((on, i) => on && !this.held.has(i))) {
            this.show(true);
            this.onUse();
        }

        for (const b of [...this.held.keys()]) if (!down[b]) this.release(b);
        for (let b = 0; b < COUNT; b++) {
            // (Asked again for each: a press can change what's on screen.)
            const ctx = this.context(), now = performance.now();
            if (ctx !== this.ctx) {
                this.ctx = ctx;
                this.ctxAt = now;
                if (ctx === 'ride') for (const c of CARRY) {
                    if (this.held.has(c) && this.held.get(c) !== MAPS.ride[c]) this.release(c);
                }
            }
            if (!down[b] || this.held.has(b)) continue;
            const early = ctx === 'panel' && now - this.ctxAt < PANEL_WAIT;
            this.press(b, early ? null : MAPS[ctx][b]);
        }
    }
}

// Which way he's being steered: 1 left, -1 right, less for part of a stick.
export const steerOf = input => ((input.left ? 1 : 0) - (input.right ? 1 : 0)) * (input.tilt ?? 1);
