import * as THREE from "three";
import { smoothstep } from "./math.js";
import { TilePhysics } from "./physics.js";
import type { ContributionTile, Viewport } from "./types.js";

export interface TileLayer {
  /** Returns the impact strengths of cubes that hit the ground in this frame. */
  update(time: number, delta: number): number[];
  inspect(): {
    active: number;
    minY: number;
    maxY: number;
    samples: Array<[number, number, number]>;
    cubesVisible: boolean;
  };
  dispose(): void;
}

export function createTileLayer(
  scene: THREE.Scene,
  texture: THREE.Texture,
  tiles: ContributionTile[],
  selectedIndex: number,
  viewport: Viewport,
): TileLayer {
  const physics = new TilePhysics(tiles, selectedIndex, viewport.width, viewport.height);
  const positions = new Float32Array(tiles.length * 4 * 3);
  const uvs = new Float32Array(tiles.length * 8 * 2);
  const indices: number[] = [];

  tiles.forEach((tile, index) => {
    const vertex = index * 4;
    const u0 = tile.x / viewport.width;
    const u1 = (tile.x + tile.width) / viewport.width;
    const vTop = 1 - tile.y / viewport.height;
    const vBottom = 1 - (tile.y + tile.height) / viewport.height;
    uvs.set([u0, vTop, u1, vTop, u1, vBottom, u0, vBottom], vertex * 2);
    indices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
  });

  const patchGeometry = new THREE.BufferGeometry();
  patchGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  patchGeometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  patchGeometry.setIndex(indices);
  const patchMaterial = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const patches = new THREE.Mesh(patchGeometry, patchMaterial);
  patches.frustumCulled = false;
  scene.add(patches);

  const tileGeometry = new THREE.BoxGeometry(1, 1, 1);
  const tileMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const cubes = new THREE.InstancedMesh(tileGeometry, tileMaterial, tiles.length);
  cubes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cubes.frustumCulled = false;
  cubes.castShadow = true;
  tiles.forEach((tile, index) => cubes.setColorAt(index, new THREE.Color(tile.color)));
  if (cubes.instanceColor) cubes.instanceColor.needsUpdate = true;
  scene.add(cubes);

  const dummy = new THREE.Object3D();
  const corners = [
    [-0.5, 0.5],
    [0.5, 0.5],
    [0.5, -0.5],
    [-0.5, -0.5],
  ] as const;
  const update = (time: number, delta: number): number[] => {
    physics.landings.length = 0;
    physics.update(time, delta);
    const ahead = physics.remainder;
    for (let index = 0; index < tiles.length; index += 1) {
      const tile = tiles[index];
      const body = physics.bodies[index];
      const shaking =
        index === selectedIndex
          ? time < 0.32
            ? Math.sin(time * 48) * (1 - time / 0.32) * 1.15
            : 0
          : 0;
      const dx =
        tile.x +
        tile.width / 2 -
        (tiles[selectedIndex]?.x ?? 0) -
        (tiles[selectedIndex]?.width ?? 0) / 2;
      const dy =
        tile.y +
        tile.height / 2 -
        (tiles[selectedIndex]?.y ?? 0) -
        (tiles[selectedIndex]?.height ?? 0) / 2;
      const distance = Math.hypot(dx, dy);
      const neighborStart = 1.08 + Math.min(0.58, distance / 1900);
      const neighboringShake =
        time >= neighborStart && time < 2.5 && distance < 190
          ? Math.sin((time - neighborStart) * 38 + distance) * 1.1
          : 0;

      const centerX = body.active ? body.x : tile.x + tile.width / 2 - viewport.width / 2;
      const centerY = body.active
        ? body.y
        : viewport.height / 2 - tile.y - tile.height / 2;
      const z = body.active ? body.z + 3 : 3;
      const rotation = new THREE.Euler(
        body.active ? body.rx : 0,
        body.active ? body.ry : 0,
        body.active ? body.rz + shaking * 0.009 : neighboringShake * 0.009,
      );
      const offsetX = body.active ? 0 : shaking + neighboringShake;
      const offsetY =
        neighboringShake === 0 || body.active
          ? 0
          : Math.cos((time - neighborStart) * 35 + distance) * 1.05;
      const center = new THREE.Vector3(centerX + offsetX, centerY + offsetY, z);
      const positionArray = patchGeometry.attributes.position.array as Float32Array;
      const patchScale = body.active ? 0 : 1;
      for (let corner = 0; corner < 4; corner += 1) {
        const [cx, cy] = corners[corner];
        const point = new THREE.Vector3(
          cx * tile.width * patchScale,
          cy * tile.height * patchScale,
          0,
        )
          .applyEuler(rotation)
          .add(center);
        const offset = (index * 4 + corner) * 3;
        positionArray[offset] = point.x;
        positionArray[offset + 1] = point.y;
        positionArray[offset + 2] = point.z;
      }

      const release = body.active ? 1 : 0;
      const fade = 1 - smoothstep(8.98, 9.3, time);
      dummy.position.set(
        body.x + (body.active ? body.vx * ahead : 0),
        body.y + (body.active ? body.vy * ahead : 0),
        body.z + (body.active ? body.vz * ahead : 0),
      );
      dummy.rotation.set(
        body.rx + body.wx * (body.active ? ahead : 0),
        body.ry + body.wy * (body.active ? ahead : 0),
        body.rz + body.wz * (body.active ? ahead : 0),
      );
      dummy.scale.set(body.width * release * fade, body.height * release * fade, body.depth * release * fade);
      dummy.updateMatrix();
      cubes.setMatrixAt(index, dummy.matrix);
    }
    patchGeometry.attributes.position.needsUpdate = true;
    cubes.instanceMatrix.needsUpdate = true;
    patches.visible = time >= 0.025 && time < 9.02;
    cubes.visible = time >= 2.5 && time < 9.3;
    return physics.landings;
  };

  return {
    update,
    inspect() {
      const active = physics.bodies.filter((body) => body.active);
      return {
        active: active.length,
        minY: active.length ? Math.min(...active.map((body) => body.y)) : 0,
        maxY: active.length ? Math.max(...active.map((body) => body.y)) : 0,
        samples: active.slice(0, 5).map((body) => [body.x, body.y, body.z]),
        cubesVisible: cubes.visible,
      };
    },
    dispose() {
      scene.remove(patches, cubes);
      patchGeometry.dispose();
      patchMaterial.dispose();
      tileGeometry.dispose();
      tileMaterial.dispose();
    },
  };
}
