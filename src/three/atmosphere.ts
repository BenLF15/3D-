import * as THREE from 'three';

export type Weather = 'clear' | 'rain' | 'snow';

const HALF = 28; // half size of the weather box around the camera (m)
const TOP = 26; // height of the weather box (m)

function softDot(inner: string, outer: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.35, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const wrap = (v: number, c: number) => c + ((((v - c + HALF) % (2 * HALF)) + 2 * HALF) % (2 * HALF)) - HALF;

/**
 * Weather and night life around the building: rain streaks, snowflakes and fireflies.
 * Particles live in a box that travels with the camera and never fall inside rooms.
 */
export class Atmosphere {
  readonly root = new THREE.Group();
  weather: Weather = 'clear';
  /** Plan-space test: true where a roof covers the ground (rooms of the building). */
  covered: (x: number, z: number) => boolean = () => false;
  /** Area the fireflies dance in (the plot, minus the building). */
  garden: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  groundY = 0;

  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private snow: THREE.Points;
  private snowPos: Float32Array;
  private snowPhase: Float32Array;
  private flies: THREE.Points;
  private flyPos: Float32Array;
  private flyCol: Float32Array;
  private flyHome: Float32Array;
  private flyPhase: Float32Array;
  private night = 0;
  private placedFor = '';

  constructor(mobile = false) {
    const NR = mobile ? 1400 : 2600;
    this.rainPos = new Float32Array(NR * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#b9cfe6', transparent: true, opacity: 0.55, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;

    const NS = mobile ? 1600 : 3000;
    this.snowPos = new Float32Array(NS * 3);
    this.snowPhase = new Float32Array(NS);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snow = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ size: 0.13, map: softDot('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, color: '#ffffff' }),
    );
    this.snow.frustumCulled = false;
    this.snow.visible = false;

    const NF = 80;
    this.flyPos = new Float32Array(NF * 3);
    this.flyCol = new Float32Array(NF * 3);
    this.flyHome = new Float32Array(NF * 3);
    this.flyPhase = new Float32Array(NF);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(this.flyPos, 3));
    fg.setAttribute('color', new THREE.BufferAttribute(this.flyCol, 3));
    this.flies = new THREE.Points(
      fg,
      new THREE.PointsMaterial({
        size: 0.32,
        map: softDot('rgba(255,255,255,1)', 'rgba(255,255,255,0)'),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.flies.frustumCulled = false;
    this.flies.visible = false;
    this.root.add(this.rain, this.snow, this.flies);
  }

  /** True while something moves, so the view has to be redrawn every frame. */
  get animating() {
    return this.rain.visible || this.snow.visible || this.flies.visible;
  }

  setNight(n: number) {
    this.night = n;
  }

  private spawn(cx: number, cz: number): [number, number] {
    for (let i = 0; i < 6; i++) {
      const x = cx + (Math.random() * 2 - 1) * HALF;
      const z = cz + (Math.random() * 2 - 1) * HALF;
      if (!this.covered(x, z)) return [x, z];
    }
    return [cx + HALF * 3, cz]; // nowhere free: park it out of sight
  }

  private fillWeather(cx: number, cz: number) {
    const g = this.groundY;
    for (let i = 0; i < this.rainPos.length; i += 6) {
      const [x, z] = this.spawn(cx, cz);
      const y = g + Math.random() * TOP;
      this.rainPos.set([x, y, z, x + 0.03, y + 0.6, z], i);
    }
    this.rain.geometry.attributes.position.needsUpdate = true;
    for (let i = 0, k = 0; i < this.snowPos.length; i += 3, k++) {
      const [x, z] = this.spawn(cx, cz);
      this.snowPos.set([x, g + Math.random() * TOP, z], i);
      this.snowPhase[k] = Math.random() * Math.PI * 2;
    }
    this.snow.geometry.attributes.position.needsUpdate = true;
  }

  private placeFlies() {
    const gd = this.garden;
    if (!gd) return;
    const key = `${gd.minX},${gd.minY},${gd.maxX},${gd.maxY},${this.groundY}`;
    if (key === this.placedFor) return;
    this.placedFor = key;
    const n = this.flyPhase.length;
    for (let k = 0; k < n; k++) {
      let x = 0;
      let z = 0;
      for (let tries = 0; tries < 12; tries++) {
        x = gd.minX + 0.8 + Math.random() * Math.max(0.1, gd.maxX - gd.minX - 1.6);
        z = gd.minY + 0.8 + Math.random() * Math.max(0.1, gd.maxY - gd.minY - 1.6);
        if (!this.covered(x, z)) break;
      }
      this.flyHome.set([x, this.groundY + 0.3 + Math.random() * 1.6, z], k * 3);
      this.flyPhase[k] = Math.random() * 100;
    }
  }

  setWeather(w: Weather, camera: THREE.Vector3) {
    this.weather = w;
    if (w !== 'clear') this.fillWeather(camera.x, camera.z);
  }

  update(dt: number, now: number, camera: THREE.Vector3) {
    const cx = camera.x;
    const cz = camera.z;
    const g = this.groundY;
    this.rain.visible = this.weather === 'rain';
    this.snow.visible = this.weather === 'snow';
    if (this.rain.visible) {
      const p = this.rainPos;
      const fall = 13 * dt;
      for (let i = 0; i < p.length; i += 6) {
        let x = p[i];
        let z = p[i + 2];
        let y = p[i + 1] - fall;
        const wx = wrap(x, cx);
        const wz = wrap(z, cz);
        if (y < g) y += TOP;
        if (wx !== x || wz !== z) {
          x = wx;
          z = wz;
          if (this.covered(x, z)) [x, z] = this.spawn(cx, cz);
        }
        p[i] = x;
        p[i + 1] = y;
        p[i + 2] = z;
        p[i + 3] = x + 0.03;
        p[i + 4] = y + 0.6;
        p[i + 5] = z;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    if (this.snow.visible) {
      const p = this.snowPos;
      const t = now * 0.001;
      for (let i = 0, k = 0; i < p.length; i += 3, k++) {
        const ph = this.snowPhase[k];
        let x = p[i] + Math.sin(t * 0.9 + ph) * 0.35 * dt;
        let z = p[i + 2] + Math.cos(t * 0.7 + ph * 1.3) * 0.35 * dt;
        let y = p[i + 1] - (0.7 + (ph % 1) * 0.5) * dt;
        const wx = wrap(x, cx);
        const wz = wrap(z, cz);
        if (y < g) y += TOP;
        if (wx !== x || wz !== z) {
          x = wx;
          z = wz;
          if (this.covered(x, z)) [x, z] = this.spawn(cx, cz);
        }
        p[i] = x;
        p[i + 1] = y;
        p[i + 2] = z;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
    // Fireflies on warm, dry nights.
    const flies = this.night > 0.55 && this.weather === 'clear' && !!this.garden;
    this.flies.visible = flies;
    if (flies) {
      this.placeFlies();
      const t = now * 0.001;
      const fade = Math.min(1, (this.night - 0.55) / 0.3);
      for (let k = 0; k < this.flyPhase.length; k++) {
        const ph = this.flyPhase[k];
        const i = k * 3;
        this.flyPos[i] = this.flyHome[i] + Math.sin(t * 0.31 + ph) * 1.4 + Math.sin(t * 0.83 + ph * 2) * 0.4;
        this.flyPos[i + 1] = this.flyHome[i + 1] + Math.sin(t * 0.57 + ph * 3) * 0.35;
        this.flyPos[i + 2] = this.flyHome[i + 2] + Math.cos(t * 0.27 + ph) * 1.4 + Math.cos(t * 0.71 + ph * 2) * 0.4;
        const blink = Math.max(0, Math.sin(t * 1.7 + ph * 5)) ** 3 * fade * 2.6;
        this.flyCol[i] = 0.75 * blink;
        this.flyCol[i + 1] = 1.0 * blink;
        this.flyCol[i + 2] = 0.25 * blink;
      }
      this.flies.geometry.attributes.position.needsUpdate = true;
      this.flies.geometry.attributes.color.needsUpdate = true;
    }
  }

  dispose() {
    for (const o of [this.rain, this.snow, this.flies]) {
      o.geometry.dispose();
      const m = o.material as THREE.PointsMaterial;
      m.map?.dispose();
      m.dispose();
    }
  }
}
