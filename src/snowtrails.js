import * as THREE from 'three';
import { S_MIN, S_MAX, COURSE_HALF_WIDTH } from './profile.js';
import { IS_POWDER } from './level.js';

// Tracks in the snow. A top-down texture covers the whole hill (x across,
// s down the fall line). The board, landings and wipeouts stamp into it on
// the GPU, and the terrain shader reads it back as grooves lit by the sun:
// the wall facing the sun brightens, the other falls into blue shade.
// Tracks stay for the whole session, so the hill gets tracked out run by run.
//
// Off the groomed run is untouched powder: tracks there cut much deeper,
// and the surface sparkles.

const XE = 48;                          // half-width covered (ropes are at 40)
const SPAN = S_MAX - S_MIN;
const MAX_STAMPS = 512;
const SUN = new THREE.Vector2(70, 110).normalize();   // sun direction in (x, s)

const MARGIN = 0.12;                    // quad padding (m) so edge texels get their partial coverage

const stampVS = /* glsl */`
    attribute vec3 info;               // depth, width (m), length (m)
    varying vec2 vM;                   // (across, along) in meters from the stroke start
    varying vec3 vInfo;
    void main() {
        float pad = ${MARGIN.toFixed(3)};
        vM = vec2((uv.x - 0.5) * (info.y + 2.0 * pad), uv.y * (info.z + info.y + 2.0 * pad) - 0.5 * info.y - pad);
        vInfo = info;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }`;
const stampFS = /* glsl */`
    varying vec2 vM;
    varying vec3 vInfo;
    // Each stamp is a capsule: a rounded groove with round ends, so a chain
    // of strokes joins without notches at the bends, and a zero-length
    // stroke is a bowl.
    float groove(vec2 p) {
        float r = length(vec2(p.x, p.y - clamp(p.y, 0.0, vInfo.z))) / (0.5 * vInfo.y);
        float g = max(0.0, 1.0 - r * r);
        return ${IS_POWDER ? 'g * sqrt(g)' : 'g'};         // deep snow slumps: soft shoulders
    }
    void main() {
        // Average 3x3 samples over the texel. A groove is only a few texels
        // wide, and sampling it once at the texel centre made its shape
        // depend on where it crossed the grid: a slowly drifting line came
        // out as a row of dots once the shader lit its slopes.
        vec2 dx = dFdx(vM) / 3.0, dy = dFdy(vM) / 3.0;
        float v = 0.0;
        for (int i = -1; i <= 1; i++)
            for (int j = -1; j <= 1; j++)
                v += groove(vM + float(i) * dx + float(j) * dy);
        v *= vInfo.x / 9.0;
        if (v <= 0.0) discard;
        gl_FragColor = vec4(v, 0.0, 0.0, 1.0);
    }`;

export class SnowTrails {
    constructor(renderer) {
        // ~9 cm per texel where the GPU allows it.
        const h = Math.min(8192, renderer.capabilities.maxTextureSize), wpx = h >= 8192 ? 1024 : 512;
        this.rt = new THREE.WebGLRenderTarget(wpx, h, {
            // Mipmapped so thin grooves don't break into dots far away.
            minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
            // Half float: an 8-bit depth steps every 1/255, and the lighting
            // reads slopes from neighbouring texels, so the steps showed.
            type: THREE.HalfFloatType,
            depthBuffer: false, stencilBuffer: false,
        });
        this.rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        this.texel = new THREE.Vector2(1 / wpx, 1 / h);
        this.cam = new THREE.OrthographicCamera(-XE, XE, S_MAX, S_MIN, -1, 1);
        this.scene = new THREE.Scene();
        const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
        this.info = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 3), 3);
        geo.setAttribute('info', this.info);
        this.mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
            vertexShader: stampVS, fragmentShader: stampFS,
            blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
            blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
            depthTest: false, depthWrite: false,
        }), MAX_STAMPS);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.scene.add(this.mesh);
        this._m = new THREE.Matrix4();
        this._q = new THREE.Quaternion();
        this._z = new THREE.Vector3(0, 0, 1);
        this.queue = [];
        this._p = new THREE.Vector3();
        this._s = new THREE.Vector3();
        this.needsClear = true;
        this.last = null;          // last board stamp point {x, s}
        this.uniforms = {
            trailTex: { value: this.rt.texture },
            trailTexel: { value: this.texel },
            trailSun: { value: SUN },
            trailHalfW: { value: IS_POWDER ? -5 : COURSE_HALF_WIDTH },   // powder starts here: everywhere, on that level
        };
        this.ghostTracks();
    }

    // A stroke from (x0, s0) to (x1, s1), `w` meters wide, depth 0..1.
    stroke(x0, s0, x1, s1, w, depth) {
        this.queue.push([x0, s0, x1, s1, w, depth]);
    }

    // A round dent: landings, crash impacts.
    crater(x, s, r, depth) {
        this.stroke(x, s, x, s, r * 2, depth);
    }

    // Lines left by riders before you, so the run never looks brand new.
    // (On the powder level, just one other set of tracks.)
    ghostTracks() {
        let seed = 11;
        const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let k = IS_POWDER ? 8 : 0; k < 9; k++) {
            const powder = k >= 7;
            let x = powder ? (k === 7 ? 1 : -1) * (COURSE_HALF_WIDTH + 4 + rand() * 10) : (rand() * 2 - 1) * COURSE_HALF_WIDTH * 0.8;
            const amp = 2 + rand() * 5, wave = 9 + rand() * 10, ph = rand() * 6;
            const s0 = S_MIN + 30 + rand() * 40, s1 = powder ? s0 + 60 + rand() * 80 : S_MAX - 60;
            let px = x + Math.sin(ph) * amp, ps = s0;
            for (let s = s0 + 1.5; s < s1; s += 1.5) {
                const nx = x + Math.sin(s / wave + ph) * amp;
                this.stroke(px, ps, nx, s, 0.28, powder ? 0.85 : 0.32);
                px = nx; ps = s;
            }
        }
    }

    // Wipe the hill clean (not used between runs: tracks persist).
    clear() { this.needsClear = true; this.last = null; }

    // Track the board while it's on the snow. `onSnow` false lifts the pen.
    board(x, s, w, depth, onSnow) {
        if (!onSnow) { this.last = null; return; }
        // Ease width and depth so a groove doesn't step at every stroke.
        if (!this.last) { this.sw = w; this.sd = depth; }
        this.sw += (w - this.sw) * 0.25;
        this.sd += (depth - this.sd) * 0.25;
        w = this.sw; depth = this.sd;
        if (this.last) {
            const d = Math.hypot(x - this.last.x, s - this.last.s);
            if (d < 0.25) return;
            if (d < 6) this.stroke(this.last.x, this.last.s, x, s, w, depth);
        }
        this.last = { x, s };
    }

    // Draw the queued stamps into the texture. Call once per frame.
    flush(renderer) {
        if (!this.queue.length && !this.needsClear) return;
        const prev = renderer.getRenderTarget();
        const auto = renderer.autoClear;
        renderer.setRenderTarget(this.rt);
        if (this.needsClear) {
            renderer.setClearColor(0x000000, 1);
            renderer.clear(true, false, false);
            this.needsClear = false;
        }
        renderer.autoClear = false;
        const q = this.queue;
        for (let start = 0; start < q.length; start += MAX_STAMPS) {
            const n = Math.min(MAX_STAMPS, q.length - start);
            for (let i = 0; i < n; i++) {
                const [x0, s0, x1, s1, w, depth] = q[start + i];
                const dx = x1 - x0, ds = s1 - s0;
                const len = Math.hypot(dx, ds);
                const ux = len > 1e-4 ? dx / len : 0, us = len > 1e-4 ? ds / len : 1;
                // The quad runs from w/2 (plus padding) behind the start to
                // w/2 past the end, covering the round caps.
                const back = w / 2 + MARGIN;
                this._q.setFromAxisAngle(this._z, -Math.atan2(ux, us));   // +y onto the stroke
                this._m.compose(this._p.set(x0 - ux * back, s0 - us * back, 0), this._q, this._s.set(w + 2 * MARGIN, len + w + 2 * MARGIN, 1));
                this.mesh.setMatrixAt(i, this._m);
                this.info.setXYZ(i, depth, w, len);
            }
            this.mesh.count = n;
            this.mesh.instanceMatrix.needsUpdate = true;
            this.info.needsUpdate = true;
            renderer.render(this.scene, this.cam);
        }
        q.length = 0;
        renderer.autoClear = auto;
        renderer.setRenderTarget(prev);
    }

    // Hook the trail texture into the terrain's material.
    applyTo(material) {
        const u = this.uniforms;
        material.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, u);
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vTrailW;')
                .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTrailW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
                    varying vec3 vTrailW;
                    uniform sampler2D trailTex;
                    uniform vec2 trailTexel;
                    uniform vec2 trailSun;
                    uniform float trailHalfW;
                    // (Not the usual sin() one: this far from the origin it repeats in rows.)
                    float trailHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
                .replace('#include <color_fragment>', `#include <color_fragment>
                    {
                        vec2 tuv = vec2((vTrailW.x + ${XE.toFixed(1)}) / ${(2 * XE).toFixed(1)}, (-vTrailW.z - (${S_MIN.toFixed(1)})) / ${SPAN.toFixed(1)});
                        float powder = smoothstep(trailHalfW + 0.5, trailHalfW + 3.0, abs(vTrailW.x));
                        float t = texture2D(trailTex, tuv).r;
                        float gx = texture2D(trailTex, tuv + vec2(trailTexel.x, 0.0)).r - texture2D(trailTex, tuv - vec2(trailTexel.x, 0.0)).r;
                        float gs = texture2D(trailTex, tuv + vec2(0.0, trailTexel.y)).r - texture2D(trailTex, tuv - vec2(0.0, trailTexel.y)).r;
                        float deep = mix(1.0, 2.2, powder);
                        // Lit wall / shaded wall of the groove.
                        float lit = dot(vec2(gx, gs), trailSun) * 1.6 * deep;
                        vec3 shade = vec3(0.74, 0.82, 0.98);
                        diffuseColor.rgb *= mix(vec3(1.0), shade, clamp(t * 0.7 * deep - lit, 0.0, 0.75));
                        diffuseColor.rgb += clamp(lit, 0.0, 0.25) * vec3(0.9, 0.95, 1.0);
                        // Fresh powder is a touch brighter and bluer than packed groomer.
                        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 1.05, 1.1), powder * (1.0 - t));
                    }`)
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                    {
                        // Sparkle: tiny glints that flick on and off as the camera moves.
                        vec3 vd = normalize(cameraPosition - vTrailW);
                        vec2 cell = floor(vTrailW.xz * 22.0);
                        // The view part is scaled so it can't cancel out a step
                        // of the cell part, which drew rows of glints.
                        float h = trailHash(cell + 17.0 * floor(vd.xz * 40.0));
                        float dist = length(cameraPosition - vTrailW);
                        float glint = step(0.9975, h) * smoothstep(40.0, 6.0, dist) * smoothstep(0.15, 0.4, vd.y);
                        float pw = smoothstep(trailHalfW + 0.5, trailHalfW + 3.0, abs(vTrailW.x));
                        totalEmissiveRadiance += glint * mix(0.35, 0.8, pw) * vec3(0.9, 0.95, 1.0);
                    }`);
        };
        material.needsUpdate = true;
    }
}
