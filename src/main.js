import * as THREE from 'three';
import { SnowTrails } from './snowtrails.js';
import { buildCourse, heightAt, normalAt, LIP_S, LIP2_S, CLIFF_S, CLIFF_X, FEATURES, FINISH_S, RAIL, QP, COURSE_HALF_WIDTH, inQuarterPipe, TUBE, tubeFloor, inTubePipe, groundAt, PIPE, WALLS, inDeepSnow } from './course.js';
import { IS_BIGAIR, IS_PIPE, IS_POWDER, IS_WAREHOUSE, LEVEL, LEVELS, NEXT_LEVEL, unlocked, unlock, goToLevel, cameFromLevel, BEST_KEY } from './level.js';
import { planing, Player, hangRate } from './player.js';
import { Body, effectsOf, describeEffects } from './injury.js';
import { buildSky, BlobShadow, Spray, PowderCloud, Blood, Flurries, BoostArcs } from './fx.js';
import { xraySVG } from './xray.js';
import { Rescue } from './rescue.js';
import { Celebration } from './celebrate.js';
import { Announcer } from './announcer.js';
import { Herd } from './deer.js';
import { Owl } from './owl.js';
import { Crew } from './crew.js';
import { Pace } from './pace.js';
import { Gamepads, steerOf } from './gamepad.js';
import { warmUp } from './warmup.js';
import { Intro } from './intro.js';
import { HALL_FOG } from './warehousebuild.js';
import { railX } from './rails.js';
import { Avalanche, AVALANCHE_CHANCE } from './avalanche.js';
import { Blizzard, Weather, BLIZZARD_CHANCE } from './blizzard.js';
import { Sound } from './audio.js';
import { Sunlight, dressSky } from './scenery.js';
import { SpeedLines } from './speedlines.js';
import { POSES, GRABS, Rider, clonePose, blendPose } from './rider.js';

const params = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);

// ------------------------------------------------------------ renderer

const renderer = new THREE.WebGLRenderer({ antialias: true });
document.body.prepend(renderer.domElement);
let retro = false;   // V toggles the chunky retro pixels
let maxRatio = 2;    // comes down on machines that can't keep up (see the main loop)
function applyResolution() {
    renderer.setPixelRatio(retro ? 0.5 : Math.min(devicePixelRatio, maxRatio));
    renderer.setSize(innerWidth, innerHeight);
    renderer.domElement.classList.toggle('retro', retro);
}
applyResolution();

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd4e4f6, 90, 460);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 3000);
addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    applyResolution();
});

const light = new Sunlight(scene, renderer);
const { hemi, sun } = light;
const sky = buildSky(scene);
dressSky(sky);
if (IS_WAREHOUSE) {                  // indoors: no sky, just the haze under the lamps
    sky.visible = false;
    scene.fog.color.setHex(HALL_FOG[0]); scene.fog.near = HALL_FOG[1]; scene.fog.far = HALL_FOG[2];
    scene.background = scene.fog.color;
}

if (params.has('pose')) poseViewer(params.get('pose'));
else game();

// ------------------------------------------------------------ pose viewer
// ?pose=methodTweak  — turntable for tuning the rig. ?pose=method animates.
function poseViewer(name) {
    const rider = new Rider();
    rider.setGoofy(params.has('goofy'));
    scene.add(rider.root);
    const grid = new THREE.GridHelper(4, 8, 0x5577aa, 0x99aacc);
    scene.add(grid);
    const tgt = clonePose(POSES.ride);
    $('hud').style.display = 'none';
    $('panel').style.display = 'none';
    $('title').style.display = 'none';
    document.body.classList.remove('intro', 'intro-big');
    retro = false;
    applyResolution();
    let angle = Number(params.get('angle') ?? 0.6);
    const spin = !params.has('angle');
    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
        const t = clock.getElapsedTime();
        if (GRABS[name]) {
            const k = (Math.sin(t * 1.2) + 1) / 2;
            blendPose(tgt, POSES[GRABS[name][0]], POSES[GRABS[name][1]], k);
            rider.pose = clonePose(tgt);
        } else rider.pose = clonePose(POSES[name] || POSES.ride);
        rider.root.position.y = 0.2;
        rider.update(t);
        light.update(rider.root.position);
        if (spin) angle += 0.006;
        const dist = Number(params.get('dist') ?? 3.6), camY = Number(params.get('y') ?? 1.6);
        camera.position.set(Math.sin(angle) * dist, camY, Math.cos(angle) * dist);
        camera.lookAt(0, 1.0, 0);
        sky.position.copy(camera.position);
        renderer.render(scene, camera);
    });
}

// ------------------------------------------------------------ game
function game() {
    const course = buildCourse(scene, sky);
    // Tracks in the snow (see snowtrails.js). They last the whole session.
    const trails = new SnowTrails(renderer);
    const speedLines = new SpeedLines(renderer.domElement);
    trails.applyTo(course.terrain.material);
    const body = new Body(!params.has('demo'));
    const spray = new Spray(scene);
    const powder = IS_POWDER ? new PowderCloud(scene, renderer, 1800, 0xffffff, 0xd9e4f7) : new PowderCloud(scene, renderer);
    // Boost: a grey puff of smoke off the tail when it kicks in, a thin trail
    // while it burns, static crackling round him, and a shudder (see below).
    const smoke = new PowderCloud(scene, renderer, 260, 0xc4c8ce, 0x8a9099);
    const arcs = new BoostArcs(scene);
    let boostT = -1;   // seconds since the boost kicked in, -1 when off
    const blood = new Blood(scene, heightAt, normalAt);
    const flurries = new Flurries(scene);
    if (IS_WAREHOUSE) flurries.setEnabled(false);     // (F still runs the snow guns)
    if (params.has('flurry')) flurries.start(60);   // ?flurry: test it without waiting
    const shadow = new BlobShadow(scene);

    let runScore = 0;
    const OUTRUN_POINTS = 10000;

    // Combo: chain tricks without stopping and each one pays more, x1, x2
    // ... up to x5. Ride COMBO_WINDOW seconds on the snow without one, land
    // heavy or crash, and the chain breaks. Points also fill the boost
    // meter; hold Shift on the snow to burn it.
    const COMBO_WINDOW = 5, COMBO_MAX = 5, BOOST_BURN = 0.33;
    const combo = { mult: 1, count: 0, timer: 0 };
    let boost = 0;   // 0..1
    function score(trick) {
        const points = trick.points * combo.mult;
        runScore += points;
        boost = Math.min(1, boost + 0.05 + Math.min(0.45, trick.points / 4000));
        const shown = { ...trick, points, combo: combo.mult > 1 ? combo.mult : 0 };
        combo.count++;
        combo.mult = Math.min(COMBO_MAX, 1 + combo.count);
        combo.timer = COMBO_WINDOW;
        return shown;
    }
    function breakCombo() { combo.mult = 1; combo.count = 0; combo.timer = 0; }
    let outran = false;
    let best = 0;
    try { best = Number(localStorage.getItem(BEST_KEY) || 0); } catch { }

    const FIGHT_CAM = 5;   // how far off the camera stands from a bear fight
    const cam = {
        fight: new THREE.Vector3(),
        mode: 'chase', cinematic: true,
        photoPos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1),
        look: new THREE.Vector3(), snap: true, shake: 0,
    };

    const sound = new Sound();
    // Audio may only start after the player interacts with the page.
    sound.prepare();
    for (const ev of ['keydown', 'pointerdown']) addEventListener(ev, () => sound.unlock());
    const events = {
        onTakeoff(p) {
            if (p.takeoff.popped) sound.pop(p.popPower);
            const v = p.vel;
            if (p.takeoff.nearLip) {
                // Snow kicked off the lip: a soft puff that hangs where you left
                // the ground, and a few chips. (Seventy hard squares flying along
                // with the rider used to sit between the camera and them.)
                powder.emit(p.pos, { x: v.x * 0.15, y: 1.0, z: v.z * 0.15 }, 22, 2.2, 1.4, 0.7);
                spray.emit(p.pos, { x: v.x * 0.12, y: 1.5, z: v.z * 0.12 }, 6, 2.5, 2);
                if (cam.cinematic && !IS_PIPE && p.takeoff.feature.photo !== false) {   // the pipe has its own cam
                    // A photographer standing off the side of the landing,
                    // shooting up at the apex against the sky.
                    const tApex = Math.max(0.4, v.y / 9.81);
                    const apex = p.pos.clone().addScaledVector(v, tApex);
                    const hv = Math.hypot(v.x, v.z) || 1;
                    const right = new THREE.Vector3(-v.z / hv, 0, v.x / hv);
                    // Stand on the side the rider faces, to shoot their front.
                    const facing = (p.switchStance !== p.rider.goofy) ? -1 : 1;
                    for (const side of IS_POWDER ? [facing, -facing] : [facing]) {
                        const cp = apex.clone().addScaledVector(right, 11 * side).addScaledVector(v, 0.25 / hv * 6);
                        // In the woods: only from where there's a clear shot of the whole jump.
                        if (IS_POWDER && !clearShot(cp, p.pos, apex)) continue;
                        if (IS_WAREHOUSE) cp.x = Math.max(-17, Math.min(17, cp.x));
                        cp.y = Math.max(heightAt(cp.x, cp.z) + 1.6, p.takeoff.y - 3.5);
                        cam.photoPos.copy(cp);
                        cam.mode = 'photo';
                        break;
                    }
                }
            }
        },
        onLand(p, quality, info, trick, hurt) {
            sound.land(info.vn, quality);
            if (trick) sound.trick(trick.points, combo.mult);
            const v = p.vel;
            if (!inDeepSnow(p.pos.x)) spray.emit(p.pos, { x: v.x * 0.3, y: 1, z: v.z * 0.3 }, Math.min(130, 30 + info.vn * 8), 4.5, 2.8);
            if (!inDeepSnow(p.pos.x)) powder.emit(p.pos, { x: v.x * 0.4, y: 0.6, z: v.z * 0.4 }, Math.min(46, 6 + info.vn * 3), 5, 1.4, 0.8);
            trails.crater(p.pos.x, -p.pos.z, 0.35 + Math.min(0.5, info.vn * 0.04), Math.min(1, 0.35 + info.vn * 0.05));
            // Landing in deep snow: a burst that hangs around you.
            if (inDeepSnow(p.pos.x)) powder.emit(p.pos, { x: v.x * (IS_POWDER ? 0.5 : 0.25), y: 1.2, z: v.z * (IS_POWDER ? 0.5 : 0.25) }, Math.min(IS_POWDER ? 110 : 90, 30 + info.vn * 6), IS_POWDER ? 6.5 : 3.5, IS_POWDER ? 2.6 : 2.2, IS_POWDER ? 0.7 : 0.8);
            cam.shake = Math.min(1, info.vn / 14);
            cam.hit = Math.min(1, info.vn / 13);       // the camera drops with him and the lens kicks
            if (trick) {
                showTrick(score(trick), quality);
            } else if (quality !== 'clean') {
                showTrick({ name: '', points: 0 }, quality);
            }
            if (quality === 'clean') boost = Math.min(1, boost + 0.06);
            if (quality === 'heavy') breakCombo();
            if (hurt) flashInjury(hurt.injuries);
            updateBodyHud();
        },
        onButterStart(p) {
            sound.swish(0.35);
        },
        onButter(p, trick) {
            sound.trick(trick.points, combo.mult);
            showTrick(score(trick), 'rail');
        },
        // Held it too long and the end slid out from under him.
        onButterSlip(p) {
            spray.emit(p.butterAt || p.pos, { x: p.vel.x * 0.4, y: 1.6, z: p.vel.z * 0.4 }, 40, 2.6, 2);
            cam.shake = Math.max(cam.shake, 0.3);
            breakCombo();
            showTrick({ name: 'Too Much Butter', points: 0 }, 'sketchy');
        },
        onRailStart(p) {
            sound.railOn(p.rail.r.log);
        },
        onRail(p, rail) {
            sound.railOff(rail.log);
            sound.trick(rail.points, combo.mult);
            showTrick(score({ name: rail.name, points: rail.points }), 'rail');
        },
        onBonk(p, trick, fly) {
            if (trick.name.includes('Mailbox')) sound.mail(1); else sound.bonk(1, fly);
            sound.trick(trick.points, combo.mult);
            showTrick(score(trick), 'rail');
            spray.emit(p.pos, { x: 0, y: 1.5, z: 0 }, 25, 2, 1.5);
        },
        onBarrelSmash(p, trick, k) {
            if (IS_WAREHOUSE) sound.mail(0.6 + k); else sound.bonk(0.5 + k * 0.5, true);
            cam.shake = Math.max(cam.shake, 0.25 + k * 0.3);
            spray.emit(p.pos, { x: p.vel.x * 0.3, y: 1.5, z: p.vel.z * 0.3 }, 30, 2.5, 2);
            if (trick) showTrick(score(trick), 'rail');
        },
        // The warehouse: swinging at people, the pond, the crash pads.
        onPunch() { sound.swing(); },
        onPad(p, k) {
            sound.pad(k);
            cam.shake = Math.max(cam.shake, 0.15 + k * 0.3);
        },
        onSkimStart(p) {
            sound.skim();
            spray.emit(p.pos, { x: p.vel.x * 0.5, y: 2.4, z: p.vel.z * 0.5 }, 70, 3.4, 2.4);
        },
        onSkim(p, trick) {
            sound.trick(trick.points, combo.mult);
            showTrick(score(trick), 'rail');
        },
        onSplash(p) {
            sound.splash();
            spray.emit(p.pos, { x: p.vel.x * 0.4, y: 4, z: p.vel.z * 0.4 }, 320, 5, 4.5);
            for (let i = 0; i < 5; i++) course.hall.pond.ripple(p.pos.x + Math.random() - 0.5, p.pos.z + Math.random() - 0.5, 1.6);
            cam.shake = 0.6;
        },
        onReturned() {
            sound.patrol();
            // A replay can't span the hop back to the trail.
            replay.frames.length = 0;
            replay.crashIndex = -1;
            cam.snap = true;
            toast('SKI PATROL: BACK ON THE TRAIL');
        },
        onBear(p) {
            sound.bear();
            showTrick({ name: 'BEAR!', points: 0 }, 'rail');
            cam.shake = 0.6;
        },
        onGrapple(p) {
            // Watch it from the side, from whichever angle the trees block least.
            const side = Math.atan2(p.grapple.dir.x, p.grapple.dir.z) + Math.PI / 2;
            let bestCost = Infinity;
            for (const off of [0, Math.PI, 0.5, -0.5, Math.PI + 0.5, Math.PI - 0.5, 0.9, -0.9, Math.PI + 0.9, Math.PI - 0.9]) {
                const x = Math.sin(side + off), z = Math.cos(side + off);
                let cost = Math.abs(Math.sin(off));
                for (let d = 1.5; d <= FIGHT_CAM; d += 0.5) if (course.inBranches(p.pos.x + x * d, p.pos.z + z * d, 0.8)) cost += 2;
                if (heightAt(p.pos.x + x * FIGHT_CAM, p.pos.z + z * FIGHT_CAM) > p.pos.y + 1.5) cost += 1;
                if (cost < bestCost) { bestCost = cost; cam.fight.set(x * FIGHT_CAM, 0, z * FIGHT_CAM); }
            }
            sound.bear();
            cam.mode = 'chase';
            cam.shake = 0.8;
            $('trick').classList.remove('pop');
        },
        onStruggle() {
            sound.struggle();
        },
        // The drop-in: twirling the board, slapping it down, strapping in.
        onTwirl(p, spinRate) {
            if (spinRate > 8) sound.swish(Math.min(1, spinRate / 30));   // not the last slow quarter
        },
        onBoardDown(p) {
            sound.boardDown();
            spray.emit(p.pos, { x: 0, y: 1, z: 0 }, 6, 1.5, 1.2);
        },
        onStrapIn() {
            sound.strapIn();
        },
        // The board connecting with its head.
        onClobber(p) {
            sound.clobber();
            cam.shake = Math.max(cam.shake, 0.55);
            const b = p.bear.root.position;
            tmp.set(b.x, b.y + 1.5, b.z);
            spray.emit(tmp, { x: -p.grapple.dir.x, y: 1.5, z: -p.grapple.dir.z }, 8, 2.5, 1.5);
        },
        onBearBeaten(p, trick) {
            sound.bearDeath();
            cam.shake = 1;
            sound.trick(trick.points);
            showTrick(score(trick), 'rail');
        },
        onCrash(p, type, energy) {
            if (type !== 'pond') sound.crash(type, Math.min(1, Math.max(0, (energy - 6) / 10)), body.hospitalized);
            if (p.crashResult.gear.some(g => g.startsWith('board snapped'))) sound.snap(true);
            replay.crashIndex = replay.frames.length;
            if (type !== 'pond') spray.emit(p.pos, { x: p.vel.x * 0.4, y: 2, z: p.vel.z * 0.4 }, 160, 5, 3);
            if (type === 'bear') {
                // Spray it away from the bear, then keep bleeding as the rider slides.
                const away = tmp.subVectors(p.pos, p.bear.root.position).setY(0).normalize();
                blood.burst(tmp2.copy(p.pos).setY(p.pos.y + 1), away, 150, 7);
                blood.bleed(p.pos, 1.8);
            }
            cam.shake = 1;
            breakCombo();
            boost *= 0.5;
            crashLine = type === 'bear' ? pickBearLine() : type === 'pond' ? { head: pick(POND_HEADS), quip: pick(POND_QUIPS) } : type === 'punched' ? { head: pick(PUNCH_HEADS), quip: pick(punchQuips()) } : null;
            showTrick({ name: '', points: 0 }, 'crash');
            updateBodyHud();
        },
        onCrashSettled(p, result) {
            if (avalanche.active || avalanche.caught) return;   // nobody's coming: it gets here first
            startReplay(() => body.hospitalized ? startRescue(result) : showCrashReport(result));
        },
        // Stalled out on a flat or in a dip: patrol won't let you sit there.
        onStuck() {
            if (avalanche.active) return;
            sound.patrol();
            player.reset();
            course.barrels.reset();
            resetCrowd();
            rollWeather();
            blood.clear();
            replay.frames.length = 0;
            replay.crashIndex = -1;
            runScore = 0; breakCombo(); boost = 0;
            cam.mode = 'chase';
            cam.snap = true;
            toast(`Ski patrol: no parking on the run! Hiked you back up — ${say('W', '✕')} to drop in`, true);
        },
        onFinish() {
            outran = avalanche.active;
            if (outran) {
                avalanche.stopAt(Math.min(avalanche.front + 40, FINISH_S - 24));
                runScore += OUTRUN_POINTS;
            }
            if (runScore > best) { best = runScore; try { localStorage.setItem(BEST_KEY, String(best)); } catch { } }
            // Finishing a level unlocks the next.
            unlockedNow = !!NEXT_LEVEL && unlock(NEXT_LEVEL.id);
            // Halfpipe: the prize money goes with the score.
            payout = Math.max(500, Math.round(runScore * 0.25 / 50) * 50);
            celebration.payout = payout;
            startCelebration(showRunComplete);
        },
    };

    let payout = 0, unlockedNow = false;
    function showRunComplete() {
        if (unlockedNow) toast(`${NEXT_LEVEL.name.toUpperCase()} UNLOCKED`);
        if (IS_PIPE) {
            showPanel(`
            <h1>SUPERPIPE CHAMP</h1>
            <div class="big">${runScore.toLocaleString()} pts</div>
            <p class="gear">PAYCHECK $${payout.toLocaleString()}</p>
            <p>Best: ${best.toLocaleString()}</p>${whatNext()}`, false, 'finish');
            startNextCount();
            return;
        }
        showPanel(`
            <h1>${IS_POWDER ? 'POWDER DAY' : IS_WAREHOUSE ? 'PARK CLOSED' : 'RUN COMPLETE'}</h1>
            <div class="big">${runScore.toLocaleString()} pts</div>
            ${outran ? `<p class="gear">OUTRAN THE AVALANCHE +${OUTRUN_POINTS.toLocaleString()}</p>` : ''}
            ${crew ? `<p class="gear">KNOCKED DOWN ${crew.downed} OF ${crew.list.length}${crew.downed === crew.list.length ? ': THE WHOLE CREW' : ''}</p>` : ''}
            <p>Best: ${best.toLocaleString()}</p>${whatNext()}`, false, 'finish');
        startNextCount();
    }
    // Each level leads on to the next after a short count (Enter goes now,
    // this level's own number stays for another run). The last one just stops.
    function whatNext() {
        const nth = id => LEVELS.findIndex(l => l.id === id) + 1;
        if (!NEXT_LEVEL) return `<p class="keys"><b data-pad="✕">ENTER</b> hike back up${LEVELS.filter(l => l.id !== LEVEL).map(l => ` · <b>${nth(l.id)}</b> ${l.name}`).join('')}<span class="pad-only"> · <b>L1</b> level before</span></p>`;
        return `<p class="gear">NEXT: ${NEXT_LEVEL.next} in <span id="next-count">${NEXT_LEVEL_WAIT}</span></p>
            <p class="keys"><b data-pad="✕">ENTER</b> go now · <b data-pad="▢">${nth(LEVEL)}</b> ride ${LEVELS[nth(LEVEL) - 1].name} again</p>`;
    }
    // Countdown to the next level on the results screen. Stops if the panel
    // goes away (restart, hike) or the rider picks this level again.
    const NEXT_LEVEL_WAIT = 8;
    let nextTimer = null;
    function stopNextCount() { clearInterval(nextTimer); nextTimer = null; }
    function startNextCount() {
        stopNextCount();
        if (!NEXT_LEVEL) return;
        let left = NEXT_LEVEL_WAIT;
        nextTimer = setInterval(() => {
            const el = document.getElementById('next-count');
            if (!el || !panelOpen() || !player.finished || panelKind !== 'finish') return stopNextCount();
            left--;
            if (left <= 0) { stopNextCount(); goToLevel(NEXT_LEVEL.id); }
            else el.textContent = left;
        }, 1000);
    }

    const player = new Player(scene, course, body, events);
    // Tumbling barrels thud as they bounce; quieter the further away they are.
    course.barrels.onImpact = (k, at) => sound.bonk(k * Math.min(1, 12 / (8 + at.distanceTo(player.pos))), k > 0.4);
    // Deer watching from the edge of the trees. Not up the quarter pipe, and
    // not in front of the signs along the tree line (see buildBoundary).
    const herd = IS_WAREHOUSE ? null : new Herd(scene, heightAt, course, COURSE_HALF_WIDTH, (x, s) => {
        const toSign = ((s - (x < 0 ? 60 : 105)) % 90 + 90) % 90;
        // (and only where this level has snow: the pipe run is much shorter)
        return s > 30 && s < FINISH_S - 10 && !inQuarterPipe(x, s) && Math.min(toSign, 90 - toSign) > 2;
    });
    if (herd) herd.onBolt = () => sound.deer();
    if (herd) herd.onHoof = at => { if (at.distanceTo(player.pos) < 45) spray.emit(at, { x: 0, y: 1.2, z: 0 }, 5, 1.2, 1); };
    // The snowy owl, on the powder run. ?owl: straight away, and again and again.
    const owl = IS_POWDER ? new Owl(scene, {
        groundAt: heightAt, treeNear: course.treeNear, sound,
        puff: at => powder.emit(at, { x: 0, y: 1.4, z: -2 }, 3, 1.6, 1.0, 0.5),
    }) : null;
    owl?.reset(params.has('owl'));
    // The other riders in the warehouse.
    const KOS = ['Lights Out', 'Haymaker', 'Right in the Goggles', 'One-Two', 'Knuckle Sandwich', 'Good Night'];
    let time0 = 0, lastShout = -9;
    function wholeCrew() {
        runScore += 3000;
        toast('KNOCKED DOWN THE WHOLE CREW +3,000');
    }
    const crew = IS_WAREHOUSE ? new Crew(scene, {
        groundAt: heightAt, normalAt, rails: course.rails,
        spray: (at, v, n) => { spray.emit(at, { x: v.x * 0.5, y: 0.9, z: v.z * 0.5 }, n, 1.8, 1.3); if (Math.random() < 0.3) powder.emit(at, { x: v.x * 0.4, y: 0.6, z: v.z * 0.4 }, 1, 1, 0.8, 0.5); },
        onHit(c, how, down, first) {
            const all = first && down === crew.list.length;
            sound.punch(how === 'crash' ? 0.6 : 1);
            tmp.copy(c.pos).y += 1.3;
            spray.emit(tmp, { x: c.vel.x * 0.4, y: 1.6, z: c.vel.z * 0.4 }, 26, 3, 2);
            cam.shake = Math.max(cam.shake, 0.5);
            if (how === 'crash') {                     // ran them over: costs him some speed
                player.vel.multiplyScalar(0.8);
                player.wobble = Math.max(player.wobble, 0.7);
                showTrick(score({ name: 'Excuse Me', points: 100 }), 'rail');
            } else {
                timeScale = 0.16;                       // the punch hangs for a beat
                const name = how === 'flying' ? 'Flying Punch' : how === 'rail' ? 'Rail Punch' : how === 'counter' ? 'Beat Him To It' : how === 'again' ? 'Stay Down' : KOS[c.i % KOS.length];
                const t = score({ name, points: how === 'punch' ? 500 : how === 'counter' ? 1500 : 1000 });
                sound.trick(t.points, combo.mult);
                showTrick(t, 'rail');
            }
            if (all) wholeCrew();
        },
        onMad(c) {
            if (time0 - lastShout > 1.2) sound.hey();
            lastShout = time0;
            toast(c.hits ? 'HE GOT UP. HE IS NOT HAPPY.' : 'HIS MATE SAW THAT');
        },
        onSwing() { sound.swing(); },
        onTag(c, floored) {
            sound.punch(1);
            tmp.copy(player.pos).y += 1.4;
            spray.emit(tmp, { x: player.vel.x * 0.5, y: 1.6, z: player.vel.z * 0.5 }, 30, 3, 2);
            cam.shake = Math.max(cam.shake, 0.8);
            if (floored) return;            // the crash has its own say
            breakCombo();
            showTrick({ name: 'Ow', points: 0 }, 'rail');
            toast('ONE MORE OF THOSE AND YOU ARE DOWN', true);
        },
        // Swung at you, missed, and fell over.
        onDodge(c, down, first) {
            sound.punch(0.35);
            const t = score({ name: 'Swing And A Miss', points: 750 });
            sound.trick(t.points, combo.mult);
            showTrick(t, 'rail');
            if (first && down === crew.list.length) wholeCrew();
        },
    }) : null;
    player.crew = crew;
    $('punch-key').hidden = !crew;
    function resetCrowd() { herd?.reset(); crew?.reset(); course.mail?.reset(); owl?.reset(params.has('owl')); }
    // A rare one. ?avalanche: one every run. Never by surprise in demos and films.
    const avalancheOdds = IS_WAREHOUSE ? 0 : params.has('avalanche') ? 1 : params.has('demo') || params.has('film') ? 0 : AVALANCHE_CHANCE;
    const avalanche = new Avalanche(scene, heightAt);
    // Another: a whiteout, and a night out in it. ?blizzard: one every run.
    const blizzardOdds = IS_WAREHOUSE ? 0 : params.has('blizzard') ? 1 : params.has('demo') || params.has('film') || params.has('avalanche') ? 0 : BLIZZARD_CHANCE;
    const blizzard = new Blizzard(scene, {
        weather: new Weather(scene, { sky, hemi, sun, peaks: course.peaks }),
        flurries, sound, groundAt: heightAt, spotFor: campSpot,
        puff: (at, n) => powder.emit(at, { x: 0, y: 1.2, z: 0 }, n, 1.6, 0.9, 0.6),
        veil: k => { $('whiteout').style.opacity = k; },
        caption: (clock, line) => {
            $('camp').classList.toggle('show', !!clock);
            if (clock) { $('camp-clock').textContent = clock; $('camp-line').textContent = line; }
        },
    });
    // What this run has in store. Never both.
    function rollWeather() {
        blizzard.reset(blizzardOdds);
        avalanche.reset(blizzard.at !== null ? 0 : avalancheOdds);
    }
    rollWeather();
    window.__game = { player, body, cam, course, sound, blood, herd, crew, owl, avalanche, blizzard, trails, heightAt, renderer, scene, combo, get boost() { return boost; }, set boost(v) { boost = v; } };

    // Stance: goofy (right foot forward) unless the rider has switched.
    let goofy = params.get('stance') !== 'regular';
    try { if (!params.has('stance') && localStorage.getItem('snowboard.stance') === 'regular') goofy = false; } catch { }
    player.rider.setGoofy(goofy);
    function setStance(g) {
        goofy = g;
        player.rider.setGoofy(g);
        try { localStorage.setItem('snowboard.stance', g ? 'goofy' : 'regular'); } catch { }
        showTitle();
        toast(g ? 'Goofy — right foot forward' : 'Regular — left foot forward');
    }

    // -------------------------------------------------------- input
    const input = { left: false, right: false, up: false, down: false, jump: false, method: false, indy: false, tail: false, shifty: false, stalefish: false, butter: false, boostKey: false, boost: false };
    // How far over a controller's stick is, 0..1. (Hidden, so letting go of every key leaves it be.)
    Object.defineProperty(input, 'tilt', { value: 1, writable: true });
    const KEYS = {
        ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
        ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
        // Left hand steers (WASD, arrows also work), right hand grabs.
        Space: 'jump', KeyH: 'method', KeyJ: 'indy', KeyK: 'tail', KeyL: 'shifty', Semicolon: 'stalefish',
        KeyB: 'butter',
        ShiftLeft: 'boostKey', ShiftRight: 'boostKey',
    };
    // Cmd+C, Ctrl+S and friends belong to the browser, not the game.
    const shortcut = e => e.metaKey || e.ctrlKey || e.altKey;
    const releaseAll = () => { for (const k in input) input[k] = false; };
    addEventListener('keydown', e => {
        // A Mac never reports keys let go while Cmd is down, so let go of them all now.
        if (e.key === 'Meta') releaseAll();
        if (shortcut(e)) return;
        if (KEYS[e.code]) { input[KEYS[e.code]] = true; e.preventDefault(); }
        if (e.repeat) return;
        if (e.code === 'KeyE' && IS_WAREHOUSE && !panelOpen()) player.punch();
        if (e.code === 'Space') player.struggle();   // only does anything with a bear on you
        // Restart lives on Backspace, out of reach of the WASD hand.
        if (e.code === 'Backspace') { e.preventDefault(); restart(); }
        if (e.code === 'KeyG' && $('title').classList.contains('show') && !panelOpen()) setStance(!goofy);
        // Level select: on the title card, or from the results screen.
        const atTitle = $('title').classList.contains('show') && !panelOpen();
        const atResults = $('panel').classList.contains('show') && player.finished;
        const pick = (atTitle || atResults) && LEVELS[['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code)];
        if (pick && pick.id === LEVEL) {
            // Results: this level's own number stays for another run.
            if (atResults) { stopNextCount(); hikeBack(); return; }
        } else if (pick) {
            if (unlocked(pick.id)) goToLevel(pick.id);
            else toast(`${pick.name} locked: finish a ${LEVELS[LEVELS.indexOf(pick) - 1].name} run first`, true);
        }
        if (e.code === 'KeyC') { cam.cinematic = !cam.cinematic; toast(`Photo cam ${cam.cinematic ? 'ON' : 'OFF'}`); }
        if (e.code === 'KeyV') { retro = !retro; applyResolution(); toast(retro ? 'Retro pixels ON' : 'Retro pixels OFF'); }
        if (e.code === 'KeyF') { flurries.setEnabled(true); flurries.start(); toast('Flurry!'); }
        if (e.code === 'KeyM') { sound.setMuted(!sound.muted); toast(sound.muted ? 'Sound OFF' : 'Sound ON'); }
        if (e.code === 'Enter' && panelOpen()) {
            // After a crash you get up and keep riding — unless the board
            // snapped (hike up for a new one) or it's an ambulance job.
            if (panelKind === 'crash' && !player.boardSnapped && !body.hospitalized) keepRiding();
            else if (body.hospitalized) { body.rehab(); restart(); }
            else if (panelKind === 'finish' && NEXT_LEVEL) { stopNextCount(); unlock(NEXT_LEVEL.id); goToLevel(NEXT_LEVEL.id); }
            else hikeBack();
        }
        if (e.code === 'KeyE' && panelOpen() && !body.hospitalized && body.injuries.length) {
            body.rest();
            restart();
            toast('Took a week off');
        }
    });
    addEventListener('keyup', e => { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
    addEventListener('blur', releaseAll);

    // A controller presses the keys above (see gamepad.js).
    const pad = new Gamepads({
        context: () => intro?.active ? 'scene' : panelOpen() ? 'panel'
            : replay.active || rescue.active || blizzard.camping || celebration.active ? 'scene'
            : player.state === 'ready' ? 'ready' : 'ride',
        level(which) {
            const to = LEVELS.findIndex(l => l.id === LEVEL) + (which === 'next' ? 1 : which === 'prev' ? -1 : 0);
            return LEVELS[to] ? `Digit${to + 1}` : null;
        },
        onTilt: k => { input.tilt = k; },
        onUse() {
            toast('Controller ready');
            // Some browsers want a click or a key before they'll play sound.
            setTimeout(() => { if (!film && sound.ctx && sound.ctx.state === 'suspended') toast('Click the page once to turn the sound on'); }, 1200);
        },
    });
    // What to call a control: its key, or its button.
    function say(key, button) { return pad.active ? button : key; }

    function keepRiding() {
        hidePanel();
        player.getUp();
        replay.frames.length = 0;
        replay.crashIndex = -1;
        cam.mode = 'chase';
        cam.snap = true;
        toast(`Back on your feet — ${say('W', '✕')} to ride`);
    }

    // Hiking back up: a couple of seconds of him trudging uphill with his
    // board on his shoulder, watched from up the hill, then the cut to the top.
    const HIKE_TIME = 2.6;
    const hike = { active: false, t: 0, cam: new THREE.Vector3() };
    function hikeBack() {
        if (hike.active) return;
        cancelScenes();
        hidePanel();
        player.startHike();
        hike.active = true;
        hike.t = 0;
        // Up the hill and off to the side toward the run, so he walks at us.
        const side = player.pos.x > 0 ? -1 : 1;
        hike.cam.set(player.pos.x + side * 3, 0, player.pos.z + 6.5);
        hike.cam.y = Math.max(player.pos.y + 1.6, heightAt(hike.cam.x, hike.cam.z) + 1.3);
        cam.look.set(player.pos.x, player.pos.y + 1, player.pos.z);
    }
    function stepHike(real) {
        hike.t += real;
        player.stepHike(real, time);
        camera.position.copy(hike.cam);
        cam.look.lerp(tmp.copy(player.pos).setY(player.pos.y + 1.0), 1 - Math.exp(-4 * real));
        camera.lookAt(cam.look);
        camera.fov += (45 - camera.fov) * Math.min(1, real * 4);
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
        shadow.update(player.pos.x, player.pos.y, player.pos.z, player.normal, 0, player.yaw);
        if (hike.t > HIKE_TIME) { hike.active = false; restart(); }
    }

    // Backspace can come mid-replay, mid-rescue or mid-celebration: drop
    // them without running what they'd show next.
    function cancelScenes() {
        if (replay.active) showReplayEnd();
        replay.active = false;
        replay.done = null;
        document.body.classList.remove('replaying');
        if (rescue.active) rescue.stop();
        celebration.stop();
        if (blizzard.camping) blizzard.reset(0);
        hike.active = false;
    }

    function restart() {
        cancelScenes();
        hidePanel();
        if (avalanche.caught) body.renew();   // a new rider, however you got here
        updateBodyHud();   // rest or rehab may have just healed you
        if (body.hospitalized) { showHospital(); return; }
        player.reset();
        course.barrels.reset();
        resetCrowd();
        rollWeather();
        blood.clear();
        replay.frames.length = 0;
        replay.crashIndex = -1;
        runScore = 0; breakCombo(); boost = 0;
        cam.mode = 'chase';
        cam.snap = true;
        showTitle();
    }

    // -------------------------------------------------------- HUD
    function panelOpen() { return $('panel').classList.contains('show'); }
    let panelKind = null;
    function showPanel(html, wide = false, kind = null) {
        panelKind = kind;
        $('panel').innerHTML = html;
        $('panel').classList.toggle('wide', wide);
        $('panel').classList.toggle('top', kind === 'finish' || kind === 'death');
        $('panel').classList.add('show');
    }
    function hidePanel() { $('panel').classList.remove('show'); }

    function injuryList(list, withEffects = false) {
        if (!list.length) return '<p class="ok">No injuries. Feeling good.</p>';
        return '<ul class="inj">' + list.map(i => {
            const fx = withEffects ? describeEffects(effectsOf([i])).map(d => d.short).join(' · ') : '';
            return `<li><span>${i.name}${fx ? `<small>${fx}</small>` : ''}</span><b>-${i.dmg}</b></li>`;
        }).join('') + '</ul>';
    }

    // What your injuries do to the controls, so you can ride around them.
    function effectsList(e) {
        const lines = describeEffects(e);
        if (!lines.length) return '';
        return '<ul class="fx">' + lines.map(d => `<li>${d.text}</li>`).join('') + '</ul>';
    }

    function showTitle() {
        $('title').classList.add('show');
        const shut = LEVELS.findIndex(l => !unlocked(l.id));
        $('title-body').innerHTML = `<p class="levels">`
            + LEVELS.map((l, i) => {
                const open = unlocked(l.id);
                return `<span class="${l.id === LEVEL ? 'on' : open ? '' : 'locked'}"><b>${i + 1}</b> ${l.name}${open ? '' : ' 🔒'}</span>`;
            }).join('') + '</p>'
            + '<p class="lock-hint pad-only"><b>L1</b> <b>R1</b> change level</p>'
            + (shut < 0 ? '' : `<p class="lock-hint">Finish a ${LEVELS[shut - 1].name} run to unlock ${LEVELS[shut].name}</p>`)
            + (IS_WAREHOUSE ? '<p class="lock-hint"><b data-pad="R STICK">E</b> punch · hit the pond fast or you swim</p>' : '')
            + `<p class="stance"><b>${goofy ? 'GOOFY' : 'REGULAR'}</b> · <b data-pad="△">G</b> to switch</p>`
            + (body.injuries.length
                ? `<h2 class="hurt">RIDING HURT — THIS RUN</h2>${effectsList(body.effects)}<h2>Because of</h2>${injuryList(body.injuries, true)}`
                : '');
    }

    function gearLine(result) {
        return result.gear?.length ? `<p class="gear">Lost: ${result.gear.join(' · ')}</p>` : '';
    }

    // Getting mauled deserves better than "WIPEOUT": a headline for the
    // pop-up and the report, plus a quip under it. Picked once per crash.
    const BEAR_HEADS = ['BEAR HUG', 'MAULED', 'LUNCH', 'SNACK TIME', 'BEARLY ALIVE', 'GRIZZLED', 'CLAWED', 'NOM NOM'];
    const BEAR_QUIPS = [
        'You were on the menu. Off-trail special.',
        "He didn't want your autograph.",
        'Rule one: stay in bounds. Rule two: see rule one.',
        'The bear rates your run 10/10. Delicious.',
        "Turns out bears don't care who sponsors you.",
        "That wasn't a ranger. It was never a ranger.",
        'You brought a snowboard to a bear fight.',
        'Ski patrol found most of you.',
        'Hibernation is over. So is your run.',
        'He was here first.',
    ];
    const POND_HEADS = ['SPLASH', 'MAN OVERBOARD', 'BELLY FLOP', 'GONE FISHING', 'SOAKED'];
    const POND_QUIPS = [
        'Speed. That was the whole plan.',
        'The lifeguard is on his lunch break.',
        'Your socks will be wet until spring.',
        'It is a pond skim, not a pond stop.',
        'You found the bottom. Nobody asked you to.',
    ];
    const pick = a => a[Math.floor(Math.random() * a.length)];
    const PUNCH_HEADS = ['KNOCKED OUT', 'LIGHTS OUT', 'DOWN FOR THE COUNT', 'YOU STARTED IT'];
    const punchQuips = () => [
        'The sign did say no punching.',
        'He asked if you were OK. Then he laughed.',
        `Hold ${say('SPACE', '✕')} next time. Ducking is free.`,
        'Turns out they have arms too.',
    ];
    let crashLine = null;
    function pickBearLine() {
        return { head: pick(BEAR_HEADS), quip: pick(BEAR_QUIPS) };
    }

    function showCrashReport(result) {
        const fresh = result.injuries;
        if (body.hospitalized) return showHospital(result);
        showPanel(`
            <h1 class="red">${crashLine ? crashLine.head : 'WIPEOUT'}</h1>
            <p class="sub">${crashLine ? `${crashLine.quip} <span class="dim">${result.label}.</span>` : `${result.label} — impact ${player.crashEnergy.toFixed(1)} m/s`}</p>
            ${gearLine(result)}
            <div class="xray-wrap">
                ${xraySVG(body.injuries, fresh)}
                <div>
                    ${fresh.length ? '<h2>New</h2>' + injuryList(fresh, true) : '<p class="ok">Walked it off. Nothing broken.</p>'}
                    <h2>Health ${body.health}/100</h2>
                    <div class="bar"><i style="width:${body.health}%"></i></div>
                    ${body.injuries.length ? `<h2 class="hurt">Next run</h2>${effectsList(body.effects)}` : ''}
                </div>
            </div>
            <p class="keys">${player.boardSnapped
                ? '<b data-pad="✕">ENTER</b> hike up for a new board'
                : '<b data-pad="✕">ENTER</b> get up and keep riding &nbsp; <b data-pad="SELECT">⌫</b> back to the top'}${body.injuries.length ? ' &nbsp; <b data-pad="△">E</b> rest a week' : ''}</p>`, true, 'crash');
    }

    function showHospital(result) {
        $('title').classList.remove('show');
        const worst = body.injuries.reduce((a, i) => (i.dmg > (a?.dmg ?? 0) ? i : a), null);
        const weeks = Math.max(2, Math.round((worst?.dmg ?? 40) * 2.5 / 7));
        showPanel(`
            <h1 class="red">AMBULANCE</h1>
            <p class="sub">${crashLine && result ? crashLine.quip + ' ' : ''}${result ? result.label + '. ' : ''}You're not riding out of this one.</p>
            ${result ? gearLine(result) : ''}
            <div class="xray-wrap">
                ${xraySVG(body.injuries, result ? result.injuries : [])}
                <div>
                    ${injuryList(body.injuries)}
                    <p>Estimated recovery: <b>${weeks} weeks</b></p>
                </div>
            </div>
            <p class="keys"><b data-pad="✕">ENTER</b> do the rehab</p>`, true);
    }

    function showDeath() {
        body.renew();
        updateBodyHud();
        showPanel(`
            <h1 class="red">YOU DIED</h1>
            <p class="sub">Buried in an avalanche. No ski patrol, no rehab, not this time.</p>
            <div class="big">${runScore.toLocaleString()} pts</div>
            <p>Went down with you.</p>
            <p class="keys"><b data-pad="✕">ENTER</b> send up the next rider</p>`, false, 'death');
    }

    let trickTimer = 0;
    function showTrick(trick, quality) {
        const el = $('trick');
        const labels = { clean: 'CLEAN LANDING', sketchy: 'SKETCHY', heavy: 'HEAVY LANDING', crash: '', rail: '' };
        el.innerHTML = `${trick.name ? `<div class="name">${trick.name}</div>` : ''}`
            + (quality === 'crash' ? `<div class="name red">${crashLine ? crashLine.head : 'WIPEOUT'}</div>` : '')
            + (trick.points ? `<div class="pts">+<span id="pts-n">${trick.points.toLocaleString()}</span>${trick.combo ? ` <span class="combo-tag">COMBO ×${trick.combo}</span>` : ''}</div>` : '')
            + (labels[quality] ? `<div class="q q-${quality}">${labels[quality]}${trick.mult ? ` ×${trick.mult}` : ''}</div>` : '');
        el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
        // The points run up while the hit rings out.
        if (trick.points) {
            const n = $('pts-n'), t0 = performance.now(), len = Math.min(650, 220 + trick.points * 0.12);
            const step = now => {
                const k = Math.min(1, Math.max(0, (now - t0) / len));
                n.textContent = Math.round(trick.points * (1 - (1 - k) ** 3)).toLocaleString();
                if (k < 1 && n.isConnected) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
        }
        trickTimer = 2.6;
    }

    function flashInjury(list) {
        toast(list.map(i => `${i.name} (-${i.dmg})`).join(', '), true);
    }

    let toastTimer = 0, lastStuck = 0;
    function toast(msg, bad = false) {
        const el = $('toast');
        el.textContent = msg;
        el.className = 'show' + (bad ? ' bad' : '');
        toastTimer = 2.4;
    }

    function updateBodyHud() {
        const h = body.health;
        $('health-bar').style.width = h + '%';
        $('health-bar').className = h > 60 ? '' : h > 30 ? 'mid' : 'low';
        $('health-num').textContent = h;
        $('injuries').innerHTML = body.injuries.map(i => `<span>${i.name}</span>`).join('');
        $('fx').textContent = describeEffects(body.effects).map(d => d.short).join(' · ');
    }
    updateBodyHud();
    if (body.hospitalized) showHospital(); else showTitle();

    // -------------------------------------------------------- camera
    // No trunk between here and any of these spots?
    function clearShot(from, ...spots) {
        return spots.every(to => {
            for (let k = 0; k < 1; k += 0.07) if (course.inBranches(from.x + (to.x - from.x) * k, from.z + (to.z - from.z) * k, 0.6)) return false;
            return true;
        });
    }
    // Step the rider's flight forward until it meets the snow.
    const _lp = new THREE.Vector3(), _lv = new THREE.Vector3();
    function predictLanding(p) {
        _lp.copy(p.pos); _lv.copy(p.vel);
        const h = 0.05;
        let t = 0;
        for (let n = 0; n < 200; n++) {
            // Same slow-down at the top of a big air as the player gets.
            const gy = heightAt(_lp.x, _lp.z), k = hangRate(_lv.y, _lp.y - gy, p.bigAir);
            _lv.y -= 9.81 * h * k;
            _lp.addScaledVector(_lv, h * k);
            t += h;
            if (_lp.y <= heightAt(_lp.x, _lp.z)) return { pos: _lp.clone(), t };
        }
        return null;
    }
    const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
    // Roadside signs right at the lens, or standing between the camera and
    // what it's looking at, are hidden for the frame instead of filling
    // the screen. (Whatever the camera mode: chase, replay, rescue...)
    function clearSigns(from, to) {
        const dx = to.x - from.x, dz = to.z - from.z, len2 = dx * dx + dz * dz || 1;
        for (const sg of course.signs) {
            const g = sg.group, px = g.position.x, pz = g.position.z;
            let hide = false;
            if (Math.abs(px - from.x) < 30 && Math.abs(pz - from.z) < 30) {
                // Closest point on the sightline (in plan view) to the sign.
                const t = Math.max(0, Math.min(1, ((px - from.x) * dx + (pz - from.z) * dz) / len2));
                const cx = from.x + dx * t - px, cz = from.z + dz * t - pz;
                const y = from.y + (to.y - from.y) * t;
                const near = Math.hypot(px - from.x, pz - from.z) < sg.r + 2;
                hide = near || (cx * cx + cz * cz < sg.r * sg.r && y > g.position.y - 0.5 && y < g.position.y + sg.h);
            }
            g.visible = !hide;
        }
    }
    function render() {
        // Whatever the shot, the camera stays in the building.
        if (IS_WAREHOUSE && course.hall.keepIn(camera.position)) { const roll = camera.rotation.z; camera.lookAt(cam.look); if (cam.mode === 'chase' && !replay.active) camera.rotation.z = roll; }
        clearSigns(camera.position, cam.look);
        light.update(cam.look);
        renderer.render(scene, camera);
    }
    function updateCamera(dt, time) {
        const p = player;
        // Film mode: a scripted camera that tracks the rider. `cam.fixed` is
        // a position, or a function of the player for a moving camera.
        if (cam.fixed) {
            camera.position.copy(typeof cam.fixed === 'function' ? cam.fixed(p) : cam.fixed);
            tmp.copy(p.pos); tmp.y += 0.6;
            cam.look.lerp(tmp, cam.snap ? 1 : 1 - Math.exp(-12 * dt));
            cam.snap = false;
            camera.fov = cam.fov || 48;
            camera.lookAt(cam.look);
            camera.updateProjectionMatrix();
            sky.position.copy(camera.position);
            return;
        }
        // Where (and when) the rider will come down, for lining up landings.
        const landing = p.state === 'air' ? predictLanding(p) : null;
        // Hold the photographer shot around the top of the jump, then hand
        // back to the chase cam in good time to set up the landing — or
        // sooner if the rider has flown well away from the photographer.
        if (cam.mode === 'photo' && (p.state !== 'air'
            || (p.vel.y < 0 && landing && landing.t < 1.6)
            || camera.position.distanceTo(p.pos) > 18)) {
            cam.mode = 'chase';
            cam.snap = true;
        }

        if (p.state === 'crashed' && (avalanche.active || avalanche.caught)) {
            // Down with it coming: look back up the hill at what's behind you.
            cam.mode = 'chase';
            slideCamera(p.pos, camera.position);
            tmp.copy(p.pos); tmp.y += 2.5;
            cam.look.copy(tmp);
            camera.fov += (58 - camera.fov) * Math.min(1, dt * 4);
        } else if (cam.mode === 'photo') {
            camera.position.copy(cam.photoPos);
            tmp.copy(p.pos); tmp.y += 0.6;
            cam.look.lerp(tmp, 1 - Math.exp(-14 * dt));
            camera.fov += (48 - camera.fov) * Math.min(1, dt * 4);
        } else if (p.state === 'grapple') {
            tmp2.copy(p.pos).add(cam.fight);
            tmp2.y = Math.max(p.pos.y + 1.8, heightAt(tmp2.x, tmp2.z) + 1.2);
            camera.position.lerp(tmp2, 1 - Math.exp(-7 * dt));
            tmp.copy(p.pos).addScaledVector(p.grapple.dir, 0.4); tmp.y += 1.1;
            cam.look.lerp(tmp, 1 - Math.exp(-10 * dt));
            camera.fov += (55 - camera.fov) * Math.min(1, dt * 4);
        } else {
            const hv = Math.hypot(p.vel.x, p.vel.z);
            // Quarter pipe: your direction flips every hit, so ease into a
            // separate view instead. Hysteresis keeps it from flickering
            // on and off as you ride in and out of the wall.
            // Worked out as if the wall were on the left; `flip` mirrors it.
            const w = IS_WAREHOUSE ? WALLS.find(w => p.s > w.s0 && p.s < w.s1 && p.pos.x * w.side > 0) || cam.wall || WALLS[0] : QP;
            cam.wall = w;
            const flip = -w.side, wx0 = w.x0 * flip, px = p.pos.x * flip;
            const crestX = wx0 - w.topD;
            const onWall = p.state !== 'crashed' && p.s > w.s0 && p.s < w.s1
                && px > crestX - w.deck - 8   // well past the deck and down the back: ordinary chase cam
                && (p.state === 'air' ? p.takeoff?.qp || px < wx0 + 3 : px < (cam.qp > 0.5 ? wx0 + 5 : wx0 - 0.5));
            cam.qp = cam.snap ? +onWall : (cam.qp || 0) + (+onWall - (cam.qp || 0)) * (1 - Math.exp(-1.8 * dt));
            const q = cam.qp * cam.qp * (3 - 2 * cam.qp);
            // Halfpipe: a pipe cam up the hill on the centre line, looking
            // straight down the pipe, so carving wall to wall doesn't swing it.
            const inPipe = IS_PIPE && p.state !== 'crashed' && p.s > PIPE.s0 - 8 && p.s < PIPE.s1 + 2
                && Math.abs(p.pos.x) < PIPE.flat + PIPE.topD + PIPE.deck + 2;
            cam.pipe = cam.snap ? +inPipe : (cam.pipe || 0) + (+inPipe - (cam.pipe || 0)) * (1 - Math.exp(-2.5 * dt));
            const pq = cam.pipe * cam.pipe * (3 - 2 * cam.pipe);

            if (hv > 1.5) tmp.set(p.vel.x / hv, 0, p.vel.z / hv);
            else p.forward(tmp);
            // Blend the heading toward "down the hill, wall on the left".
            tmp.lerp(tmp2.set(-0.3 * flip, 0, -1).normalize(), q).normalize();
            tmp.lerp(tmp2.set(0, 0, -1), pq).normalize();
            cam.dir.lerp(tmp, cam.snap ? 1 : 1 - Math.exp(-(3 - q * 1.6) * dt)).normalize();

            // Close and low behind the rider, SSX style. Speed pulls the
            // camera back a little and up, and widens the lens (below).
            // In the air, rise with the rider's height so the landing is in view.
            const lift = landing ? Math.min(6, p.heightAboveGround * 0.4) : 0;
            const fast = Math.min(1, Math.max(0, (p.speed - 6) / 22));
            const back = p.state === 'crashed' ? 8 : 4.2 + fast * 0.7 + lift * 0.45;
            tmp2.copy(p.pos).addScaledVector(cam.dir, -back);
            // While the rider's in the air the camera crosses the jump behind
            // them; stand further off the snow then, so the lip (and its dye
            // line) passing underneath doesn't fill the bottom of the frame.
            cam.airLift = cam.snap ? 0 : (cam.airLift || 0) + ((p.state === 'air' ? 1 : 0) - (cam.airLift || 0)) * Math.min(1, dt * (p.state === 'air' ? 6 : 1.5));
            tmp2.y = Math.max(p.pos.y + 2.0 + fast * 0.4 + lift, heightAt(tmp2.x, tmp2.z) + 1.0 + cam.airLift * 1.8);
            // Keep the sightline to the rider clear of the snow in between
            // (a kicker lip or a roller right in front of the low camera).
            for (const f of [0.25, 0.5, 0.75]) {
                const sx = tmp2.x + (p.pos.x - tmp2.x) * f, sz = tmp2.z + (p.pos.z - tmp2.z) * f;
                const need = (heightAt(sx, sz) + 0.4 - (p.pos.y + 0.6) * f) / (1 - f);
                if (need > tmp2.y) tmp2.y = need;
            }
            if (q > 0) {
                // Quarter pipe view: stand out on the run (never up against
                // the wall), behind and a bit above the coping, so the whole
                // hit — up, air, back down — stays framed without the camera
                // riding up and down the wall with you.
                // Past the coping (riding the deck, heading for the back slope) keep following sideways.
                const qx = (Math.max(px + 7, wx0 + 6) + Math.min(0, px - crestX)) * flip;
                const qz = p.pos.z + 8;
                const foot = heightAt(w.x0 + flip, p.pos.z);
                const qy = Math.max(foot + w.height * 0.9 + 1.5, p.pos.y + 1.2);
                tmp2.x += (qx - tmp2.x) * q;
                tmp2.z += (qz - tmp2.z) * q;
                tmp2.y += (Math.max(qy, heightAt(qx, qz) + 1.4) - tmp2.y) * q;
            }
            if (pq > 0) {
                // Pipe cam: 9 m up the pipe, partway toward his side, above
                // the flat bottom; climbs with him on the big airs.
                const pipeX = p.pos.x * 0.5, pz = p.pos.z + 13;
                const floorY = heightAt(0, pz);
                const py = Math.max(floorY + 4.6 + Math.max(0, p.pos.y - heightAt(0, p.pos.z)) * 0.45, heightAt(pipeX, pz) + 1.4);
                tmp2.x += (pipeX - tmp2.x) * pq;
                tmp2.y += (py - tmp2.y) * pq;
                tmp2.z += (pz - tmp2.z) * pq;
            }
            // The tube: drop into the trench behind the rider well before the
            // way in, so the camera follows them through the pipe instead of
            // sitting up on the hill looking at the snow over it.
            const T = TUBE;
            const inTube = p.s > T.sIn - 16 && p.s < T.sOut + 0.5
                && Math.abs(p.pos.x - T.x) < T.R && p.pos.y < tubeFloor(p.s) + T.roof - 0.4;
            cam.tube = cam.snap ? +inTube : (cam.tube || 0) + (+inTube - (cam.tube || 0)) * (1 - Math.exp(-5 * dt));
            if (cam.tube > 0.001) {
                const cs = p.s - 5;
                tmp3.set(T.x + (p.pos.x - T.x) * 0.4, tubeFloor(cs) + 1.9, -cs);
                tmp2.lerp(tmp3, cam.tube);
            }
            // The follow lags behind by speed / rate; lead the target by most
            // of that so the camera stays close at speed instead of drifting
            // back to where it used to sit.
            const rate = 7 - q * 4 + (cam.tube || 0) * 6 - pq * 3;
            if (p.state !== 'crashed') { tmp2.x += p.vel.x * 0.75 / rate; tmp2.z += p.vel.z * 0.75 / rate; }
            if (IS_POWDER) course.clearOfTrunks(tmp2);
            if (cam.snap) camera.position.copy(tmp2);
            else camera.position.lerp(tmp2, 1 - Math.exp(-rate * dt));
            if (IS_POWDER) course.clearOfTrunks(camera.position, 0.5);

            // Aim just ahead of the rider at hip height: rider big in frame,
            // the run ahead filling the top half rather than sky.
            tmp.copy(p.pos).addScaledVector(cam.dir, 4); tmp.y = p.pos.y + 0.5;
            // Coming down: aim partway at the landing spot.
            if (landing && p.vel.y < 0) tmp.lerp(landing.pos, Math.min(0.45, 0.15 + p.heightAboveGround * 0.04));
            // On the quarter pipe aim at the rider, a little downhill of them.
            if (q > 0) tmp.lerp(tmp2.set(p.pos.x, p.pos.y + 0.5, p.pos.z - 3), q);
            // In the pipe aim at the rider, a little down the pipe from them.
            if (pq > 0) tmp.lerp(tmp2.set(p.pos.x * 0.62, p.pos.y * 0.6 + (heightAt(0, p.pos.z) + 2) * 0.4, p.pos.z - 9), pq);
            if (cam.tube > 0.001) tmp.lerp(tmp2.set(p.pos.x, p.pos.y + 0.6, p.pos.z - 6), cam.tube);
            if (cam.snap) cam.look.copy(tmp); else cam.look.lerp(tmp, 1 - Math.exp(-(10 - q * 5) * dt));
            const fovTarget = 62 + fast * 18 + (input.boost ? 7 : 0);
            camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 3);
            cam.snap = false;
        }

        camera.lookAt(cam.look);
        // Bank a little into carves.
        const bank = cam.mode === 'chase' && (cam.qp || 0) < 0.05 && (cam.pipe || 0) < 0.05 && (cam.tube || 0) < 0.05 && p.state === 'ride' ? (p.lean || 0) * 0.15 : 0;
        cam.roll = (cam.roll || 0) + (bank - (cam.roll || 0)) * Math.min(1, dt * 4);
        camera.rotateZ(cam.roll);
        // A landing: a quick dip that comes straight back.
        if (cam.hit > 0) {
            if (cam.mode === 'chase') { camera.rotateX(-0.05 * cam.hit * cam.hit); camera.fov += 34 * cam.hit * dt; }
            cam.hit = Math.max(0, cam.hit - dt * 4);
        }
        const wob = body.effects.wobble;
        if (cam.shake > 0 || wob > 0) {
            const k = cam.shake * 0.12;
            camera.rotation.z += Math.sin(time * 41) * k + Math.sin(time * 0.9) * wob * 0.05;
            camera.rotation.x += Math.cos(time * 37) * k * 0.6;
            cam.shake = Math.max(0, cam.shake - dt * 2.5);
        }
        renderer.domElement.style.filter = wob > 0.6 ? `blur(${Math.min(2, (wob - 0.6) * 1.5)}px)` : '';
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
    }

    // -------------------------------------------------------- avalanche
    // Below the rider, looking up at the snow coming down behind him.
    function slideCamera(at, out) {
        out.set(at.x * 0.75, 0, at.z - 21);
        out.y = Math.max(at.y + 2, heightAt(out.x, out.z) + 4);
        return out;
    }

    let deathT = 0;
    function stepAvalanche(dt) {
        const p = player, a = avalanche;
        const riding = p.state === 'ride' || p.state === 'air' || p.state === 'rail';
        if (a.at !== null && p.s > a.at && riding && !p.bearing && !p.finished && !panelOpen()) {
            a.start(p.s);
            deathT = 0;
            sound.slab();
            cam.shake = 1;
            showTrick({ name: 'AVALANCHE!', points: 0 }, 'rail');
            toast('Outrun it to the finish!', true);
        }
        const settled = a.settle > 0;
        a.update(dt, p.s);
        p.noBears = a.active || blizzard.active || IS_WAREHOUSE;
        const gap = p.s - a.front, near = Math.max(0, Math.min(1, 1 - gap / 80));
        sound.avalanche(a.active ? 0.25 + near * 0.75 : 0);
        if (a.active) {
            cam.shake = Math.max(cam.shake, 0.06 + near * near * 0.3);
            // Powder blowing off the front of it.
            if (gap < 60) for (let i = 0; i < 3; i++) {
                const x = p.pos.x + (Math.random() - 0.5) * 50, z = -a.front - 1;
                spray.emit(tmp.set(x, heightAt(x, z) + 1, z), { x: 0, y: 4, z: -a.speed * 0.8 }, 4, 4, 3);
            }
            if (!a.caught && !p.finished && gap < 1.5) {
                a.caught = true;
                a.stopAt(p.s + 15);
                p.bury(a.speed);
                showTrick({ name: 'BURIED', points: 0 }, 'rail');
                // The replay is of this, not of whatever put you down before it.
                replay.crashIndex = replay.frames.length;
            }
        }
        if (a.caught && !panelOpen()) {
            if (!settled && a.settle > 0) p.plantBoard();
            deathT += dt;
            if (deathT > 4.2) startReplay(showDeath);
        }
    }

    // -------------------------------------------------------- blizzard
    const CAMP_POINTS = 2500;
    // Somewhere near here to dig in: even ground, clear of trees and rails.
    function campSpot(p) {
        const s0 = Math.min(FINISH_S - 45, Math.max(20, p.s)), edge = IS_PIPE ? PIPE.flat - 3 : COURSE_HALF_WIDTH - 3;
        const x0 = Math.min(edge, Math.max(-edge, p.pos.x));
        for (let d = 0; d < 90; d += 3) for (const s of d ? [s0 - d, s0 + d] : [s0]) {
            if (s < 15 || s > FINISH_S - 40) continue;
            for (const x of [x0, x0 / 2, 0, edge * 0.7, -edge * 0.7, edge, -edge]) if (campable(x, s)) return { s, x };
        }
        return { s: s0, x: x0 };
    }
    function campable(x, s) {
        if (course.inBranches(x, -s, 2.5) || inQuarterPipe(x, s)) return false;
        if (IS_BIGAIR && Math.abs(s - (TUBE.sIn + TUBE.sLip) / 2) < (TUBE.sLip - TUBE.sIn) / 2 + 6 && Math.abs(x - TUBE.x) < TUBE.hw + 5) return false;
        for (const r of course.rails) if (s > -r.a.z - 5 && s < -r.b.z + 5 && Math.abs(x - railX(r, s)) < 4) return false;
        if (course.signs.some(({ group: g, r }) => Math.hypot(g.position.x - x, g.position.z + s) < r + 2.5)) return false;
        // Even: what's across from it on every side averages out to here, no steeper than a run.
        const y = heightAt(x, -s);
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 4, dx = Math.cos(a) * 2.2, dz = Math.sin(a) * 2.2;
            const h1 = heightAt(x + dx, -s + dz), h2 = heightAt(x - dx, -s - dz);
            if (Math.abs((h1 + h2) / 2 - y) > 0.15 || Math.abs(h1 - h2) > 2.4) return false;
        }
        return true;
    }
    function stepBlizzard(dt) {
        const p = player;
        const riding = p.state === 'ride' || p.state === 'air' || p.state === 'rail';
        const clear = riding && !p.bearing && !p.finished && !panelOpen() && !avalanche.active && !inTubePipe(p.pos.x, p.s, p.pos.y);
        if (blizzard.update(dt, p, clear)) {
            showTrick({ name: 'WHITEOUT!', points: 0 }, 'rail');
            toast('Blizzard rolling in. Hang on!', true);
        }
        if (blizzard.camping && blizzard.t === 0) {          // just dug in
            breakCombo();
            course.barrels.reset();
            $('trick').classList.remove('pop');
            $('toast').className = '';
            $('speed').textContent = 0;
            $('air').textContent = $('lip').textContent = '';
            $('oob').classList.remove('show');
        }
    }
    function stepCamp(real) {
        const up = blizzard.stepCamp(real);
        camera.position.copy(blizzard.camPos);
        cam.look.copy(blizzard.look);
        camera.lookAt(cam.look);
        camera.fov = 45;
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
        shadow.update(player.pos.x, player.pos.y, player.pos.z, player.normal, 99, 0);
        if (!up) return;
        // Morning: rested, fuelled, and still on the same run.
        body.campOut();
        updateBodyHud();
        player.campAt(player.s, player.pos.x);
        boost = 1;
        runScore += CAMP_POINTS;
        replay.frames.length = 0;
        replay.crashIndex = -1;
        cam.mode = 'chase';
        cam.snap = true;
        showTrick({ name: 'SURVIVED THE NIGHT', points: CAMP_POINTS }, 'rail');
        toast(`Energy bar kicked in: full boost. ${say('W', '✕')} to ride`);
    }

    // The view back up the hill while it's chasing you, in a mirror at the top.
    const mirrorCam = new THREE.PerspectiveCamera(46, 3, 0.1, 3000);
    function drawMirror() {
        const after = !player.finished && player.state !== 'crashed' ? crew?.chaser(player) : null;
        const on = !!after || avalanche.active && !avalanche.caught && !player.finished && player.state !== 'crashed';
        $('mirror').classList.toggle('show', on);
        if (!on) return;
        const w = Math.round(Math.min(360, innerWidth * 0.4)), h = Math.round(w / 3), x = Math.round((innerWidth - w) / 2), top = 18;
        $('mirror').style.width = `${w + 8}px`;
        $('mirror').style.height = `${h + 8}px`;
        $('mirror-gap').textContent = after ? `BEHIND YOU ${Math.round(after.gap)} m` : `AVALANCHE ${Math.max(0, Math.round(player.s - avalanche.front))} m`;
        const p = player.pos, z = -avalanche.front;
        mirrorCam.position.set(p.x, p.y + 2.4, p.z + 1);
        mirrorCam.lookAt(p.x * 0.6, heightAt(p.x * 0.6, z) + 5, z);
        mirrorCam.fov = after ? 24 : 46;
        mirrorCam.far = after ? 80 : 3000;
        mirrorCam.updateProjectionMatrix();
        if (after) mirrorCam.lookAt(after.who.pos.x, after.who.pos.y + 1.2, after.who.pos.z);
        renderer.setScissorTest(true);
        renderer.setScissor(x, innerHeight - top - h, w, h);
        renderer.setViewport(x, innerHeight - top - h, w, h);
        renderer.render(scene, mirrorCam);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, innerWidth, innerHeight);
    }

    // -------------------------------------------------------- demo
    // ?demo — rides the line by itself: pops the lip, holds a method and
    // lets go before touchdown. ?demo=late holds it too long, on purpose.
    // ?demo=indy|tail|shifty|stalefish picks the grab, ?demo=flip throws a
    // backflip method, ?demo=badflip under-rotates one.
    const demo = params.has('demo');
    const demoMode = params.get('demo') || '';
    const demoLate = demoMode === 'late';
    const demoGrab = GRABS[demoMode] ? demoMode : 'method';
    let demoWait = 0;
    function autopilot() {
        const p = player;
        for (const k in input) input[k] = false;
        if (p.state === 'ready') { input.up = true; return; }
        if (p.state === 'rail') {
            const lean = p.rail.balance + p.rail.balVel * 0.35;
            if (lean > 0.04) input.left = true; else if (lean < -0.04) input.right = true;
            return;
        }
        if (IS_WAREHOUSE && (p.state === 'ride' || p.state === 'air')) { parkLine(p); return; }
        if (p.state === 'ride' && IS_POWDER) { powderLine(p); return; }
        if (p.state === 'ride') {
            const s = p.s, kmh = p.speed * 3.6;
            let targetX = 0;
            if (demoMode === 'rail' && s > 20 && s < RAIL.s1 + 4) targetX = RAIL.x;
            // ?demo=carve: big linked turns down the run-in, for judging the rider.
            const carveDemo = demoMode === 'carve' && s > 8 && s < LIP_S - 30;
            if (carveDemo) targetX = Math.sin(s / 11) * 9;
            // ?demo=powder: after the step-down, out into the untracked snow
            // on the left, between the rope and the trees.
            const powderDemo = demoMode === 'powder' && s > 345 && s < 435;
            if (powderDemo) targetX = -(COURSE_HALF_WIDTH + 3.5) + Math.sin(s / 9) * 1.5;
            if (s > 440) targetX = demoMode === 'chute' ? 6 : -9;
            const lim = carveDemo ? 0.6 : powderDemo ? 0.4 : 0.25;
            const aim = wrapYaw(p.yaw) - Math.max(-lim, Math.min(lim, (p.pos.x - targetX) * (carveDemo ? 0.15 : 0.08)));
            if (aim > 0.03) input.right = true; else if (aim < -0.03) input.left = true;
            if (s < 60 && !carveDemo) input.up = true;
            // Speed checks before the step-down and the cliff.
            if (s > 330 && s < LIP2_S - 1 && kmh > 57) input.down = true;
            if (demoMode !== 'chute' && s > 470 && s < CLIFF_S - 2 && kmh > 24) input.down = true;
            const toLip = LIP_S - s;
            input.jump = (toLip < 5 && toLip > 0.6)
                || (demoMode === 'rail' && s > RAIL.s0 - 9 && s < RAIL.s0 - 1.5 && Math.abs(p.pos.x - RAIL.x) < 0.8);
        } else if (p.state === 'air') {
            const h = p.heightAboveGround;
            const timeToGround = p.vel.y < 0 ? h / -p.vel.y : 9;
            input[demoGrab] = p.airTime > 0.15 && (demoLate || timeToGround > 0.55);
            if (demoMode === 'flip' || demoMode === 'badflip') {
                const target = demoMode === 'flip' ? Math.PI * 2 : Math.PI * 1.4;
                input.down = p.airTime > 0.1 && p.flip < target - 0.65;
            }
        }
    }
    // Through the warehouse: a rail, the jump, the snake, the jump, the pond,
    // punching whoever comes within reach. ?demo=right takes the other rail,
    // ?demo=wall the quarter pipe, ?demo=slow swims.
    function parkLine(p) {
        const s = p.s, right = demoMode === 'right';
        if (crew.threat && demoMode !== 'punched') input.jump = true;
        if (demoMode !== 'punched' || p.s < 140) if (!crew.threat && crew.target(p)?.pos.distanceTo(p.pos) < 2.6) p.punch();
        if (p.state === 'air') {
            input[demoGrab] = p.bigAir && p.airTime > 0.15 && (p.vel.y > 0 || p.heightAboveGround / -p.vel.y > 0.55);
            return;
        }
        let x = 0;
        if (s < (right ? 62 : 58)) x = right ? 6 : -7;
        else if (s < 90) x = right ? 11 : -9.4;
        else if (demoMode === 'wall' && s > 142 && s < 192) x = s < 168 ? -17 : 4;
        else if (s > 142 && s < 190) x = -2;
        else if (s > 190 && s < 206) x = -1;
        else if (s >= 206 && s < 236) x = p.pos.x < -1 ? -6 : 4;       // missed it: keep off it
        // Someone just ahead, and nothing to line up for: go past his elbow.
        if (s > 88 && s < 270 && !(s > 176 && s < 236)) {
            const c = crew.list.find(o => o.state === 'ride' && !o.mad && -o.pos.z > s && -o.pos.z < s + 22 && Math.abs(o.pos.x - p.pos.x) < 7);
            if (c) x = c.pos.x + (p.pos.x < c.pos.x ? -1.5 : 1.5);
            if (s > 142 && s < 192 && Math.abs(x) < 2) x = p.pos.x < 0 ? -2 : 2;      // not the mailboxes
        }
        const aim = wrapYaw(p.yaw) - Math.max(-0.5, Math.min(0.5, (p.pos.x - x) * 0.11));
        if (aim > 0.03) input.right = true; else if (aim < -0.03) input.left = true;
        if (s < 40 || s > 262) input.up = true;
        if (demoMode === 'slow' && s > 268 && p.speed > 8) { input.up = false; input.down = true; }
    }
    // Down through the redwoods: big linked turns, bent round whatever's ahead.
    let lineWas = 0;
    function powderLine(p) {
        const want = Math.sin(p.s / 13) * 0.55 - p.pos.x * 0.02;      // + is toward +x
        let pick = 0, best = Infinity, room = 0;
        for (let a = -0.9; a <= 0.91; a += 0.15) {
            let clear = 34;
            for (let d = 2; d < 34; d += 1.2) {
                const x = p.pos.x + Math.sin(a) * d, z = p.pos.z - Math.cos(a) * d;
                if (Math.abs(x) > 30 || course.inBranches(x, z, 1.3) || woodAhead(x, z)) { clear = d; break; }
            }
            const cost = (34 - clear) * 0.16 + Math.abs(a - want) * 0.8 + Math.abs(a - lineWas) * 0.5;
            if (cost < best) { best = cost; pick = a; room = clear; }
        }
        lineWas = pick;
        const off = wrapYaw(p.yaw) + pick;      // yaw is + toward -x
        if (off > 0.05) input.right = true; else if (off < -0.05) input.left = true;
        if (p.s < 40) input.up = true;
        if (room < 18 && p.speed > 9) input.down = true;
    }
    // Logs and stumps, with room to spare.
    function woodAhead(x, z) {
        for (const t of course.stumps) if (Math.hypot(t.x - x, t.z - z) < t.r + 1) return true;
        for (const r of course.rails) {
            const t = Math.max(0, Math.min(r.len, ((x - r.a.x) * r.dir.x + (z - r.a.z) * r.dir.z) / (1 - r.dir.y * r.dir.y)));
            if (Math.hypot(r.a.x + r.dir.x * t - x, r.a.z + r.dir.z * t - z) < 1.6) return true;
        }
        return false;
    }
    const wrapYaw = a => Math.atan2(Math.sin(a), Math.cos(a));

    // -------------------------------------------------------- replay
    // The last few seconds are always being recorded. After a slam, play
    // them back in slow-mo from a camera circling the crash site.
    const replay = { frames: [], crashIndex: -1, active: false, cursor: 0, done: null, start: 0, spin: 0 };
    const REPLAY_SECONDS = 7, REPLAY_SPEED = 0.35, SLIDE_REPLAY_SPEED = 0.6;
    const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3();
    const replayPose = clonePose(POSES.ride);

    function record(time) {
        const r = player.rider;
        replay.frames.push({
            t: time,
            pos: player.pos.clone(),
            root: r.root.position.clone(),
            quat: r.root.quaternion.clone(),
            pose: clonePose(r.pose),
            flail: r.flail,
            bear: player.bear.snapshot(),
            gear: player.rider.gearState(),
            debris: player.debris.snapshot(),
            blood: blood.snapshot(),
            barrels: course.barrels.snapshot(),
            deer: herd?.snapshot(),
            crew: crew?.snapshot(player.pos),
            mail: course.mail?.snapshot(),
            owl: owl?.snapshot(),
            slide: avalanche.snapshot(),
            riderVisible: r.root.visible,
        });
        while (replay.frames.length && replay.frames[0].t < time - REPLAY_SECONDS) {
            replay.frames.shift();
            replay.crashIndex--;
        }
    }

    function startReplay(done) {
        const f = replay.frames;
        if (!f.length || replay.crashIndex < 0) return done();
        const crashT = f[Math.min(replay.crashIndex, f.length - 1)].t;
        replay.cursor = Math.max(f[0].t, crashT - 2.2);
        replay.end = f[f.length - 1].t;
        replay.center = f.find(fr => fr.t >= replay.cursor).pos.clone();
        replay.spin = Math.atan2(player.vel.x, player.vel.z) + Math.PI / 2;
        replay.active = true;
        replay.age = 0;
        replay.done = done;
        document.body.classList.add('replaying');
    }

    // Put the world back as it was when the crash settled. A replay can be
    // skipped at any point, and everything would stay where it had got to.
    function showReplayEnd() {
        const last = replay.frames[replay.frames.length - 1];
        if (last) showReplayFrame(last, last, 0, last.t);
        blood.endReplay();
    }

    function endReplay() {
        showReplayEnd();
        replay.active = false;
        replay.frames.length = 0;
        replay.crashIndex = -1;
        document.body.classList.remove('replaying');
        const done = replay.done;
        replay.done = null;
        done?.();
    }

    // Pose the world between two recorded frames.
    function showReplayFrame(a, b, k, t) {
        const r = player.rider;
        r.root.position.lerpVectors(a.root, b.root, k);
        r.root.quaternion.slerpQuaternions(a.quat, b.quat, k);
        blendPose(replayPose, a.pose, b.pose, k);
        r.pose = replayPose;
        r.flail = a.flail;
        r.update(t);
        if (a.bear) player.bear.restore(a.bear);
        r.setGear(a.gear);
        player.debris.restore(a.debris);
        blood.showAt(t, a.blood);
        course.barrels.restore(a.barrels);
        herd?.restore(a.deer);
        crew?.restore(a.crew, t);
        course.mail?.restore(a.mail);
        owl?.restore(a.owl);
        avalanche.restore(a.slide);
        r.root.visible = a.riderVisible;
    }

    function stepReplay(real) {
        replay.age += real;
        replay.cursor += real * (avalanche.caught ? SLIDE_REPLAY_SPEED : REPLAY_SPEED);
        if (replay.cursor >= replay.end) return endReplay();
        const f = replay.frames;
        if (!f.length) return endReplay();
        let i = 0;
        while (i < f.length - 2 && f[i + 1].t < replay.cursor) i++;
        const a = f[i], b = f[i + 1] || a;
        const k = b.t > a.t ? Math.min(1, Math.max(0, (replay.cursor - a.t) / (b.t - a.t))) : 0;
        showReplayFrame(a, b, k, replay.cursor);
        _p.lerpVectors(a.pos, b.pos, k);

        // Orbit the rider, drifting with them toward the crash site.
        replay.spin += real * 0.22;
        const c = replay.center.lerp(_p, 1 - Math.exp(-3 * real));
        camera.position.set(c.x + Math.sin(replay.spin) * 9, 0, c.z + Math.cos(replay.spin) * 9);
        camera.position.y = Math.max(c.y + 3, heightAt(camera.position.x, camera.position.z) + 1.6);
        // In the tube there's no room to orbit: follow from just up the pipe.
        if (inTubePipe(_p.x, -_p.z, _p.y)) {
            const cs = -_p.z - 4.5;
            camera.position.set(TUBE.x + (_p.x - TUBE.x) * 0.4, tubeFloor(cs) + 1.9, -cs);
        }
        if (avalanche.caught) slideCamera(c, camera.position);
        cam.look.lerp(_p.clone().setY(_p.y + (avalanche.caught ? 2.5 : 0.6)), 1 - Math.exp(-8 * real));
        camera.lookAt(cam.look);
        camera.fov += (50 - camera.fov) * Math.min(1, real * 3);
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
        return _p;
    }

    // -------------------------------------------------------- rescue
    // Ambulance-level slams: ski patrol comes for you before the hospital.
    const rescue = new Rescue(scene, {
        groundAt: heightAt,
        sound,
        spray: (at, n, spread = 2.5) => spray.emit(at, { x: 0, y: 2, z: 0 }, n, spread, 2.5),
    });
    function startRescue(result) {
        const r = player.rider;
        // Down in the tube: they've slid you out of the bottom of it first.
        if (inTubePipe(player.pos.x, player.s, player.pos.y)) {
            const out = tmp.set(TUBE.x, 0, -(TUBE.sLip + 8));
            out.y = heightAt(out.x, out.z);
            r.root.position.add(tmp2.subVectors(out, player.pos));
            player.pos.copy(out);
        }
        r.pose = clonePose(POSES.crash);                  // slumped in the snow until they load him
        r.flail = 0;
        r.update(time);
        cam.look.copy(player.pos);
        rescue.start(IS_WAREHOUSE ? 'snowmobile' : Rescue.kindFor(body), r, player.pos, () => showHospital(result));
        toast(rescue.kind === 'helicopter' ? 'Medevac on the way' : 'Ski patrol on the way', true);
    }
    function stepRescue(real) {
        player.stepGear(real);
        rescue.update(real);
        if (!rescue.active) return;
        camera.position.copy(rescue.camPos);
        cam.look.lerp(rescue.focus, 1 - Math.exp(-6 * real));
        camera.lookAt(cam.look);
        camera.fov += ((rescue.kind === 'helicopter' ? 62 : 55) - camera.fov) * Math.min(1, real * 3);
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
        // The rider's shadow goes with him (and away once he's in the helicopter).
        const r = player.rider.root.position, gy = heightAt(r.x, r.z);
        shadow.update(r.x, gy, r.z, normalAt(r.x, r.z, tmp2), player.rider.root.visible ? Math.max(0, r.y - gy) : 99, player.yaw);
    }

    // -------------------------------------------------------- finish line
    // Finish the run and the fans run out to hug you.
    const celebration = IS_PIPE ? new Announcer(scene, {
        groundAt: heightAt,
        sound,
        spray: at => spray.emit(at, { x: 0, y: 1, z: 0 }, 1, 1, 1),
        splat: at => {
            powder.emit(at, { x: 0, y: 0.4, z: 0 }, 14, 0.9, 0.8, 0.5);
            spray.emit(at, { x: 0, y: 1.2, z: 0 }, 10, 2.2, 1.6);
            sound.splat();
        },
        riderPos: () => player.pos,
        riderHand: out => player.rider.rGlove.getWorldPosition(out),
        // Trophy overhead: his back hand straight up (bob = a little pump), null lets go.
        raiseArm: bob => {
            player.poseHook = bob === null ? null : t => {
                t.rHand[0] = 0.1; t.rHand[1] = 2.02 + bob; t.rHand[2] = 0.28;
                t.rElbow[0] = 0.1; t.rElbow[1] = 0.2; t.rElbow[2] = 1;
                t.rGrab = 0;
            };
        },
    }) : new Celebration(scene, {
        groundAt: heightAt,
        sound,
        spray: at => spray.emit(at, { x: 0, y: 1, z: 0 }, 1, 1, 1),
        // The dog shows up on half the runs; ?dog always, ?fans never.
        dogOdds: params.has('dog') ? 1 : params.has('fans') ? 0 : 0.5,
        riderPos: () => player.pos,
    });
    const BRAKE = { down: true }, NO_KEYS = {};
    const _along = new THREE.Vector3();
    function startCelebration(done) {
        // Skid to a stop within ~12 m, then they arrive.
        const v = player.vel, sp = Math.hypot(v.x, v.z);
        _along.set(v.x, 0, v.z).normalize();
        if (!sp) player.forward(_along).setY(0).normalize();
        celebration.decel = Math.max(5, sp * sp / 24);
        const stopAt = player.pos.clone().addScaledVector(_along, sp * sp / (2 * celebration.decel));
        stopAt.y = heightAt(stopAt.x, stopAt.z);
        // (The announcer's scene wants a wider shot: him, the rider and the check.)
        celebration.camPos = stopAt.clone().addScaledVector(_along, IS_PIPE ? 6.2 : 4.2)
            .add(new THREE.Vector3(-_along.z, 0, _along.x).multiplyScalar(IS_PIPE ? 0.9 : 1.8));
        celebration.camPos.y = heightAt(celebration.camPos.x, celebration.camPos.z) + (IS_PIPE ? 1.5 : 1.3);
        celebration.start(stopAt, _along, done);
        cam.look.copy(player.pos);
    }
    function stepCelebration(real) {
        // Brake the rider along his line until he stops.
        const v = player.vel, sp = Math.hypot(v.x, v.z);
        if (sp > 0) {
            const k = Math.max(0, sp - celebration.decel * real) / sp;
            v.x *= k; v.z *= k;
            player.pos.x += v.x * real;
            player.pos.z += v.z * real;
            player.pos.y = heightAt(player.pos.x, player.pos.z);
            normalAt(player.pos.x, player.pos.z, player.normal);
        }
        player.syncVisual(real, sp > 1 ? BRAKE : NO_KEYS, time);
        powderSink *= Math.exp(-2.5 * real);            // up out of the deep snow as he stops
        player.rider.root.position.y -= powderSink;
        celebration.update(real, camera);
        camera.position.copy(celebration.camPos);
        if (celebration.look && celebration.t > 0.05) cam.look.lerp(celebration.look, 1 - Math.exp(-3 * real));
        else cam.look.lerp(tmp.copy(player.pos).setY(player.pos.y + 0.9), 1 - Math.exp(-5 * real));
        camera.lookAt(cam.look);
        camera.fov += (50 - camera.fov) * Math.min(1, real * 3);
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
        const gy = player.pos.y;
        shadow.update(player.pos.x, gy, player.pos.z, player.normal, 0, player.yaw);
    }

    addEventListener('keydown', e => {
        if (shortcut(e)) return;
        const skip = e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape';
        if (replay.active && skip) {
            e.stopImmediatePropagation();
            // Still hammering Space from the bear? That's not a skip.
            if (e.code === 'Space' && (e.repeat || replay.age < 0.8)) return;
            endReplay();
        } else if (rescue.active && skip) {
            e.stopImmediatePropagation();
            rescue.stop();
            rescue.done?.();
        } else if (blizzard.camping && skip) {
            e.stopImmediatePropagation();
            if (!e.repeat) blizzard.skip();
        } else if (celebration.active && skip) {
            e.stopImmediatePropagation();
            celebration.t = celebration.duration;
        }
    }, true);

    // -------------------------------------------------------- title sequence
    // Flyovers and the logo until something's pressed (see intro.js). Only
    // when the game is opened: not between levels, nor for demos and tools.
    // ?intro forces it (with ?film too), ?nointro skips it.
    const wantIntro = params.has('intro') || !cameFromLevel && !['nointro', 'demo', 'film'].some(k => params.has(k));
    const intro = IS_BIGAIR && wantIntro ? new Intro(scene, {
        player, herd, course, heightAt, normalAt, flurries, powder, camera,
        veil: k => { $('whiteout').style.opacity = k; },
    }) : null;
    let startT = -1, startKey = null;      // seconds since the press; the key, till it's let go
    const START_TIME = 0.6;
    function pressStart() {
        if (startT >= 0) return;
        startT = 0;
        sound.unlock();
        sound.swish(0.8);
        document.body.classList.add('intro-go');
    }
    function stepIntro(real) {
        intro.step(real, time);
        cam.look.copy(intro.look);
        sky.position.copy(camera.position);
        const p = player.pos;
        shadow.update(p.x, player.groundY, p.z, normalAt(p.x, p.z, tmp2), Math.max(0, p.y - player.groundY), player.yaw);
        if (startT < 0) return;
        startT += real;
        $('whiteout').style.opacity = Math.max(Number($('whiteout').style.opacity), Math.min(1, startT / START_TIME * 1.3));
        if (startT < START_TIME) return;
        intro.finish();
        document.body.classList.remove('intro-go');
        document.body.classList.add('intro-done');       // the white clears, the title card comes in
        setTimeout(() => document.body.classList.remove('intro-done'), 700);
        cam.mode = 'chase';
        cam.snap = true;
        updateCamera(real, time);
    }
    if (intro) {
        document.body.classList.add('intro');
        addEventListener('keydown', e => {
            // Still leaning on the key that started it: that's not a drop-in.
            if (!intro.active) { if (e.repeat && e.code === startKey) e.stopImmediatePropagation(); return; }
            if (shortcut(e) || ['Meta', 'Control', 'Alt', 'Tab'].includes(e.key) || /^F\d+$/.test(e.key)) return;
            e.stopImmediatePropagation();
            e.preventDefault();
            startKey = e.code;
            if (!e.repeat) pressStart();
        }, true);
        addEventListener('keyup', e => { if (e.code === startKey) startKey = null; }, true);
        addEventListener('pointerdown', () => { if (intro.active) pressStart(); });
        document.body.classList.add('intro-ready');
    } else document.body.classList.remove('intro', 'intro-big');

    // -------------------------------------------------------- loop
    let timeScale = 1;
    let time = 0;
    // One frame of the game. `real` is the frame's wall-clock length.
    // ?film stops the live loop so tools can step frames at a fixed rate
    // (window.__game.frame) and record them, e.g. for video clips.
    const film = params.has('film');
    // A machine that can't keep up gives up some sharpness, a step at a time:
    // [pixels per point, shadow detail].
    const CUTS = [[1.5, 4096], [1, 2048], [0.7, 2048]].filter(([r, s]) => r < devicePixelRatio || s < light.size);
    const quality = cuts => {
        const [ratio, shadows] = cuts ? CUTS[cuts - 1] : [2, 4096];
        maxRatio = ratio;
        if (shadows !== light.size) light.setSize(shadows);
        applyResolution();
    };
    const pace = new Pace({ steps: CUTS.length, onCut: n => quality(n + 1), onUndo: quality });
    window.__game.pace = pace;
    window.__game.pad = pad;
    window.__game.input = input;
    window.__game.frame = real => frame(real);
    window.__game.camera = camera;
    window.__game.intro = intro;
    window.__game.rescue = rescue;
    window.__game.celebration = celebration;
    light.tag(scene);
    trails.queue.push([0, 0, 0, 1, 0.3, 0]);       // a track no deeper than untouched snow
    trails.flush(renderer);
    warmUp(renderer, scene, camera);
    renderer.setAnimationLoop(t => {
        if (film) return;
        pad.poll();
        const delta = pace.tick(t);
        if (delta !== null) frame(Math.min(delta, 1 / 20));
    });
    // The board cuts a groove while it's on the snow: a thin line on a clean
    // carve, a wide smear when it skids sideways or brakes, deeper in powder.
    // A wipeout plows a body-wide furrow.
    const _f = new THREE.Vector3();
    let wakeD = 0, powderSink = 0, nose = 0, powderAcc = 0, plume = 0;
    function stampTrails(dt) {
        const p = player;
        // Off the groomer the board rides a few inches down in the powder and
        // throws a cloud behind it, turning or not.
        const inPowder = p.state === 'ride' && inDeepSnow(p.pos.x) && p.heightAboveGround < 0.15;
        // Slow, the board wallows a boot-top deep; with speed it planes up.
        // On the powder level he's knee deep at a crawl, then comes up on top
        // and skims, dipping a little laid into a turn and over the soft spots.
        const plane = IS_POWDER ? planing(p.speed) : 0;
        const sinkTo = !inPowder ? 0 : IS_POWDER ? 0.36 - plane * 0.35 + Math.abs(p.lean || 0) * 0.07 + plane * 0.025 * Math.sin(p.s * 0.45)
            : 0.24 - Math.min(0.09, p.speed * 0.0045);
        powderSink += (sinkTo - powderSink) * Math.min(1, dt * (inPowder ? 4 : 8));
        // (With a panel up he isn't being placed each frame: he'd sink away.)
        if (!panelOpen()) {
            p.rider.root.position.y -= powderSink;
            // Nose up out of it, whichever end is leading: most as he climbs
            // onto the plane, easing off once he's skimming.
            const lead = p.switchStance ? -1 : 1;
            const up = IS_POWDER && inPowder && !p.butter ? lead * Math.min(1, p.speed / 5) * (0.17 - plane * 0.07) : 0;
            nose += (up - nose) * Math.min(1, dt * 5);
            p.rider.root.rotateX(nose);
            p.rider.root.position.y += Math.abs(nose) * 0.35;      // weight back: the tail stays at the surface
        }
        if (inPowder && p.speed > 2) {
            // A steady bow wave off the board, much more when it's turned
            // across the fall line and throwing snow.
            const v = p.vel, sp = Math.hypot(v.x, v.z);
            const f = p.forward(_f);
            const along = sp > 0.5 ? Math.abs(f.x * v.x + f.z * v.z) / sp : 1;
            const skid = Math.sqrt(Math.max(0, 1 - along * along));
            powderAcc += dt * ((22 + p.speed * 2.2) * (1 - plane * 0.5) + skid * 100);
            const n = Math.floor(powderAcc);
            powderAcc -= n;
            // Laid over in deep snow it throws a wall of it off the edge, out
            // the far side of the turn and back over his shoulder.
            const lay = IS_POWDER && !p.butter ? Math.min(1, Math.abs(p.lean || 0) / 0.45) * Math.min(1, p.speed / 14) : 0;
            if (lay > 0.25) {
                const out = Math.sign(p.lean);                                       // across the way he's going
                plume += dt * lay * 230;
                const m = Math.floor(plume);
                plume -= m;
                tmp3.set(p.pos.x - v.z / sp * out * 0.35, p.pos.y, p.pos.z + v.x / sp * out * 0.35);
                if (m) powder.emit(tmp3, { x: v.x * 0.45 - v.z / sp * out * 4.5 * lay, y: 1.8 + lay * 2.6, z: v.z * 0.45 + v.x / sp * out * 4.5 * lay }, m, 1.8, 2.4, 0.8);
            }
            // Up on the plane it comes off the tail, so you can see the board.
            const back = sp > 0.5 ? plane * 0.8 / sp : 0;
            if (n) powder.emit(tmp3.set(p.pos.x - v.x * back, p.pos.y - v.y * back, p.pos.z - v.z * back), { x: v.x * 0.35, y: 0.9 + p.speed * 0.05 + skid * 1.5, z: v.z * 0.35 }, n, 1.4 + skid * 2.5, 1.4, 0.8 + skid * 0.5);
        }
        if (p.onWater && p.state !== 'air') {
            // No tracks in water: a wake, and a sheet of spray off the edge.
            trails.board(0, 0, 0, 0, false);
            const v = p.vel;
            if ((wakeD += p.speed * dt) > 0.7) { wakeD = 0; course.hall.pond.ripple(p.pos.x, p.pos.z, Math.min(1, 0.25 + p.speed / 16)); }
            if (p.state === 'ride') {
                spray.emit(tmp3.copy(p.pos).addScaledVector(v, 0.03), { x: v.x * 0.45, y: 1.5 + p.speed * 0.07, z: v.z * 0.45 }, 5, 3.4, 1.8);
                powder.emit(p.pos, { x: v.x * 0.35, y: 1, z: v.z * 0.35 }, 1, 1.6, 1.1, 0.5);
            }
        } else if (p.state === 'ride' && p.heightAboveGround < 0.15) {
            const v = p.vel, sp = Math.hypot(v.x, v.z);
            const f = p.forward(_f);
            const along = sp > 0.5 ? Math.abs(f.x * v.x + f.z * v.z) / sp : 1;
            const skid = Math.sqrt(Math.max(0, 1 - along * along));
            const b = p.butter?.held ? p.butter.k : 0;   // up on one end: a smear from just that
            const w = (IS_POWDER ? 0.62 + Math.abs(p.lean || 0) * 0.7 : 0.34) + skid * 1.3 + b * 0.12;
            const at = b > 0.3 ? p.butterAt : p.pos;
            const powder = inDeepSnow(p.pos.x);
            const depth = Math.min(1, (IS_POWDER ? 0.85 - planing(p.speed) * 0.4 : powder ? 0.8 : 0.55) + skid * 0.3 + Math.abs(p.lean || 0) * 0.5);
            trails.board(at.x, -at.z, w, depth, sp > 0.3);
        } else if (p.state === 'crashed' && p.pos.y - p.groundY < 0.6) {
            trails.board(p.pos.x, -p.pos.z, 0.7, 0.8, true);
        } else {
            trails.board(0, 0, 0, 0, false);
        }
        trails.flush(renderer);
    }
    const boostC = new THREE.Vector3(), boostV = new THREE.Vector3();
    function frame(real) {
        // The boost shudder and static only live on the live run: clear them
        // every frame and let the run step put them back.
        player.rider.rig.position.set(0, 0, 0);
        player.rider.rig.rotation.set(0, 0, 0);
        arcs.lines.visible = false;
        timeScale += ((player.slowmo ? 0.45 : 1) - timeScale) * Math.min(1, real * 6);
        const dt = real * timeScale;
        time += dt;
        // Speed lines from about 55 km/h, full by 85, only on the live chase cam.
        const live = !intro?.active && !replay.active && !celebration.active && !rescue.active && !cam.fixed && cam.mode === 'chase'
            && (player.state === 'ride' || player.state === 'air' || player.state === 'rail');
        speedLines.update(real, live ? Math.max(input.boost ? 0.8 : 0, Math.min(1, Math.max(0, (player.speed - 15.3) / 8.3))) : 0, 0.5, 0.48, retro ? 0.5 : 1);
        sound.update(player, input, replay.active || panelOpen());
        flurries.update(real, camera.position);

        if (intro?.active) {
            stepIntro(real);
            spray.update(dt); powder.update(dt);
            render();
            return;
        }
        if (replay.active) {
            const p = stepReplay(real);
            spray.update(dt); powder.update(dt); smoke.update(dt);
            if (p) {
                const gy = groundAt(p.x, p.z, p.y);
                shadow.update(p.x, gy, p.z, normalAt(p.x, p.z, tmp2), Math.max(0, p.y - gy), player.yaw);
            }
            $('trick').classList.remove('pop');
            render();
            return;
        }
        time0 = time;
        crew?.update(dt, player, !panelOpen() && !celebration.active);
        course.hall?.pond.update(dt);
        herd?.update(dt, player.pos, player.state === 'ready' ? 0 : player.speed, avalanche.active ? avalanche.front : undefined);
        owl?.update(dt, player, !panelOpen() && !player.finished && !avalanche.active && !blizzard.active && !player.bearing
            && player.s < FINISH_S - 110 && (player.state === 'ride' || player.state === 'air'));
        stepAvalanche(dt);
        stepBlizzard(dt);
        if (blizzard.camping) {
            stepCamp(real);
            spray.update(real); powder.update(real); smoke.update(real);
            if (toastTimer > 0 && (toastTimer -= real) <= 0) $('toast').className = '';
            render();
            return;
        }
        if (celebration.active || celebration.lingering) {
            stepCelebration(real);
            spray.update(real); powder.update(real); smoke.update(real);
            blood.update(real);
            render();
            return;
        }
        if (hike.active) {
            stepHike(real);
            spray.update(real); powder.update(real); smoke.update(real);
            render();
            return;
        }
        if (rescue.active) {
            stepRescue(real);
            spray.update(real); powder.update(real); smoke.update(real);
            if (toastTimer > 0 && (toastTimer -= real) <= 0) $('toast').className = '';
            render();
            return;
        }

        if (demo) autopilot();
        // Boost burns only on the snow, while there's some in the tank.
        input.boost = input.boostKey && boost > 0 && player.state === 'ride' && !panelOpen();
        if (input.boost) boost = Math.max(0, boost - BOOST_BURN * dt);
        if (!panelOpen()) {
            if (player.state === 'ready' && (input.up || input.down || input.left || input.right)) $('title').classList.remove('show');
            player.update(dt, input, time);
            // The chain only times out while you're riding along on the snow.
            if (combo.count && player.state === 'ride' && !player.butter?.held && (combo.timer -= dt) <= 0) breakCombo();
            if (player.state !== 'ready') record(time);
        } else {
            if (player.state === 'crashed') player.stepGear(dt);
            if (demo && (demoWait += real) > 3) {
                demoWait = 0;
                if (body.hospitalized) body.rehab();
                restart();
            }
        }

        // Spray off the board edge while carving or braking.
        if (player.butter?.held && player.butter.k > 0.5) {
            if (Math.random() < 0.5) {
                const v = player.vel, off = inDeepSnow(player.pos.x);
                (off ? powder : spray).emit(player.butterAt, { x: v.x * 0.35, y: 0.9, z: v.z * 0.35 }, 1, 1.2, off ? 0.9 : 1, off ? 0.6 : undefined);
            }
        } else if (player.state === 'ride' && player.speed > 6 && !player.butter?.held) {
            const carve = Math.abs(steerOf(input)) + (input.down ? 1.5 : 0);
            if (carve > 0 && Math.random() < 0.9) {
                const v = player.vel;
                tmp.copy(player.pos);
                // Off the groomer it's soft powder, not hard-pack chips.
                if (inDeepSnow(player.pos.x)) powder.emit(tmp, { x: v.x * 0.3, y: 1.6, z: v.z * 0.3 }, Math.round(carve * 1.5), 3, 1.8, 0.9);
                else {
                    // A fan of snow off the edge, out the far side of the turn:
                    // grains flying in a sheet, with smoke hanging behind it.
                    const sp = Math.hypot(v.x, v.z) || 1, lay = Math.min(1, Math.abs(player.lean) / 0.5), out = Math.sign(player.lean || 1);
                    const push = (1.2 + 3.4 * lay) * Math.min(1, sp / 16) * (input.down ? 0.4 : 1);
                    const vx = v.x * 0.5 - v.z / sp * out * push, vz = v.z * 0.5 + v.x / sp * out * push;
                    tmp.x -= v.z / sp * out * 0.2; tmp.z += v.x / sp * out * 0.2;
                    spray.emit(tmp, { x: vx, y: 0.7 + lay * 1.7, z: vz }, Math.round(4 + carve * 7 * lay), 1.7, 1.5);
                    if (Math.random() < 0.35 + lay * 0.5) powder.emit(tmp, { x: vx * 0.8, y: 0.5 + lay, z: vz * 0.8 }, 1, 1, 0.8, 0.5);
                }
            }
        }
        // Boost: puff of smoke as it kicks in, a thin trail while it burns,
        // static crackling round him, and a shudder that's hardest at the
        // start and settles to a rattle as he picks up speed.
        if (input.boost) {
            const kick = boostT < 0;
            boostT = kick ? 0 : boostT + dt;
            const v = player.vel;
            boostV.copy(v).setY(0).normalize();
            boostC.copy(player.pos).addScaledVector(boostV, -0.6);
            boostC.y += 0.25;
            if (kick) {
                smoke.emit(boostC, { x: v.x * 0.35, y: 0.9, z: v.z * 0.35 }, 14, 2.2, 1.2, 0.6);
                cam.shake = Math.max(cam.shake, 0.25);
            } else if (Math.random() < 0.45) {
                smoke.emit(boostC, { x: v.x * 0.5, y: 0.5, z: v.z * 0.5 }, 1, 0.6, 0.5, 0.3);
            }
            const amp = 0.012 + 0.035 * Math.exp(-boostT * 3);
            const rig = player.rider.rig;
            rig.position.set((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp * 0.6, (Math.random() - 0.5) * amp);
            rig.rotation.set((Math.random() - 0.5) * amp * 1.5, 0, (Math.random() - 0.5) * amp * 1.5);
            boostC.copy(player.pos).y += 0.95;
            arcs.update(dt, boostC, 0.55 + 0.45 * Math.exp(-boostT * 2));
        } else {
            boostT = -1;
        }
        stampTrails(dt);
        spray.update(dt); powder.update(dt); smoke.update(dt);
        blood.now = time;
        blood.update(dt);

        const gy = player.groundY;
        const n = normalAt(player.pos.x, player.pos.z, tmp2);
        const under = player.butter || player.state === 'air' ? player.rider.root.position : player.pos;   // spinning on an end he's off to one side
        shadow.update(under.x, gy, under.z, n, player.rider.root.visible ? Math.max(0, player.pos.y - gy) : 99, player.yaw + (player.butter?.spin ?? 0));

        updateCamera(real, time);

        // HUD
        $('speed').textContent = Math.round(player.speed * 3.6);
        const air = player.state === 'air' ? player.heightAboveGround : 0;
        // Up on a butter it counts the turns instead.
        const bt = player.butter?.held && player.butter.t > 0.3 ? player.butterTrick(player.butter.spin) : null;
        $('air').textContent = bt ? bt.name.toUpperCase() : air > 1 ? `${air.toFixed(1)} m` : '';
        $('score').textContent = runScore.toLocaleString();
        $('best').textContent = best.toLocaleString();
        $('boost-bar').style.width = `${boost * 100}%`;
        $('boost').classList.toggle('on', input.boost);
        $('boost').classList.toggle('full', boost >= 1);
        $('combo').classList.toggle('show', combo.count > 0);
        $('combo-mult').textContent = `×${combo.mult}`;
        $('combo-time').style.width = `${Math.max(0, combo.timer / COMBO_WINDOW) * 100}%`;
        // Next feature ahead, and how far.
        const next = FEATURES.find(f => f.lip > player.s && (f.side !== 'left' || player.s < CLIFF_S - 60 || player.pos.x < CLIFF_X));
        const toNext = next ? next.lip - player.s : Infinity;
        const warn = next && toNext < 160 && player.state === 'ride';
        $('lip').textContent = warn ? `${next.name} ${Math.round(toNext)} m` : '';
        const fight = player.grapple;
        $('mash').classList.toggle('show', !!fight && !fight.dead);
        if (fight) {
            $('mash-bar').style.width = `${Math.max(0, fight.meter) * 100}%`;
            $('mash').classList.toggle('low', fight.meter < 0.25);
        }
        $('balance').classList.toggle('show', player.state === 'rail');
        $('oob').classList.toggle('show', player.offTrail && !player.bearing && player.state !== 'crashed');
        if (player.state === 'rail') {
            // The key that brings him back lights up, and it all goes red near the edge.
            const b = player.rail.balance;
            $('balance-dot').style.left = `${50 + Math.max(-1, Math.min(1, b)) * 50}%`;
            $('bal-a').classList.toggle('on', b > 0.12);
            $('bal-d').classList.toggle('on', b < -0.12);
            $('balance').classList.toggle('bad', Math.abs(b) > 0.55);
        }
        $('duck').classList.toggle('show', !!crew?.threat && !player.ducking && player.state !== 'crashed');
        $('slowmo').classList.toggle('show', timeScale < 0.8);
        // Stalled: count down to ski patrol hiking you back up.
        const stuck = player.stuckLeft;
        if (stuck && stuck !== lastStuck) toast(`Stuck? Ski patrol hikes you back up in ${stuck}…`);
        lastStuck = stuck;

        if (trickTimer > 0 && (trickTimer -= real) <= 0) $('trick').classList.remove('pop');
        if (toastTimer > 0 && (toastTimer -= real) <= 0) $('toast').className = '';

        render();
        drawMirror();
    }
}
