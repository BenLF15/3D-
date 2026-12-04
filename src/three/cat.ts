import * as THREE from 'three';

/**
 * "Mia", a small low-poly cat that keeps the walker company: trots after you, sits down
 * and looks up at you when you stop, wags her tail.
 */
export class Cat {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head: THREE.Group;
  private tail: THREE.Group;
  private legs: THREE.Mesh[] = [];
  private pos = new THREE.Vector3();
  private heading = 0;
  private gait = 0;
  private sit = 1;
  private placed = false;

  constructor(color = '#d98a4a') {
    const fur = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });
    const light = new THREE.MeshStandardMaterial({ color: '#f6ead8', roughness: 0.9, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2320', roughness: 0.4 });
    const pink = new THREE.MeshStandardMaterial({ color: '#e59a9a', roughness: 0.8 });
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const x = new THREE.Mesh(g, m);
      x.castShadow = true;
      return x;
    };

    const torso = mesh(new THREE.SphereGeometry(0.13, 10, 8), fur);
    torso.scale.set(1, 0.85, 1.75);
    torso.position.set(0, 0.2, 0);
    const belly = mesh(new THREE.SphereGeometry(0.1, 8, 6), light);
    belly.scale.set(0.9, 0.7, 1.5);
    belly.position.set(0, 0.16, 0.02);
    this.body.add(torso, belly);

    this.head = new THREE.Group();
    const skull = mesh(new THREE.SphereGeometry(0.095, 10, 8), fur);
    skull.scale.set(1.1, 0.95, 1);
    const muzzle = mesh(new THREE.SphereGeometry(0.045, 8, 6), light);
    muzzle.position.set(0, -0.025, 0.075);
    const nose = mesh(new THREE.SphereGeometry(0.012, 6, 4), pink);
    nose.position.set(0, -0.005, 0.115);
    this.head.add(skull, muzzle, nose);
    for (const s of [-1, 1]) {
      const ear = mesh(new THREE.ConeGeometry(0.035, 0.07, 4), fur);
      ear.position.set(0.055 * s, 0.085, -0.005);
      ear.rotation.z = -0.25 * s;
      const eye = mesh(new THREE.SphereGeometry(0.014, 6, 4), dark);
      eye.position.set(0.038 * s, 0.015, 0.082);
      this.head.add(ear, eye);
    }
    this.head.position.set(0, 0.34, 0.2);
    this.body.add(this.head);

    for (const [x, z] of [
      [-0.06, 0.13],
      [0.06, 0.13],
      [-0.06, -0.13],
      [0.06, -0.13],
    ]) {
      const leg = mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.16, 6), fur);
      leg.geometry.translate(0, -0.08, 0);
      leg.position.set(x, 0.16, z);
      this.legs.push(leg);
      this.body.add(leg);
    }

    this.tail = new THREE.Group();
    const t = mesh(new THREE.CylinderGeometry(0.018, 0.012, 0.26, 6), fur);
    t.geometry.translate(0, 0.13, 0);
    this.tail.add(t);
    this.tail.position.set(0, 0.24, -0.21);
    this.tail.rotation.x = -0.6;
    this.body.add(this.tail);

    this.root.add(this.body);
    this.root.visible = false;
  }

  /** Puts her down right next to the walker (first frame or after teleporting). */
  reset() {
    this.placed = false;
  }

  /**
   * walker: eye position and heading of the walker; floorY: floor height under the walker;
   * free(x, z): whether a point is walkable (inside the flat / on the plot, not in a wall).
   */
  update(dt: number, walker: THREE.Vector3, yaw: number, floorY: number, now: number, free: (x: number, z: number) => boolean) {
    // Her spot: a little behind and to the side of the walker.
    const back = { x: Math.sin(yaw) * 0.9 + Math.cos(yaw) * 0.45, z: Math.cos(yaw) * 0.9 - Math.sin(yaw) * 0.45 };
    let gx = walker.x + back.x;
    let gz = walker.z + back.z;
    if (!free(gx, gz)) {
      gx = walker.x + Math.sin(yaw) * 0.7;
      gz = walker.z + Math.cos(yaw) * 0.7;
      if (!free(gx, gz)) {
        gx = walker.x;
        gz = walker.z;
      }
    }
    if (!this.placed || this.pos.distanceTo(new THREE.Vector3(gx, floorY, gz)) > 6) {
      this.pos.set(gx, floorY, gz);
      this.placed = true;
    }
    const dx = gx - this.pos.x;
    const dz = gz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const moving = d > 0.12;
    const speed = Math.min(d * 3.2, 3.4);
    if (moving) {
      const nx = this.pos.x + (dx / d) * speed * dt;
      const nz = this.pos.z + (dz / d) * speed * dt;
      if (free(nx, nz)) {
        this.pos.x = nx;
        this.pos.z = nz;
      } else {
        this.pos.x += (dx / d) * speed * dt * 0.3;
        this.pos.z += (dz / d) * speed * dt * 0.3;
      }
      const want = Math.atan2(dx, dz);
      let diff = want - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * Math.min(1, dt * 8);
    } else {
      // Standing still: turn towards the walker.
      const want = Math.atan2(walker.x - this.pos.x, walker.z - this.pos.z);
      let diff = want - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * Math.min(1, dt * 3);
    }
    this.pos.y += (floorY - this.pos.y) * Math.min(1, dt * 10);
    this.sit += ((moving ? 0 : 1) - this.sit) * Math.min(1, dt * 4);
    this.gait += dt * speed * 9;

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;
    const swing = Math.sin(this.gait) * 0.6 * (1 - this.sit);
    this.legs.forEach((l, i) => (l.rotation.x = (i % 2 === (i < 2 ? 0 : 1) ? swing : -swing)));
    // Sitting: hind part down, chest up, head looks up at you.
    this.body.rotation.x = -0.45 * this.sit;
    this.body.position.y = -0.05 * this.sit + Math.abs(Math.sin(this.gait)) * 0.015 * (1 - this.sit);
    this.legs[2].rotation.x += 1.2 * this.sit;
    this.legs[3].rotation.x += 1.2 * this.sit;
    this.head.rotation.x = -0.35 * this.sit + 0.25;
    this.head.rotation.z = Math.sin(now * 0.0011) * 0.12 * this.sit;
    this.tail.rotation.z = Math.sin(now * 0.004) * (0.35 + 0.25 * this.sit);
    this.tail.rotation.x = -0.6 - 0.5 * this.sit;
  }

  dispose() {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}
