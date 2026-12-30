import * as THREE from "three";
import { lerp, smoothstep } from "./math.js";

export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  distance: number;
  update(time: number, shake: number): void;
}

export function createCamera(width: number, height: number): CameraRig {
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(height / (2 * 1250)));
  const camera = new THREE.PerspectiveCamera(fov, width / height, 2, 7000);
  const distance = height / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
  camera.position.set(0, 0, distance);
  camera.lookAt(0, 0, 0);

  return {
    camera,
    distance,
    update(time, shake) {
      const lower = smoothstep(6.9, 8.7, time);
      const approach = smoothstep(8.6, 10.7, time);
      const lunge = smoothstep(10.85, 11.3, time);
      const shakeAmount = time >= 11.15 && time < 11.85 ? shake : 0;
      camera.position.set(
        Math.sin(time * 29) * shakeAmount,
        lerp(0, -height * 0.25, lower) + Math.cos(time * 33) * shakeAmount,
        lerp(distance, distance * 0.82, approach) * lerp(1, 0.76, lunge),
      );
      camera.lookAt(
        Math.sin(time * 23) * shakeAmount * 0.35,
        lerp(0, height * (0.15 + 0.95 * lunge), lower) +
          Math.sin(time * 37) * shakeAmount * 0.3,
        lerp(0, height * 0.1, lunge),
      );
    },
  };
}
