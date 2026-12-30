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

export interface MonsterRig {
  group: THREE.Group;
  floor: THREE.Mesh;
  update(time: number, pointer: THREE.Vector2): number;
  dispose(): void;
}

const PARTS: VoxelPart[] = [
  "torso",
  "head",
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
    new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.03 }),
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
  const voxels = createSurfaceVoxels(tiles, 2400);
  const crackThreshold = 0.24 + activity * 0.74;
  const partInstances = new Map<VoxelPart, PartInstances>();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const armorMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.18,
  });
  const crackMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.82 + activity * 0.18,
  });

  for (const part of PARTS) {
    const group = new THREE.Group();
    group.position.copy(PART_PIVOTS[part]);
    root.add(group);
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
      armor.setColorAt(index, new THREE.Color("#77817d").multiplyScalar(shade));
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
  const eyeSocketMaterial = new THREE.MeshStandardMaterial({
    color: 0x111819,
    roughness: 0.94,
  });
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x101915 });
  const eyeGeometry = new THREE.BoxGeometry(0.56, 0.075, 0.085);
  const socketGeometry = new THREE.SphereGeometry(1, 16, 12);
  const eyeGlows: THREE.Sprite[] = [];
  const glowTexture = glowSpriteTexture();

  for (const side of [-1, 1] as const) {
    const socket = new THREE.Mesh(socketGeometry, eyeSocketMaterial);
    socket.position.set(side * 0.43, 0.13, 1.95);
    socket.scale.set(0.39, 0.17, 0.12);
    head.add(socket);

    const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
    eye.name = "monster-eye";
    eye.position.set(side * 0.43, 0.13, 2.18);
    eye.rotation.z = side * 0.16;
    markBloom(eye);
    head.add(eye);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0x63ff92,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0,
      }),
    );
    glow.position.copy(eye.position);
    glow.position.z += 0.045;
    glow.scale.set(1.0, 0.44, 1);
    markBloom(glow);
    head.add(glow);
    eyeGlows.push(glow);

    const brow = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.39, 0),
      new THREE.MeshStandardMaterial({ color: 0x58615e, roughness: 0.84, metalness: 0.12 }),
    );
    brow.position.set(side * 0.43, 0.37, 1.72);
    brow.scale.set(1.42, 0.48, 0.56);
    brow.rotation.z = side * -0.13;
    brow.castShadow = true;
    head.add(brow);
  }

  const mouthMaterial = new THREE.MeshBasicMaterial({ color: 0x0a2415 });
  const mouth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 12),
    mouthMaterial,
  );
  mouth.position.set(0, -0.12, 2.15);
  mouth.scale.set(0.56, 0.018, 0.07);
  markBloom(mouth);
  head.add(mouth);

  const upperTeeth: THREE.Mesh[] = [];
  const lowerTeeth: THREE.Mesh[] = [];
  for (const x of [-0.42, -0.22, 0, 0.22, 0.42]) {
    const upperTooth = createTooth(0xc8d1c8, x === 0 ? 0.28 : 0.19);
    upperTooth.position.set(x, -0.08, 2.16);
    upperTooth.rotation.z = Math.PI;
    upperTooth.rotation.x = 0.08;
    head.add(upperTooth);
    upperTeeth.push(upperTooth);
  }

  const jaw = new THREE.Group();
  jaw.position.set(0, -0.24, 1.95);
  head.add(jaw);
  const chin = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.51, 0),
    new THREE.MeshStandardMaterial({ color: 0x515b59, roughness: 0.88, metalness: 0.12 }),
  );
  chin.position.set(0, -0.2, 0.12);
  chin.scale.set(1.17, 0.43, 0.58);
  chin.castShadow = true;
  jaw.add(chin);
  for (const x of [-0.42, -0.22, 0, 0.22, 0.42]) {
    const tooth = createTooth(0xc8d1c8, x === 0 ? 0.26 : 0.18);
    tooth.position.set(x, -0.015, 0.28);
    tooth.rotation.x = Math.PI / 2;
    jaw.add(tooth);
    lowerTeeth.push(tooth);
  }

  const shadowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(20000, 20000),
    new THREE.MeshStandardMaterial({ color: 0x040608, roughness: 1 }),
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
  const updateInstances = (
    instances: THREE.InstancedMesh,
    items: SurfaceVoxel[],
    pivot: THREE.Vector3,
    time: number,
    roar: number,
    shake: number,
  ) => {
    for (let index = 0; index < items.length; index += 1) {
      const voxel = items[index];
      const normalizedHeight = clamp((voxel.position.y + 4.5) / 8.2);
      const arrival = 7.08 + normalizedHeight * 1.04 + seeded(voxel.seed + 33) * 0.2;
      const assembly = smoothstep(arrival - 0.6, arrival + 0.12, time);
      const flutter = (1 - assembly) * (1 - smoothstep(8.9, 9.3, time));
      const burst = roar * (seeded(voxel.seed + 241) > 0.955 ? 1 : 0);
      const size = voxel.edge * (0.56 + seeded(voxel.seed + 51) * 0.18);
      dummy.position.set(
        voxel.position.x - pivot.x +
          Math.sin(voxel.seed * 0.02 + time * 5) * flutter * 2.4 +
          (seeded(voxel.seed + 55) - 0.5) * burst * 3.2,
        voxel.position.y - pivot.y -
          (1 - assembly) * (4.1 + (1 - normalizedHeight) * 2.8) +
          Math.cos(voxel.seed * 0.019 + time * 6) * flutter * 2.2 +
          (seeded(voxel.seed + 61) - 0.5) * burst * 1.8,
        voxel.position.z - pivot.z +
          flutter * (8 + seeded(voxel.seed + 81) * 9) +
          burst * (12 + shake * 9),
      );
      dummy.rotation.set(
        (seeded(voxel.seed + 91) - 0.5) * flutter * 0.42,
        (seeded(voxel.seed + 101) - 0.5) * flutter * 0.42,
        Math.sin(time * 4 + voxel.seed) * flutter * 0.3,
      );
      dummy.scale.setScalar(size * Math.max(0.015, assembly));
      dummy.updateMatrix();
      instances.setMatrixAt(index, dummy.matrix);
    }
    instances.instanceMatrix.needsUpdate = true;
  };

  const update = (time: number, pointer: THREE.Vector2): number => {
    const assembly = smoothstep(7, 9.0, time);
    const roar =
      smoothstep(10.96, 11.2, time) * (1 - smoothstep(11.52, 11.82, time));
    const eyeOn = smoothstep(9.92, 10.08, time);
    const approach = smoothstep(10.7, 11.3, time);
    const breath = time >= 9 ? Math.sin((time - 9) * 1.8) * 0.025 : 0;
    root.position.set(0, -viewport.height * 0.055 + breath * viewport.height, approach * 220);
    root.scale.set(unit * (1 + breath * 0.38), unit * (1 + breath), unit * (1 + breath * 0.38));
    root.rotation.x = -0.07 - approach * 0.14;

    const headParts = partInstances.get("head")!;
    headParts.group.position.set(
      PART_PIVOTS.head.x,
      PART_PIVOTS.head.y - approach * 1.4,
      PART_PIVOTS.head.z + approach * 0.45,
    );
    headParts.group.rotation.set(
      pointer.y * 0.1 - approach * 0.08,
      pointer.x * 0.2 + Math.sin(time * 0.4) * 0.018,
      Math.sin(time * 0.55) * 0.012,
    );
    headParts.group.scale.setScalar(1 + approach * 0.28);
    jaw.rotation.x = roar * 0.92;
    mouth.scale.y = 0.025 + roar * 0.38;
    mouth.visible = true;
    eyeMaterial.color.setRGB(
      0.015 + eyeOn * (0.35 + roar * 0.12),
      0.025 + eyeOn * (0.82 + roar * 0.12),
      0.02 + eyeOn * (0.42 + roar * 0.12),
    );
    eyeGlows.forEach((glow) => {
      glow.material.opacity =
        eyeOn * (0.42 + Math.sin(time * 2.3) * 0.08 + activity * 0.08);
    });
    mouthMaterial.color.setRGB(
      0.01 + roar * 0.2,
      0.03 + roar * 0.88,
      0.015 + roar * 0.38,
    );
    upperTeeth.forEach((tooth) => {
      tooth.visible = true;
    });
    lowerTeeth.forEach((tooth) => {
      tooth.visible = true;
    });

    for (const [part, data] of partInstances) {
      if (part === "head") continue;
      const side = part.endsWith("Left") ? -1 : part.endsWith("Right") ? 1 : 0;
      if (part.startsWith("upper")) {
        data.group.rotation.z = -side * (0.04 + assembly * 0.24 + roar * 0.07);
        data.group.rotation.x = 0.08 + assembly * 0.16;
      } else if (part.startsWith("fore")) {
        data.group.rotation.z = side * (0.025 + assembly * 0.15);
        data.group.rotation.x = 0.08 + assembly * 0.1;
      } else if (part.startsWith("hand")) {
        data.group.rotation.x = -0.12 - assembly * 0.22;
        data.group.rotation.z = side * (0.035 + assembly * 0.06);
      }

      const pivot = PART_PIVOTS[part];
      updateInstances(data.armor, data.armorVoxels, pivot, time, roar, approach);
      updateInstances(data.cracks, data.crackVoxels, pivot, time, roar, approach);
    }

    const headPivot = PART_PIVOTS.head;
    updateInstances(
      headParts.armor,
      headParts.armorVoxels,
      headPivot,
      time,
      roar,
      approach,
    );
    updateInstances(
      headParts.cracks,
      headParts.crackVoxels,
      headPivot,
      time,
      roar,
      approach,
    );

    for (let index = 0; index < debris.count; index += 1) {
      const seed = index + 401;
      const phase = smoothstep(10.98, 11.18, time) * (1 - smoothstep(11.42, 11.78, time));
      const angle = seeded(seed) * Math.PI * 2 + time * (2 + seeded(seed + 3));
      const distance = 1.5 + seeded(seed + 7) * 4 + phase * (8 + seeded(seed + 11) * 12);
      dummy.position.set(
        Math.cos(angle) * distance,
        Math.sin(angle * 1.7) * distance * 0.55,
        3.2 + phase * (12 + seeded(seed + 13) * 16),
      );
      dummy.rotation.set(
        time * (0.6 + seeded(seed + 17) * 2),
        time * (0.8 + seeded(seed + 19) * 2),
        time * (0.7 + seeded(seed + 23) * 2),
      );
      dummy.scale.setScalar(0.11 + seeded(seed + 29) * 0.1);
      dummy.updateMatrix();
      debris.setMatrixAt(index, dummy.matrix);
    }
    debris.instanceMatrix.needsUpdate = true;

    return assembly;
  };

  const dispose = () => {
    geometry.dispose();
    armorMaterial.dispose();
    crackMaterial.dispose();
    eyeSocketMaterial.dispose();
    eyeMaterial.dispose();
    eyeGeometry.dispose();
    socketGeometry.dispose();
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
            material !== eyeSocketMaterial &&
            material !== eyeMaterial &&
            material !== debrisMaterial
          ) {
            material.dispose();
          }
        }
      }
    });
  };

  return { group: root, floor: shadowFloor, update, dispose };
}
