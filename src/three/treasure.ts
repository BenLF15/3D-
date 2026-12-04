import * as THREE from 'three';
import { floorElevation, pointInPolygon, projectOnSegment, signedArea } from '../model/geometry';
import { stairsAt } from '../model/stairs';
import type { Floor, Project, Vec2 } from '../model/types';

export interface HuntStar {
  mesh: THREE.Group;
  floor: number;
  x: number;
  z: number;
  found: boolean;
  /** Seconds since being picked up (for the fly-away animation), -1 while waiting. */
  gone: number;
  sniffed: boolean;
}

function starShape(outer = 0.17, inner = 0.075) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i) s.lineTo(x, y);
    else s.moveTo(x, y);
  }
  s.closePath();
  return s;
}

function edgeDistance(p: Vec2, pts: Vec2[]) {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) d = Math.min(d, projectOnSegment(p, pts[i], pts[(i + 1) % pts.length]).distance);
  return d;
}

/** A random spot inside a polygon, away from its walls (null if the room is too small). */
function spotIn(pts: Vec2[], clearance: number, ok: (p: Vec2) => boolean = () => true): Vec2 | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  for (let i = 0; i < 60; i++) {
    const p = { x: minX + Math.random() * (maxX - minX), y: minY + Math.random() * (maxY - minY) };
    if (pointInPolygon(p, pts) && edgeDistance(p, pts) > clearance && ok(p)) return p;
  }
  return null;
}

/**
 * Star hunt for the walkthrough: golden stars hidden in the rooms (and the garden),
 * picked up by walking through them.
 */
export class TreasureHunt {
  readonly root = new THREE.Group();
  stars: HuntStar[] = [];
  private geo: THREE.ExtrudeGeometry;
  private mat: THREE.MeshStandardMaterial;
  private haloMat: THREE.SpriteMaterial;

  constructor() {
    this.geo = new THREE.ExtrudeGeometry(starShape(), { depth: 0.045, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2 });
    this.geo.center();
    this.mat = new THREE.MeshStandardMaterial({ color: '#ffc531', emissive: '#ffa200', emissiveIntensity: 1.4, metalness: 0.35, roughness: 0.3 });
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,215,90,0.85)');
    gr.addColorStop(1, 'rgba(255,180,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.haloMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.root.visible = false;
  }

  get active() {
    return this.stars.length > 0;
  }
  get found() {
    return this.stars.filter((s) => s.found).length;
  }

  clear() {
    for (const s of this.stars) this.root.remove(s.mesh);
    this.stars = [];
    this.root.visible = false;
  }

  /**
   * Hide stars: one in every room big enough (largest rooms first), plus a few in the
   * garden when there is one. Returns the number of stars.
   */
  start(p: Project, garden: { minX: number; minY: number; maxX: number; maxY: number } | null, max = 8) {
    this.clear();
    const rooms = p.floors
      .flatMap((f, fi) => f.rooms.map((r) => ({ r, fi, area: Math.abs(signedArea(r.points)) })))
      .filter((q) => q.area >= 2.5)
      .sort(() => Math.random() - 0.5)
      .slice(0, garden ? max - 2 : max);
    const spots: { floor: number; p: Vec2 }[] = [];
    // Keep clear of stairs (this storey's flights and the ones arriving from below).
    const nearStairs = (f: Floor | undefined, v: Vec2) => !!f && [-0.9, 0, 0.9].some((dx) => [-0.9, 0, 0.9].some((dy) => stairsAt(f, v.x + dx, v.y + dy)));
    for (const q of rooms) {
      const free = (v: Vec2) => !nearStairs(p.floors[q.fi], v) && !nearStairs(p.floors[q.fi - 1], v);
      const s = spotIn(q.r.points, 0.45, free) ?? spotIn(q.r.points, 0.25, free);
      if (s) spots.push({ floor: q.fi, p: s });
    }
    if (garden) {
      const inside = (v: Vec2) => p.floors[0].rooms.some((r) => pointInPolygon(v, r.points));
      for (let n = 0; n < 2 && spots.length < max; n++) {
        for (let i = 0; i < 30; i++) {
          const v = { x: garden.minX + 1 + Math.random() * Math.max(0, garden.maxX - garden.minX - 2), y: garden.minY + 1 + Math.random() * Math.max(0, garden.maxY - garden.minY - 2) };
          const near = p.floors[0].rooms.some((r) => edgeDistance(v, r.points) < 1.2);
          if (!inside(v) && !near) {
            spots.push({ floor: 0, p: v });
            break;
          }
        }
      }
    }
    for (const s of spots) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(this.geo, this.mat);
      m.castShadow = true;
      const halo = new THREE.Sprite(this.haloMat);
      halo.scale.setScalar(0.75);
      g.add(halo, m);
      g.position.set(s.p.x, floorElevation(p, s.floor) + 1.05, s.p.y);
      this.root.add(g);
      this.stars.push({ mesh: g, floor: s.floor, x: s.p.x, z: s.p.y, found: false, gone: -1, sniffed: false });
    }
    this.root.visible = this.stars.length > 0;
    return this.stars.length;
  }

  /**
   * Spin the stars, pick up the ones the walker reaches. Returns the stars picked up now
   * and the distance to the nearest one still hidden on the walker's floor.
   */
  update(dt: number, now: number, pos: THREE.Vector3, floor: number, baseY: number) {
    const picked: HuntStar[] = [];
    let nearest = Infinity;
    let nearestStar: HuntStar | null = null;
    const t = now * 0.001;
    for (const s of this.stars) {
      const m = s.mesh;
      if (s.found) {
        if (s.gone >= 0) {
          s.gone += dt;
          const k = s.gone / 0.6;
          m.position.y = baseY + 1.05 + k * 1.2;
          m.scale.setScalar(Math.max(0.001, 1 + k * 0.8) * (1 - k));
          m.rotation.y += dt * 18;
          if (k >= 1) {
            m.visible = false;
            s.gone = -1;
          }
        }
        continue;
      }
      m.rotation.y = t * 1.6 + s.x;
      m.children[1].position.y = Math.sin(t * 2.2 + s.z) * 0.06;
      if (s.floor !== floor) continue;
      const d = Math.hypot(pos.x - s.x, pos.z - s.z);
      if (d < 0.7) {
        s.found = true;
        s.gone = 0;
        picked.push(s);
      } else if (d < nearest) {
        nearest = d;
        nearestStar = s;
      }
    }
    return { picked, nearest, nearestStar };
  }

  dispose() {
    this.clear();
    this.geo.dispose();
    this.mat.dispose();
    this.haloMat.map?.dispose();
    this.haloMat.dispose();
  }
}
