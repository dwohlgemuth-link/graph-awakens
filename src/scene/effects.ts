import * as THREE from "three";
import { clamp, seeded, smoothstep } from "./math.js";
import type { ContributionTile, Viewport } from "./types.js";

export interface Effects {
  update(time: number, delta: number, state: EffectState): void;
  /** Makes everything visible once so shaders are compiled before the show starts. */
  warmUp(visible: boolean): void;
  dispose(): void;
}

export interface EffectState {
  /** World position of the open mouth. */
  mouth: THREE.Vector3;
  roarStart: number;
  slamStart: number;
  awake: number;
}

const SPARKS = 900;
const BREATH = 460;
const RUBBLE = 200;
const BOLTS = 6;
const BOLT_POINTS = 18;

function softTexture(ring: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 127);
    if (ring) {
      gradient.addColorStop(0.55, "rgba(255,255,255,0)");
      gradient.addColorStop(0.86, "rgba(255,255,255,0.35)");
      gradient.addColorStop(0.94, "rgba(255,255,255,1)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
    } else {
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.25, "rgba(255,255,255,0.5)");
      gradient.addColorStop(0.6, "rgba(255,255,255,0.12)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
    }
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(canvas);
}

export function createEffects(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  tiles: ContributionTile[],
  viewport: Viewport,
): Effects {
  const { width, height } = viewport;
  const unit = height / 8.7;
  const floorY = -height / 2;
  const group = new THREE.Group();
  scene.add(group);
  scene.add(camera);
  const soft = softTexture(false);
  const ringTexture = softTexture(true);
  const additive = {
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  } as const;

  // --- green haze behind the monster, so its silhouette stands out ---
  const haze = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: soft, color: 0x2aa658, opacity: 0, dithering: true, ...additive }),
  );
  haze.position.set(0, height * 0.05, -unit * 5);
  haze.scale.set(height * 3.4, height * 2.4, 1);
  haze.renderOrder = -1;
  group.add(haze);

  // --- sparks: one pooled point cloud ---
  const sparkPosition = new Float32Array(SPARKS * 3).fill(1e6);
  const sparkColor = new Float32Array(SPARKS * 3);
  const sparkVelocity = new Float32Array(SPARKS * 3);
  const sparkLife = new Float32Array(SPARKS);
  const sparkMax = new Float32Array(SPARKS).fill(1);
  const sparkGravity = new Float32Array(SPARKS);
  const sparkWarm = new Float32Array(SPARKS);
  let cursor = 0;
  let serial = 1;
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPosition, 3));
  sparkGeometry.setAttribute("color", new THREE.BufferAttribute(sparkColor, 3));
  const sparks = new THREE.Points(
    sparkGeometry,
    new THREE.PointsMaterial({ map: soft, size: unit * 0.2, vertexColors: true, ...additive }),
  );
  sparks.frustumCulled = false;
  group.add(sparks);

  const emit = (
    count: number,
    origin: [number, number, number],
    area: [number, number, number],
    velocity: [number, number, number],
    spread: number,
    life: number,
    gravity: number,
    white = 0,
  ) => {
    for (let n = 0; n < count; n += 1) {
      const i = cursor;
      cursor = (cursor + 1) % SPARKS;
      serial += 1;
      const angle = seeded(serial * 1.7) * Math.PI * 2;
      const lift = seeded(serial * 2.3) * 2 - 1;
      const flat = Math.sqrt(1 - lift * lift);
      const speed = spread * (0.25 + seeded(serial * 3.1) * 0.75);
      const direction = [Math.cos(angle) * flat, lift, Math.sin(angle) * flat];
      for (let axis = 0; axis < 3; axis += 1) {
        sparkPosition[i * 3 + axis] =
          origin[axis] + (seeded(serial * 5.3 + axis) - 0.5) * 2 * area[axis];
        sparkVelocity[i * 3 + axis] = velocity[axis] + direction[axis] * speed;
      }
      sparkMax[i] = sparkLife[i] = life * (0.5 + seeded(serial * 7.9) * 0.5);
      sparkGravity[i] = gravity;
      sparkWarm[i] = white;
    }
  };

  // --- shock waves on the ground ---
  const rings = Array.from({ length: 5 }, () => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({ map: ringTexture, color: 0x6dffa0, opacity: 0, ...additive }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = floorY + 3;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, start: -10, size: 1, strength: 0 };
  });
  let nextRing = 0;
  const shock = (time: number, x: number, z: number, size: number, strength: number) => {
    const ring = rings[nextRing];
    nextRing = (nextRing + 1) % rings.length;
    ring.start = time;
    ring.size = size;
    ring.strength = strength;
    ring.mesh.position.x = x;
    ring.mesh.position.z = z;
  };

  // --- lightning that welds the cubes together ---
  const bolts = Array.from({ length: BOLTS }, () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(BOLT_POINTS * 6), 3),
    );
    const index: number[] = [];
    for (let i = 0; i < BOLT_POINTS - 1; i += 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    const bolt = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ color: 0xb8ffd0, side: THREE.DoubleSide, ...additive }),
    );
    bolt.frustumCulled = false;
    bolt.visible = false;
    group.add(bolt);
    return bolt;
  });
  const shapeBolt = (bolt: THREE.Mesh, seed: number) => {
    const attribute = bolt.geometry.getAttribute("position") as THREE.BufferAttribute;
    const side = seeded(seed) < 0.5 ? -1 : 1;
    const fromX = side * unit * (2.6 + seeded(seed + 1) * 5);
    const toX = side * unit * seeded(seed + 2) * 2.4;
    const toY = floorY + unit * (3 + seeded(seed + 3) * 4.4);
    for (let i = 0; i < BOLT_POINTS; i += 1) {
      const t = i / (BOLT_POINTS - 1);
      const jag = Math.sin(t * Math.PI) * unit * 0.9;
      const x = fromX + (toX - fromX) * t + (seeded(seed + i * 3.7) - 0.5) * jag;
      const y = floorY + (toY - floorY) * t + (seeded(seed + i * 5.1) - 0.5) * jag;
      const thickness = unit * 0.026 * (1 - t * 0.55);
      attribute.setXYZ(i * 2, x - thickness, y, unit * 1.9);
      attribute.setXYZ(i * 2 + 1, x + thickness, y + thickness, unit * 1.9);
    }
    attribute.needsUpdate = true;
  };

  // --- the roar spits out the squares of this very graph ---
  const box = new THREE.BoxGeometry(1, 1, 1);
  const breath = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ fog: false }), BREATH);
  breath.frustumCulled = false;
  breath.visible = false;
  const active = tiles.filter((tile) => tile.level > 0);
  const palette = active.length > 0 ? active : tiles;
  for (let i = 0; i < BREATH; i += 1) {
    const color = palette.length > 0 ? palette[Math.floor(seeded(i + 5) * palette.length)].color : "#39d353";
    breath.setColorAt(i, new THREE.Color(color).multiplyScalar(1.15));
  }
  group.add(breath);

  // --- rubble thrown up by the fists ---
  const rubble = new THREE.InstancedMesh(
    box,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    RUBBLE,
  );
  rubble.frustumCulled = false;
  rubble.visible = false;
  for (let i = 0; i < RUBBLE; i += 1) {
    rubble.setColorAt(i, new THREE.Color(seeded(i + 31) > 0.78 ? "#39d353" : "#6b757a"));
  }
  group.add(rubble);

  // --- the screen itself cracks: glued to the camera ---
  const glassPoints: number[] = [];
  const glassZ = -60;
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * -glassZ;
  const halfWidth = halfHeight * camera.aspect;
  const segment = (ax: number, ay: number, bx: number, by: number, thick: number) => {
    const length = Math.max(1e-4, Math.hypot(bx - ax, by - ay));
    const nx = (-(by - ay) / length) * thick;
    const ny = ((bx - ax) / length) * thick;
    glassPoints.push(
      ax - nx, ay - ny, glassZ, ax + nx, ay + ny, glassZ, bx - nx * 0.7, by - ny * 0.7, glassZ,
      ax + nx, ay + ny, glassZ, bx + nx * 0.7, by + ny * 0.7, glassZ, bx - nx * 0.7, by - ny * 0.7, glassZ,
    );
  };
  const spokes: Array<Array<[number, number]>> = [];
  const centreX = halfWidth * 0.16;
  const centreY = -halfHeight * 0.3;
  for (let s = 0; s < 19; s += 1) {
    const angle = ((s + (seeded(s + 900) - 0.5) * 0.7) / 19) * Math.PI * 2;
    const spoke: Array<[number, number]> = [[centreX, centreY]];
    const reach = halfHeight * (0.7 + seeded(s + 930) * 1.7);
    for (let k = 1; k <= 7; k += 1) {
      const radius = reach * Math.pow(k / 7, 1.4);
      const bend = angle + (seeded(s * 17 + k + 950) - 0.5) * 0.16;
      spoke.push([centreX + Math.cos(bend) * radius, centreY + Math.sin(bend) * radius]);
      const [ax, ay] = spoke[k - 1];
      const [bx, by] = spoke[k];
      segment(ax, ay, bx, by, halfHeight * 0.0034 * (1.15 - k / 8));
    }
    spokes.push(spoke);
  }
  for (let s = 0; s < spokes.length; s += 1) {
    const next = spokes[(s + 1) % spokes.length];
    for (const k of [2, 3, 5]) {
      if (seeded(s * 29 + k + 990) < 0.28) continue;
      segment(spokes[s][k][0], spokes[s][k][1], next[k][0], next[k][1], halfHeight * 0.0017);
    }
  }
  const glassGeometry = new THREE.BufferGeometry();
  glassGeometry.setAttribute("position", new THREE.Float32BufferAttribute(glassPoints, 3));
  const glass = new THREE.Mesh(
    glassGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xe6fff0,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  glass.renderOrder = 20;
  glass.visible = false;
  glass.frustumCulled = false;
  camera.add(glass);

  // --- short light burst on the big hits ---
  const flash = new THREE.Mesh(
    new THREE.PlaneGeometry(halfWidth * 2.4, halfHeight * 2.4),
    new THREE.MeshBasicMaterial({ color: 0x9dffc0, opacity: 0, depthTest: false, ...additive }),
  );
  flash.position.z = glassZ - 0.5;
  flash.renderOrder = 19;
  flash.visible = false;
  camera.add(flash);

  const dummy = new THREE.Object3D();
  let previous = 0;
  let carry = 0;
  const passed = (time: number, at: number) => previous < at && time >= at;

  const update = (time: number, delta: number, state: EffectState) => {
    const { mouth, roarStart, slamStart, awake } = state;

    // --- one-off events ---
    if (passed(time, 4)) emit(90, [0, height * 0.25, 20], [width * 0.4, height * 0.1, 5], [0, 40, 60], 260, 0.9, 700, 0.3);
    if (passed(time, 5.5)) {
      emit(320, [0, 0, 60], [width * 0.35, height * 0.3, 20], [0, 80, 180], 900, 1.5, 900, 0.7);
      shock(time, 0, 0, width * 1.1, 0.75);
    }
    for (const [at, power] of [[8.0, 0.35], [8.55, 0.42], [9.1, 0.55], [9.45, 0.7]]) {
      if (!passed(time, at)) continue;
      shock(time, 0, 0, unit * (8 + power * 8), power);
      emit(55, [0, floorY + 10, unit], [unit * 3.4, 4, unit], [0, 320, 60], 420, 1.0, 900);
    }
    if (passed(time, 9.92)) emit(90, [mouth.x, mouth.y + unit * 0.8, mouth.z + unit * 0.4], [unit, unit * 0.2, 5], [0, 60, 120], 380, 0.9, 200, 0.5);
    if (passed(time, roarStart)) shock(time, 0, unit, unit * 17, 0.8);
    if (passed(time, slamStart)) {
      for (const side of [-1, 1]) {
        shock(time, side * unit * 1.9, unit * 3, unit * 15, 1);
        emit(150, [side * unit * 1.9, floorY + unit * 0.4, unit * 3], [unit * 0.9, 10, unit * 0.5], [0, 620, 60], 720, 1.4, 1250, 0.5);
      }
    }

    // --- continuous sparks: rising embers, sucked upwards while it assembles ---
    const building = smoothstep(7, 7.8, time) * (1 - smoothstep(9.2, 9.7, time));
    const roaring = time >= roarStart && time < roarStart + 1.4 ? 1 : 0;
    carry += delta * (building * 210 + awake * 34 + roaring * 130);
    const amount = Math.min(40, Math.floor(carry));
    carry -= amount;
    if (amount > 0) {
      if (roaring) emit(amount, [mouth.x, mouth.y, mouth.z], [unit * 0.5, unit * 0.3, 10], [0, 0, 900], 520, 0.8, 150, 0.35);
      else emit(amount, [0, floorY + 10, unit], [unit * 7, 8, unit * 3], [0, 150 + building * 380, 0], 70 + building * 90, 3.2 - building * 1.6, -30);
    }
    for (let i = 0; i < SPARKS; i += 1) {
      if (sparkLife[i] <= 0) continue;
      sparkLife[i] -= delta;
      const p = i * 3;
      if (sparkLife[i] <= 0) {
        sparkPosition[p] = 1e6;
        continue;
      }
      sparkVelocity[p + 1] -= sparkGravity[i] * delta;
      const drag = Math.exp(-delta * 0.9);
      sparkVelocity[p] *= drag;
      sparkVelocity[p + 2] *= drag;
      sparkPosition[p] += sparkVelocity[p] * delta;
      sparkPosition[p + 1] += sparkVelocity[p + 1] * delta;
      sparkPosition[p + 2] += sparkVelocity[p + 2] * delta;
      if (sparkPosition[p + 1] < floorY + 3) {
        sparkPosition[p + 1] = floorY + 3;
        sparkVelocity[p + 1] = Math.abs(sparkVelocity[p + 1]) * 0.35;
      }
      const t = sparkLife[i] / sparkMax[i];
      const glow = Math.min(1, t * 1.8) * (0.75 + 0.25 * Math.sin(time * 31 + i));
      sparkColor[p] = glow * (0.22 + sparkWarm[i] * 0.7);
      sparkColor[p + 1] = glow;
      sparkColor[p + 2] = glow * (0.42 + sparkWarm[i] * 0.45);
    }
    sparkGeometry.attributes.position.needsUpdate = true;
    sparkGeometry.attributes.color.needsUpdate = true;

    for (const ring of rings) {
      const age = (time - ring.start) / 0.95;
      ring.mesh.visible = age >= 0 && age < 1;
      if (!ring.mesh.visible) continue;
      ring.mesh.scale.setScalar(ring.size * (0.05 + 0.95 * (1 - Math.pow(1 - age, 3))));
      ring.mesh.material.opacity = ring.strength * Math.pow(1 - age, 1.6);
    }

    // --- lightning: a new shape 18 times a second, only some bolts at a time ---
    const storm = smoothstep(7.5, 7.9, time) * (1 - smoothstep(9.7, 10.1, time));
    const beat = Math.floor(time * 18);
    bolts.forEach((bolt, index) => {
      const seed = beat * 13 + index * 101;
      const visible = storm > 0 && seeded(seed + 7) < 0.36 * storm;
      if (visible && bolt.userData.beat !== beat) {
        shapeBolt(bolt, seed);
        bolt.userData.beat = beat;
      }
      bolt.visible = visible;
    });

    // --- breath ---
    const breathAge = time - roarStart;
    breath.visible = breathAge > 0 && breathAge < 2.4;
    if (breath.visible) {
      for (let i = 0; i < BREATH; i += 1) {
        const age = breathAge - 0.06 - (i / BREATH) * 1.25;
        if (age <= 0 || age > 1.1) {
          dummy.scale.setScalar(0);
        } else {
          const angle = seeded(i + 601) * Math.PI * 2;
          // Hollow cone: the squares frame the face instead of hiding it.
          const cone = (0.42 + 0.58 * Math.sqrt(seeded(i + 641))) * unit * 8.5;
          const speed = unit * (3.6 + seeded(i + 677) * 3.4);
          const swirl = angle + age * 1.6;
          dummy.position.set(
            mouth.x + Math.cos(swirl) * cone * age,
            mouth.y + Math.sin(swirl) * cone * age * 0.7 - age * age * unit * 0.7,
            mouth.z + speed * age,
          );
          dummy.rotation.set(age * 9 * seeded(i + 701), age * 11 * seeded(i + 733), i);
          dummy.scale.setScalar(
            unit * (0.07 + seeded(i + 761) * 0.1) * Math.min(1, age * 7) * (1 - smoothstep(0.8, 1.1, age)),
          );
        }
        dummy.updateMatrix();
        breath.setMatrixAt(i, dummy.matrix);
      }
      breath.instanceMatrix.needsUpdate = true;
    }

    // --- rubble ---
    const slamAge = time - slamStart;
    rubble.visible = slamAge > 0 && slamAge < 2.2;
    if (rubble.visible) {
      for (let i = 0; i < RUBBLE; i += 1) {
        const side = i % 2 === 0 ? -1 : 1;
        const angle = seeded(i + 811) * Math.PI * 2;
        const speed = unit * (1.5 + seeded(i + 823) * 5);
        const up = unit * (5 + seeded(i + 853) * 8.5);
        const y = Math.max(unit * 0.08, up * slamAge - 0.5 * unit * 14 * slamAge * slamAge);
        const slide = Math.min(slamAge, (2 * up) / (unit * 14));
        dummy.position.set(
          side * unit * 1.9 + Math.cos(angle) * speed * slide,
          floorY + y,
          unit * 3 + Math.sin(angle) * speed * slide * 0.45,
        );
        dummy.rotation.set(slide * 8 * seeded(i + 877), slide * 9 * seeded(i + 881), slide * 6);
        dummy.scale.setScalar(unit * (0.1 + seeded(i + 907) * 0.24) * (1 - smoothstep(1.6, 2.2, slamAge)));
        dummy.updateMatrix();
        rubble.setMatrixAt(i, dummy.matrix);
      }
      rubble.instanceMatrix.needsUpdate = true;
    }

    // --- screen glass and light ---
    const glassOn = slamAge >= 0 ? 0.9 * (1 - smoothstep(1.7, 2.8, slamAge)) : 0;
    glass.visible = glassOn > 0;
    glass.material.opacity = glassOn;
    const burst = (at: number, strength: number, length: number) =>
      time < at ? 0 : strength * Math.exp(-(time - at) / length);
    const light =
      burst(5.5, 0.2, 0.07) + burst(9.92, 0.12, 0.12) + burst(roarStart, 0.14, 0.12) + burst(slamStart, 0.22, 0.08);
    flash.visible = light > 0.004;
    flash.material.opacity = clamp(light, 0, 0.36);
    haze.material.opacity =
      0.16 * smoothstep(6.4, 8.6, time) + awake * (0.2 + 0.05 * Math.sin(time * 1.75)) +
      roaring * 0.14 + storm * 0.12 * seeded(beat);
    haze.visible = haze.material.opacity > 0;
    previous = time;
  };

  const warmUp = (visible: boolean) => {
    for (const object of [haze, breath, rubble, glass, flash, ...bolts, ...rings.map((ring) => ring.mesh)]) {
      object.visible = visible;
    }
  };

  const dispose = () => {
    scene.remove(group);
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose();
    });
    for (const mesh of [glass, flash]) {
      camera.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    soft.dispose();
    ringTexture.dispose();
  };

  return { update, warmUp, dispose };
}
