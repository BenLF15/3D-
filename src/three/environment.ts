import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { enToPlan, loadGround, loadNeighbors, planDir, planToEn, sunPosition, type GroundKind } from '../geo/geo';
import { pointInPolygon } from '../model/geometry';
import type { Site, Vec2 } from '../model/types';

/** Map ground, neighbouring buildings and a physically based sky around the building. */
export class SiteEnvironment {
  readonly sky = new Sky();
  ground: THREE.Mesh | null = null;
  neighbors = new THREE.Group();
  private groundKey = '';
  private neighborKey = '';
  private token = 0;

  constructor(private scene: THREE.Scene, private onChange: () => void) {
    this.sky.scale.setScalar(1000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 5;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = 0.25;
    scene.add(this.sky, this.neighbors);
  }

  /**
   * Updates ground and neighbours for a site. `origin` is the plan point that sits on the site
   * coordinates; `house` lists points inside the building so its own OSM outline is skipped.
   */
  async update(site: Site | undefined, origin: Vec2, house: Vec2[][]) {
    const t = ++this.token;
    // The sky (and sun) are always shown; only ground and neighbours need a location.
    this.sky.visible = true;
    const gKey = site && site.ground !== 'none' ? `${site.lat},${site.lon},${site.north},${site.ground},${origin.x},${origin.y}` : '';
    if (gKey !== this.groundKey) {
      this.groundKey = gKey;
      this.disposeGround();
      if (site && site.ground !== 'none') {
        try {
          const img = await loadGround(site, site.ground as GroundKind);
          if (t !== this.token) return;
          if (img.loaded > 0) this.buildGround(img, site, origin);
        } catch {
          /* offline: plain ground stays */
        }
      }
    }
    const nKey = site?.neighbors ? `${site.lat},${site.lon},${site.north},${origin.x},${origin.y},${house.length}` : '';
    if (nKey !== this.neighborKey) {
      this.neighborKey = nKey;
      this.clearNeighbors();
      if (site?.neighbors) {
        try {
          const list = await loadNeighbors(site);
          if (t !== this.token) return;
          this.buildNeighbors(list, site, origin, house);
        } catch {
          /* service unavailable: no neighbours */
        }
      }
    }
    this.onChange();
  }

  private buildGround(img: Awaited<ReturnType<typeof loadGround>>, site: Site, origin: Vec2) {
    const tex = new THREE.CanvasTexture(img.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const W = img.canvas.width;
    const H = img.canvas.height;
    // Keep the rotated square inside the mosaic.
    const size = W * img.mpp * 0.68;
    const geo = new THREE.PlaneGeometry(size, size, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const p = { x: origin.x + pos.getX(i), y: origin.y + pos.getZ(i) };
      const en = planToEn(p, site, origin);
      const px = img.cx + en.east / img.mpp;
      const py = img.cy - en.north / img.mpp;
      uv.setXY(i, px / W, 1 - py / H);
    }
    uv.needsUpdate = true;
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }));
    m.position.set(origin.x, -0.004, origin.y);
    m.receiveShadow = true;
    this.ground = m;
    this.scene.add(m);
  }

  private buildNeighbors(list: Awaited<ReturnType<typeof loadNeighbors>>, site: Site, origin: Vec2, house: Vec2[][]) {
    const mat = new THREE.MeshStandardMaterial({ color: '#d9d3ca', roughness: 0.95 });
    const roof = new THREE.MeshStandardMaterial({ color: '#a99f94', roughness: 0.9 });
    for (const nb of list) {
      const pts = nb.en.map((p) => enToPlan(p.east, p.north, site, origin));
      // Skip the building's own outline (and anything overlapping it).
      if (house.some((poly) => poly.some((q) => pointInPolygon(q, pts))) || pointInPolygon(origin, pts)) continue;
      const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.y)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: nb.height, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, [roof, mat]);
      m.castShadow = true;
      m.receiveShadow = true;
      this.neighbors.add(m);
    }
  }

  /** Points the sun light (and sky) for a moment in time; returns the elevation in degrees. */
  applySun(date: Date, site: Site, sun: THREE.DirectionalLight, center: THREE.Vector3, dist: number): number {
    const { azimuth, elevation } = sunPosition(date, site.lat, site.lon);
    const d = planDir(azimuth, site.north);
    const e = (Math.max(elevation, -6) * Math.PI) / 180;
    const dir = new THREE.Vector3(d.x * Math.cos(e), Math.sin(e), d.y * Math.cos(e)).normalize();
    sun.position.copy(center).addScaledVector(dir, dist);
    sun.target.position.copy(center);
    this.sky.material.uniforms.sunPosition.value.copy(dir).multiplyScalar(450000);
    return elevation;
  }

  private disposeGround() {
    if (!this.ground) return;
    this.scene.remove(this.ground);
    this.ground.geometry.dispose();
    const m = this.ground.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.dispose();
    this.ground = null;
  }

  private clearNeighbors() {
    for (const c of [...this.neighbors.children]) {
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      this.neighbors.remove(m);
    }
  }

  dispose() {
    this.disposeGround();
    this.clearNeighbors();
    this.scene.remove(this.sky, this.neighbors);
    this.sky.geometry.dispose();
    this.sky.material.dispose();
  }
}
