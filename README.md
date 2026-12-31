# Big Air '99

A late-90s style 3D snowboard game in the browser (Three.js, no build step).
One SSX-sized table-top kicker. Go big, stomp it — and if you don't, you get hurt.
Injuries stick around between runs and change how the rider handles.

## Run it

```bash
python3 tools/serve.py
```

Then open http://localhost:8090. (It's a plain static server that turns off
browser caching, so edits show up on a normal reload.)

| URL | What it does |
|---|---|
| `/` | Play |
| `/?nointro` | Straight to the start card, no title sequence (`?intro` forces it, even with `?film`) |
| `/?demo` | Autopilot runs the whole course: method off the kicker, speed-checks the step-down, drops the cliff |
| `/?demo=indy` · `tail` · `shifty` | Same, with a different grab |
| `/?demo=flip` / `badflip` | Backflip method / an under-rotated one (watch it get hurt) |
| `/?demo=rail` | Takes the rail first |
| `/?demo=chute` | Takes the chute instead of the cliff |
| `/?demo=late` | Holds the grab into the landing |
| `/?level=pipe` · `/?level=powder` | The halfpipe / deep powder in the redwoods (`&demo` works on powder too) |
| `/?level=warehouse` | The indoor park. `&demo` rides it; `&demo=right` takes the other rail, `wall` the quarter pipe, `slow` sinks in the pond |
| `/?avalanche` | Sets off an avalanche every run (normally about 1 run in 25) |
| `/?pose=methodTweak` | Turntable of a rider pose (`ride`, `tuck`, `air`, `flipTuck`, `slide`, `crash`, or a grab name — `method`, `indy`, `tail`, `shifty` — to animate it) |

## The course

Rail (right side of the run-in) → big table-top kicker → step-down
→ choose your line: **cliff** ledge on the left (~9 m
rock face) or the **chute** on the right. Signs and the HUD tell
you what's next.
Make it under the checkered FINISH arch in one piece and your fans run out to
celebrate.

You're free to explore the trees off the groomed run — but that's **bear
country**. The HUD warns you while you're off-trail, and after a couple of
seconds a bear can come out of the trees at any moment (about 9 s on average).
When it grabs you, **mash Space** to fill the bar and fight it off: the bear runs
for it, you get a bonus and ride on. Too slow and you're mauled. Each bear you
beat in a run makes the next one stronger and worth more.
Once in a long while the hill lets go above you: an **avalanche**. Watch it in the
mirror and outrun it to the finish for a big bonus. If it catches you, you're
dead: the run's score is gone and a new, uninjured rider starts at the top.

The orange rope line 40 m out (and across the top and bottom) is a hard edge:
cross it and ski patrol drops you back in the middle of the trail.
Ski patrol also doesn't allow parking on the run: if you stall out (say, after
getting up from a crash on a flat or in a dip) and make no progress downhill
for 8 seconds, they hike you back up to the top.

Every so often (30-90 s apart) a snow flurry blows through for 4-8 seconds. `/?flurry` starts one right away.

## The warehouse

Level 4 is an indoor park: bent rails that rise and fall, two jumps, quarter
pipes down both walls, and a pond across the bottom. Hit the pond above about
45 km/h and keep the brakes off, or you sink. Drop onto a mailbox to bonk it;
ride into one on a post and the box comes off, but the big blue ones stop you
dead. Six other riders are in the way, hitting the rails and jumps and not always
making it. **E** throws a punch at whoever is in reach; it scores more in the air
or on a rail. The first time you floor someone he gets up and comes after you,
and some of his friends join in (red **!** over the head, and a mirror while
they're behind you). They wind up before they swing: hold **Space** to duck, jump,
steer away, or hit first. One punch rocks you and costs you the combo, a second
puts you down. `/?level=warehouse&demo=punched` shows it happening.

## Controls

| Key | On snow | In the air | On the rail |
|---|---|---|---|
| A / D | Carve | Spin | Balance |
| W | Drop in / tuck | Frontflip | |
| S | Brake | Backflip | |
| Space | Hold to load, release to ollie | | Release to pop off |
| B | Hold to butter: slide sideways on the nose (with S, the tail). A / D spins on it, Space pops out of it, let go to ride off. About 5 s before it slips out | | |
| H / J / K / L | | Method / indy / tail grab / shifty (no hands). Hold to tweak, switch keys to combo — **let go before you land** | |
| Backspace | Restart | | |
| C / V / M / F | Photo cam / retro pixels / mute / call a snow flurry | | |
| G | Switch stance (start screen): goofy is default | | |

The arrow keys also steer, if you prefer them.

### Controller

Plug in a PlayStation controller (PS3, PS4 or PS5) and press a button; the
prompts on screen switch to its buttons. Touch the keyboard and they switch back.

| Button | Does |
|---|---|
| Left stick / d-pad | Carve, tuck, brake, spin, flip, balance. Part of a push is part of a turn |
| ✕ | Drop in. Hold to load, release to ollie. Mash it at bears. Confirms and skips |
| □ / ○ / △ / L1 / R1 | Method / indy / tail grab / shifty / stalefish |
| L2 | Hold to butter |
| R2 | Boost |
| Right stick (flick or click) | Punch, in the warehouse |
| L3 / Select | Photo cam / restart |
| L1 / R1, △ on the start screen | Change level, switch stance |
| △ on the crash report | Rest a week |

## Deep powder

Level 3, unlocked by finishing the halfpipe. No groomers: a wide gully of
untracked snow through the redwoods, with gullies to carve, wind lips, three
cliff bands (the big one drops about 9 m; there's always a way round),
fallen logs to slide, stumps to bonk and a run of pillows at the bottom. Deep
snow holds you back a bit and lets the edge go, so turns are long and surfy.
Trees, and the sides of stumps and logs, don't move.

## How getting hurt works

- Every landing is scored by how hard you hit *into* the slope (m/s), whether the
  board is lined up with where you're going, and whether you're still grabbing.
- Clean under ~10.5 m/s, heavy over 12 (legs may give out), crash over 15.5.
  Landing sideways (>58°), still holding the grab, more than 65° off on a
  flip, casing the table, losing it on the rail, riding into the rail, or
  hitting a tree are crashes too.
- Every slam gets a slow-mo replay, then an X-ray of what you hurt.
- Gear comes off in crashes — beanie, goggles, gloves, and on hard slams the
  board flies off (binding ripped out) or snaps in half. Head-first crashes
  lose the goggles and beanie; the crash report lists what you lost.
- What your injuries do is spelled out in control terms — on the start
  screen before each run ("Ollie 18% weaker", "Grabs lock in slower", "Can
  only tweak to 70%"…), on the crash report next to each new injury, and in
  the HUD under the health bar — so you can adapt instead of guessing.
- Each crash type hurts different body parts (`src/injury.js`). Injuries
  have real effects: a bad knee kills your pop, a hurt wrist slows your grab,
  a bad back limits the tweak, a concussion blurs your vision.
- Injuries persist in the browser's local storage. **E** rests a week; anything
  serious (fracture, torn ACL…) means an ambulance and rehab.
- When it's that serious, ski patrol comes for you after the replay: a
  snowmobile tows you down on a rescue sled, or for the worst slams
  (broken femur, fractured vertebra, severe concussion, several bad injuries
  at once) a helicopter winches you out. Enter skips it.

## Code map

- `src/profile.js` — the course profile (grade curve → elevation). Tuned with a
  physics sim so cruising off the lip lands clean on the landing, tucking +
  ollieing overshoots into injury territory.
- `src/course.js` — terrain mesh, trees, flags, backdrop, collision.
- `src/scenery.js` — the sun and its shadows, the pines' boughs, the mountain range, the clouds.
- `src/snowtrails.js` — the snow's surface: corduroy, chop, sparkle, and the tracks cut into it.
- `src/powder.js` / `src/redwoods.js` — the powder level: its shape and what
  stands where / the trees, logs, stumps and cliff rock you see.
- `src/warehouse.js` / `src/warehousebuild.js` — the indoor park: its shape and
  what stands where / the building, the lamps and the water.
- `src/rails.js` — where a rail goes, straight or bent. `src/mailboxes.js`, and
  `src/crew.js` for the other riders you can punch.
- `src/fans.js` / `src/dog.js` / `src/cowboy.js` — the fans, the border collie
  and Tex the announcer (what they do is in `src/celebrate.js` and
  `src/announcer.js`).
- `src/owl.js` — the snowy owl that swoops over the rider in Deep Powder.
  Add `?owl` to see it straight away.
- `src/gamepad.js` — controllers: turns buttons into the keys they stand for.
- `src/pace.js` / `src/warmup.js` / `src/foleyworker.js` — keeping it smooth:
  even frame timing (and less sharpness on machines that need it) / drawing
  everything once while loading / working out the sounds off the main thread.
  `tools/perf.js` measures frame times; how to use it is at the top of the file.
- `src/rider.js` — articulated rider; poses + two-bone IK for arms and legs.
- `src/player.js` — physics, carving, ollie, spins, grabs, landing evaluation.
- `src/injury.js` — injury model and persistence.
- `src/xray.js` — the X-ray film.
- `src/bear.js` — the off-trail bear.
- `src/intro.js` — the title sequence: the flyovers behind the logo (`assets/logo.svg`) when the game opens.
- `src/deer.js` — deer that watch from the sidelines and bolt if you get close.
- `src/avalanche.js` — the rare avalanche.
- `src/debris.js` — gear and board pieces flying off in a crash.
- `src/rescue.js` — the snowmobile and helicopter rescues.
- `src/celebrate.js` — the finish-line celebration.
- `src/audio.js` — all sound, synthesized with WebAudio.
- `src/foley.js` — sounds computed sample by sample from how they're made: voices, wood, snow, the crowd.
- `tools/sound-board.html` — every sound with a button, the previous versions beside the new ones.
- `src/main.js` — renderer, cameras (chase + photo cam), HUD, replay, demo autopilot.
