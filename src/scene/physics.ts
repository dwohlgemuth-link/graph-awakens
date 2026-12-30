import type { ContributionTile } from "./types.js";
import { clamp, seeded, smoothstep } from "./math.js";

export interface TileBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  width: number;
  height: number;
  depth: number;
  startAt: number;
  active: boolean;
}

const FIXED_STEP = 1 / 60;
const GRAVITY = 2050;
const CELL_SIZE = 30;

function keyFor(x: number, y: number): string {
  return `${Math.floor(x / CELL_SIZE)},${Math.floor(y / CELL_SIZE)}`;
}

export class TilePhysics {
  readonly bodies: TileBody[];
  /** Time not simulated yet; used to extrapolate so motion is smooth at any refresh rate. */
  remainder = 0;
  landings: number[] = [];
  private accumulator = 0;
  private readonly floorY: number;
  private readonly width: number;
  private readonly height: number;
  private readonly origin: { x: number; y: number };

  constructor(
    tiles: ContributionTile[],
    selectedIndex: number,
    width: number,
    height: number,
  ) {
    this.width = width;
    this.height = height;
    this.floorY = -height / 2;
    const selected = tiles[selectedIndex];
    this.origin = selected
      ? {
          x: selected.x + selected.width / 2 - width / 2,
          y: height / 2 - selected.y - selected.height / 2,
        }
      : { x: 0, y: 0 };
    this.bodies = tiles.map((tile, index) => {
      const x = tile.x + tile.width / 2 - width / 2;
      const y = height / 2 - tile.y - tile.height / 2;
      const radius = Math.max(tile.width, tile.height) * 0.52;
      const distance = Math.hypot(x - this.origin.x, y - this.origin.y);
      return {
        x,
        y,
        z: 8,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        wx: (seeded(index + 11) - 0.5) * 2.5,
        wy: (seeded(index + 71) - 0.5) * 2.5,
        wz: (seeded(index + 131) - 0.5) * 4,
        width: tile.width,
        height: tile.height,
        depth: Math.max(5, radius * 0.68),
        startAt:
          index === selectedIndex
            ? 2.5
            : 4 + Math.min(0.82, distance / 2600),
        active: false,
      };
    });
  }

  update(time: number, delta: number): void {
    this.accumulator += Math.min(delta, 0.1);
    while (this.accumulator >= FIXED_STEP - 1e-6) {
      this.step(time - this.accumulator + FIXED_STEP);
      this.accumulator -= FIXED_STEP;
    }
    this.remainder = this.accumulator;
  }

  private step(time: number): void {
    const gathering = smoothstep(7.05, 9.05, time);
    if (gathering >= 1) return;

    for (let index = 0; index < this.bodies.length; index += 1) {
      const body = this.bodies[index];
      if (time < body.startAt) continue;

      if (!body.active) {
        body.active = true;
        const dx = body.x - this.origin.x;
        const dy = body.y - this.origin.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        body.vx = (dx / distance) * (35 + seeded(index + 9) * 100);
        body.vy = -65 - seeded(index + 41) * 55;
        body.vz = (seeded(index + 81) - 0.35) * 90;
      }

      if (gathering > 0) {
        const angle = index * 2.399 + time * (2.1 + gathering * 4);
        const spread = Math.sqrt((index + 1) / this.bodies.length);
        const radius =
          (1 - gathering) * Math.min(this.width * 0.34, 520) +
          gathering * (70 + spread * Math.min(this.width * 0.24, 390));
        const targetX = Math.cos(angle) * radius;
        const targetY =
          -this.height * 0.42 * (1 - gathering) +
          Math.sin(angle * 1.3) * radius * 0.48;
        const spring = 2.8 + gathering * 5.5;
        body.vx += (targetX - body.x) * spring * FIXED_STEP - body.vx * FIXED_STEP * 2;
        body.vy += (targetY - body.y) * spring * FIXED_STEP - body.vy * FIXED_STEP * 2;
        body.vz += (40 + Math.sin(angle) * 100 - body.z) * spring * FIXED_STEP -
          body.vz * FIXED_STEP * 2;
      } else {
        body.vy -= GRAVITY * FIXED_STEP;
      }

      body.x += body.vx * FIXED_STEP;
      body.y += body.vy * FIXED_STEP;
      body.z += body.vz * FIXED_STEP;
      body.rx += body.wx * FIXED_STEP;
      body.ry += body.wy * FIXED_STEP;
      body.rz += body.wz * FIXED_STEP;

      const halfWidth = body.width * 0.48;
      const halfHeight = body.height * 0.48;
      const left = -this.width / 2 + halfWidth;
      const right = this.width / 2 - halfWidth;
      if (body.x < left || body.x > right) {
        body.x = clamp(body.x, left, right);
        body.vx *= -0.32;
        body.wz *= 0.72;
      }

      const floor = this.floorY + halfHeight;
      if (body.y < floor) {
        body.y = floor;
        if (body.vy < -260) this.landings.push(Math.min(1, -body.vy / 1500));
        if (body.vy < -55) {
          body.vy *= -(0.24 + seeded(index + 211) * 0.2);
          body.vx *= 0.72;
          body.wz *= 0.72;
        } else {
          body.vy = 0;
          body.vx *= 0.9;
          body.wz *= 0.9;
        }
      }

      if (gathering === 0) {
        body.wx *= 0.997;
        body.wy *= 0.997;
        body.wz *= 0.997;
      }
    }

    this.resolveTileContacts();
  }

  private resolveTileContacts(): void {
    const buckets = new Map<string, number[]>();
    for (let index = 0; index < this.bodies.length; index += 1) {
      const body = this.bodies[index];
      if (!body.active) continue;
      const key = keyFor(body.x, body.y);
      const bucket = buckets.get(key) ?? [];
      bucket.push(index);
      buckets.set(key, bucket);
    }

    for (let index = 0; index < this.bodies.length; index += 1) {
      const first = this.bodies[index];
      if (!first.active) continue;
      const cellX = Math.floor(first.x / CELL_SIZE);
      const cellY = Math.floor(first.y / CELL_SIZE);
      const radiusFirst = Math.max(first.width, first.height) * 0.52;

      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          const candidates = buckets.get(`${cellX + ox},${cellY + oy}`);
          if (!candidates) continue;
          for (const otherIndex of candidates) {
            if (otherIndex <= index) continue;
            const second = this.bodies[otherIndex];
            const dx = second.x - first.x;
            const dy = second.y - first.y;
            const distanceSquared = dx * dx + dy * dy;
            const radiusSecond = Math.max(second.width, second.height) * 0.52;
            const minimumDistance = radiusFirst + radiusSecond;
            if (distanceSquared >= minimumDistance * minimumDistance) continue;

            const distance = Math.sqrt(Math.max(distanceSquared, 0.0001));
            const nx = dx / distance;
            const ny = dy / distance;
            const overlap = minimumDistance - distance;
            first.x -= nx * overlap * 0.5;
            first.y -= ny * overlap * 0.5;
            second.x += nx * overlap * 0.5;
            second.y += ny * overlap * 0.5;

            const relativeSpeed = (second.vx - first.vx) * nx + (second.vy - first.vy) * ny;
            if (relativeSpeed < 0) {
              const impulse = -(1 + 0.16) * relativeSpeed * 0.5;
              first.vx -= impulse * nx;
              first.vy -= impulse * ny;
              second.vx += impulse * nx;
              second.vy += impulse * ny;
            }
            first.wz += ny * overlap * 0.015;
            second.wz -= ny * overlap * 0.015;
          }
        }
      }
    }
  }
}
