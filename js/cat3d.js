/* The nook's cat: a rigged Siamese (Fab model, rigged and animated in Meshy), painted to match the ink.
   three.js renders it through the nook's own camera, so it sits on the drawn desk, chair and shelves.
   Clips: sleep, stretch, standUp, idle, sitPaw, walk, run. The jump and the paw-on-the-book are done here in code. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// the room is drawn only after its data loads, so wait for it
const N = window.NOOK || await new Promise(r => addEventListener('nook-ready', () => r(window.NOOK), { once: true }));
const wrap = document.getElementById('wrap'), svg = document.getElementById('svg');
const canvas = document.getElementById('cat3d');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xfffaf0, 0xc9b998, 1.75));
const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(9, 11, 12); scene.add(sun);

// camera: the nook's pinhole, principal point and all
const camera = new THREE.PerspectiveCamera();
camera.position.set(...N.CAM); camera.up.set(0, 1, 0); camera.lookAt(new THREE.Vector3(...N.TGT));
{
  const n = 0.1, f = 100;
  camera.near = n; camera.far = f;
  camera.projectionMatrix.makePerspective(-N.CX / N.FOC * n, (N.VW - N.CX) / N.FOC * n, N.CY / N.FOC * n, -(N.VH - N.CY) / N.FOC * n, n, f);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function fit() {
  const r = svg.getBoundingClientRect(), d = Math.min(2, Math.max(1.25, devicePixelRatio || 1));
  canvas.style.width = r.width + 'px'; canvas.style.height = r.height + 'px';
  renderer.setPixelRatio(d); renderer.setSize(r.width, r.height, false);
}
addEventListener('resize', fit); fit();

// ---------- the cat ----------
const C = { root: new THREE.Group(), model: null, mixer: null, actions: {}, current: null, bones: {}, ready: false,
            ik: { w: 0, target: null, side: 'R' }, shadow: null, busy: false, state: 'sleep' };
const HOME = new THREE.Vector3(2.1, 3.08, 0.8), HOME_YAW = 0.3;
C.root.position.copy(HOME); C.root.rotation.y = HOME_YAW;
scene.add(C.root);

// soft contact shadow, painted
{
  const g = document.createElement('canvas'); g.width = g.height = 128; const x = g.getContext('2d');
  const rg = x.createRadialGradient(64, 64, 4, 64, 64, 62); rg.addColorStop(0, 'rgba(40,34,30,.38)'); rg.addColorStop(1, 'rgba(40,34,30,0)');
  x.fillStyle = rg; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(g);
  C.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  C.shadow.rotation.x = -Math.PI / 2; C.shadow.renderOrder = -1; scene.add(C.shadow);
}

function paintMaterial(map) {
  const grad = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255, 210, 210, 210, 255, 252, 252, 252, 255]), 3, 1);
  grad.needsUpdate = true; grad.magFilter = grad.minFilter = THREE.NearestFilter;
  const m = new THREE.MeshToonMaterial({ map, gradientMap: grad });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 sharp = diffuseColor.rgb; vec3 c = texture2D(map, vMapUv, 2.2).rgb; float l = dot(c, vec3(.3,.59,.11));
      c = mix(vec3(l), c, 1.25); c = mix(c * .82, c, smoothstep(.15, .55, l));
      float blue = smoothstep(.04, .14, sharp.b - sharp.r); c = mix(c, sharp * 1.15, blue);
      diffuseColor.rgb = mix(c, vec3(.99,.95,.86), .04);`);
  };
  return m;
}
function inkMaterial() {
  const m = new THREE.MeshToonMaterial({ color: 0x25252a, side: THREE.BackSide });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', 'transformed += normalize(objectNormal) * 1.5;\n#include <project_vertex>');
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor = vec4(.145,.145,.165,1.);');
  };
  return m;
}

const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
loader.load((document.querySelector('meta[name=cat-glb]') || {}).content || 'cat.glb', g => {
  const model = g.scene; C.model = model;
  const s = 2.05 / 107; model.scale.setScalar(s);
  let sk = null;
  model.traverse(o => { if (o.isBone) C.bones[o.name] = o; if (o.isSkinnedMesh) sk = o; });
  sk.frustumCulled = false;
  sk.material = paintMaterial(sk.material.map);
  const ink = new THREE.SkinnedMesh(sk.geometry, inkMaterial()); ink.bind(sk.skeleton, sk.bindMatrix); ink.frustumCulled = false; sk.parent.add(ink);
  C.root.add(model);
  C.mixer = new THREE.AnimationMixer(model);
  for (const clip of g.animations) C.actions[clip.name] = C.mixer.clipAction(clip);
  play('sleep', 0);
  C.ready = true; window.CAT3D_ON = true; N.onCat3DReady();
  if (reduce) { C.mixer.update(0.8); frame(performance.now()); }
}, undefined, err => { console.warn('cat failed to load', err); });

function play(name, fade = 0.35, opt = {}) {
  const a = C.actions[name]; if (!a) return null;
  a.enabled = true; a.setEffectiveWeight(1); a.timeScale = opt.timeScale ?? 1;
  a.setLoop(opt.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!opt.once;
  if (opt.at !== undefined) { a.reset(); a.time = opt.at; } else if (C.current !== a) a.reset();
  a.play();
  if (C.current && C.current !== a) C.current.crossFadeTo(a, fade, false);
  C.current = a; return a;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
function tween(ms, f) {
  return new Promise(res => { const t0 = performance.now(); const st = now => { const k = Math.min(1, (now - t0) / ms); f(k); if (k < 1) requestAnimationFrame(st); else res(); }; requestAnimationFrame(st); });
}
const ease = k => 1 - Math.pow(1 - k, 3), easeIO = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
function turnTo(yaw, ms = 260) {
  const y0 = C.root.rotation.y; let d = yaw - y0; d = Math.atan2(Math.sin(d), Math.cos(d));
  return tween(ms, k => { C.root.rotation.y = y0 + d * easeIO(k); });
}

/* Jumps. Down (desk to chair, shelf to floor): the quick drop that already looked right.
   Up (onto the next shelf): the way cats do it: a long, low crouch while they size it up, a near-straight
   spring that clears the edge by a hand's width, forepaws landing first, then the back end pulled up. */
async function jump(to, opt = {}) {
  const from = C.root.position.clone(), dy = to.y - from.y, dist = Math.hypot(to.x - from.x, to.z - from.z);
  const up = dy > 0.15 && opt.style !== 'hop';                    // 'hop': the easy bound back onto the desk
  if (dist > 0.12) await turnTo(yawTo(from, to), up ? 420 : 260);
  if (!up) {
    play('stretch', 0.18, { at: 0.95, timeScale: 0 });
    await tween(190, k => { C.model.scale.y = C.model.scale.x * (1 - 0.1 * ease(k)); });
    play('run', 0.08, { at: 0.18, timeScale: 0 });
    const h = Math.max(0.45, dy + 0.55), T = Math.max(380, 260 + (dist + Math.abs(dy)) * 70);
    await tween(T, k => {
      const p = from.clone().lerp(to, k); p.y = from.y + dy * k + 4 * h * k * (1 - k);
      C.root.position.copy(p);
      C.model.scale.y = C.model.scale.x * (k < 0.15 ? 0.9 + k * 0.9 : 1.02);
      C.root.rotation.x = (k - 0.5) * -0.45 * -1 * 0.6;
    });
  } else {
    // size it up: settle low, look at the edge, a little bum wiggle
    play('stretch', 0.45, { at: 0.95, timeScale: 0 });
    await tween(620, k => {
      C.model.scale.y = C.model.scale.x * (1 - 0.12 * ease(Math.min(1, k * 1.6)));
      C.root.rotation.z = k > 0.55 ? Math.sin((k - 0.55) * 40) * 0.03 * (1 - k) * 2 : 0;
    });
    C.root.rotation.z = 0;
    // spring: upright, front paws reaching for the ledge, rising fast and slowing near the top (gravity)
    play('standUp', 0.14, { at: 1.6, timeScale: 0 });
    const away = new THREE.Vector3(from.x - to.x, 0, from.z - to.z);
    if (away.lengthSq() < 1e-4) away.set(0, 0, 1); away.normalize();
    const hang = to.clone().add(away.clone().multiplyScalar(0.16)); hang.y = to.y - 0.24;   // paws on the edge, body just below
    const T = 430 + dy * 130;
    await tween(T, k => {
      const rise = 1 - Math.pow(1 - k, 2);                       // decelerating, like a real leap
      const p = from.clone().lerp(hang, Math.min(1, k * 1.1)); p.y = from.y + (hang.y - from.y) * rise;
      C.root.position.copy(p);
      C.model.scale.y = C.model.scale.x * (k < 0.18 ? 0.9 + k * 0.6 : 1.0);
    });
    // pull up and over the edge
    play('idle', 0.4);
    await tween(420, k => { const e = easeIO(k); C.root.position.copy(hang.clone().lerp(to, e)); });
  }
  C.root.rotation.x = 0; C.root.position.copy(to);
  play(opt.then || 'idle', up ? 0.45 : 0.2, opt.thenOpt || {});
  await tween(up ? 360 : 220, k => { C.model.scale.y = C.model.scale.x * (1 - (up ? 0.06 : 0.09) * Math.sin(Math.PI * k)); });
  C.model.scale.y = C.model.scale.x;
  if (up) await wait(260);                                      // a beat to settle before the next move
}

/* Two-bone-ish CCD so the paw lands exactly on the book. Runs after the mixer each frame. */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
function solveIK() {
  const ik = C.ik; if (ik.w <= 0.001 || !ik.target) return;
  const sd = ik.side, chain = [`frontLeg${sd}_01`, `frontLeg${sd}_02`, `frontLeg${sd}_03`, `frontLeg${sd}_04`].map(n => C.bones[n]).filter(Boolean);
  const eff = C.bones[`frontFoot${sd}_01`]; if (!eff || chain.length < 2) return;
  const saved = chain.map(j => j.quaternion.clone());
  for (let it = 0; it < 10; it++) {
    for (let i = chain.length - 1; i >= 0; i--) {
      const j = chain[i];
      j.getWorldPosition(_a); eff.getWorldPosition(_b);
      const toE = _b.sub(_a).normalize(), toT = _c.copy(ik.target).sub(_a).normalize();
      _q.setFromUnitVectors(toE, toT);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
      if (ang > 0.5) _q.slerp(new THREE.Quaternion(), 1 - 0.5 / ang);
      j.parent.getWorldQuaternion(_pq);
      const local = _pq.clone().invert().multiply(_q).multiply(_pq);
      j.quaternion.premultiply(local); j.updateMatrixWorld(true);
    }
  }
  chain.forEach((j, i) => { const solved = j.quaternion.clone(); j.quaternion.copy(saved[i]).slerp(solved, ik.w); });
  C.root.updateMatrixWorld(true);
}

/* Curl the sleeper: the spine and head bend round to one side, the tail wraps the other way to meet the nose. */
const _yq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function rotWorldY(bone, ang) {
  if (!bone || !ang) return;
  _yq.setFromAxisAngle(_up, ang);
  bone.parent.getWorldQuaternion(_wq);
  const local = _wq.clone().invert().multiply(_yq).multiply(_wq);
  bone.quaternion.premultiply(local); bone.updateMatrixWorld(true);
}
C.curlAmt = 0.3;
function curl() {
  const w = C.actions.sleep ? C.actions.sleep.getEffectiveWeight() * (C.actions.sleep.isRunning() ? 1 : 0) : 0;
  if (w < 0.01) return;
  const a = C.curlAmt * w;
  for (const n of ['spine_02', 'spine_03']) rotWorldY(C.bones[n], a);
  rotWorldY(C.bones.head_01, a * 1.3); rotWorldY(C.bones.head_02, a * 0.6);
  for (const n of ['tail_01', 'tail_02', 'tail_03', 'tail_04']) rotWorldY(C.bones[n], -a * 1.5);
  C.root.updateMatrixWorld(true);
}

/* ---------- where to stand and how to get there ----------
   The cat stands on the surface just below the book's shelf and reaches up with the paw the standing
   animation already raises. Bottom row: she sits on the floor in front of it. Shelves over the desk are
   reached from the desk; only the two tall bookcases need the chair. */
const DESK_Y = 3.08, SEAT = () => V(N.chair.pos).add(new THREE.Vector3(0, N.SEAT_Y + 0.04, 0));
function shelfInfo(it) {
  const wall = it.layer === 'wallA' ? 'A' : 'B', W = N.WALLS[wall], s = N.dot(it.rest, W.along);
  const tall = s >= 4.2;
  const tops = tall ? [0.21, 1.51, 2.86, 4.21, 5.51, 6.81] : [4.21, 5.51, 6.81];
  const base = it.box.c[1] - it.box.h[2];
  let k = 0; tops.forEach((t, i) => { if (t <= base + 0.08) k = i; });
  const support = k > 0 ? tops[k - 1] : (tall ? 0 : DESK_Y);
  const tc = N.dot(N.CAM, W.along) > s ? 1 : -1;
  const cs = Math.min(Math.max(s + tc * 0.24, 1.15), 6.2);
  const depthFor = y => y === 0 ? 1.3 : y === DESK_Y ? 1.08 : 0.9;
  return { W, s, tall, tops, k, support, tc, cs, depthFor, floor: support === 0 };
}
function spinePoint(it, low) {
  const c = V(it.rest).add(V(it.dir).multiplyScalar(it.dist * it.out + (it.touchOff != null ? it.touchOff : it.box.h[1])));
  if (low) c.y -= it.box.h[2] * 0.5;                            // reaching up from below: the lower part of the spine
  return c;
}
function raisedPaw() {
  const l = C.bones.frontFootL_01, r = C.bones.frontFootR_01; if (!l || !r) return 'R';
  return l.getWorldPosition(_a).y > r.getWorldPosition(_b).y ? 'L' : 'R';
}
async function faceAlong(info, towardWall) {
  // side-on to the viewer, turned a little toward the shelf
  const W = info.W, along = V(W.along).multiplyScalar(-info.tc), inward = V(W.normal).multiplyScalar(-1);
  const dir = along.multiplyScalar(Math.cos(towardWall)).add(inward.multiplyScalar(Math.sin(towardWall)));
  await turnTo(Math.atan2(dir.x, dir.z), 480);
}
const WALK_RATE = 0.8, STRIDE_SPEED = 1.0;   // the walk clip's planted feet slide back ~1.0 units/s at full rate
async function walkTo(p) {
  const p0 = C.root.position.clone(), d = p0.distanceTo(p); if (d < 0.05) return;
  await turnTo(yawTo(p0, p), 450);
  const a = play('walk', 0.4);
  // body speed matches the stride so the paws stay planted: a short ease in and out, steady pace between,
  // and the legs slow with the body during the ramps
  const vel = STRIDE_SPEED * WALK_RATE, r = Math.min(0.35, d / vel), tc = Math.max(0, (d - vel * r) / vel), T = 2 * r + tc;
  await tween(T * 1000, k => {
    const t = k * T;
    const s = t < r ? vel * t * t / (2 * r) : t < r + tc ? vel * r / 2 + vel * (t - r) : d - vel * (T - t) * (T - t) / (2 * r);
    C.root.position.copy(p0.clone().lerp(p, Math.min(1, s / d)));
    if (a) a.timeScale = WALK_RATE * Math.max(0.2, Math.min(1, t / r, (T - t) / r));
  });
  play('idle', 0.5); await wait(300);
}
async function reachUp(it, sit) {
  if (sit) { play('sitPaw', 0.6, { at: 4.4, timeScale: 0 }); }
  else { play('standUp', 0.7, { at: 1.6, timeScale: 0 }); }
  await wait(750);
  C.ik.side = raisedPaw(); C.ik.target = spinePoint(it, !sit);
  await tween(700, k => { C.ik.w = easeIO(k); C.ik.target = spinePoint(it, !sit); });
  N.tapBook(it);
  await wait(260);
}
C.route = [];
C.fetch = async function (it) {
  C.busy = true; C.state = 'out'; C.route = [];
  play('idle', 0.9); await wait(900);                           // wake slowly
  if (it.isFolder && it.drawer.cat.floor) {                    // a lower drawer: down to the floor beside it, then reach
    const dc = it.drawer.cat;
    C.route.push({ walk: HOME.clone() });
    if (dc.via) { await walkTo(V(dc.via)); C.route.push({ walk: V(dc.via) }); }
    await walkTo(V(dc.desk));
    await jump(V(dc.floor), { then: 'idle' }); C.route.push({ hop: V(dc.desk) });
    await turnTo(yawTo(C.root.position, V(it.rest)), 420);
    await reachUp(it, dc.sit);
    return;
  }
  if (!it.layer.startsWith('wall')) {                           // something on the desk: pad over and paw it
    const t = V(it.rest), d = it.isFolder ? it.drawer : null;
    const spot = it.catSpot ? V(it.catSpot) : d ? (d.cab === 'L' ? new THREE.Vector3(1.2, DESK_Y, t.z) : new THREE.Vector3(t.x, DESK_Y, 1.2))   // a top drawer: sit at the desk edge above it
      : new THREE.Vector3(t.x, DESK_Y, t.z).add(new THREE.Vector3(-0.6, 0, 0.4));
    C.route = [{ walk: HOME.clone() }];
    if (spot.z > 1.6 && spot.x < 1.6) { const via = new THREE.Vector3(1.15, DESK_Y, 1.15); await walkTo(via); C.route.push({ walk: via }); }   // round the desk's corner, not across the gap
    await walkTo(spot); await turnTo(yawTo(C.root.position, t), 420);
    play('sitPaw', 0.6, { at: 4.4, timeScale: 0 }); await wait(650);
    C.ik.side = raisedPaw(); C.ik.target = spinePoint(it, false);
    await tween(650, k => { C.ik.w = easeIO(k); C.ik.target = spinePoint(it, false); });
    N.tapBook(it); await wait(260);
    return;
  }
  const info = shelfInfo(it), W = info.W;
  const at = y => V(W.at(info.cs, y, info.depthFor(y)));
  const hops = [];
  if (!info.tall) {
    // over the desk: walk along the desk under the book, then climb shelf by shelf if it's higher up
    await walkTo(at(DESK_Y)); C.route.push({ walk: HOME.clone() });
    if (info.support > DESK_Y + 0.01) hops.push(info.support);        // one jump, straight up to the shelf below the book
  } else {
    await jump(SEAT(), { then: 'idle' }); C.route.push({ jump: 'home' });
    C.riding = true;
    const fromChair = info.k >= 1 && info.k <= 3;               // rows 2-4: reached straight from the chair
    await N.rollTo(fromChair ? W.at(info.cs, 0, 1.55) : N.floorSpotFor(it), () => { C.root.position.copy(SEAT()); });
    C.riding = false; await wait(250);
    C.route.push({ ride: true });
    if (fromChair) {
      if (info.k === 3) {                                        // row 4: up onto the backrest for the extra height
        const c = V(N.chair.pos), fw = new THREE.Vector3(N.CAM[0] - c.x, 0, N.CAM[2] - c.z).normalize();
        const back = c.clone().add(fw.multiplyScalar(-0.36)); back.y = N.SEAT_Y + 1.3;
        const prev = C.root.position.clone(); await jump(back, { then: 'idle' }); C.route.push({ hop: prev });
      }
      await faceAlong(info, 0.55);
      await reachUp(it, info.k === 1);
      return;
    }
    if (info.floor) hops.push(0);
    else if (info.support < N.SEAT_Y + 0.3) hops.push(info.support);
    else hops.push(info.support);                                    // one jump from the seat
  }
  let prev = C.root.position.clone();
  for (const y of hops) { const to = at(y); await jump(to, { then: 'idle' }); C.route.push({ hop: prev }); prev = to.clone(); }
  await faceAlong(info, info.floor ? 0.9 : 0.55);
  await reachUp(it, info.floor);
};
C.putBack = async function (it) {
  await tween(420, k => { C.ik.w = 1 - easeIO(k); }); C.ik.w = 0; C.ik.target = null;
  play('idle', 0.6); await wait(500);
  for (const step of C.route.slice().reverse()) {
    if (step.hop) await jump(step.hop.clone(), { then: 'idle' });
    else if (step.ride) {
      C.riding = true;
      await N.rollTo(N.chair.home, () => { C.root.position.copy(SEAT()); });
      C.riding = false; await wait(250);
    } else if (step.jump === 'home') await jump(HOME.clone(), { then: 'idle', style: 'hop' });
    else if (step.walk) await walkTo(step.walk);
  }
  await turnTo(HOME_YAW, 700);
  play('sleep', 1.4); await wait(1300);
  C.busy = false; C.state = 'sleep'; C.route = [];
};
C.poke = async function () {                    // tap the sleeping cat: a big stretch, then back to sleep
  if (C.busy || C.state !== 'sleep' || reduce) return;
  C.busy = true;
  const a = play('stretch', 0.7, { once: true });
  await wait((a.getClip().duration - 0.8) * 1000);
  play('sleep', 0.9); await wait(900);
  C.busy = false;
};
window.Cat3D = C;

// ---------- frame loop ----------
const clock = new THREE.Clock();
const _p = new THREE.Vector3();
let hullTick = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  if (C.mixer) {
    C.mixer.update(dt);
    C.root.updateMatrixWorld(true);
    // procedural layers act on the animated pose and are undone after drawing, so nothing builds up frame to frame
    if (!C.touched) C.touched = ['spine_02', 'spine_03', 'head_01', 'head_02', 'tail_01', 'tail_02', 'tail_03', 'tail_04',
      'frontLegR_01', 'frontLegR_02', 'frontLegR_03', 'frontLegR_04', 'frontLegL_01', 'frontLegL_02', 'frontLegL_03', 'frontLegL_04'].map(n => C.bones[n]).filter(Boolean);
    C.saved = C.touched.map(bn => bn.quaternion.clone());
    curl();
    solveIK();
    // shadow follows on whatever surface is under the cat
    C.shadow.position.set(C.root.position.x, C.root.position.y + 0.012, C.root.position.z);
    C.shadow.scale.set(1.5, 1.5, 1); C.shadow.rotation.z = -C.root.rotation.y;
    // hit area for hovering and tapping the cat
    if (++hullTick % 6 === 0) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const n of ['head_04', 'head_01', 'spine_01', 'spine_03', 'tail_02', 'frontFootL_01', 'frontFootR_01', 'rearFootL_01', 'rearFootR_01']) {
        const b = C.bones[n]; if (!b) continue;
        const s = N.P(b.getWorldPosition(_p).toArray());
        x0 = Math.min(x0, s[0]); y0 = Math.min(y0, s[1]); x1 = Math.max(x1, s[0]); y1 = Math.max(y1, s[1]);
      }
      const pad = 14; N.setCatHull([[x0 - pad, y0 - pad * 2], [x1 + pad, y0 - pad * 2], [x1 + pad, y1 + pad], [x0 - pad, y1 + pad]]);
    }
  }
  renderer.render(scene, camera);
  if (C.saved) { C.touched.forEach((bn, i) => bn.quaternion.copy(C.saved[i])); C.saved = null; }
  if (!reduce) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
