import * as THREE from "three";
import { lerp, smoothstep } from "./math.js";

export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  distance: number;
  /** How far the camera backs off so that the monster fits into a narrow window. */
  backOff: number;
  update(time: number, lunge: number, shake: number): void;
}

/** Smooth, band-limited wobble. Unlike per-frame noise it never looks like stutter. */
const wobble = (time: number, offset: number): number =>
  Math.sin(time * 37.7 + offset) * 0.5 +
  Math.sin(time * 23.3 + offset * 2.1) * 0.35 +
  Math.sin(time * 61.1 + offset * 3.7) * 0.15;

export function createCamera(width: number, height: number): CameraRig {
  const distance = 1250;
  const narrow = Math.max(1, height / width);
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(height / (2 * distance)));
  const camera = new THREE.PerspectiveCamera(fov, width / height, 2, 7000);
  camera.position.set(0, 0, distance);
  camera.lookAt(0, 0, 0);

  return {
    camera,
    distance,
    backOff: distance * (narrow - 1),
    update(time, lunge, shake) {
      const lower = smoothstep(6.6, 9.4, time);
      const approach = smoothstep(7.6, 10.6, time);
      const drift = smoothstep(7.2, 9.5, time);
      const swayX = Math.sin(time * 0.37) * width * 0.012 * drift;
      const swayY = Math.sin(time * 0.29 + 1) * height * 0.008 * drift;
      const x = wobble(time, 0) * shake;
      const y = wobble(time, 4.2) * shake;
      // Sweeps around the monster while it assembles, then settles in front of it.
      const travel = smoothstep(6.5, 10.3, time);
      const orbit = Math.sin(travel * Math.PI * 2) * 0.36 + Math.sin(time * 0.31) * 0.05 * smoothstep(10.3, 13, time);
      // Creeps towards the page while the cracks spread.
      const push = smoothstep(2.4, 5.5, time) * (1 - smoothstep(5.5, 6.6, time));
      const radius =
        lerp(distance, distance * 0.82 * narrow, approach) * lerp(1, 1.04, lunge) * (1 - push * 0.075) *
        (1 + Math.sin(travel * Math.PI) * 0.12);
      camera.position.set(
        Math.sin(orbit) * radius + swayX + x,
        lerp(0, -height * (0.25 - 0.1 * lunge), lower) + swayY + y,
        Math.cos(orbit) * radius,
      );
      camera.lookAt(x * 0.6, lerp(0, height * (0.12 - 0.17 * lunge), lower) + y * 0.6, 0);
      camera.rotateZ((wobble(time, 9.1) * shake) / 2600 - orbit * 0.1);
    },
  };
}
