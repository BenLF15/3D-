import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { centroid, floorBounds, floorElevation, polygonArea, pointInPolygon, projectOnSegment, wallLength, wallSegments } from '../model/geometry';
import { useEditor } from '../model/store';
import type { Floor, Vec2 } from '../model/types';
import { applyWallCut, buildModel, type BuiltModel } from '../three/buildModel';
import { LAYER, SiteEnvironment, flatLayer, type PlacementInfo, type SurroundingsStatus } from '../three/environment';
import { DEFAULT_SITE, dateFor, dayOfYear } from '../geo/geo';
import { placeSite } from '../geo/place';
import { SunControl } from './SunControl';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Joystick, joystickInput } from './Joystick';
import { stairsAt } from '../model/stairs';
import { findEntrance } from '../model/entrance';
import { Cinema } from '../three/cinema';
import { Cat } from '../three/cat';
import { Atmosphere, type Weather } from '../three/atmosphere';
import { TreasureHunt, type HuntStar } from '../three/treasure';
import { sound } from '../fx/sound';

export type ViewPreset = 'persp' | 'top' | 'front' | 'side';
export type WallMode = 'auto' | 'full' | 'low';

/** Lets the export menu grab a screenshot of the current 3D view. */
export const viewerApi: { current: { screenshot(): string } | null } = { current: null };

const EYE = 1.65;
const RADIUS = 0.22;
const LOW_CUT = 1.1;
const AUTO_CUT = 0.45;

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  sun: THREE.DirectionalLight;
  ground: THREE.Mesh;
  model: BuiltModel | null;
  selBox: THREE.BoxHelper | null;
  dirty: boolean;
  /** Shadow map needs re-rendering (geometry or sun changed). Camera moves alone don't need it. */
  shadows: boolean;
  tween: { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; t0: number; dur: number } | null;
  walk: { pos: THREE.Vector3; yaw: number; pitch: number; target: THREE.Vector3 | null; floor: number; eyeY: number; onStairs: boolean; lastU: number };
  keys: Set<string>;
  env: SiteEnvironment;
  hemi: THREE.HemisphereLight;
  /** Kino-Grafik (null where the device can't do it). */
  fx: Cinema | null;
  cat: Cat;
  /** Camera flight around the building (angular speed, rad/s). */
  tour: { speed: number } | null;
  /** Walked distance (for head bob and footsteps). */
  stride: number;
  atmo: Atmosphere;
  hunt: TreasureHunt;
}

function cssVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Wall pieces that block walking (everything except door openings). */
function collisionSegments(p: Floor) {
  const out: { a: Vec2; b: Vec2; r: number }[] = [];
  for (const w of p.walls) {
    const L = wallLength(w);
    if (L < 0.01) continue;
    const dx = (w.b.x - w.a.x) / L;
    const dy = (w.b.y - w.a.y) / L;
    for (const s of wallSegments(w, p.openings)) {
      if (s.bottom > 1.0) continue; // lintel above an opening: walk under it
      out.push({ a: { x: w.a.x + dx * s.from, y: w.a.y + dy * s.from }, b: { x: w.a.x + dx * s.to, y: w.a.y + dy * s.to }, r: w.thickness / 2 });
    }
  }
  return out;
}

/** Picks a good starting point for the walkthrough: centre of the living room or largest room. */
function walkStart(p: Floor) {
  const rooms = [...p.rooms].sort((a, b) => polygonArea(b.points) - polygonArea(a.points));
  const r = rooms.find((x) => /wohn/i.test(x.name)) ?? rooms[0];
  if (!r) return { pos: new THREE.Vector3(0, EYE, 0), yaw: 0 };
  let c = centroid(r.points);
  if (!pointInPolygon(c, r.points)) c = r.points[0];
  // Look toward the far side of the room (longest extent from the centre).
  const far = r.points.reduce((best, q) => (Math.hypot(q.x - c.x, q.y - c.y) > Math.hypot(best.x - c.x, best.y - c.y) ? q : best), r.points[0]);
  const yaw = Math.atan2(-(far.x - c.x), -(far.y - c.y));
  return { pos: new THREE.Vector3(c.x, EYE, c.y), yaw };
}

export function Viewer3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<Ctx | null>(null);
  const project = useEditor((s) => s.project)!;
  const mode = useEditor((s) => s.mode);
  const selection = useEditor((s) => s.selection);
  const { dark } = useTheme();
  const [envStatus, setEnvStatus] = useState<SurroundingsStatus>('off');
  /** Flat inside a real building: walk starts in the hall, no garden. */
  const [inFlat, setInFlat] = useState(false);
  /** Ids of the flat's openings that are drawn as wall (they would look into the host building). */
  const [blind, setBlind] = useState('');
  const inFlatRef = useRef(false);
  const extraWalls = useRef<{ a: Vec2; b: Vec2; r: number }[]>([]);
  const [preset, setPreset] = useState<ViewPreset>('persp');
  const [wallMode, setWallMode] = useState<WallMode>('auto');
  const [room, setRoom] = useState<string | null>(null);
  const [hintVisible, setHintVisible] = useState(true);
  const wallModeRef = useRef(wallMode);
  wallModeRef.current = wallMode;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const projectRef = useRef(project);
  projectRef.current = project;
  const collRef = useRef(project.floors.map(collisionSegments));
  const fitPending = useRef(true);
  const floorIndex = useEditor((s) => s.floorIndex);
  const floorRef = useRef(floorIndex);
  floorRef.current = floorIndex;
  const [showAll, setShowAll] = useState(false);
  const showAllRef = useRef(showAll);
  showAllRef.current = showAll;
  const [walkFloor, setWalkFloor] = useState(0);
  // ---------- HomeStudio X extras ----------
  const pref = (k: string, d: boolean) => {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : v === '1';
    } catch {
      return d;
    }
  };
  const savePref = (k: string, v: boolean) => {
    try {
      localStorage.setItem(k, v ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  const [fxOn, setFxOn] = useState(() => pref('hsx.cinema', true));
  const fxRef = useRef(fxOn);
  fxRef.current = fxOn;
  const [catOn, setCatOn] = useState(() => pref('hsx.cat', true));
  const catRef = useRef(catOn);
  catRef.current = catOn;
  const [muted, setMuted] = useState(sound.muted);
  const [touring, setTouring] = useState(false);
  const [recording, setRecording] = useState<null | number>(null);
  /** Floor sound under the walker, from the room name. */
  const surfaceRef = useRef<'wood' | 'tiles' | 'outside'>('wood');
  const [weather, setWeatherState] = useState<Weather>(() => {
    try {
      const w = localStorage.getItem('hsx.weather');
      return w === 'rain' || w === 'snow' ? w : 'clear';
    } catch {
      return 'clear';
    }
  });
  const weatherRef = useRef(weather);
  weatherRef.current = weather;
  /** Star hunt progress (null: no hunt running). */
  const [hunt, setHunt] = useState<{ total: number; found: number; t0: number; time: number | null; best: number | null; record: boolean } | null>(null);
  const [huntHint, setHuntHint] = useState<string | null>(null);
  const huntEvents = useRef<{ pick(s: HuntStar, found: number, total: number): void; near(d: number, s: HuntStar | null): void }>({ pick() {}, near() {} });
  const pendingHunt = useRef(false);

  // ---------- one-time setup ----------
  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const mobile = matchMedia('(max-width: 860px)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // The scene is mostly static: re-render shadows only when something changed.
    renderer.shadowMap.autoUpdate = false;
    host.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', '3D-Ansicht der Wohnung');
    renderer.domElement.tabIndex = 0;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.75;

    const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2500);
    camera.position.set(10, 12, 14);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 1.5;
    controls.maxDistance = 120;
    controls.screenSpacePanning = false;

    const hemi = new THREE.HemisphereLight('#fff8ef', '#b9ae9f', 0.55);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff3e2', 2.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);

    const ground = new THREE.Mesh(new THREE.CircleGeometry(200, 64), new THREE.MeshStandardMaterial({ color: '#e9e3da', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    flatLayer(ground, LAYER.base);
    ground.receiveShadow = true;
    scene.add(ground);

    const ctx: Ctx = {
      renderer,
      scene,
      camera,
      controls,
      sun,
      ground,
      model: null,
      selBox: null,
      dirty: true,
      shadows: true,
      tween: null,
      walk: { pos: new THREE.Vector3(), yaw: 0, pitch: 0, target: null, floor: 0, eyeY: EYE, onStairs: false, lastU: 0 },
      keys: new Set(),
      env: new SiteEnvironment(
        scene,
        () => {
          if (ctxRef.current) ctxRef.current.dirty = ctxRef.current.shadows = true;
        },
        (s) => setEnvStatus(s),
        (info) => applyPlacement(info),
      ),
      hemi,
      fx: null,
      cat: new Cat(),
      tour: null,
      stride: 0,
      atmo: new Atmosphere(mobile),
      hunt: new TreasureHunt(),
    };
    try {
      ctx.fx = new Cinema(renderer, scene, camera);
    } catch {
      ctx.fx = null;
    }
    scene.add(ctx.cat.root, ctx.atmo.root, ctx.hunt.root);
    ctx.atmo.setWeather(weatherRef.current, camera.position);
    ctxRef.current = ctx;
    controls.addEventListener('change', () => (ctx.dirty = true));

    const resize = () => {
      const r = host.getBoundingClientRect();
      if (!r.width || !r.height) return;
      renderer.setSize(r.width, r.height, false);
      ctx.fx?.setSize(r.width, r.height);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
      ctx.dirty = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    viewerApi.current = {
      screenshot: () => {
        if (ctx.fx && fxRef.current) ctx.fx.render();
        else renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      },
    };

    // ----- walk input -----
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (modeRef.current !== 'walk') return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        ctx.keys.add(k);
        ctx.walk.target = null;
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => ctx.keys.delete(e.key.toLowerCase());
    const blur = () => ctx.keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);

    // Look-drag + tap handling on the canvas.
    let drag: { id: number; x: number; y: number; sx: number; sy: number; t: number } | null = null;
    const el = renderer.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const onDown = (e: PointerEvent) => {
      if (drag) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
      if (modeRef.current === 'walk') el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId || modeRef.current !== 'walk') return;
      const k = e.pointerType === 'touch' ? 0.006 : 0.004;
      ctx.walk.yaw -= (e.clientX - drag.x) * k;
      ctx.walk.pitch = Math.max(-1.2, Math.min(1.2, ctx.walk.pitch - (e.clientY - drag.y) * k));
      drag.x = e.clientX;
      drag.y = e.clientY;
      ctx.dirty = true;
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const tap = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6 && performance.now() - drag.t < 400;
      drag = null;
      if (!tap || !ctx.model) return;
      raycaster.setFromCamera(ndc(e), camera);
      if (modeRef.current === 'walk') {
        // Only the storey you stand on (and the one below, for walking down stairs) can be a target.
        const f = ctx.walk.floor;
        const hit = raycaster
          .intersectObjects(ctx.model.floors.filter((m) => m.userData.floor === f), false)
          .find((h) => h.object.visible);
        if (hit) ctx.walk.target = new THREE.Vector3(hit.point.x, 0, hit.point.z);
      } else {
        const hit = raycaster.intersectObjects(ctx.model.root.children, true).find((h) => h.object.visible);
        let o: THREE.Object3D | null = hit?.object ?? null;
        while (o && !o.userData?.kind) o = o.parent;
        const { select } = useEditor.getState();
        if (o?.userData.kind === 'furniture') select({ kind: 'furniture', id: o.userData.id });
        else if (o?.userData.kind === 'wall') select({ kind: 'wall', id: o.userData.id });
        else if (o?.userData.kind === 'opening') select({ kind: 'opening', id: o.userData.id });
        else if (o?.userData.kind === 'room') select({ kind: 'room', id: o.userData.id });
        else select(null);
      }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', () => (drag = null));

    // ----- render loop -----
    let raf = 0;
    let last = performance.now();
    let roomCheck = 0;
    const lastWalk = new THREE.Vector3();
    let bobAmp = 0;
    let slow = 0;
    const weatherCenter = new THREE.Vector3();

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const walking = modeRef.current === 'walk';

      if (walking) {
        const w = ctx.walk;
        const kk = ctx.keys;
        const fwd = (kk.has('w') || kk.has('arrowup') ? 1 : 0) - (kk.has('s') || kk.has('arrowdown') ? 1 : 0) + joystickInput.y;
        const strafe = (kk.has('d') ? 1 : 0) - (kk.has('a') ? 1 : 0) + joystickInput.x;
        const turn = (kk.has('arrowleft') ? 1 : 0) - (kk.has('arrowright') ? 1 : 0);
        w.yaw += turn * dt * 1.8;
        const speed = kk.has('shift') ? 3.2 : 1.6;
        const sin = Math.sin(w.yaw);
        const cos = Math.cos(w.yaw);
        let mx = (-sin * fwd + cos * strafe) * speed * dt;
        let mz = (-cos * fwd - sin * strafe) * speed * dt;
        if (w.target && !fwd && !strafe) {
          const dx = w.target.x - w.pos.x;
          const dz = w.target.z - w.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.05) w.target = null;
          else {
            const step = Math.min(d, 2.4 * dt);
            mx = (dx / d) * step;
            mz = (dz / d) * step;
          }
        }
        if (mx || mz || turn) {
          w.pos.x += mx;
          w.pos.z += mz;
          // Movement frame: stay on the plot (a little inside the hedge).
          const pl = plotRef.current;
          if (pl) {
            w.pos.x = Math.max(pl.minX + 0.6, Math.min(pl.maxX - 0.6, w.pos.x));
            w.pos.z = Math.max(pl.minY + 0.6, Math.min(pl.maxY - 0.6, w.pos.z));
          }
          // Collision: push out of walls (two passes for corners).
          for (let pass = 0; pass < 2; pass++) {
            for (const s of [...(collRef.current[w.floor] ?? []), ...extraWalls.current]) {
              const pr = projectOnSegment({ x: w.pos.x, y: w.pos.z }, s.a, s.b);
              const min = s.r + RADIUS;
              if (pr.distance < min) {
                const nx = pr.distance > 1e-6 ? (w.pos.x - pr.point.x) / pr.distance : 1;
                const nz = pr.distance > 1e-6 ? (w.pos.z - pr.point.y) / pr.distance : 0;
                w.pos.x = pr.point.x + nx * min;
                w.pos.z = pr.point.y + nz * min;
                if (w.target) w.target = null;
              }
            }
          }
          ctx.dirty = true;
        }
        // Stairs belong to the lower storey: standing on a flight raises the eye along it;
        // leaving the flight at the top puts you on the next storey.
        const P = projectRef.current;
        let fl = w.floor;
        let st = stairsAt(P.floors[fl], w.pos.x, w.pos.z);
        if (!st && fl > 0) {
          const below = stairsAt(P.floors[fl - 1], w.pos.x, w.pos.z);
          if (below) {
            fl -= 1;
            st = below;
          }
        }
        if (st) {
          w.lastU = st.u;
        } else if (w.onStairs && w.lastU > 0.85 && fl < P.floors.length - 1) {
          fl += 1;
        }
        w.onStairs = !!st;
        if (fl !== w.floor) {
          w.floor = fl;
          setWalkFloor(fl);
        }
        const base = floorElevation(P, w.floor);
        const targetY = base + (st ? st.u * st.rise : 0) + EYE;
        w.eyeY += (targetY - w.eyeY) * Math.min(1, dt * 12);
        if (Math.abs(targetY - w.eyeY) > 0.001) ctx.dirty = true;
        // Head bob and footsteps while walking.
        const moved = Math.hypot(w.pos.x - lastWalk.x, w.pos.z - lastWalk.z);
        lastWalk.set(w.pos.x, 0, w.pos.z);
        const STEP = 0.72;
        if (moved > 0 && moved < 1) {
          const before = Math.floor(ctx.stride / STEP);
          ctx.stride += moved;
          if (Math.floor(ctx.stride / STEP) !== before) sound.step(surfaceRef.current);
          bobAmp = Math.min(1, bobAmp + dt * 4);
        } else bobAmp = Math.max(0, bobAmp - dt * 3);
        const bob = Math.sin((ctx.stride / STEP) * Math.PI) ** 2 * 0.035 * bobAmp;
        camera.position.set(w.pos.x, w.eyeY - bob, w.pos.z);
        // Mia follows.
        const showCat = catRef.current;
        ctx.cat.root.visible = showCat;
        if (showCat) {
          const segs = [...(collRef.current[w.floor] ?? []), ...extraWalls.current];
          const pl = plotRef.current;
          const free = (x: number, z: number) =>
            (!pl || (x > pl.minX + 0.3 && x < pl.maxX - 0.3 && z > pl.minY + 0.3 && z < pl.maxY - 0.3)) &&
            segs.every((sg) => projectOnSegment({ x, y: z }, sg.a, sg.b).distance > sg.r + 0.14);
          ctx.cat.update(dt, w.pos, w.yaw, w.eyeY - EYE, now, free);
        }
        camera.rotation.set(w.pitch, w.yaw, 0, 'YXZ');
        // Star hunt.
        if (ctx.hunt.active) {
          ctx.hunt.root.visible = true;
          const res = ctx.hunt.update(dt, now, w.pos, w.floor, floorElevation(P, w.floor));
          for (const s of res.picked) huntEvents.current.pick(s, ctx.hunt.found, ctx.hunt.stars.length);
          if (now - roomCheck > 250) huntEvents.current.near(res.nearest, res.nearestStar);
        }
        if (now - roomCheck > 250) {
          roomCheck = now;
          const r = st ? null : P.floors[w.floor].rooms.find((q) => pointInPolygon({ x: w.pos.x, y: w.pos.z }, q.points));
          setRoom(st ? 'Treppe' : (r?.name ?? (w.floor === 0 ? (inFlatRef.current ? 'Hausflur' : 'Draußen') : null)));
          surfaceRef.current = !r && !st ? (inFlatRef.current ? 'tiles' : 'outside') : r && /bad|wc|dusche|küche|kueche|flur|diele/i.test(r.name) ? 'tiles' : 'wood';
        }
      } else {
        ctx.cat.root.visible = false;
        ctx.hunt.root.visible = false;
        if (ctx.tour && !ctx.tween) {
          // Camera flight: circle around the target, slowly rising and sinking.
          const t = ctx.controls.target;
          const off = camera.position.clone().sub(t);
          off.applyAxisAngle(new THREE.Vector3(0, 1, 0), ctx.tour.speed * dt);
          const r = Math.hypot(off.x, off.z);
          off.y += Math.sin(now * 0.00045) * r * 0.0016;
          camera.position.copy(t).add(off);
          ctx.controls.update();
          ctx.dirty = true;
        }
        if (ctx.tween) {
          const t = Math.min(1, (now - ctx.tween.t0) / ctx.tween.dur);
          const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          camera.position.lerpVectors(ctx.tween.from[0], ctx.tween.to[0], e);
          controls.target.lerpVectors(ctx.tween.from[1], ctx.tween.to[1], e);
          if (t >= 1) ctx.tween = null;
          ctx.dirty = true;
        }
        // Keep the orbit target on the plot.
        const pl = plotRef.current;
        if (pl) {
          controls.target.x = Math.max(pl.minX, Math.min(pl.maxX, controls.target.x));
          controls.target.z = Math.max(pl.minY, Math.min(pl.maxY, controls.target.z));
        }
        controls.update();
      }

      // A flat inside a real building: seen from the side the building stays whole (storeys
      // above in place, the flat's outer walls closed); looking in from above opens it.
      if (!walking && ctx.env.viewFrom(camera.position.y)) ctx.dirty = ctx.shadows = true;
      const closedFlat = !walking && ctx.env.closed;

      // Dollhouse wall cutting.
      if (ctx.model) {
        const wm = wallModeRef.current;
        const cam = camera.position;
        const c = ctx.model.center;
        const horiz = Math.hypot(cam.x - c.x, cam.z - c.z);
        const steep = Math.atan2(cam.y - c.y, horiz) > 1.2;
        const active = floorRef.current;
        for (const s of ctx.model.storeys) {
          const vis = walking || showAllRef.current || s.index <= active;
          if (s.group.visible !== vis) {
            s.group.visible = vis;
            ctx.dirty = ctx.shadows = true;
          }
        }
        for (const entry of ctx.model.walls) {
          let target = entry.wall.height;
          if (!walking && entry.floor === active) {
            if (wm === 'low') target = Math.min(target, LOW_CUT);
            else if (wm === 'auto' && !steep && !closedFlat) {
              let nx = entry.normal.x;
              let nz = entry.normal.y;
              if (nx * (entry.mid.x - c.x) + nz * (entry.mid.y - c.z) < 0) {
                nx = -nx;
                nz = -nz;
              }
              const faces = nx * (cam.x - entry.mid.x) + nz * (cam.z - entry.mid.y) > 0;
              const front = (entry.mid.x - c.x) * (cam.x - c.x) + (entry.mid.y - c.z) * (cam.z - c.z) > -0.5;
              if (faces && front) target = AUTO_CUT;
            }
          }
          if (Math.abs(entry.cut - target) > 0.002) {
            entry.cut += (target - entry.cut) * Math.min(1, dt * 10);
            if (Math.abs(entry.cut - target) < 0.004) entry.cut = target;
            applyWallCut(entry, entry.cut);
            ctx.dirty = ctx.shadows = true;
          }
        }
      }

      // Weather and fireflies.
      ctx.atmo.groundY = ctx.ground.position.y;
      // The weather box sits around what you look at (in orbit view: towards the target).
      ctx.atmo.update(dt, now, walking ? camera.position : weatherCenter.lerpVectors(camera.position, controls.target, 0.7));
      if (ctx.atmo.animating) ctx.dirty = true;

      if (ctx.selBox) ctx.selBox.update();
      if (ctx.dirty || walking) {
        if (ctx.shadows) {
          renderer.shadowMap.needsUpdate = true;
          ctx.shadows = false;
        }
        // Kino-Grafik; while walking only as long as the device keeps up.
        if (walking) slow = dt > 0.045 ? slow + dt : Math.max(0, slow - dt);
        else slow = 0;
        if (ctx.fx && fxRef.current && slow < 1.5) ctx.fx.render();
        else renderer.render(scene, camera);
        ctx.dirty = false;
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      controls.dispose();
      ctx.fx?.dispose();
      ctx.cat.dispose();
      ctx.atmo.dispose();
      ctx.hunt.dispose();
      sound.weather('clear');
      disposeModel(ctx.model);
      ctx.env.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      viewerApi.current = null;
      ctxRef.current = null;
    };
  }, []);

  // ---------- rebuild model on change ----------
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    collRef.current = project.floors.map(collisionSegments);
    const prevCuts = new Map(ctx.model?.walls.map((w) => [w.wall.id, w.cut]) ?? []);
    if (ctx.model) {
      ctx.scene.remove(ctx.model.root);
      disposeModel(ctx.model);
    }
    // A flat inside a real building: windows looking into the building are closed up.
    const shut = new Set(blind ? blind.split(',') : []);
    const shown = shut.size ? { ...project, floors: project.floors.map((f) => ({ ...f, openings: f.openings.filter((o) => !shut.has(o.id)) })) } : project;
    const model = buildModel(shown, dark);
    for (const e of model.walls) {
      const c = prevCuts.get(e.wall.id);
      if (c !== undefined) {
        e.cut = c;
        applyWallCut(e, c);
      }
    }
    ctx.model = model;
    model.ceilings.forEach((c) => (c.visible = modeRef.current === 'walk'));
    ctx.scene.add(model.root);

    // Sun follows the model so the shadow map stays tight.
    const r = model.radius;
    applyLighting();
    const sc = ctx.sun.shadow.camera;
    sc.left = sc.bottom = -r * 1.1;
    sc.right = sc.top = r * 1.1;
    sc.near = 0.5;
    sc.far = r * 6 + 30;
    sc.updateProjectionMatrix();

    if (fitPending.current) {
      fitPending.current = false;
      flyTo('persp', false);
    }
    ctx.dirty = ctx.shadows = true;
  }, [project, dark, blind]);

  // ---------- surroundings: map ground, neighbours, sky and sun ----------
  const site = project.site;
  const [sunDay, setSunDay] = useState(() => dayOfYear(new Date()));
  const [sunHour, setSunHour] = useState(() => {
    const d = new Date();
    return Math.round((d.getHours() + d.getMinutes() / 60) * 4) / 4;
  });
  const [sunOpen, setSunOpen] = useState(() => !matchMedia('(max-width: 860px)').matches);
  const sunRef = useRef({ day: sunDay, hour: sunHour });
  sunRef.current = { day: sunDay, hour: sunHour };
  const sunSite = site ?? DEFAULT_SITE;
  const plotRef = useRef<{ minX: number; minY: number; maxX: number; maxY: number } | null>(null);
  const [lightMode, setLightMode] = useState<'auto' | 'on' | 'off'>('auto');
  const lightModeRef = useRef(lightMode);
  lightModeRef.current = lightMode;

  function applyLighting() {
    const ctx = ctxRef.current;
    if (!ctx?.model) return;
    const model = ctx.model;
    const P = projectRef.current;
    // Without a location the sun is computed for the centre of Germany.
    const s = P.site ?? DEFAULT_SITE;
    const r = model.radius;
    {
      const d = dateFor(new Date().getFullYear(), Math.round(sunRef.current.day), sunRef.current.hour);
      const el = ctx.env.applySun(d, s, ctx.sun, model.center, r * 1.6 + 12);
      const day = Math.max(0, Math.min(1, (el + 3) / 15));
      const wx = weatherRef.current;
      // Clouds: rain dims the sun most, snow a little less (and brightens the sky light).
      const wf = wx === 'rain' ? 0.25 : wx === 'snow' ? 0.5 : 1;
      ctx.scene.background = null;
      ctx.sun.intensity = (el > 0 ? 2.4 * Math.min(1, el / 12) : 0) * wf;
      ctx.hemi.intensity = (0.12 + 0.5 * day) * (wx === 'clear' ? 1 : wx === 'snow' ? 1.25 : 0.85);
      ctx.scene.environmentIntensity = (0.15 + 0.6 * day) * (wx === 'rain' ? 0.65 : 1);
      ctx.renderer.toneMappingExposure = (0.75 + 0.3 * day) * (wx === 'rain' ? 0.88 : 1);
      const horizon = new THREE.Color().setHSL(0.58, 0.25 * day, 0.08 + 0.72 * day);
      if (wx !== 'clear') horizon.lerp(new THREE.Color().setHSL(0.6, 0.06, 0.1 + 0.55 * day), 0.7);
      ctx.scene.fog = wx === 'rain' ? new THREE.Fog(horizon, 25, 190) : wx === 'snow' ? new THREE.Fog(horizon, 30, 220) : new THREE.Fog(horizon, 140, 380);
      ctx.atmo.setNight(1 - day);
      (ctx.ground.material as THREE.MeshStandardMaterial).color = new THREE.Color(P.site && P.site.ground !== 'none' ? '#a3a596' : '#9aa38a').multiplyScalar(0.35 + 0.65 * day);

      // Interior: daylight through the windows follows the sun; room lights switch on at dusk.
      const mode = lightModeRef.current;
      const lampsOn = mode === 'on' ? 1 : mode === 'off' ? 0 : Math.max(0, Math.min(1, (6 - el) / 8));
      const daylight = Math.max(0, Math.min(1, (el + 2) / 22));
      const warm = new THREE.Color('#ffb877');
      const cool = new THREE.Color('#eef4ff');
      const winColor = warm.clone().lerp(cool, Math.max(0, Math.min(1, el / 20)));
      for (const l of model.lights) {
        if (l.kind === 'window') {
          l.light.intensity = l.base * daylight;
          l.light.color.copy(winColor);
        } else l.light.intensity = l.base * lampsOn;
        // Switched-off lights are removed from shading entirely (cheaper fragment shader).
        l.light.visible = l.light.intensity > 0.001;
      }
      model.fixtureMat.emissiveIntensity = 2.2 * lampsOn;
      ctx.fx?.setNight(1 - day);
    }
    ctx.dirty = ctx.shadows = true;
  }

  useEffect(() => {
    applyLighting();
  }, [site, sunDay, sunHour, lightMode, project.floors, dark, weather]);

  // Surroundings and the plot frame only change with the location or the building.
  const margin = project.settings.plotMargin ?? 10;
  const fence = project.settings.plotFence ?? true;
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const f0 = project.floors[0];
    const b = floorBounds(f0) ?? { minX: -4, minY: -4, maxX: 4, maxY: 4 };
    const origin = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    const plot = { minX: b.minX - margin, minY: b.minY - margin, maxX: b.maxX + margin, maxY: b.maxY + margin, fence };
    plotRef.current = plot;
    // The orbit camera stays around the plot.
    const diag = Math.hypot(plot.maxX - plot.minX, plot.maxY - plot.minY);
    ctx.controls.maxDistance = Math.max(25, diag * 1.4);
    void ctx.env.update(site, origin, f0.rooms.map((r) => r.points), plot, project.floors);
    updateCover();
  }, [site, project.floors, margin, fence]);

  /** Where rain and snow must not fall, and where fireflies may dance. */
  function updateCover() {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const P = projectRef.current;
    const flat = inFlatRef.current;
    const wb = plotRef.current;
    ctx.atmo.covered = (x, z) =>
      (flat && !!wb && x > wb.minX - 0.5 && x < wb.maxX + 0.5 && z > wb.minY - 0.5 && z < wb.maxY + 0.5) ||
      P.floors.some((f) => f.rooms.some((r) => pointInPolygon({ x, y: z }, r.points)));
    ctx.atmo.garden = flat ? null : wb;
    ctx.atmo.setWeather(weatherRef.current, ctx.camera.position);
  }

  // Locations set before the fitting into the surroundings existed are fitted once.
  useEffect(() => {
    if (!site || (site.v ?? 0) >= 5 || site.ground === 'none') return;
    let live = true;
    const base = { lat: site.lat, lon: site.lon, north: site.north, kind: site.kind };
    placeSite(project, base)
      .then(({ result }) => {
        if (!live) return;
        const cur = useEditor.getState().project?.site;
        // Only if nobody changed the location meanwhile.
        if (!cur || cur.lat !== base.lat || cur.lon !== base.lon) return;
        useEditor.getState().apply((d) => {
          if (d.site) Object.assign(d.site, result ? { lat: result.lat, lon: result.lon, north: result.north, mode: result.mode, level: result.level, hostLevels: result.hostLevels } : {}, { v: 5 });
        });
        if (result) useEditor.getState().showToast(result.mode === 'flat' ? 'Wohnung in ein Gebäude der Umgebung eingepasst' : result.mode === 'house' ? 'Haus in die Straße eingepasst' : 'Auf freier Fläche platziert');
      })
      .catch(() => {
        /* offline: try again next time */
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site?.lat, site?.lon, site?.v]);

  /** The surroundings decided where the property sits: walking frame, ground height, hall walls. */
  function applyPlacement(info: PlacementInfo) {
    const ctx = ctxRef.current;
    plotRef.current = info.walkBounds;
    extraWalls.current = info.walls.map((w) => ({ ...w, r: 0.05 }));
    const flat = info.mode === 'flat';
    inFlatRef.current = flat;
    setInFlat(flat);
    setBlind((info.blind ?? []).join(','));
    if (!ctx) return;
    const b = info.walkBounds;
    ctx.controls.maxDistance = Math.max(25, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) * 1.4);
    ctx.ground.position.y = info.offsetY - 0.01;
    ctx.dirty = ctx.shadows = true;
    updateCover();
  }

  // ---------- selection outline ----------
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx?.model) return;
    if (ctx.selBox) {
      ctx.scene.remove(ctx.selBox);
      ctx.selBox.dispose();
      ctx.selBox = null;
    }
    if (selection?.kind === 'furniture' && mode === '3d') {
      const g = ctx.model.furniture.find((f) => f.userData.id === selection.id);
      if (g) {
        ctx.selBox = new THREE.BoxHelper(g, cssVar('--select', '#2f6fd6'));
        ctx.scene.add(ctx.selBox);
      }
    }
    ctx.dirty = true;
  }, [selection, project, mode]);

  // ---------- mode switch ----------
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.env.setWalking(mode === 'walk');
    if (mode === 'walk') {
      ctx.controls.enabled = false;
      ctx.tween = null;
      if (!enterAtFrontDoor()) {
        enterFloor(floorRef.current);
        ctx.walk.pitch = -0.05;
      }
      ctx.camera.fov = 70;
      ctx.camera.updateProjectionMatrix();
      ctx.model?.ceilings.forEach((c) => (c.visible = true));
      ctx.shadows = true;
      setHintVisible(true);
      const hide = () => setHintVisible(false);
      const t = setTimeout(hide, 9000);
      const el = ctx.renderer.domElement;
      el.addEventListener('pointerdown', hide, { once: true });
      window.addEventListener('keydown', hide, { once: true });
      return () => {
        clearTimeout(t);
        el.removeEventListener('pointerdown', hide);
        window.removeEventListener('keydown', hide);
      };
    } else {
      ctx.controls.enabled = true;
      ctx.camera.fov = 50;
      ctx.camera.updateProjectionMatrix();
      ctx.model?.ceilings.forEach((c) => (c.visible = false));
      ctx.shadows = true;
      ctx.keys.clear();
      setRoom(null);
      flyTo(preset, false);
    }
  }, [mode]);

  // Switching storeys in the 3D view re-aims the camera at that storey.
  const firstFloorRun = useRef(true);
  useEffect(() => {
    if (firstFloorRun.current) {
      firstFloorRun.current = false;
      return;
    }
    if (modeRef.current === '3d') flyTo(preset);
  }, [floorIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modeRef.current === 'walk') useEditor.getState().setMode('3d');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Places the walker outside, a few steps in front of the front door, looking at it. */
  function enterAtFrontDoor(): boolean {
    const ctx = ctxRef.current;
    if (!ctx) return false;
    const P = projectRef.current;
    const e = findEntrance(P.floors[0]);
    if (!e) return false;
    // In a flat the hall in front of the door is narrow; in front of a house a few steps away.
    const d = inFlatRef.current ? 1.2 : 4.5;
    ctx.walk.pos.set(e.door.x + e.out.x * d, EYE, e.door.y + e.out.y * d);
    ctx.walk.yaw = Math.atan2(e.out.x, e.out.y);
    ctx.walk.pitch = -0.04;
    ctx.walk.target = null;
    ctx.walk.floor = 0;
    ctx.walk.onStairs = false;
    ctx.walk.eyeY = EYE;
    setWalkFloor(0);
    ctx.dirty = true;
    return true;
  }

  /** Places the walker in the main room of storey `fi`. */
  function enterFloor(fi: number) {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const P = projectRef.current;
    const i = Math.max(0, Math.min(P.floors.length - 1, fi));
    const s = walkStart(P.floors[i]);
    ctx.walk.pos.copy(s.pos);
    ctx.walk.yaw = s.yaw;
    ctx.walk.target = null;
    ctx.walk.floor = i;
    ctx.walk.onStairs = false;
    ctx.walk.eyeY = floorElevation(P, i) + EYE;
    setWalkFloor(i);
    ctx.dirty = true;
  }

  function flyTo(p: ViewPreset, animate = true) {
    const ctx = ctxRef.current;
    if (!ctx?.model) return;
    setPreset(p);
    const { center, radius } = ctx.model;
    const cam = ctx.camera;
    const dirs: Record<ViewPreset, THREE.Vector3> = {
      persp: new THREE.Vector3(0.55, 0.95, 1.0),
      top: new THREE.Vector3(0, 1, 0.001),
      front: new THREE.Vector3(0, 0.42, 1),
      side: new THREE.Vector3(1, 0.42, 0),
    };
    const dir = dirs[p].normalize();
    const vfov = (cam.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
    const fitR = radius * (cam.aspect < 1 ? 1.08 : 0.92);
    const dist = Math.max(fitR / Math.sin(vfov / 2), fitR / Math.sin(hfov / 2));
    const target = new THREE.Vector3(center.x, floorElevation(projectRef.current, floorRef.current) + 0.6, center.z);
    const pos = target.clone().add(dir.multiplyScalar(dist));
    if (animate) {
      ctx.tween = { from: [cam.position.clone(), ctx.controls.target.clone()], to: [pos, target], t0: performance.now(), dur: 650 };
    } else {
      cam.position.copy(pos);
      ctx.controls.target.copy(target);
      ctx.controls.update();
    }
    ctx.dirty = true;
  }

  // ---------- HomeStudio X: camera flight, video, toggles ----------
  const [video, setVideo] = useState<{ url: string; file: File } | null>(null);

  function setTour(on: boolean, speed = (Math.PI * 2) / 24) {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.tour = on ? { speed } : null;
    setTouring(on);
    ctx.dirty = true;
  }

  async function recordVideo() {
    const ctx = ctxRef.current;
    if (!ctx || recording !== null) return;
    const canvas = ctx.renderer.domElement as HTMLCanvasElement & { captureStream?: (fps: number) => MediaStream };
    if (!canvas.captureStream || typeof MediaRecorder === 'undefined') {
      alert('Videoaufnahme wird von diesem Browser nicht unterstützt.');
      return;
    }
    const stream = canvas.captureStream(30);
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const SECONDS = 12;
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setTour(false);
      setRecording(null);
      const type = rec.mimeType || mime || 'video/webm';
      const blob = new Blob(chunks, { type });
      const name = `${(project.name || 'Rundflug').replace(/[^\wäöüÄÖÜß -]+/g, '').trim() || 'Rundflug'} – Rundflug.${type.includes('mp4') ? 'mp4' : 'webm'}`;
      setVideo({ url: URL.createObjectURL(blob), file: new File([blob], name, { type }) });
    };
    setTour(true, (Math.PI * 2) / SECONDS);
    rec.start(250);
    setRecording(SECONDS);
    for (let i = SECONDS - 1; i >= 0; i--) {
      await new Promise((r) => setTimeout(r, 1000));
      setRecording(i);
    }
    rec.stop();
  }

  async function shareVideo() {
    if (!video) return;
    try {
      if (navigator.canShare?.({ files: [video.file] })) await navigator.share({ files: [video.file], title: video.file.name });
      else throw new Error('no share');
    } catch {
      const a = document.createElement('a');
      a.href = video.url;
      a.download = video.file.name;
      a.click();
    }
  }

  // Touching the view ends a camera flight (but not a recording).
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const stop = () => {
      if (ctx.tour && recording === null) setTour(false);
    };
    ctx.controls.addEventListener('start', stop);
    return () => ctx.controls.removeEventListener('start', stop);
  }, [recording]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (mode === 'walk') {
      setTour(false);
      ctx.cat.reset();
      sound.unlock();
    }
  }, [mode]);

  // ---------- weather ----------
  function setWeather(w: Weather) {
    setWeatherState(w);
    try {
      localStorage.setItem('hsx.weather', w);
    } catch {
      /* ignore */
    }
    const ctx = ctxRef.current;
    if (ctx) {
      ctx.atmo.setWeather(w, ctx.camera.position);
      ctx.dirty = true;
    }
    sound.weather(w);
  }

  // ---------- star hunt ----------
  const huntBest = () => {
    try {
      const v = Number(localStorage.getItem(`hsx.hunt.${project.id}`));
      return v > 0 ? v : null;
    } catch {
      return null;
    }
  };

  function startHunt() {
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (modeRef.current !== 'walk') {
      pendingHunt.current = true;
      useEditor.getState().setMode('walk');
      return;
    }
    sound.unlock();
    const n = ctx.hunt.start(projectRef.current, inFlatRef.current ? null : plotRef.current);
    if (!n) {
      useEditor.getState().showToast('Für die Schatzsuche braucht es mindestens einen Raum.');
      return;
    }
    setHunt({ total: n, found: 0, t0: performance.now(), time: null, best: huntBest(), record: false });
    setHuntHint(`Finde alle ${n} Sterne! Mia hilft beim Suchen.`);
    sound.chime(0);
  }

  function stopHunt() {
    ctxRef.current?.hunt.clear();
    setHunt(null);
    setHuntHint(null);
  }

  const hintUntil = useRef(0);
  huntEvents.current = {
    pick(_s, found, total) {
      sound.chime(found);
      if (found < total) {
        setHunt((h) => (h ? { ...h, found } : h));
        setHuntHint(found === total - 1 ? 'Nur noch einer!' : `Stern ${found} von ${total}!`);
        hintUntil.current = performance.now() + 1800;
        return;
      }
      setHunt((h) => {
        if (!h) return h;
        const time = (performance.now() - h.t0) / 1000;
        const record = h.best === null || time < h.best;
        if (record) {
          try {
            localStorage.setItem(`hsx.hunt.${project.id}`, String(time));
          } catch {
            /* ignore */
          }
        }
        return { ...h, found, time, record };
      });
      setTimeout(() => sound.fanfare(), 250);
      setHuntHint(null);
    },
    near(d, star) {
      if (performance.now() < hintUntil.current) return;
      if (star && !star.sniffed && d < 2.6) {
        star.sniffed = true;
        if (catRef.current) {
          sound.meow();
          setHuntHint('🐈 Mia schnuppert … hier ist ein Stern ganz nah!');
          hintUntil.current = performance.now() + 2600;
          return;
        }
      }
      setHuntHint(!isFinite(d) ? 'Auf dieser Etage ist alles gefunden – probier eine andere!' : d < 2.5 ? '🔥 Heiß!' : d < 5 ? '♨️ Warm' : d < 9 ? '🌤️ Lauwarm' : '❄️ Kalt');
    },
  };

  // Hunt clock.
  const [, setClock] = useState(0);
  useEffect(() => {
    if (!hunt || hunt.time !== null) return;
    const id = setInterval(() => setClock((c) => c + 1), 500);
    return () => clearInterval(id);
  }, [hunt]);

  // A hunt only lives in the walkthrough; one started from the 3D view begins on arrival.
  useEffect(() => {
    if (mode === 'walk') {
      if (pendingHunt.current) {
        pendingHunt.current = false;
        setTimeout(startHunt, 400);
      }
    } else if (hunt) stopHunt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

  const lampsLit = lightMode === 'on' || (lightMode === 'auto' && (sunHour < 7.5 || sunHour > 18.5));

  const walking = mode === 'walk';

  return (
    <>
      <div ref={hostRef} className="three-host" />
      {site && (
        <>
          <div className={`attribution ${walking ? 'top' : ''}`} role="status">
            {envStatus === 'loading' && <span>Echte Umgebung wird geladen … · </span>}
            {envStatus === 'empty' && <span>Keine Kartendaten an diesem Ort · </span>}
            {envStatus === 'error' && (
              <span>
                Umgebung nicht erreichbar ·{' '}
                <button className="link-btn" onClick={() => ctxRef.current?.env.retry()}>
                  Erneut versuchen
                </button>{' '}
                ·{' '}
              </span>
            )}
            {site.ground !== 'none' && 'Umgebung © OpenStreetMap-Mitwirkende'}
          </div>
        </>
      )}
      <SunControl
        day={sunDay}
        hour={sunHour}
        onDay={setSunDay}
        onHour={setSunHour}
        lat={sunSite.lat}
        lon={sunSite.lon}
        approximate={!site}
        open={sunOpen}
        onOpen={setSunOpen}
        lightMode={lightMode}
        onLightMode={setLightMode}
        weather={weather}
        onWeather={setWeather}
        compact={walking}
      />
      {!walking && (
        <>
          <div className="stage-float float-bottom" role="toolbar" aria-label="Kamera">
            {(
              [
                ['persp', 'Perspektive'],
                ['top', 'Draufsicht'],
                ['front', 'Vorne'],
                ['side', 'Seite'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className="chip" aria-pressed={preset === k} onClick={() => flyTo(k)}>
                {l}
              </button>
            ))}
            <span className="vsep" />
            <button
              className="chip"
              title="Wanddarstellung wechseln"
              onClick={() => setWallMode(wallMode === 'auto' ? 'low' : wallMode === 'low' ? 'full' : 'auto')}>
              <Icon name="layers" size={15} />
              {wallMode === 'auto' ? 'Puppenhaus' : wallMode === 'low' ? 'Schnitt' : 'Wände voll'}
            </button>
            <span className="vsep" />
            {ctxRef.current?.fx !== null && (
              <button
                className="chip x-chip"
                aria-pressed={fxOn}
                title="Kino-Grafik: weiche Schatten in Ecken, Leuchten, glatte Kanten"
                onClick={() => {
                  setFxOn(!fxOn);
                  savePref('hsx.cinema', !fxOn);
                  if (ctxRef.current) ctxRef.current.dirty = true;
                }}>
                <Icon name="sparkle" size={15} /> Kino
              </button>
            )}
            <button className="chip x-chip" aria-pressed={touring} disabled={recording !== null} onClick={() => setTour(!touring)} title="Automatische Kamerafahrt um das Gebäude">
              <Icon name={touring ? 'pause' : 'play'} size={15} /> Kamerafahrt
            </button>
            <button className={`chip x-chip ${recording !== null ? 'rec' : ''}`} disabled={recording !== null} onClick={() => void recordVideo()} title="12 Sekunden Rundflug als Video aufnehmen">
              <Icon name="camera" size={15} /> {recording !== null ? `Aufnahme … ${recording}` : 'Video'}
            </button>
            <button className="chip x-chip x-hunt-chip" onClick={startHunt} title="Sterne in der Wohnung suchen – auf Zeit">
              ⭐ Schatzsuche
            </button>
            {project.floors.length > 1 && (
              <button className="chip" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)} title="Obere Etagen ein- oder ausblenden">
                {showAll ? 'Obere Etagen: an' : 'Obere Etagen: aus'}
              </button>
            )}
          </div>
        </>
      )}
      {walking && (
        <>
          {hintVisible && <div className="hint">Ziehen zum Umsehen · WASD oder Joystick · Auf den Boden tippen, um hinzulaufen</div>}
          {room && <div className="room-toast" aria-live="polite">{room}</div>}
          <Joystick />
          {hunt && hunt.time === null && (
            <div className="x-hunt" aria-live="polite">
              <div className="x-hunt-row">
                <span className="x-hunt-stars">
                  {Array.from({ length: hunt.total }, (_, i) => (
                    <span key={i} className={i < hunt.found ? 'on' : ''}>
                      ★
                    </span>
                  ))}
                </span>
                <b>
                  {hunt.found}/{hunt.total}
                </b>
                <span className="x-hunt-time">{clock((performance.now() - hunt.t0) / 1000)}</span>
              </div>
              {huntHint && <div className="x-hunt-hint">{huntHint}</div>}
            </div>
          )}
          {hunt && hunt.time !== null && (
            <>
              <Confetti />
              <div className="x-win" role="dialog" aria-label="Schatzsuche geschafft">
                <div className="x-win-trophy">🏆</div>
                <h2>Alle {hunt.total} Sterne gefunden!</h2>
                <p className="x-win-time">{clock(hunt.time)}</p>
                <p className="muted">{hunt.record ? (hunt.best === null ? 'Erste Bestzeit aufgestellt!' : `Neuer Rekord! Vorher ${clock(hunt.best)}`) : `Bestzeit: ${clock(hunt.best ?? 0)}`}</p>
                <div className="x-win-actions">
                  <button className="btn primary" onClick={startHunt}>
                    <Icon name="play" size={16} /> Nochmal
                  </button>
                  <button className="btn" onClick={stopHunt}>
                    Fertig
                  </button>
                </div>
              </div>
            </>
          )}
          <div className="walk-actions">
            {project.floors.length > 1 && (
              <>
                <button className="btn" disabled={walkFloor >= project.floors.length - 1} onClick={() => enterFloor(walkFloor + 1)}>
                  <Icon name="up" size={16} /> Etage hoch
                </button>
                <button className="btn" disabled={walkFloor <= 0} onClick={() => enterFloor(walkFloor - 1)}>
                  <Icon name="down" size={16} /> Etage runter
                </button>
              </>
            )}
            <button className={`btn x-toggle ${hunt ? '' : 'x-hunt-btn'}`} aria-pressed={!!hunt} onClick={() => (hunt ? stopHunt() : startHunt())}>
              ⭐ {hunt ? 'Suche beenden' : 'Schatzsuche'}
            </button>
            <button
              className="btn x-toggle"
              aria-pressed={lampsLit}
              onClick={() => {
                sound.click();
                setLightMode(lampsLit ? 'off' : 'on');
              }}>
              <Icon name={lampsLit ? 'sun' : 'moon'} size={16} /> Licht {lampsLit ? 'aus' : 'an'}
            </button>
            <button
              className="btn x-toggle"
              aria-pressed={catOn}
              onClick={() => {
                setCatOn(!catOn);
                savePref('hsx.cat', !catOn);
                if (!catOn) {
                  ctxRef.current?.cat.reset();
                  sound.meow();
                }
              }}>
              🐈 {catOn ? 'Mia ist dabei' : 'Mia mitnehmen'}
            </button>
            <button
              className="btn icon x-toggle"
              aria-pressed={!muted}
              aria-label={muted ? 'Ton an' : 'Ton aus'}
              title={muted ? 'Ton an' : 'Ton aus'}
              onClick={() => {
                sound.setMuted(!muted);
                setMuted(!muted);
                if (muted) sound.unlock();
              }}>
              {muted ? '🔇' : '🔊'}
            </button>
            <button className="btn" onClick={() => enterAtFrontDoor() || enterFloor(0)}>
              <Icon name="door" size={16} /> {inFlat ? 'Zur Wohnungstür' : 'Zur Haustür'}
            </button>
            <button className="btn primary" onClick={() => useEditor.getState().setMode('3d')}>
              <Icon name="close" size={16} /> Begehung beenden
            </button>
          </div>
        </>
      )}
      {video && (
        <div className="x-video" role="dialog" aria-label="Rundflug-Video">
          <video src={video.url} autoPlay loop muted playsInline />
          <div className="x-video-actions">
            <button className="btn primary" onClick={() => void shareVideo()}>
              <Icon name="download" size={16} /> Teilen / Speichern
            </button>
            <button
              className="btn"
              onClick={() => {
                URL.revokeObjectURL(video.url);
                setVideo(null);
              }}>
              <Icon name="close" size={16} /> Schließen
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function disposeModel(m: BuiltModel | null) {
  if (!m) return;
  m.root.traverse((o) => {
    if (o instanceof THREE.Mesh && (o.geometry instanceof THREE.ShapeGeometry || o.geometry instanceof THREE.ExtrudeGeometry)) o.geometry.dispose();
  });
  m.fixtureMat.dispose();
}

const CONFETTI_COLORS = ['#8f7bff', '#3fd6f0', '#ffc531', '#ff6b8b', '#7ee081', '#ffffff'];

/** A short burst of confetti (pure CSS). */
function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 90 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        dur: 2.2 + Math.random() * 1.6,
        rot: Math.random() * 720 - 360,
        drift: Math.random() * 160 - 80,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        w: 6 + Math.random() * 6,
      })),
    [],
  );
  return (
    <div className="x-confetti" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          style={
            {
              left: `${p.left}%`,
              width: p.w,
              height: p.w * 0.45,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.dur}s`,
              '--rot': `${p.rot}deg`,
              '--drift': `${p.drift}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
