"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RotateCcw } from "lucide-react";

type BuildingSpec = {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  targetHeight: number;
  color: number;
  roofColor: number;
  beaconColor: number;
  delay: number;
  isHub?: boolean;
};

const BUILDINGS: BuildingSpec[] = [
  {
    id: "hq",
    x: 0,
    z: 0,
    w: 1.55,
    d: 1.55,
    targetHeight: 3.1,
    color: 0x2563eb,
    roofColor: 0x60a5fa,
    beaconColor: 0x34d399,
    delay: 0.0,
    isHub: true,
  },
  {
    id: "green-mart",
    x: -2.5,
    z: -1.8,
    w: 1.2,
    d: 1.15,
    targetHeight: 2.35,
    color: 0x059669,
    roofColor: 0x6ee7b7,
    beaconColor: 0x10b981,
    delay: 0.14,
  },
  {
    id: "city-medical",
    x: 2.55,
    z: -1.75,
    w: 1.25,
    d: 1.2,
    targetHeight: 2.65,
    color: 0x3b82f6,
    roofColor: 0x93c5fd,
    beaconColor: 0x60a5fa,
    delay: 0.28,
  },
  {
    id: "metro-cafe",
    x: -2.45,
    z: 2.05,
    w: 1.15,
    d: 1.1,
    targetHeight: 1.85,
    color: 0x6366f1,
    roofColor: 0xa5b4fc,
    beaconColor: 0x818cf8,
    delay: 0.42,
  },
  {
    id: "royal-bakery",
    x: 2.45,
    z: 2.0,
    w: 1.3,
    d: 1.15,
    targetHeight: 2.2,
    color: 0xf59e0b,
    roofColor: 0xfde68a,
    beaconColor: 0xfbbf24,
    delay: 0.56,
  },
  {
    id: "fresh-super",
    x: 0.0,
    z: -3.25,
    w: 1.3,
    d: 1.0,
    targetHeight: 1.7,
    color: 0x0ea5e9,
    roofColor: 0x7dd3fc,
    beaconColor: 0x38bdf8,
    delay: 0.7,
  },
  {
    id: "careplus",
    x: 0.0,
    z: 3.3,
    w: 1.25,
    d: 1.0,
    targetHeight: 2.05,
    color: 0x10b981,
    roofColor: 0xa7f3d0,
    beaconColor: 0x34d399,
    delay: 0.84,
  },
];

function easeOutBack(t: number): number {
  const c1 = 1.55;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function LandingMini3DCity() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const growthStartRef = useRef<number>(0);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const handleReplay = () => {
    growthStartRef.current = performance.now();
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || 440;
    const height = container.clientHeight || 310;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(7.4, 6.4, 7.8);
    camera.lookAt(0, 0.8, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.2;
    controls.minPolarAngle = Math.PI / 5.2;
    controls.maxPolarAngle = Math.PI / 2.55;
    controls.target.set(0, 0.8, 0);
    controls.update();

    // Soft studio lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0xcbd5e1, 0.7);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.45);
    dirLight.position.set(7, 12, 6);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 30;
    dirLight.shadow.camera.left = -6.5;
    dirLight.shadow.camera.right = 6.5;
    dirLight.shadow.camera.top = 6.5;
    dirLight.shadow.camera.bottom = -6.5;
    dirLight.shadow.bias = -0.001;
    scene.add(dirLight);

    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const cityGroup = new THREE.Group();
    scene.add(cityGroup);

    // Base island slab
    const baseGeo = track(new THREE.BoxGeometry(8.6, 0.36, 8.6));
    const baseMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xeff6ff,
        roughness: 0.72,
        metalness: 0.04,
      })
    );
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.18;
    baseMesh.receiveShadow = true;
    cityGroup.add(baseMesh);

    // Subtle platform rim
    const rimGeo = track(new THREE.BoxGeometry(8.85, 0.14, 8.85));
    const rimMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.65,
      })
    );
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.y = -0.34;
    cityGroup.add(rimMesh);

    // Road cross network
    const roadMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.85,
      })
    );
    const roadNS = new THREE.Mesh(track(new THREE.BoxGeometry(0.88, 0.03, 8.1)), roadMat);
    roadNS.position.set(-1.25, 0.015, 0);
    roadNS.receiveShadow = true;
    cityGroup.add(roadNS);

    const roadNS2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.88, 0.03, 8.1)), roadMat);
    roadNS2.position.set(1.25, 0.015, 0);
    roadNS2.receiveShadow = true;
    cityGroup.add(roadNS2);

    const roadEW = new THREE.Mesh(track(new THREE.BoxGeometry(8.1, 0.03, 0.88)), roadMat);
    roadEW.position.set(0, 0.016, -0.9);
    roadEW.receiveShadow = true;
    cityGroup.add(roadEW);

    const roadEW2 = new THREE.Mesh(track(new THREE.BoxGeometry(8.1, 0.03, 0.88)), roadMat);
    roadEW2.position.set(0, 0.016, 1.05);
    roadEW2.receiveShadow = true;
    cityGroup.add(roadEW2);

    // Subtle green park trees in corners
    const treeTrunkGeo = track(new THREE.CylinderGeometry(0.06, 0.08, 0.28, 8));
    const treeTrunkMat = track(new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 }));
    const treeCrownGeo = track(new THREE.ConeGeometry(0.24, 0.55, 8));
    const treeCrownMat = track(new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.65 }));

    const treeCoords: [number, number][] = [
      [-3.65, -3.55],
      [-3.3, -3.75],
      [3.65, -3.55],
      [-3.6, 3.6],
      [3.6, 3.55],
      [3.25, 3.75],
    ];
    treeCoords.forEach(([tx, tz]) => {
      const trunk = new THREE.Mesh(treeTrunkGeo, treeTrunkMat);
      trunk.position.set(tx, 0.14, tz);
      cityGroup.add(trunk);
      const crown = new THREE.Mesh(treeCrownGeo, treeCrownMat);
      crown.position.set(tx, 0.5, tz);
      crown.castShadow = true;
      cityGroup.add(crown);
    });

    // Growing 3D Buildings
    const unitBoxGeo = track(new THREE.BoxGeometry(1, 1, 1));
    const beaconGeo = track(new THREE.SphereGeometry(0.11, 14, 14));
    const windowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xe0f2fe,
        emissiveIntensity: 0.45,
        roughness: 0.2,
      })
    );

    const animatedBuildings: {
      pivot: THREE.Group;
      beacon: THREE.Mesh;
      spec: BuildingSpec;
      phaseOffset: number;
    }[] = [];

    BUILDINGS.forEach((spec, idx) => {
      const pivot = new THREE.Group();
      pivot.position.set(spec.x, 0, spec.z);
      pivot.scale.set(1, 0.02, 1);
      cityGroup.add(pivot);

      const bodyMat = track(
        new THREE.MeshStandardMaterial({
          color: spec.color,
          roughness: 0.32,
          metalness: 0.12,
        })
      );
      const body = new THREE.Mesh(unitBoxGeo, bodyMat);
      body.scale.set(spec.w, spec.targetHeight, spec.d);
      body.position.y = spec.targetHeight / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      pivot.add(body);

      // Roof cap
      const roofMat = track(
        new THREE.MeshStandardMaterial({
          color: spec.roofColor,
          roughness: 0.25,
          metalness: 0.15,
        })
      );
      const roof = new THREE.Mesh(unitBoxGeo, roofMat);
      roof.scale.set(spec.w * 0.86, 0.12, spec.d * 0.86);
      roof.position.y = spec.targetHeight + 0.06;
      roof.castShadow = true;
      pivot.add(roof);

      // Horizontal glass window bands
      const floors = Math.max(2, Math.floor(spec.targetHeight / 0.55));
      for (let f = 0; f < floors; f++) {
        const yPos = 0.38 + f * 0.48;
        if (yPos > spec.targetHeight - 0.22) break;
        const winBand = new THREE.Mesh(unitBoxGeo, windowMat);
        winBand.scale.set(spec.w + 0.025, 0.14, spec.d * 0.72);
        winBand.position.y = yPos;
        pivot.add(winBand);

        const winBandSide = new THREE.Mesh(unitBoxGeo, windowMat);
        winBandSide.scale.set(spec.w * 0.72, 0.14, spec.d + 0.025);
        winBandSide.position.y = yPos;
        pivot.add(winBandSide);
      }

      // Rooftop beacon orb
      const beaconMat = track(
        new THREE.MeshStandardMaterial({
          color: spec.beaconColor,
          emissive: spec.beaconColor,
          emissiveIntensity: 0.85,
          roughness: 0.2,
        })
      );
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.y = spec.targetHeight + 0.34;
      pivot.add(beacon);

      animatedBuildings.push({
        pivot,
        beacon,
        spec,
        phaseOffset: idx * 0.9,
      });
    });

    // Animated Delivery Vans driving along the roads
    const vanBodyGeo = track(new THREE.BoxGeometry(0.42, 0.22, 0.24));
    const vanCabGeo = track(new THREE.BoxGeometry(0.16, 0.16, 0.22));
    const vanColors = [0x2563eb, 0x10b981, 0xf59e0b];

    const vans: {
      group: THREE.Group;
      axis: "x" | "z";
      fixedCoord: number;
      speed: number;
      offset: number;
      direction: 1 | -1;
    }[] = [
      { group: new THREE.Group(), axis: "z", fixedCoord: -1.25, speed: 1.55, offset: 0, direction: 1 },
      { group: new THREE.Group(), axis: "z", fixedCoord: 1.25, speed: 1.35, offset: 3.8, direction: -1 },
      { group: new THREE.Group(), axis: "x", fixedCoord: 1.05, speed: 1.45, offset: 2.1, direction: 1 },
    ];

    vans.forEach((van, idx) => {
      const mat = track(
        new THREE.MeshStandardMaterial({
          color: vanColors[idx % vanColors.length],
          roughness: 0.35,
          metalness: 0.1,
        })
      );
      const cabMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 }));
      const body = new THREE.Mesh(vanBodyGeo, mat);
      body.position.y = 0.14;
      body.castShadow = true;
      van.group.add(body);

      const cab = new THREE.Mesh(vanCabGeo, cabMat);
      cab.position.set(0.24, 0.11, 0);
      van.group.add(cab);

      if (van.axis === "z") {
        van.group.rotation.y = van.direction === 1 ? -Math.PI / 2 : Math.PI / 2;
      } else {
        van.group.rotation.y = van.direction === 1 ? 0 : Math.PI;
      }

      cityGroup.add(van.group);
    });

    growthStartRef.current = performance.now();

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      controls.autoRotate = false;
      for (const b of animatedBuildings) {
        b.pivot.scale.y = 1;
        b.beacon.position.y = b.spec.targetHeight + 0.34;
      }
      for (const van of vans) {
        if (van.axis === "z") van.group.position.set(van.fixedCoord, 0.03, 0);
        else van.group.position.set(0, 0.03, van.fixedCoord);
      }
      controls.update();
      renderer.render(scene, camera);
    }

    let rafId = 0;
    let isVisible = true;
    let isRunning = false;

    const renderFrame = (now: number) => {
      const elapsedSec = (now - growthStartRef.current) / 1000;
      const tSec = now / 1000;

      // Animate 3D buildings growing upward with springy overshoot + gentle live revenue pulse
      for (const b of animatedBuildings) {
        const localT = Math.max(0, Math.min(1, (elapsedSec - b.spec.delay) / 0.85));
        const grownScale = localT <= 0 ? 0.02 : Math.max(0.02, easeOutBack(localT));
        const livePulse =
          localT >= 1 ? 1 + Math.sin(tSec * 1.8 + b.phaseOffset) * 0.038 : grownScale;
        b.pivot.scale.y = livePulse;
        b.beacon.position.y =
          b.spec.targetHeight + 0.34 + Math.sin(tSec * 3.1 + b.phaseOffset) * 0.07;
      }

      // Move delivery vans along road loops
      for (const van of vans) {
        const span = 7.4;
        const pos = (((tSec * van.speed + van.offset) % span) - span / 2) * van.direction;
        if (van.axis === "z") {
          van.group.position.set(van.fixedCoord, 0.03, pos);
        } else {
          van.group.position.set(pos, 0.03, van.fixedCoord);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    const animate = (now: number) => {
      if (!isRunning) return;
      renderFrame(now);
      rafId = window.requestAnimationFrame(animate);
    };

    const syncLoop = () => {
      if (prefersReducedMotion) return;
      const shouldRun = isVisible && !document.hidden;
      if (shouldRun && !isRunning) {
        isRunning = true;
        rafId = window.requestAnimationFrame(animate);
      } else if (!shouldRun && isRunning) {
        isRunning = false;
        window.cancelAnimationFrame(rafId);
      }
    };

    const handleVisibilityChange = () => syncLoop();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const intersectionObserver =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            ([entry]) => {
              isVisible = Boolean(entry?.isIntersecting);
              syncLoop();
            },
            { threshold: 0.05 }
          )
        : null;
    intersectionObserver?.observe(container);

    syncLoop();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, Math.floor(entry.contentRect.width));
        const h = Math.max(220, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        if (prefersReducedMotion || !isRunning) {
          renderer.render(scene, camera);
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      isRunning = false;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      intersectionObserver?.disconnect();
      resizeObserver.disconnect();
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div className="cc-city-fallback">
        <div className="cc-city-fallback-bars" aria-hidden="true">
          <i style={{ height: "48%" }} />
          <i style={{ height: "72%" }} />
          <i style={{ height: "94%" }} />
          <i style={{ height: "64%" }} />
          <i style={{ height: "82%" }} />
        </div>
        <span>Interactive 3D Business City · 38 Wholesale Stores Live</span>
      </div>
    );
  }

  return (
    <div className="cc-city-canvas-shell">
      <div ref={mountRef} className="cc-city-canvas-mount" aria-label="Interactive 3D growing business city" />
      <div className="cc-city-hud-top">
        <span className="cc-city-hud-pill cc-city-hud-live">
          <i /> 3D City Live · 38 Stores
        </span>
        <button
          type="button"
          className="cc-city-replay-btn"
          onClick={handleReplay}
          title="Replay 3D building growth animation"
        >
          <RotateCcw size={12} /> Replay Growth
        </button>
      </div>
      <div className="cc-city-hud-bottom">
        <span>Drag to orbit 360°</span>
        <span>Green Mart · 42 Trays Dispatched</span>
      </div>
    </div>
  );
}

export default LandingMini3DCity;
