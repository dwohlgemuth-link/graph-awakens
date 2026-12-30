import * as THREE from "three";
import { text } from "./i18n.js";
import { createCamera } from "./scene/camera.js";
import { createFractureLayer } from "./scene/fracture.js";
import { smoothstep } from "./scene/math.js";
import { createEffects } from "./scene/effects.js";
import { createMonster, FIRST_SLAM, ROAR_WINDUP, SLAM_WINDUP } from "./scene/monster.js";
import { createTileLayer } from "./scene/tiles.js";
import type { ContributionTile, Viewport } from "./scene/types.js";
import type { AwakeningAudio } from "./audio.js";

/** Seconds between scheduling the soundtrack and the first animated frame. */
const START_LEAD = 0.25;

export type { ContributionTile } from "./scene/types.js";

export function awaken(
  dataUrl: string,
  tiles: ContributionTile[],
  selectedIndex: number,
  audio: AwakeningAudio | null,
  onEnd: () => void,
): void {
  let disposed = false;
  let frameId = 0;
  let renderer: THREE.WebGLRenderer | undefined;
  const cleanup: Array<() => void> = [];
  const viewport: Viewport = {
    width: window.innerWidth,
    height: window.innerHeight,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  };
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;display:block;z-index:2147483647;pointer-events:auto;";
  document.documentElement.append(canvas);

  const shutdown = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frameId);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("mousemove", onMouseMove);
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    renderer?.dispose();
    canvas.remove();
    audio?.stop();
    onEnd();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    shutdown();
  };
  const onResize = () => shutdown();
  const pointer = new THREE.Vector2();
  const onMouseMove = (event: MouseEvent) => {
    pointer.set(
      (event.clientX / viewport.width - 0.5) * 2,
      (0.5 - event.clientY / viewport.height) * 2,
    );
  };
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("mousemove", onMouseMove, { passive: true });
  // The overlay owns all input, so the hidden page cannot scroll or open links.
  const block = (event: Event) => event.preventDefault();
  canvas.addEventListener("wheel", block, { passive: false });
  canvas.addEventListener("contextmenu", block);

  const image = new Image();
  image.onload = () => {
    if (disposed) return;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: false,
        antialias: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(viewport.pixelRatio);
      renderer.setSize(viewport.width, viewport.height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setClearColor(0x030609, 1);
      renderer.shadowMap.enabled = false;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x030609);
      const cameraRig = createCamera(viewport.width, viewport.height);
      scene.fog = new THREE.Fog(
        0x030609,
        viewport.height * 2.15 + cameraRig.backOff,
        Math.max(viewport.width * 2.4, viewport.height * 3.4) + cameraRig.backOff,
      );
      const camera = cameraRig.camera;
      cameraRig.update(0, 0, 0);

      const texture = new THREE.Texture(image);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      cleanup.push(() => texture.dispose());

      const fracture = createFractureLayer(
        scene,
        image,
        texture,
        tiles,
        selectedIndex,
        viewport,
      );
      fracture.page.material.fog = false;
      fracture.page.material.toneMapped = false;
      cleanup.push(() => fracture.dispose());

      const tileLayer = createTileLayer(scene, texture, tiles, selectedIndex, viewport);
      cleanup.push(() => tileLayer.dispose());

      const monster = createMonster(tiles, viewport);
      monster.group.visible = false;
      monster.floor.visible = false;
      scene.add(monster.group, monster.floor);
      cleanup.push(() => {
        scene.remove(monster.group, monster.floor);
        monster.floor.geometry.dispose();
        (monster.floor.material as THREE.Material).dispose();
        monster.dispose();
      });

      const ambient = new THREE.AmbientLight(0x4a5a66, 0.6);
      const frontFill = new THREE.DirectionalLight(0x9fb4c0, 0.9);
      frontFill.position.set(0, viewport.height * 0.28, viewport.height * 0.82);
      const rimLight = new THREE.DirectionalLight(0xa8e4ff, 10);
      rimLight.position.set(-viewport.width * 0.28, viewport.height * 0.76, -viewport.height * 0.72);
      scene.add(ambient, frontFill, rimLight);

      const inspectWindow = window as Window & {
        __graphAwakensInspect?: () => unknown;
      };
      let inspectionTime = 0;
      inspectWindow.__graphAwakensInspect = () => {
        scene.updateMatrixWorld(true);
        const eyes: number[][] = [];
        monster.group.traverse((object) => {
          if (object.name === "monster-eye") {
            eyes.push(object.getWorldPosition(new THREE.Vector3()).project(camera).toArray());
          }
        });
        return {
          time: inspectionTime,
          pageVisible: fracture.page.visible,
          fragmentsVisible: fracture.fragments.visible,
          monsterVisible: monster.group.visible,
          monsterTransform: {
            position: monster.group.position.toArray(),
            scale: monster.group.scale.toArray(),
          },
          monsterChildren: monster.group.children.map((child) => ({
            visible: child.visible,
            children: child.children.length,
            instances: (child as THREE.InstancedMesh).isInstancedMesh
              ? (child as THREE.InstancedMesh).count
              : undefined,
          })),
          camera: camera.position.toArray(),
          eyes,
          tilePhysics: tileLayer.inspect(),
          render: { ...renderer!.info.render },
          canvas: {
            connected: canvas.isConnected,
            width: canvas.width,
            height: canvas.height,
            contextLost: renderer!.getContext().isContextLost(),
            contextAttributes: renderer!.getContext().getContextAttributes(),
          },
        };
      };
      cleanup.push(() => {
        delete inspectWindow.__graphAwakensInspect;
      });

      const effects = createEffects(scene, camera, tiles, viewport);
      cleanup.push(() => effects.dispose());

      let startTime = 0;
      let lastTime = 0;
      let currentTime = 0;
      let busyUntil = FIRST_SLAM + 2.2;
      let nextIsRoar = true;
      canvas.addEventListener("pointerdown", (event) => {
        // Poke the monster: it answers with a roar, then with its fists, in turns.
        if (event.button !== 0 || currentTime < busyUntil) return;
        if (nextIsRoar) {
          monster.roarAt(currentTime + ROAR_WINDUP);
          audio?.roar(currentTime + ROAR_WINDUP);
          busyUntil = currentTime + 3.2;
        } else {
          monster.slamAt(currentTime + SLAM_WINDUP);
          audio?.slam(currentTime + SLAM_WINDUP);
          busyUntil = currentTime + 3;
        }
        nextIsRoar = !nextIsRoar;
      });

      const kick = (time: number, at: number, strength: number, length: number) =>
        time < at ? 0 : strength * Math.exp(-(time - at) / length);

      const frame = (now: number) => {
        if (disposed) return;
        const delta = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
        lastTime = now;
        // The picture follows the sound the listener really hears. While nothing moves yet
        // it may jump there; later it only runs a little faster or slower.
        const heard = audio?.position(now) ?? null;
        if (heard !== null) {
          const error = heard - (now - startTime) / 1000;
          const limit = currentTime < 0.3 ? Infinity : delta * 0.15;
          startTime -= Math.max(-limit, Math.min(limit, error)) * 1000;
        }
        const time = Math.max(currentTime, (now - startTime) / 1000);
        currentTime = time;
        inspectionTime = time;

        fracture.page.visible = time < 5.55;
        fracture.update(time);
        for (const strength of tileLayer.update(time, delta)) audio?.land(strength);
        monster.group.visible = time >= 6.9;
        monster.floor.visible = time >= 5.5;
        const pose = monster.update(time, delta, pointer);
        const shake =
          kick(time, 4, 5, 0.28) +
          smoothstep(4.5, 5.5, time) * (time < 5.5 ? 3 : 0) +
          kick(time, 5.5, 26, 0.34) +
          kick(time, 8, 6, 0.16) +
          kick(time, 8.55, 7, 0.16) +
          kick(time, 9.1, 9, 0.18) +
          kick(time, 9.45, 12, 0.2) +
          pose.roar * 17 +
          pose.slam * 44;
        cameraRig.update(time, pose.lunge, shake);
        effects.update(time, delta, pose);

        renderer!.setRenderTarget(null);
        renderer!.render(scene, camera);
        frameId = requestAnimationFrame(frame);
      };

      // Compile every shader and upload every texture and cube before the clock starts.
      // Otherwise the first frame of the crack, the shatter and the monster would hitch.
      const warmUp = () => {
        const objects = [fracture.fragments, monster.floor, monster.group];
        const fragmentParts = fracture.fragments.children;
        monster.update(6.95, 0, pointer);
        renderer!.initTexture(texture);
        renderer!.initTexture(fracture.darkTexture);
        fracture.fragments.visible = true;
        fragmentParts.forEach((part) => (part.visible = true));
        const culled: THREE.Object3D[] = [];
        scene.traverse((object) => {
          if (object.frustumCulled) {
            object.frustumCulled = false;
            culled.push(object);
          }
        });
        for (const showMonster of [false, true]) {
          monster.floor.visible = true;
          monster.group.visible = showMonster;
          effects.warmUp(true);
          renderer!.render(scene, camera);
        }
        effects.warmUp(false);
        culled.forEach((object) => (object.frustumCulled = true));
        objects.forEach((object) => (object.visible = false));
        // Leave the untouched page on screen, so none of this is ever seen.
        fracture.update(0);
        tileLayer.update(0, 0);
        renderer!.setRenderTarget(null);
        renderer!.render(scene, camera);
      };
      warmUp();

      const begin = () => {
        if (disposed) return;
        // The callback's own timestamp is stale after the warm-up, so read the clock here.
        // The lead gives the audio time to be scheduled; both then start at the same moment.
        const now = performance.now();
        audio?.start(START_LEAD);
        startTime = now + START_LEAD * 1000;
        lastTime = now;
        frame(now);
      };
      // Usually the soundtrack has been ready for a long time. If not, the page simply waits a moment.
      const patience = new Promise<void>((resolve) => window.setTimeout(resolve, 2500));
      void Promise.race([audio?.ready, patience]).then(() => {
        if (!disposed) frameId = requestAnimationFrame(begin);
      });
    } catch (error) {
      shutdown();
      window.alert(
        `${text("errorStart")} ${
          error instanceof Error ? error.message : text("errorWebgl")
        }`,
      );
    }
  };
  image.onerror = () => {
    if (disposed) return;
    shutdown();
    window.alert(text("errorDecode"));
  };
  image.src = dataUrl;
}
