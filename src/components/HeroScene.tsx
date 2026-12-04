import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { applyWallCut, buildModel } from '../three/buildModel';
import type { Project } from '../model/types';

/**
 * The start screen's showpiece: the most recent project as a slowly turning, cut-open
 * dollhouse floating over a glowing disc. Pauses while scrolled out of view.
 */
export function HeroScene({ project, dark }: { project: Project; dark: boolean }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.8;
    scene.add(new THREE.HemisphereLight('#ffffff', dark ? '#3a3260' : '#c9c4ff', dark ? 0.6 : 0.9));
    const key = new THREE.DirectionalLight('#fff4e6', 2.2);
    key.position.set(8, 14, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 4;
    scene.add(key, key.target);
    const rim = new THREE.PointLight(dark ? '#7c6bff' : '#9d8bff', 30, 40, 1.5);
    scene.add(rim);

    const model = buildModel(project, dark);
    for (const w of model.walls) applyWallCut(w, 1.15);
    model.ceilings.forEach((c) => (c.visible = false));
    for (const l of model.lights) l.light.visible = false;
    model.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    const pivot = new THREE.Group();
    model.root.position.set(-model.center.x, 0, -model.center.z);
    pivot.add(model.root);
    scene.add(pivot);

    const R = Math.max(4, model.radius);
    key.shadow.camera.left = key.shadow.camera.bottom = -R * 1.4;
    key.shadow.camera.right = key.shadow.camera.top = R * 1.4;
    key.shadow.camera.far = 60;
    rim.position.set(-R * 1.4, R * 0.6, -R);

    // Glowing disc under the building.
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(R * 1.35, 64),
      new THREE.MeshStandardMaterial({ color: dark ? '#191d3a' : '#ffffff', roughness: 0.9 }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.02;
    disc.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(R * 1.35, R * 1.42, 96), new THREE.MeshBasicMaterial({ color: '#8f7bff', transparent: true, opacity: 0.75 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.015;
    scene.add(disc, ring);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
    const resize = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      renderer.setSize(r.width, r.height, false);
      camera.aspect = r.width / r.height;
      const dist = (R * 1.35) / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, Math.max(0.7, camera.aspect));
      camera.position.set(0, dist * 0.62, dist * 0.78);
      camera.lookAt(0, model.height * 0.15, 0);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let shadowsDone = false;
    const t0 = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible) return;
      const t = (now - t0) / 1000;
      pivot.rotation.y = still ? 0.6 : t * 0.18 + 0.6;
      pivot.position.y = still ? 0 : Math.sin(t * 0.9) * 0.08;
      ring.material.opacity = 0.55 + Math.sin(t * 1.6) * 0.2;
      if (!shadowsDone) shadowsDone = true;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      model.root.traverse((o) => {
        if (o instanceof THREE.Mesh && (o.geometry instanceof THREE.ShapeGeometry || o.geometry instanceof THREE.ExtrudeGeometry)) o.geometry.dispose();
      });
      model.fixtureMat.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [project, dark]);

  return <div ref={host} className="x-hero-3d" aria-label={`3D-Vorschau: ${project.name}`} role="img" />;
}
