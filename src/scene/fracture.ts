import * as THREE from "three";
import { seeded, smoothstep } from "./math.js";
import type { ContributionTile, Viewport } from "./types.js";

interface Fragment {
  group: THREE.Group;
  start: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  delay: number;
}

interface Crack {
  line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  startAt: number;
}

export interface FractureLayer {
  page: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  darkTexture: THREE.CanvasTexture;
  fragments: THREE.Group;
  cracks: THREE.Group;
  holes: THREE.InstancedMesh;
  update(time: number): void;
  dispose(): void;
}

function clipHalfPlane(
  polygon: THREE.Vector2[],
  a: number,
  b: number,
  c: number,
): THREE.Vector2[] {
  const clipped: THREE.Vector2[] = [];
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    const currentValue = a * current.x + b * current.y - c;
    const nextValue = a * next.x + b * next.y - c;
    const currentInside = currentValue <= 0.0001;
    const nextInside = nextValue <= 0.0001;

    if (currentInside) clipped.push(current);
    if (currentInside !== nextInside) {
      const amount = currentValue / (currentValue - nextValue);
      clipped.push(
        new THREE.Vector2(
          current.x + (next.x - current.x) * amount,
          current.y + (next.y - current.y) * amount,
        ),
      );
    }
  }
  return clipped;
}

function makeVoronoiSites(width: number, height: number): THREE.Vector2[] {
  const columns = 9;
  const rows = 8;
  const sites: THREE.Vector2[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      const jitterX = (seeded(index * 3 + 9) - 0.5) * 0.68;
      const jitterY = (seeded(index * 5 + 13) - 0.5) * 0.68;
      sites.push(
        new THREE.Vector2(
          ((column + 0.5 + jitterX) / columns) * width,
          ((row + 0.5 + jitterY) / rows) * height,
        ),
      );
    }
  }
  return sites;
}

const CRACK_STEPS = 16;

function makeCrackLines(
  viewport: Viewport,
  tiles: ContributionTile[],
  selectedIndex: number,
): { group: THREE.Group; cracks: Crack[] } {
  const group = new THREE.Group();
  const selected = tiles[selectedIndex];
  const origin = selected
    ? new THREE.Vector2(selected.x + selected.width / 2, selected.y + selected.height / 2)
    : new THREE.Vector2(viewport.width / 2, viewport.height / 2);
  const cracks: Crack[] = [];

  for (let index = 0; index < 28; index += 1) {
    const angle = (index / 28) * Math.PI * 2 + (seeded(index + 41) - 0.5) * 0.24;
    const reach = 0.42 + seeded(index + 71) * 0.72;
    const targetX = THREE.MathUtils.clamp(
      origin.x + Math.cos(angle) * viewport.width * reach,
      0,
      viewport.width,
    );
    const targetY = THREE.MathUtils.clamp(
      origin.y + Math.sin(angle) * viewport.height * reach,
      0,
      viewport.height,
    );
    const bend = (seeded(index + 101) - 0.5) * Math.min(viewport.width, viewport.height) * 0.11;
    const perpendicularX = -Math.sin(angle) * bend;
    const perpendicularY = Math.cos(angle) * bend;
    const corners = [
      origin,
      new THREE.Vector2(
        origin.x + (targetX - origin.x) * 0.34 + perpendicularX,
        origin.y + (targetY - origin.y) * 0.34 + perpendicularY,
      ),
      new THREE.Vector2(
        origin.x + (targetX - origin.x) * 0.68 - perpendicularX * 0.5,
        origin.y + (targetY - origin.y) * 0.68 - perpendicularY * 0.5,
      ),
      new THREE.Vector2(targetX, targetY),
    ];
    const points: THREE.Vector2[] = [];
    for (let segment = 0; segment < 3; segment += 1) {
      const from = corners[segment];
      const to = corners[segment + 1];
      for (let step = 0; step < CRACK_STEPS; step += 1) {
        const jag = step === 0 ? 0 : (seeded(index * 131 + segment * 37 + step * 7) - 0.5) * 11;
        const point = from.clone().lerp(to, step / CRACK_STEPS);
        point.x += -Math.sin(angle) * jag;
        point.y += Math.cos(angle) * jag;
        points.push(point);
      }
    }
    points.push(corners[3]);
    const positions = new Float32Array(points.length * 3);
    points.forEach((point, pointIndex) => {
      positions[pointIndex * 3] = point.x - viewport.width / 2;
      positions[pointIndex * 3 + 1] = viewport.height / 2 - point.y;
      positions[pointIndex * 3 + 2] = 3;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setDrawRange(0, 0);
    const material = new THREE.LineBasicMaterial({
      color: 0xb9c6c8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const line = new THREE.Line(geometry, material);
    group.add(line);
    cracks.push({ line, startAt: 3.5 + seeded(index + 171) * 0.14 });
  }

  return { group, cracks };
}

function makeFragment(
  polygon: THREE.Vector2[],
  center: THREE.Vector2,
  texture: THREE.Texture,
  index: number,
  width: number,
  height: number,
): THREE.Group {
  const group = new THREE.Group();
  const thickness = 3.5 + seeded(index + 201) * 5.5;
  const local = polygon.map((point) => new THREE.Vector2(point.x - center.x, center.y - point.y));

  const frontPositions = [0, 0, 0];
  const frontUvs = [center.x / width, 1 - center.y / height];
  for (const point of local) {
    frontPositions.push(point.x, point.y, 0);
    const screenX = point.x + center.x;
    const screenY = center.y - point.y;
    frontUvs.push(screenX / width, 1 - screenY / height);
  }
  const frontIndices: number[] = [];
  for (let vertex = 0; vertex < local.length; vertex += 1) {
    const next = (vertex + 1) % local.length;
    frontIndices.push(0, vertex + 1, next + 1);
  }
  const frontGeometry = new THREE.BufferGeometry();
  frontGeometry.setAttribute("position", new THREE.Float32BufferAttribute(frontPositions, 3));
  frontGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(frontUvs, 2));
  frontGeometry.setIndex(frontIndices);
  const front = new THREE.Mesh(
    frontGeometry,
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
  );
  front.position.z = 0.15;
  group.add(front);

  const backPositions = [0, 0, -thickness];
  for (const point of local) backPositions.push(point.x, point.y, -thickness);
  const backGeometry = new THREE.BufferGeometry();
  backGeometry.setAttribute("position", new THREE.Float32BufferAttribute(backPositions, 3));
  backGeometry.setIndex(frontIndices.slice().reverse());
  const back = new THREE.Mesh(
    backGeometry,
    new THREE.MeshStandardMaterial({ color: 0x172027, roughness: 0.95, side: THREE.DoubleSide }),
  );
  group.add(back);

  const sidePositions: number[] = [];
  const sideIndices: number[] = [];
  for (let vertex = 0; vertex < local.length; vertex += 1) {
    const next = (vertex + 1) % local.length;
    const start = local[vertex];
    const end = local[next];
    const base = sidePositions.length / 3;
    sidePositions.push(
      start.x, start.y, 0,
      end.x, end.y, 0,
      end.x, end.y, -thickness,
      start.x, start.y, -thickness,
    );
    sideIndices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const sideGeometry = new THREE.BufferGeometry();
  sideGeometry.setAttribute("position", new THREE.Float32BufferAttribute(sidePositions, 3));
  sideGeometry.setIndex(sideIndices);
  sideGeometry.computeVertexNormals();
  const sides = new THREE.Mesh(
    sideGeometry,
    new THREE.MeshStandardMaterial({
      color: 0x303a44,
      roughness: 0.82,
      metalness: 0.16,
      side: THREE.DoubleSide,
    }),
  );
  group.add(sides);

  group.position.set(center.x - width / 2, height / 2 - center.y, 0);
  group.userData.disposeGeometries = [frontGeometry, backGeometry, sideGeometry];
  group.userData.disposeMaterials = [front.material, back.material, sides.material];
  return group;
}

function buildFragments(
  texture: THREE.Texture,
  width: number,
  height: number,
): Fragment[] {
  const sites = makeVoronoiSites(width, height);
  const fragments: Fragment[] = [];

  sites.forEach((site, index) => {
    let polygon = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(width, 0),
      new THREE.Vector2(width, height),
      new THREE.Vector2(0, height),
    ];
    for (let otherIndex = 0; otherIndex < sites.length && polygon.length > 0; otherIndex += 1) {
      if (otherIndex === index) continue;
      const other = sites[otherIndex];
      const a = 2 * (other.x - site.x);
      const b = 2 * (other.y - site.y);
      const c = other.x * other.x + other.y * other.y - site.x * site.x - site.y * site.y;
      polygon = clipHalfPlane(polygon, a, b, c);
    }
    if (polygon.length < 3) return;

    const center = polygon.reduce(
      (sum, point) => sum.add(point),
      new THREE.Vector2(),
    ).multiplyScalar(1 / polygon.length);
    const group = makeFragment(polygon, center, texture, index, width, height);
    const delay = seeded(index + 223) * 0.72;
    const start = new THREE.Vector3(center.x - width / 2, height / 2 - center.y, 0);
    const velocity = new THREE.Vector3(
      (seeded(index + 251) - 0.5) * width * 0.7,
      (seeded(index + 271) - 0.7) * height * 0.5,
      seeded(index + 293) > 0.68
        ? 720 + seeded(index + 307) * 750
        : -180 - seeded(index + 311) * 540,
    );
    const spin = new THREE.Vector3(
      (seeded(index + 331) - 0.5) * 3.6,
      (seeded(index + 353) - 0.5) * 3.8,
      (seeded(index + 373) - 0.5) * 2.8,
    );
    fragments.push({ group, start, velocity, spin, delay });
  });
  return fragments;
}

export function createFractureLayer(
  scene: THREE.Scene,
  image: HTMLImageElement,
  originalTexture: THREE.Texture,
  tiles: ContributionTile[],
  selectedIndex: number,
  viewport: Viewport,
): FractureLayer {
  const page = new THREE.Mesh(
    new THREE.PlaneGeometry(viewport.width, viewport.height),
    new THREE.MeshBasicMaterial({ map: originalTexture }),
  );
  page.position.z = 0;
  page.frustumCulled = false;
  scene.add(page);

  const fractureCanvas = document.createElement("canvas");
  fractureCanvas.width = image.naturalWidth;
  fractureCanvas.height = image.naturalHeight;
  const context = fractureCanvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the fractured-page texture.");
  context.drawImage(image, 0, 0);
  const scaleX = fractureCanvas.width / viewport.width;
  const scaleY = fractureCanvas.height / viewport.height;
  context.fillStyle = "#030609";
  for (const tile of tiles) {
    context.fillRect(
      Math.round(tile.x * scaleX),
      Math.round(tile.y * scaleY),
      Math.ceil(tile.width * scaleX),
      Math.ceil(tile.height * scaleY),
    );
  }
  const darkTexture = new THREE.CanvasTexture(fractureCanvas);
  darkTexture.colorSpace = THREE.SRGBColorSpace;
  darkTexture.minFilter = THREE.LinearFilter;
  darkTexture.magFilter = THREE.LinearFilter;

  const holes = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x030609 }),
    tiles.length,
  );
  holes.frustumCulled = false;
  const matrix = new THREE.Object3D();
  for (let index = 0; index < tiles.length; index += 1) {
    const tile = tiles[index];
    matrix.position.set(
      tile.x + tile.width / 2 - viewport.width / 2,
      viewport.height / 2 - tile.y - tile.height / 2,
      2,
    );
    matrix.scale.set(0, 0, 1);
    matrix.updateMatrix();
    holes.setMatrixAt(index, matrix.matrix);
  }
  holes.instanceMatrix.needsUpdate = true;
  scene.add(holes);

  const crackData = makeCrackLines(viewport, tiles, selectedIndex);
  scene.add(crackData.group);
  const selectedTile = tiles[selectedIndex];
  const selectedCenterX = selectedTile
    ? selectedTile.x + selectedTile.width / 2 - viewport.width / 2
    : 0;
  const selectedCenterY = selectedTile
    ? viewport.height / 2 - selectedTile.y - selectedTile.height / 2
    : 0;

  const fragments = new THREE.Group();
  const fragmentBodies = buildFragments(darkTexture, viewport.width, viewport.height);
  fragmentBodies.forEach((fragment) => fragments.add(fragment.group));
  fragments.visible = false;
  scene.add(fragments);

  const update = (time: number) => {
    const crackGrowth = smoothstep(3.42, 4.52, time);
    const crackFade = time < 5.5 ? 1 : 0;
    for (const crack of crackData.cracks) {
      const progress = smoothstep(crack.startAt, 4.54, time);
      crack.line.geometry.setDrawRange(0, Math.ceil(progress * (CRACK_STEPS * 3 + 1)));
      crack.line.material.opacity = crackFade * 0.8 * crackGrowth;
    }

    const dummy = new THREE.Object3D();
    for (let index = 0; index < tiles.length; index += 1) {
      const tile = tiles[index];
      const centerX = tile.x + tile.width / 2 - viewport.width / 2;
      const centerY = viewport.height / 2 - tile.y - tile.height / 2;
      let holeProgress = 0;
      if (index === selectedIndex) {
        holeProgress = smoothstep(2.48, 2.62, time);
      } else {
        const distance = Math.hypot(centerX - selectedCenterX, centerY - selectedCenterY);
        holeProgress = smoothstep(4 + Math.min(0.82, distance / 2600), 4.16, time);
      }
      dummy.position.set(centerX, centerY, 2);
      dummy.scale.set(
        (tile.width + 0.8) * holeProgress,
        (tile.height + 0.8) * holeProgress,
        1,
      );
      dummy.updateMatrix();
      holes.setMatrixAt(index, dummy.matrix);
    }
    holes.instanceMatrix.needsUpdate = true;
    holes.visible = time < 5.5;

    if (time >= 4 && page.material.map !== darkTexture) {
      page.material.map = darkTexture;
    }

    fragments.visible = time >= 5.5 && time < 7.25;
    for (const fragment of fragmentBodies) {
      const elapsed = Math.max(0, time - 5.5 - fragment.delay);
      fragment.group.position.set(
        fragment.start.x + fragment.velocity.x * elapsed,
        fragment.start.y + fragment.velocity.y * elapsed - 1050 * elapsed * elapsed * 0.5,
        fragment.start.z + fragment.velocity.z * elapsed,
      );
      fragment.group.rotation.set(
        fragment.spin.x * elapsed,
        fragment.spin.y * elapsed,
        fragment.spin.z * elapsed,
      );
      fragment.group.visible = true; // waits in place until its delay is over
    }
    return { crackGrowth, crackFade };
  };

  const dispose = () => {
    page.geometry.dispose();
    page.material.dispose();
    darkTexture.dispose();
    holes.geometry.dispose();
    (holes.material as THREE.Material).dispose();
    crackData.cracks.forEach(({ line }) => {
      line.geometry.dispose();
      line.material.dispose();
    });
    for (const fragment of fragmentBodies) {
      (fragment.group.userData.disposeGeometries as THREE.BufferGeometry[]).forEach((geometry) =>
        geometry.dispose(),
      );
      (fragment.group.userData.disposeMaterials as THREE.Material[]).forEach((material) =>
        material.dispose(),
      );
    }
  };

  return { page, darkTexture, fragments, cracks: crackData.group, holes, update, dispose };
}
