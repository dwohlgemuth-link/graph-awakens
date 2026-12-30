import * as THREE from "three";
import { clamp, seeded } from "./math.js";
import type { ContributionTile } from "./types.js";

export type VoxelPart =
  | "torso"
  | "head"
  | "jaw"
  | "upperLeft"
  | "foreLeft"
  | "handLeft"
  | "upperRight"
  | "foreRight"
  | "handRight";

export interface SurfaceVoxel {
  position: THREE.Vector3;
  part: VoxelPart;
  glow: boolean;
  edge: number;
  seed: number;
}

interface SdfShape {
  part: VoxelPart;
  distance(point: THREE.Vector3): number;
}

const ellipsoid = (
  part: VoxelPart,
  center: THREE.Vector3,
  radii: THREE.Vector3,
): SdfShape => ({
  part,
  distance(point) {
    const x = (point.x - center.x) / radii.x;
    const y = (point.y - center.y) / radii.y;
    const z = (point.z - center.z) / radii.z;
    const k0 = Math.sqrt(x * x + y * y + z * z);
    const k1 = Math.sqrt(
      ((point.x - center.x) ** 2) / radii.x ** 4 +
        ((point.y - center.y) ** 2) / radii.y ** 4 +
        ((point.z - center.z) ** 2) / radii.z ** 4,
    );
    return k1 > 0.00001 ? (k0 * (k0 - 1)) / k1 : -Math.min(radii.x, radii.y, radii.z);
  },
});

const capsule = (
  part: VoxelPart,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
): SdfShape => ({
  part,
  distance(point) {
    const sx = end.x - start.x;
    const sy = end.y - start.y;
    const sz = end.z - start.z;
    const lengthSquared = sx * sx + sy * sy + sz * sz;
    const t = clamp(
      ((point.x - start.x) * sx +
        (point.y - start.y) * sy +
        (point.z - start.z) * sz) /
        lengthSquared,
    );
    return Math.hypot(
      point.x - start.x - sx * t,
      point.y - start.y - sy * t,
      point.z - start.z - sz * t,
    ) - radius;
  },
});

const roundBox = (
  part: VoxelPart,
  center: THREE.Vector3,
  halfSize: THREE.Vector3,
  radius: number,
): SdfShape => ({
  part,
  distance(point) {
    const qx = Math.abs(point.x - center.x) - halfSize.x + radius;
    const qy = Math.abs(point.y - center.y) - halfSize.y + radius;
    const qz = Math.abs(point.z - center.z) - halfSize.z + radius;
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
    return outside + Math.min(Math.max(qx, qy, qz), 0) - radius;
  },
});

const carve = (shape: SdfShape, holes: SdfShape[]): SdfShape => ({
  part: shape.part,
  distance(point) {
    return Math.max(shape.distance(point), ...holes.map((hole) => -hole.distance(point)));
  },
});

function createShapes(): SdfShape[] {
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const shapes: SdfShape[] = [
    ellipsoid("torso", p(0, -0.95, 0), p(1.52, 1.85, 1.12)),
    ellipsoid("torso", p(0, 2.15, -0.42), p(1.72, 1.24, 1.18)),
    ellipsoid("torso", p(-1.45, 0.82, -0.03), p(1.28, 1.04, 1.2)),
    ellipsoid("torso", p(1.45, 0.82, -0.03), p(1.28, 1.04, 1.2)),
    capsule("torso", p(0, 0.65, 0.1), p(0, 1.58, 0.68), 0.72),
    carve(roundBox("head", p(0, 1.62, 1.02), p(1.02, 0.7, 0.92), 0.26), [
      ellipsoid("head", p(-0.47, 1.6, 2.0), p(0.42, 0.2, 0.42)),
      ellipsoid("head", p(0.47, 1.6, 2.0), p(0.42, 0.2, 0.42)),
    ]),
    capsule("head", p(-1.02, 2.12, 1.8), p(-0.08, 1.8, 2.04), 0.19),
    capsule("head", p(1.02, 2.12, 1.8), p(0.08, 1.8, 2.04), 0.19),
    roundBox("head", p(0, 1.2, 1.72), p(0.74, 0.17, 0.42), 0.12),
    capsule("head", p(-0.86, 2.1, 0.9), p(-1.62, 2.75, 0.95), 0.27),
    capsule("head", p(-1.62, 2.75, 0.95), p(-1.55, 3.55, 1.35), 0.16),
    capsule("head", p(0.86, 2.1, 0.9), p(1.62, 2.75, 0.95), 0.27),
    capsule("head", p(1.62, 2.75, 0.95), p(1.55, 3.55, 1.35), 0.16),
    roundBox("jaw", p(0, 0.62, 1.4), p(0.88, 0.2, 0.82), 0.14),
  ];

  for (const side of [-1, 1] as const) {
    const upper: VoxelPart = side < 0 ? "upperLeft" : "upperRight";
    const fore: VoxelPart = side < 0 ? "foreLeft" : "foreRight";
    const hand: VoxelPart = side < 0 ? "handLeft" : "handRight";
    const shoulderX = side * 1.95;
    const elbowX = side * 2.45;
    const palmX = side * 2.7;
    shapes.push(
      capsule(upper, p(shoulderX, 0.74, 0.02), p(elbowX, -1.08, 0.3), 0.72),
      capsule(fore, p(elbowX, -0.9, 0.34), p(side * 2.78, -2.72, 0.68), 0.88),
      roundBox(hand, p(palmX, -3.32, 0.92), p(0.91, 0.63, 0.78), 0.25),
    );

    for (const fingerOffset of [-0.62, -0.22, 0.22, 0.62]) {
      const fingerX = palmX + fingerOffset;
      shapes.push(
        capsule(
          hand,
          p(fingerX, -3.48, 1.24),
          p(fingerX + side * fingerOffset * 0.12, -4.24, 2.04),
          0.19,
        ),
        capsule(
          hand,
          p(fingerX + side * fingerOffset * 0.12, -4.12, 2.02),
          p(fingerX + side * fingerOffset * 0.2, -4.46, 2.65),
          0.125,
        ),
      );
    }
  }
  return shapes;
}

const CRACKS: Array<[THREE.Vector3, THREE.Vector3]> = [
  [new THREE.Vector3(-0.16, -1.7, 0.92), new THREE.Vector3(0.12, -0.6, 1.08)],
  [new THREE.Vector3(0.12, -0.6, 1.08), new THREE.Vector3(-0.28, 0.08, 1.13)],
  [new THREE.Vector3(-0.28, 0.08, 1.13), new THREE.Vector3(-1.23, 0.6, 0.98)],
  [new THREE.Vector3(-1.23, 0.6, 0.98), new THREE.Vector3(-2.2, -0.18, 0.84)],
  [new THREE.Vector3(0.12, -0.6, 1.08), new THREE.Vector3(0.45, 0.14, 1.14)],
  [new THREE.Vector3(0.45, 0.14, 1.14), new THREE.Vector3(1.18, 0.62, 1.02)],
  [new THREE.Vector3(1.18, 0.62, 1.02), new THREE.Vector3(2.1, 0.0, 0.86)],
  [new THREE.Vector3(-0.28, 0.08, 1.13), new THREE.Vector3(-0.58, 0.82, 1.03)],
  [new THREE.Vector3(0.45, 0.14, 1.14), new THREE.Vector3(0.62, 0.92, 1.03)],
];

function pointSegmentDistance(
  point: THREE.Vector3,
  start: THREE.Vector3,
  end: THREE.Vector3,
): number {
  const segment = end.clone().sub(start).setZ(0);
  const offset = point.clone().sub(start).setZ(0);
  const t = clamp(offset.dot(segment) / segment.lengthSq());
  return offset.sub(segment.multiplyScalar(t)).length();
}

function crackGlow(point: THREE.Vector3, step: number): boolean {
  if (point.z < 0.35) return false;
  return CRACKS.some(([start, end]) => pointSegmentDistance(point, start, end) < step * 0.62);
}

export function createSurfaceVoxels(tiles: ContributionTile[], maxCount = 6000): SurfaceVoxel[] {
  const step = 0.155;
  const bounds = {
    minX: -4,
    maxX: 4,
    minY: -4.75,
    maxY: 3.72,
    minZ: -3.1,
    maxZ: 3.25,
  };
  const nx = Math.ceil((bounds.maxX - bounds.minX) / step) + 1;
  const ny = Math.ceil((bounds.maxY - bounds.minY) / step) + 1;
  const nz = Math.ceil((bounds.maxZ - bounds.minZ) / step) + 1;
  const total = nx * ny * nz;
  const distances = new Float32Array(total);
  const owners = new Int8Array(total);
  const shapes = createShapes();
  const plane = nx * ny;
  const indexAt = (x: number, y: number, z: number) => x + nx * y + plane * z;
  const point = new THREE.Vector3();

  for (let z = 0; z < nz; z += 1) {
    point.z = bounds.minZ + z * step;
    for (let y = 0; y < ny; y += 1) {
      point.y = bounds.minY + y * step;
      for (let x = 0; x < nx; x += 1) {
        point.x = bounds.minX + x * step;
        const index = indexAt(x, y, z);
        let nearest = Number.POSITIVE_INFINITY;
        let owner = 0;
        for (let shapeIndex = 0; shapeIndex < shapes.length; shapeIndex += 1) {
          const distance = shapes[shapeIndex].distance(point);
          if (distance < nearest) {
            nearest = distance;
            owner = shapeIndex;
          }
        }
        distances[index] = nearest;
        owners[index] = owner;
      }
    }
  }

  const surface: SurfaceVoxel[] = [];
  for (let z = 1; z < nz - 1; z += 1) {
    for (let y = 1; y < ny - 1; y += 1) {
      for (let x = 1; x < nx - 1; x += 1) {
        const index = indexAt(x, y, z);
        if (distances[index] > 0) continue;
        const isSurface =
          distances[index - 1] >= 0 ||
          distances[index + 1] >= 0 ||
          distances[index - nx] >= 0 ||
          distances[index + nx] >= 0 ||
          distances[index - plane] >= 0 ||
          distances[index + plane] >= 0;
        if (!isSurface) continue;

        const position = new THREE.Vector3(
          bounds.minX + x * step,
          bounds.minY + y * step,
          bounds.minZ + z * step,
        );
        const seed = index * 0.317 + owners[index] * 19;
        surface.push({
          position,
          part: shapes[owners[index]].part,
          glow:
            shapes[owners[index]].part !== "head" &&
            shapes[owners[index]].part !== "jaw" &&
            crackGlow(position, step),
          edge: step * (0.86 + seeded(seed) * 0.24),
          seed,
        });
      }
    }
  }

  if (surface.length <= maxCount) return surface;
  const stride = surface.length / maxCount;
  return Array.from({ length: maxCount }, (_, index) => surface[Math.floor(index * stride)]);
}

export const PART_PIVOTS: Record<VoxelPart, THREE.Vector3> = {
  torso: new THREE.Vector3(0, 0, 0),
  head: new THREE.Vector3(0, 1.48, 1.04),
  jaw: new THREE.Vector3(0, 0.85, 0.75),
  upperLeft: new THREE.Vector3(-1.95, 0.74, 0.02),
  foreLeft: new THREE.Vector3(-2.45, -1.08, 0.3),
  handLeft: new THREE.Vector3(-2.7, -3.32, 0.92),
  upperRight: new THREE.Vector3(1.95, 0.74, 0.02),
  foreRight: new THREE.Vector3(2.45, -1.08, 0.3),
  handRight: new THREE.Vector3(2.7, -3.32, 0.92),
};
