import * as THREE from "three";
import type { AwakeningAudio } from "./audio.js";

export interface ContributionTile {
  x: number;
  y: number;
  width: number;
  height: number;
  level: number;
  color: string;
}

interface Voxel {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  glow: boolean;
  seed: number;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const easeOut = (value: number) => 1 - (1 - clamp01(value)) ** 3;
const easeIn = (value: number) => clamp01(value) ** 2;

function hash(value: number): number {
  const n = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function makeVoxels(tiles: ContributionTile[]): Voxel[] {
  const levels = tiles.length ? tiles.map((tile) => tile.level) : [0];
  const activity = levels.reduce((sum, level) => sum + level, 0) / (levels.length * 4);
  const voxels: Voxel[] = [];

  const halfWidthAt = (x: number, y: number): boolean => {
    const ax = Math.abs(x);
    const torso = y >= -17 && y <= 3 && ax <= 6 + (y + 17) * 0.12;
    const shoulders =
      y >= 0 &&
      y <= 10 &&
      ax <= (y < 5 ? 10 + y * 2 : 20 - (y - 5) * 1.1);
    const neck = y >= 8 && y <= 15 && ax <= 5;
    const headHalfWidth = y >= 14 && y <= 24 ? (y < 17 ? 10 : y > 21 ? 7 : 8) : 0;
    const head = headHalfWidth > 0 && ax <= headHalfWidth;
    const armCenter = 13 + Math.max(0, Math.min(1, (y + 18) / 22)) * 2.5;
    const arms = y >= -19 && y <= 4 && Math.abs(ax - armCenter) <= 3.5;
    const hands = y >= -22 && y <= -17 && ax >= 12 && ax <= 22;
    const fingers =
      y >= -25 &&
      y <= -21 &&
      [13, 16, 19, 22].some((fingerX) => Math.abs(ax - fingerX) <= 0.7);
    return torso || shoulders || neck || head || arms || hands || fingers;
  };

  for (let y = -25; y <= 24; y += 1) {
    for (let x = -24; x <= 24; x += 1) {
      if (!halfWidthAt(x, y)) continue;
      for (let depth = 0; depth < 4; depth += 1) {
        const z = depth * 2 - 3;
        const seed = (x + 29) * 10007 + (y + 31) * 313 + depth * 79;
        const source = tiles.length ? tiles[voxels.length % tiles.length] : undefined;
        const sourceLevel = source?.level ?? 0;
        const isCrack =
          depth === 3 &&
          ((y < 1 && y > -12 && Math.abs(x - (y + 3) * 0.34) < 0.8) ||
            (y >= 14 && y <= 16 && Math.abs(x) < 7));
        const glowChance = 0.022 + activity * 0.24 + (sourceLevel > 0 ? 0.045 : 0);
        const glow = isCrack || (sourceLevel > 0 && hash(seed) < glowChance);
        let color = new THREE.Color(source?.color ?? "#303a35");
        if (glow) {
          color.lerp(new THREE.Color("#29f477"), 0.58);
          color.multiplyScalar(0.82 + hash(seed + 11) * 0.38);
        } else {
          color = new THREE.Color("#38413f").lerp(
            new THREE.Color("#65716a"),
            0.12 + (sourceLevel / 4) * 0.24 + hash(seed + 13) * 0.18,
          );
        }
        voxels.push({ x, y, z, color, glow, seed });
      }
    }
  }

  return voxels;
}

function makeShards(texture: THREE.Texture, width: number, height: number) {
  const columns = 8;
  const rows = 8;
  const count = columns * rows;
  const positions = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const indices: number[] = [];
  const shardOrigins: Array<{ x: number; y: number; width: number; height: number }> = [];
  let vertex = 0;

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const shardWidth = width / columns;
      const shardHeight = height / rows;
      const x = -width / 2 + (column + 0.5) * shardWidth;
      const y = height / 2 - (row + 0.5) * shardHeight;
      shardOrigins.push({ x, y, width: shardWidth, height: shardHeight });
      const u0 = column / columns;
      const u1 = (column + 1) / columns;
      const vTop = 1 - row / rows;
      const vBottom = 1 - (row + 1) / rows;
      uvs.set([u0, vTop, u1, vTop, u1, vBottom, u0, vBottom], vertex * 2);
      indices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
      vertex += 4;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
    transparent: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, geometry, material, shardOrigins };
}

function makeTilePatches(
  texture: THREE.Texture,
  width: number,
  height: number,
  tiles: ContributionTile[],
) {
  const positions = new Float32Array(tiles.length * 4 * 3);
  const uvs = new Float32Array(tiles.length * 4 * 2);
  const indices: number[] = [];
  let vertex = 0;

  for (const tile of tiles) {
    const u0 = tile.x / width;
    const u1 = (tile.x + tile.width) / width;
    const vTop = 1 - tile.y / height;
    const vBottom = 1 - (tile.y + tile.height) / height;
    uvs.set([u0, vTop, u1, vTop, u1, vBottom, u0, vBottom], vertex * 2);
    indices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
    vertex += 4;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, geometry };
}

function makeGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 2, 64, 64, 62);
    gradient.addColorStop(0, "rgba(111,255,158,0.42)");
    gradient.addColorStop(0.24, "rgba(55,255,124,0.18)");
    gradient.addColorStop(1, "rgba(30,255,100,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function awaken(
  dataUrl: string,
  tiles: ContributionTile[],
  selectedIndex: number,
  audio: AwakeningAudio | null,
  onEnd: () => void,
): void {
  let disposed = false;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none;";
  document.documentElement.append(canvas);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x020304, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020304);
  const camera = new THREE.OrthographicCamera(
    -width / 2,
    width / 2,
    height / 2,
    -height / 2,
    0.1,
    4000,
  );
  camera.position.z = 1000;
  camera.lookAt(0, 0, 0);

  const image = new Image();
  const keyGuard = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      disposed = true;
      window.removeEventListener("keydown", keyGuard, true);
      renderer.dispose();
      canvas.remove();
      audio?.stop();
      onEnd();
    }
  };
  window.addEventListener("keydown", keyGuard, true);

  image.onload = () => {
    if (disposed) return;
    window.removeEventListener("keydown", keyGuard, true);
    const texture = new THREE.Texture(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;

    const background = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: texture }),
    );
    background.position.z = -100;
    scene.add(background);

    const shardSet = makeShards(texture, width, height);
    scene.add(shardSet.mesh);
    const tilePatches = makeTilePatches(texture, width, height, tiles);
    scene.add(tilePatches.mesh);

    const tileGeometry = new THREE.BoxGeometry(1, 1, 1);
    const tileMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.1,
      emissive: 0x10361c,
      emissiveIntensity: 0.22,
    });
    const tileMesh = new THREE.InstancedMesh(tileGeometry, tileMaterial, tiles.length);
    tileMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    tileMesh.frustumCulled = false;
    scene.add(tileMesh);

    const holeMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x020304 }),
      tiles.length,
    );
    holeMesh.frustumCulled = false;
    scene.add(holeMesh);

    const voxels = makeVoxels(tiles);
    const unit = Math.min(height * 0.016, width * 0.009);
    const voxelSize = unit * 0.94;
    const voxelGeometry = new THREE.BoxGeometry(voxelSize, voxelSize, voxelSize);
    const voxelMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.15,
      emissive: 0x102717,
      emissiveIntensity: 0.32,
    });
    const monster = new THREE.InstancedMesh(voxelGeometry, voxelMaterial, voxels.length);
    monster.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    monster.frustumCulled = false;
    for (let index = 0; index < voxels.length; index += 1) {
      monster.setColorAt(index, voxels[index].color);
    }
    monster.castShadow = true;
    monster.receiveShadow = true;
    scene.add(monster);

    const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x8dffad });
    const eyeGeometry = new THREE.BoxGeometry(unit * 3.1, unit * 0.68, unit * 0.45);
    const eyes = [-1, 1].map((side) => {
      const eye = new THREE.Mesh(eyeGeometry, eyeMaterial);
      eye.position.set(side * unit * 4.1, unit * 19.5, unit * 5.5);
      eye.visible = false;
      scene.add(eye);
      return eye;
    });
    const glowTexture = makeGlowTexture();
    const glowMaterial = new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0x87ff9e,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const eyeGlows = eyes.map((eye) => {
      const glow = new THREE.Sprite(glowMaterial);
      glow.position.copy(eye.position);
      glow.position.z += 2;
      glow.scale.set(unit * 8, unit * 4, 1);
      glow.visible = false;
      scene.add(glow);
      return glow;
    });

    const ambient = new THREE.AmbientLight(0x9aa99e, 1.35);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xd5ffe2, 2.4);
    keyLight.position.set(-width * 0.26, height * 0.34, 400);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -width * 0.65;
    keyLight.shadow.camera.right = width * 0.65;
    keyLight.shadow.camera.top = height * 0.65;
    keyLight.shadow.camera.bottom = -height * 0.65;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 1800;
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x46ff82, 2.1);
    rimLight.position.set(0, height * 0.18, -350);
    scene.add(rimLight);

    const shadow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0x000000,
        opacity: 0.64,
        transparent: true,
        depthWrite: false,
      }),
    );
    shadow.position.set(0, -height * 0.45, 80);
    shadow.scale.set(width * 0.56, height * 0.13, 1);
    scene.add(shadow);

    const dummy = new THREE.Object3D();
    const black = new THREE.Color(0x020304);
    for (let index = 0; index < tiles.length; index += 1) {
      const tile = tiles[index];
      const x = tile.x + tile.width / 2 - width / 2;
      const y = height / 2 - tile.y - tile.height / 2;
      dummy.position.set(x, y, -68);
      dummy.scale.set(Math.max(2, tile.width * 0.92), Math.max(2, tile.height * 0.92), 7);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      tileMesh.setMatrixAt(index, dummy.matrix);
      tileMesh.setColorAt(
        index,
        new THREE.Color(tile.color).lerp(new THREE.Color("#a5ffb0"), tile.level > 0 ? 0.32 : 0.06),
      );
      dummy.position.set(x, y, -97);
      dummy.scale.set(0, 0, 1);
      dummy.updateMatrix();
      holeMesh.setMatrixAt(index, dummy.matrix);
      holeMesh.setColorAt(index, black);
    }
    tileMesh.instanceMatrix.needsUpdate = true;
    if (tileMesh.instanceColor) tileMesh.instanceColor.needsUpdate = true;
    holeMesh.instanceMatrix.needsUpdate = true;
    holeMesh.visible = true;

    const selected = tiles[selectedIndex];
    const selectedX = selected
      ? selected.x + selected.width / 2 - width / 2
      : 0;
    const selectedY = selected
      ? height / 2 - selected.y - selected.height / 2
      : 0;
    const pointer = { x: 0, y: 0 };
    const onMouseMove = (event: MouseEvent) => {
      pointer.x = (event.clientX / width - 0.5) * 2;
      pointer.y = (0.5 - event.clientY / height) * 2;
    };
    window.addEventListener("mousemove", onMouseMove, { passive: true });

    let startTime = performance.now();
    let frameId = 0;
    let lastAssemblySound = -1;
    let lastFrameTime = 0;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        shutdown();
      }
    };
    const onResize = () => shutdown();

    function shutdown() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frameId);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", onResize);
      audio?.stop();
      renderer.dispose();
      texture.dispose();
      glowTexture.dispose();
      tileGeometry.dispose();
      voxelGeometry.dispose();
      background.geometry.dispose();
      (background.material as THREE.Material).dispose();
      shardSet.geometry.dispose();
      shardSet.material.dispose();
      tilePatches.geometry.dispose();
      (tilePatches.mesh.material as THREE.Material).dispose();
      tileMaterial.dispose();
      voxelMaterial.dispose();
      eyeGeometry.dispose();
      eyeMaterial.dispose();
      glowMaterial.dispose();
      canvas.remove();
      onEnd();
    }

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize, { passive: true });

    const draw = (now: number) => {
      if (disposed) return;
      const time = (now - startTime) / 1000;
      const delta = Math.min(0.05, (now - lastFrameTime) / 1000 || 1 / 60);
      lastFrameTime = now;

      if (time >= 1 && time - delta < 1) audio?.rumble(1.7);
      if (time >= 2.5 && time - delta < 2.5) audio?.impact();
      if (time >= 4 && time - delta < 4) audio?.rumble(1.5);
      if (time >= 5.5 && time - delta < 5.5) audio?.crack();
      if (time >= 9 && time - delta < 9) audio?.assemble();
      if (time >= 9.18 && time - lastAssemblySound > 0.14 && time < 10) {
        audio?.assemble();
        lastAssemblySound = time;
      }
      if (time >= 11 && time - delta < 11) audio?.roar();

      background.visible = time < 5.5;
      shardSet.mesh.visible = time >= 5.5 && time < 7.15;
      tilePatches.mesh.visible = time < 5.5;
      tileMesh.visible = time >= 2.5 && time < 7;
      holeMesh.visible = time >= 2.5 && time < 5.5;
      shadow.visible = time >= 7;

      const selectedJitter =
        time < 0.32 ? Math.sin(time * 48) * (1 - time / 0.32) * 1.15 : 0;
      const patchPositions = tilePatches.geometry.attributes.position.array as Float32Array;
      for (let index = 0; index < tiles.length; index += 1) {
        const tile = tiles[index];
        const baseX = tile.x + tile.width / 2 - width / 2;
        const baseY = height / 2 - tile.y - tile.height / 2;
        const dx = tile.x + tile.width / 2 - (selected?.x ?? 0) - (selected?.width ?? 0) / 2;
        const dy = tile.y + tile.height / 2 - (selected?.y ?? 0) - (selected?.height ?? 0) / 2;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const neighborStart = 1.08 + Math.min(0.58, distance / 1900);
        let progress = 0;
        let holeProgress = 0;
        let x = baseX;
        let y = baseY;
        let rotation = 0;
        let scale = 1;

        if (index === selectedIndex) {
          if (time >= 2.5) {
            const fall = clamp01((time - 2.5) / 1.5);
            progress = fall;
            holeProgress = clamp01((time - 2.5) / 0.12);
            const bounce = Math.sin(fall * Math.PI * 3) * (1 - fall);
            y -= height * 0.52 * easeOut(fall) - bounce * height * 0.018;
            x += width * 0.12 * fall;
            rotation = fall * 0.92 + Math.sin(fall * Math.PI * 4) * (1 - fall) * 0.18;
          }
          x += selectedJitter;
          rotation += selectedJitter * 0.009;
        } else if (time >= neighborStart && time < 2.5 && distance < 190) {
          const shake = Math.sin((time - neighborStart) * 38 + distance) * 1.1;
          x += shake;
          y += Math.cos((time - neighborStart) * 35 + distance) * 1.05;
        } else if (time >= 4) {
          const waveStart = 4 + Math.min(0.75, distance / 2900);
          progress = clamp01((time - waveStart) / 2.3);
          holeProgress = clamp01((time - waveStart) / 0.12);
          y -= height * 0.78 * easeIn(progress);
          x += Math.sin(index * 9.13) * width * 0.045 * progress;
          rotation = (hash(index + 1) - 0.5) * 1.8 * progress;
          scale = 1 - progress * 0.16;
        }

        dummy.position.set(x, y, -28 + index * 0.0001);
        dummy.rotation.set(rotation * 0.18, rotation * 0.42, rotation);
        dummy.scale.set(
          Math.max(0.001, tile.width * 0.92 * scale),
          Math.max(0.001, tile.height * 0.92 * scale),
          Math.max(0.001, Math.min(tile.width, tile.height) * 0.72),
        );
        dummy.updateMatrix();
        tileMesh.setMatrixAt(index, dummy.matrix);
        dummy.position.set(baseX, baseY, -97);
        dummy.scale.set(
          (tile.width + 0.6) * holeProgress,
          (tile.height + 0.6) * holeProgress,
          1,
        );
        dummy.updateMatrix();
        holeMesh.setMatrixAt(index, dummy.matrix);

        const patchRotation = new THREE.Euler(rotation * 0.18, rotation * 0.42, rotation);
        const halfWidth = tile.width / 2;
        const halfHeight = tile.height / 2;
        const corners = [
          [-halfWidth, halfHeight],
          [halfWidth, halfHeight],
          [halfWidth, -halfHeight],
          [-halfWidth, -halfHeight],
        ];
        for (let corner = 0; corner < 4; corner += 1) {
          const [cx, cy] = corners[corner];
          const point = new THREE.Vector3(cx, cy, 0)
            .applyEuler(patchRotation)
            .add(new THREE.Vector3(x, y, -48));
          const offset = (index * 4 + corner) * 3;
          patchPositions[offset] = point.x;
          patchPositions[offset + 1] = point.y;
          patchPositions[offset + 2] = point.z;
        }
      }
      tileMesh.instanceMatrix.needsUpdate = true;
      holeMesh.instanceMatrix.needsUpdate = true;
      tilePatches.geometry.attributes.position.needsUpdate = true;

      for (let index = 0; index < shardSet.shardOrigins.length; index += 1) {
        const shard = shardSet.shardOrigins[index];
        const progress = easeOut((time - 5.5) / 1.5);
        const direction = hash(index + 90) > 0.5 ? 1 : -1;
        const x = shard.x + direction * progress * (28 + (index % 8) * 8);
        const y = shard.y - progress * (22 + Math.floor(index / 8) * 5);
        const z = -100 - progress * (180 + hash(index + 8) * 300);
        const rx = direction * progress * (0.22 + hash(index + 3) * 0.32);
        const ry = -direction * progress * (0.17 + hash(index + 5) * 0.3);
        const rz = direction * progress * (0.12 + hash(index + 6) * 0.3);
        const rotation = new THREE.Euler(rx, ry, rz);
        const center = new THREE.Vector3(x, y, z);
        const halfWidth = shard.width / 2;
        const halfHeight = shard.height / 2;
        const corners = [
          [-halfWidth, halfHeight],
          [halfWidth, halfHeight],
          [halfWidth, -halfHeight],
          [-halfWidth, -halfHeight],
        ];
        for (let corner = 0; corner < 4; corner += 1) {
          const [cx, cy] = corners[corner];
          const point = new THREE.Vector3(cx, cy, 0).applyEuler(rotation).add(center);
          const offset = (index * 4 + corner) * 3;
          shardSet.geometry.attributes.position.array[offset] = point.x;
          shardSet.geometry.attributes.position.array[offset + 1] = point.y;
          shardSet.geometry.attributes.position.array[offset + 2] = point.z;
        }
      }
      shardSet.geometry.attributes.position.needsUpdate = true;
      shardSet.geometry.computeVertexNormals();

      const assembly = easeOut((time - 7) / 2.05);
      const breath = time >= 9 ? Math.sin((time - 9) * 2.15) * 0.008 : 0;
      const lunge = time >= 10 ? easeOut((time - 10) / 1.4) * 0.025 : 0;
      const roarEnvelope =
        time >= 11 && time <= 11.75
          ? Math.sin(((time - 11) / 0.75) * Math.PI) * 1
          : 0;
      const screenShake = roarEnvelope * 5;
      monster.position.set(
        pointer.x * width * 0.012 + Math.sin(time * 47) * screenShake,
        -height * 0.56 * (1 - assembly) + breath * height + Math.cos(time * 39) * screenShake,
        110 + lunge * 180,
      );
      monster.rotation.set(
        -0.035 - lunge * 0.16,
        pointer.x * 0.045 + Math.sin(time * 22) * roarEnvelope * 0.025,
        Math.sin(time * 18) * roarEnvelope * 0.018,
      );
      monster.scale.set(1 + breath + lunge, 1 + breath + lunge, 1 + breath);
      monster.visible = time >= 7;

      for (let index = 0; index < voxels.length; index += 1) {
        const voxel = voxels[index];
        const normalizedHeight = (voxel.y + 25) / 49;
        const arrival = 7 + normalizedHeight * 1.05 + hash(voxel.seed + 20) * 0.28;
        const localAssembly = easeOut((time - arrival) / 0.72);
        const loosening = roarEnvelope * (0.5 + hash(voxel.seed + 24) * 0.5);
        const px =
          voxel.x * unit +
          Math.sin(voxel.seed * 0.01 + time * 34) * loosening * unit * 0.8;
        const py =
          voxel.y * unit -
          height * 0.45 * (1 - localAssembly) +
          Math.cos(voxel.seed * 0.02 + time * 30) * loosening * unit * 0.65;
        const pz =
          voxel.z * unit +
          (hash(voxel.seed + 31) - 0.5) * loosening * unit * 1.1;
        dummy.position.set(px, py, pz);
        const settle = Math.max(0.015, localAssembly);
        dummy.scale.set(voxelSize * settle, voxelSize * settle, voxelSize * settle);
        dummy.updateMatrix();
        monster.setMatrixAt(index, dummy.matrix);
      }
      monster.instanceMatrix.needsUpdate = true;

      for (let index = 0; index < eyes.length; index += 1) {
        const eye = eyes[index];
        eye.visible = time >= 9;
        eye.position.x = (index === 0 ? -1 : 1) * unit * 4.1 + pointer.x * unit * 0.42;
        eye.position.y = unit * 19.5 + pointer.y * unit * 0.25;
        eye.position.z = unit * 5.5;
        eye.scale.setScalar(time >= 9 ? 1 + roarEnvelope * 0.14 : 1);
        eyeGlows[index].visible = eye.visible;
        eyeGlows[index].position.copy(eye.position);
        eyeGlows[index].position.z += unit * 0.6;
      }

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(draw);
    };

    frameId = requestAnimationFrame((now) => {
      startTime = now;
      lastFrameTime = now;
      draw(now);
    });
  };
  image.onerror = () => {
    if (!disposed) {
      disposed = true;
      window.removeEventListener("keydown", keyGuard, true);
      renderer.dispose();
      canvas.remove();
      audio?.stop();
      onEnd();
      window.alert("The Graph Awakens couldn't decode the captured page image.");
    }
  };
  image.src = dataUrl;
}
