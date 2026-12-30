import * as THREE from "three";
import { clamp, seeded, smoothstep } from "./math.js";
import { BLOOM_LAYER } from "./bloom.js";
import {
  createSurfaceVoxels,
  PART_PIVOTS,
  type SurfaceVoxel,
  type VoxelPart,
} from "./voxel.js";
import type { ContributionTile, Viewport } from "./types.js";

interface PartInstances {
  group: THREE.Group;
  armor: THREE.InstancedMesh;
  cracks: THREE.InstancedMesh;
  armorVoxels: SurfaceVoxel[];
  crackVoxels: SurfaceVoxel[];
}

export interface MonsterPose {
  roar: number;
  lunge: number;
  /** 0..1 punch of the fists hitting the ground, decays quickly. */
  slam: number;
  awake: number;
  roarStart: number;
  slamStart: number;
  mouth: THREE.Vector3;
}

/** Seconds between the inhale and the roar. */
export const ROAR_WINDUP = 0.5;
const FIRST_ROAR = 10.95;
/** Seconds the fists need before they hit. */
export const SLAM_WINDUP = 0.85;
export const FIRST_SLAM = 14.0;
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

export interface MonsterRig {
  group: THREE.Group;
  floor: THREE.Mesh;
  update(time: number, delta: number, pointer: THREE.Vector2): MonsterPose;
  roarAt(time: number): void;
  slamAt(time: number): void;
  dispose(): void;
}

/** Critically damped spring: quick to react, never overshoots, frame-rate independent. */
class Spring {
  value = 0;
  private velocity = 0;
  constructor(private readonly stiffness: number) {}
  step(target: number, delta: number): number {
    const steps = Math.max(1, Math.ceil(delta * 120));
    const h = delta / steps;
    for (let i = 0; i < steps; i += 1) {
      this.velocity +=
        ((target - this.value) * this.stiffness -
          2 * Math.sqrt(this.stiffness) * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

const easeOutBack = (t: number): number => {
  const x = clamp(t) - 1;
  return 1 + 2.1 * x * x * x + 1.1 * x * x;
};

interface Motion {
  arrival: number;
  phase: number;
  dx: number;
  dy: number;
  dz: number;
  spin: number;
  size: number;
  burst: boolean;
}

const PARTS: VoxelPart[] = [
  "torso",
  "head",
  "jaw",
  "upperLeft",
  "foreLeft",
  "handLeft",
  "upperRight",
  "foreRight",
  "handRight",
];

function glowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 2, 64, 64, 62);
    gradient.addColorStop(0, "rgba(110,255,158,0.72)");
    gradient.addColorStop(0.2, "rgba(55,255,124,0.34)");
    gradient.addColorStop(1, "rgba(30,255,100,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTooth(color: number, length: number): THREE.Mesh {
  const tooth = new THREE.Mesh(
    new THREE.ConeGeometry(0.105, length, 5),
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.5,
      metalness: 0.03,
      emissive: 0x7d8f7c,
      emissiveIntensity: 0.55,
    }),
  );
  return tooth;
}

function markBloom(object: THREE.Object3D): void {
  object.layers.enable(BLOOM_LAYER);
}

export function createMonster(
  tiles: ContributionTile[],
  viewport: Viewport,
): MonsterRig {
  const root = new THREE.Group();
  root.position.set(0, -viewport.height * 0.055, 0);
  const unit = viewport.height / 8.7;
  root.scale.setScalar(unit);
  root.rotation.x = -0.07;

  const activity =
    tiles.reduce((sum, tile) => sum + clamp(tile.level / 4), 0) / Math.max(1, tiles.length);
  const voxels = createSurfaceVoxels(tiles, 14000);
  const crackThreshold = 0.24 + activity * 0.74;
  const partInstances = new Map<VoxelPart, PartInstances>();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const armorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.18,
  });
  const crackMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.82 + activity * 0.18,
  });

  for (const part of PARTS) {
    const group = new THREE.Group();
    group.position.copy(PART_PIVOTS[part]);
    if (part === "jaw") {
      group.position.sub(PART_PIVOTS.head);
      partInstances.get("head")!.group.add(group);
    } else {
      root.add(group);
    }
    const partVoxels = voxels.filter((voxel) => voxel.part === part);
    const armorVoxels = partVoxels.filter((voxel) => !voxel.glow);
    const crackVoxels = partVoxels.filter(
      (voxel) => voxel.glow && seeded(voxel.seed + 77) < crackThreshold,
    );
    const armor = new THREE.InstancedMesh(
      geometry,
      armorMaterial,
      Math.max(1, armorVoxels.length),
    );
    const cracks = new THREE.InstancedMesh(
      geometry,
      crackMaterial,
      Math.max(1, crackVoxels.length),
    );
    armor.castShadow = true;
    armor.receiveShadow = true;
    armor.frustumCulled = false;
    armor.visible = armorVoxels.length > 0;
    cracks.visible = crackVoxels.length > 0;
    cracks.frustumCulled = false;
    markBloom(cracks);
    armorVoxels.forEach((voxel, index) => {
      const shade = 0.72 + seeded(voxel.seed + 9) * 0.3;
      armor.setColorAt(index, new THREE.Color("#5d666b").multiplyScalar(shade));
    });
    crackVoxels.forEach((voxel, index) => {
      const ember = 0.88 + seeded(voxel.seed + 19) * (0.25 + (1 - activity) * 0.55);
      cracks.setColorAt(index, new THREE.Color("#4cff84").multiplyScalar(ember));
    });
    if (armor.instanceColor) armor.instanceColor.needsUpdate = true;
    if (cracks.instanceColor) cracks.instanceColor.needsUpdate = true;
    group.add(armor, cracks);
    partInstances.set(part, { group, armor, cracks, armorVoxels, crackVoxels });
  }

  const head = partInstances.get("head")!.group;
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x101915 });
  const eyeGeometry = new THREE.BoxGeometry(0.5, 0.11, 0.1);
  const eyeGlows: THREE.Sprite[] = [];
  const glowTexture = glowSpriteTexture();

  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    eye.name = "monster-eye";
    eye.position.set(side * 0.47, 0.13, 0.72);
    eye.rotation.z = side * 0.3;
    head.add(eye);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0x63ff92,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0,
        depthTest: false,
      }),
    );
    glow.position.set(side * 0.47, 0.13, 1.0);
    glow.scale.set(1.5, 0.9, 1);
    head.add(glow);
    eyeGlows.push(glow);
  }

  const jaw = partInstances.get("jaw")!.group;
  const teeth: THREE.Mesh[] = [];
  const mouthMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    color: 0x0a2415,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mouth = new THREE.Sprite(mouthMaterial);
  const throatLight = new THREE.PointLight(0x4cff84, 0, 0, 0);
  throatLight.position.set(0, -0.55, 0.9);
  head.add(throatLight);
  mouth.position.set(0, -0.6, 0.95);
  mouth.scale.set(2.3, 0.1, 1);
  head.add(mouth);
  for (const x of [-0.62, -0.38, -0.13, 0.13, 0.38, 0.62]) {
    const fang = Math.abs(x) === 0.38;
    const upper = createTooth(0xd6dccf, fang ? 0.44 : 0.26);
    upper.position.set(x, fang ? -0.62 : -0.54, 1.0);
    upper.rotation.z = Math.PI;
    upper.name = "monster-tooth";
    head.add(upper);
    teeth.push(upper);
    const lower = createTooth(0xd6dccf, Math.abs(x) === 0.62 ? 0.4 : 0.22);
    lower.position.set(x * 1.12, Math.abs(x) === 0.62 ? 0.14 : 0.06, 1.36);
    lower.name = "monster-tooth";
    jaw.add(lower);
    teeth.push(lower);
  }

  const shadowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(20000, 20000),
    new THREE.MeshStandardMaterial({ color: 0x040608, roughness: 1, dithering: true }),
  );
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = -viewport.height * 0.5 - 8;
  shadowFloor.receiveShadow = true;

  const debrisGeometry = new THREE.BoxGeometry(1, 1, 1);
  const debrisMaterial = new THREE.MeshStandardMaterial({
    color: 0x77817d,
    roughness: 0.82,
    metalness: 0.12,
    emissive: 0x0b1912,
  });
  const debris = new THREE.InstancedMesh(debrisGeometry, debrisMaterial, 32);
  debris.frustumCulled = false;
  debris.castShadow = true;
  for (let index = 0; index < debris.count; index += 1) {
    debris.setColorAt(index, new THREE.Color("#59625f").multiplyScalar(0.7 + seeded(index + 401) * 0.4));
  }
  if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
  root.add(debris);

  const dummy = new THREE.Object3D();
  type InstancedVoxels = SurfaceVoxel[];
  // Random values are computed once, so a frame only does cheap arithmetic.
  const motions = new Map<InstancedVoxels, Motion[]>();
  const motionFor = (items: InstancedVoxels): Motion[] => {
    let list = motions.get(items);
    if (!list) {
      list = items.map((voxel) => {
        const height = clamp((voxel.position.y + 4.5) / 8.2);
        const angle = seeded(voxel.seed + 55) * Math.PI * 2;
        const reach = 2.2 + seeded(voxel.seed + 61) * 5.5;
        return {
          arrival: 7.75 + height * 1.25 + seeded(voxel.seed + 33) * 0.35,
          phase: seeded(voxel.seed + 71) * Math.PI * 2,
          dx: Math.cos(angle) * reach * 1.5,
          dy: -4.9 - voxel.position.y + seeded(voxel.seed + 81) * 0.3,
          dz: Math.sin(angle) * reach,
          spin: (seeded(voxel.seed + 91) - 0.5) * 7,
          size: voxel.edge * (0.86 + seeded(voxel.seed + 51) * 0.16),
          burst: seeded(voxel.seed + 241) > 0.965,
        };
      });
      motions.set(items, list);
    }
    return list;
  };
  const settled = new Set<InstancedVoxels>();

  /** Cubes lift off the ground, swirl inwards and lock into place. */
  const updateInstances = (
    instances: THREE.InstancedMesh,
    items: InstancedVoxels,
    pivot: THREE.Vector3,
    time: number,
    burst: number,
  ) => {
    const list = motionFor(items);
    const assembled = time > 9.5;
    const onlyBurst = assembled && settled.has(items);
    if (onlyBurst && burst < 0) return;
    for (let index = 0; index < items.length; index += 1) {
      const motion = list[index];
      if (onlyBurst && !motion.burst) continue;
      const voxel = items[index];
      const t = clamp((time - motion.arrival + 0.95) / 0.95);
      const travel = t * t * t * (t * (t * 6 - 15) + 10);
      const away = 1 - travel;
      const swirl = away * travel * 4;
      const grow = clamp((time - 6.9 - motion.phase * 0.08) / 0.35);
      const thrown = motion.burst ? Math.max(0, burst) : 0;
      dummy.position.set(
        voxel.position.x - pivot.x + motion.dx * away + Math.cos(motion.phase + travel * 5) * swirl * 1.5 +
          motion.dx * thrown * 0.22,
        voxel.position.y - pivot.y + motion.dy * away + swirl * 0.8 + thrown * 0.9,
        voxel.position.z - pivot.z + motion.dz * away + Math.sin(motion.phase + travel * 5) * swirl * 1.5 +
          thrown * 2.6,
      );
      const spin = motion.spin * (away + thrown);
      dummy.rotation.set(spin, spin * 0.7, spin * 0.4);
      dummy.scale.setScalar(motion.size * Math.max(0.001, grow));
      dummy.updateMatrix();
      instances.setMatrixAt(index, dummy.matrix);
    }
    if (assembled) settled.add(items);
    instances.instanceMatrix.needsUpdate = true;
  };

  const eyes = head.children.filter((child) => child.name === "monster-eye");
  const yaw = new Spring(55);
  const pitch = new Spring(55);
  const bodyYaw = new Spring(14);
  const bodyLean = new Spring(14);
  let roarStart = FIRST_ROAR;
  let slamStart = FIRST_SLAM;
  let previousLunge = 0;
  const mouthWorld = new THREE.Vector3();
  const shoulderTurn = new THREE.Quaternion();
  const elbowTurn = new THREE.Quaternion();
  const sideTurn = new THREE.Quaternion();
  const shoulder = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  let wasBursting = false;

  const update = (time: number, delta: number, pointer: THREE.Vector2): MonsterPose => {
    // --- roar choreography: wind up, snap forward, tremble, ease back ---
    const since = time - roarStart;
    const windup = smoothstep(-ROAR_WINDUP, -0.06, since) * (1 - smoothstep(-0.06, 0.12, since));
    const strike = since <= 0 ? 0 : easeOutBack(since / 0.42);
    const retreat = 0.55 * smoothstep(1.7, 3.3, since);
    const lunge = (previousLunge + (1 - previousLunge) * strike) - retreat * strike;
    const roar = smoothstep(0, 0.16, since) * (1 - smoothstep(1.25, 1.9, since));

    // --- fists: raise, smash, hold, recover ---
    const hit = time - slamStart;
    const smash = smoothstep(-0.15, 0, hit);
    const raise = smoothstep(-SLAM_WINDUP, -0.24, hit) * (1 - smash);
    const planted = smash * (1 - smoothstep(0.75, 1.9, hit));
    const slam = hit < 0 ? 0 : Math.exp(-hit / 0.3);

    // --- waking up ---
    const rise = smoothstep(7.4, 9.7, time);
    const heave = Math.sin(clamp((time - 7.4) / 2.3) * Math.PI * 3) * (1 - rise) * 0.05;
    const awake = smoothstep(9.55, 10.35, time);
    const eyeOn = smoothstep(9.92, 10.2, time);
    const calm = smoothstep(9.4, 10.4, time);
    const breath = Math.sin((time - 9.4) * 1.75) * calm;

    // --- look at the pointer: up is up, down is down ---
    const attention = smoothstep(10.0, 10.5, time) * (1 - roar * 0.55);
    const lookX = clamp(pointer.x, -1, 1);
    const lookY = clamp(pointer.y - 0.05, -1, 1);
    yaw.step(lookX * 0.62 * attention, delta);
    // The camera sits low, so looking up needs less travel to keep the eyes visible.
    pitch.step(-lookY * (lookY > 0 ? 0.13 : 0.36) * attention, delta);
    bodyYaw.step(lookX * 0.14 * attention, delta);
    bodyLean.step(-lookY * 0.045 * attention, delta);

    root.position.set(
      bodyYaw.value * unit * 0.9,
      viewport.height * (-0.055 - 0.2 * (1 - rise) + heave + breath * 0.007 + windup * 0.02 + raise * 0.05 - planted * 0.07),
      lunge * 220 - windup * 90 - raise * 110 + planted * 90,
    );
    root.scale.set(
      unit * (1 + breath * 0.008),
      unit * (1 + breath * 0.005),
      unit * (1 + breath * 0.014),
    );
    root.rotation.set(
      -0.07 + (1 - rise) * 0.2 - lunge * 0.14 - windup * 0.1 + bodyLean.value - raise * 0.16 + planted * 0.2,
      bodyYaw.value,
      Math.sin(time * 0.6) * 0.008 * calm,
    );

    const headParts = partInstances.get("head")!;
    const tremble = roar * 0.018;
    headParts.group.position.set(
      PART_PIVOTS.head.x,
      PART_PIVOTS.head.y - lunge * 1.4 + breath * 0.035 + windup * 0.22,
      PART_PIVOTS.head.z + lunge * 0.45 - windup * 0.25,
    );
    headParts.group.rotation.set(
      pitch.value + (1 - awake) * 0.55 - windup * 0.3 - roar * 0.12 + breath * 0.012 -
        raise * 0.22 - planted * 0.12 +
        Math.sin(time * 53) * tremble,
      yaw.value + Math.sin(time * 0.43) * 0.02 * calm + Math.sin(time * 47) * tremble,
      -yaw.value * 0.14 + Math.sin(time * 0.55) * 0.012 * calm + Math.sin(time * 41) * tremble,
    );
    headParts.group.scale.setScalar(1 + lunge * 0.28);

    // --- face ---
    const faceOn = smoothstep(9.0, 9.5, time);
    teeth.forEach((tooth) => tooth.scale.setScalar(Math.max(0.001, faceOn)));
    const blinkCycle = (time * 0.23) % 1;
    const blink = time > 13 && roar < 0.01 ? Math.sin(clamp(blinkCycle / 0.045) * Math.PI) : 0;
    eyes.forEach((eye) => {
      eye.visible = faceOn > 0.5;
      eye.scale.y = Math.max(0.06, (0.12 + 0.88 * eyeOn) * (1 - blink) * (1 + roar * 0.35));
    });
    jaw.rotation.x =
      0.05 + (0.03 + breath * 0.03) * calm + windup * 0.12 +
      roar * (0.64 + Math.sin(time * 49) * 0.035) + raise * 0.3 + planted * 0.36;
    mouth.scale.y = 0.35 + roar * 1.5;
    mouth.position.y = -0.55 - roar * 0.3;
    throatLight.intensity = eyeOn * (0.25 + breath * 0.08) + windup * 0.5 + (roar + planted * 0.5 + raise * 0.25) * 2.6;
    eyeMaterial.color.setRGB(
      0.015 + eyeOn * (0.35 + roar * 0.12),
      0.025 + eyeOn * (0.82 + roar * 0.12),
      0.02 + eyeOn * (0.42 + roar * 0.12),
    );
    eyeGlows.forEach((glow) => {
      glow.material.opacity = eyeOn * (1 - blink) * (0.46 + breath * 0.06 + activity * 0.08);
    });
    mouthMaterial.color.setRGB(
      0.05 * eyeOn + roar * 0.55,
      0.25 * eyeOn + roar * 1.6,
      0.1 * eyeOn + roar * 0.8,
    );
    // The cracks beat like a heart: two quick pulses, then rest.
    const pulse = (time * 1.15) % 1;
    const heart = calm * (Math.exp(-pulse * 9) + 0.6 * Math.exp(-Math.max(0, pulse - 0.24) * 11) * (pulse > 0.24 ? 1 : 0));
    crackMaterial.color.setScalar(0.62 + 0.45 * heart + 0.6 * Math.max(roar, slam));

    // --- body parts ---
    const thrown = smoothstep(0, 0.3, since) * (1 - smoothstep(0.55, 1.5, since));
    const bursting = thrown > 0;
    const burst = bursting ? thrown : wasBursting ? 0 : -1;
    wasBursting = bursting;
    for (const [part, data] of partInstances) {
      const side = part.endsWith("Left") ? -1 : part.endsWith("Right") ? 1 : 0;
      if (part.startsWith("upper")) {
        data.group.rotation.z = -side * (0.04 + rise * 0.24 + roar * 0.1 + breath * 0.012 - windup * 0.06);
        data.group.rotation.x = 0.08 + rise * 0.16 - windup * 0.1;
      } else if (part.startsWith("fore")) {
        data.group.rotation.z = side * (0.025 + rise * 0.15 + breath * 0.008);
        data.group.rotation.x = 0.08 + rise * 0.1;
      } else if (part.startsWith("hand")) {
        data.group.rotation.x = -0.12 - rise * 0.22;
        data.group.rotation.z = side * (0.035 + rise * 0.06);
      }
      const pivot = PART_PIVOTS[part];
      if (side !== 0) {
        // The rest pose above stays; the whole arm then swings around the shoulder.
        const left = side < 0;
        shoulder.copy(PART_PIVOTS[left ? "upperLeft" : "upperRight"]);
        elbow.copy(PART_PIVOTS[left ? "foreLeft" : "foreRight"]).sub(shoulder);
        shoulderTurn.setFromAxisAngle(X_AXIS, -(raise * 2.55 + planted * 0.72 + roar * 0.3 + windup * -0.12));
        sideTurn.setFromAxisAngle(Z_AXIS, side * (roar * 0.24 - planted * 0.2 - raise * 0.08));
        shoulderTurn.multiply(sideTurn);
        elbowTurn.setFromAxisAngle(X_AXIS, -(raise * 0.55 + planted * 0.12 + roar * 0.45));
        data.group.position.copy(pivot).sub(shoulder);
        if (!part.startsWith("upper")) {
          data.group.position.sub(elbow).applyQuaternion(elbowTurn).add(elbow);
          data.group.quaternion.premultiply(elbowTurn);
        }
        data.group.position.applyQuaternion(shoulderTurn).add(shoulder);
        data.group.quaternion.premultiply(shoulderTurn);
      }
      const partBurst = part === "jaw" ? -1 : burst;
      updateInstances(data.armor, data.armorVoxels, pivot, time, partBurst);
      updateInstances(data.cracks, data.crackVoxels, pivot, time, partBurst);
    }

    // --- loose cubes ---
    const floating = smoothstep(6.9, 7.4, time) * (1 - smoothstep(8.4, 9.3, time));
    debris.visible = floating > 0 || thrown > 0;
    if (debris.visible) {
      for (let index = 0; index < debris.count; index += 1) {
        const seed = index + 401;
        const angle = seeded(seed) * Math.PI * 2 + time * (0.5 + seeded(seed + 3) * 0.6);
        const distance = 1.5 + seeded(seed + 7) * 4 + thrown * (4 + seeded(seed + 11) * 6);
        dummy.position.set(
          Math.cos(angle) * distance,
          Math.sin(angle * 1.7) * distance * 0.55,
          3.2 + thrown * (2 + seeded(seed + 13) * 3),
        );
        dummy.rotation.set(
          time * (0.6 + seeded(seed + 17)),
          time * (0.8 + seeded(seed + 19)),
          time * (0.7 + seeded(seed + 23)),
        );
        dummy.scale.setScalar(
          (0.11 + seeded(seed + 29) * 0.1) * Math.max(0.001, floating, thrown),
        );
        dummy.updateMatrix();
        debris.setMatrixAt(index, dummy.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;
    }

    root.updateWorldMatrix(true, false);
    head.updateWorldMatrix(false, false);
    mouthWorld.set(0, -0.75, 1.1).applyMatrix4(head.matrixWorld);
    return {
      roar,
      lunge,
      slam,
      awake: eyeOn,
      roarStart,
      slamStart,
      mouth: mouthWorld,
    };
  };

  const slamAt = (time: number) => {
    slamStart = time;
  };

  const roarAt = (time: number) => {
    previousLunge = 0.45;
    roarStart = time;
  };

  const dispose = () => {
    geometry.dispose();
    armorMaterial.dispose();
    crackMaterial.dispose();
    eyeMaterial.dispose();
    eyeGeometry.dispose();
    glowTexture.dispose();
    debrisGeometry.dispose();
    debrisMaterial.dispose();
    root.traverse((object) => {
      const renderable = object as THREE.Object3D & {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      if (renderable.geometry && renderable.geometry !== geometry && renderable.geometry !== debrisGeometry) {
        renderable.geometry.dispose();
      }
      if (renderable.material) {
        for (const material of Array.isArray(renderable.material) ? renderable.material : [renderable.material]) {
          if (
            material !== armorMaterial &&
            material !== crackMaterial &&
            material !== eyeMaterial &&
            material !== debrisMaterial
          ) {
            material.dispose();
          }
        }
      }
    });
  };

  return { group: root, floor: shadowFloor, update, roarAt, slamAt, dispose };
}
