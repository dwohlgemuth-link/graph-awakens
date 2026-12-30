import * as THREE from "three";
import { createCamera } from "./scene/camera.js";
import { createFractureLayer } from "./scene/fracture.js";
import { createMonster } from "./scene/monster.js";
import { createTileLayer } from "./scene/tiles.js";
import type { ContributionTile, Viewport } from "./scene/types.js";
import type { AwakeningAudio } from "./audio.js";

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
    "position:fixed;inset:0;width:100vw;height:100vh;display:block;z-index:2147483647;pointer-events:none;";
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
      scene.fog = new THREE.Fog(0x030609, viewport.height * 2.15, viewport.width * 2.4);
      const cameraRig = createCamera(viewport.width, viewport.height);
      const camera = cameraRig.camera;
      cameraRig.update(0, 0);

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

      const ambient = new THREE.AmbientLight(0x687a80, 1.7);
      const frontFill = new THREE.DirectionalLight(0x8397a0, 2.5);
      frontFill.position.set(0, viewport.height * 0.28, viewport.height * 0.82);
      const rimLight = new THREE.DirectionalLight(0x9bd5ed, 4.6);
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

      let startTime = 0;
      let lastTime = 0;
      let lastAssemblySound = -1;
      const frame = (now: number) => {
        if (disposed) return;
        if (startTime === 0) startTime = now;
        const time = Math.max(0, (now - startTime) / 1000);
        inspectionTime = time;
        const delta = Math.min(0.05, lastTime === 0 ? 1 / 60 : (now - lastTime) / 1000);
        lastTime = now;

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

        fracture.page.visible = time < 5.55;
        fracture.update(time);
        tileLayer.update(time, delta);
        monster.group.visible = time >= 7.05;
        monster.floor.visible = time >= 6.8;
        const roarShake =
          time >= 11 && time <= 11.85
            ? Math.sin(((time - 11) / 0.85) * Math.PI) * 6
            : 0;
        monster.update(time, pointer);
        cameraRig.update(time, roarShake);

        renderer!.setRenderTarget(null);
        renderer!.render(scene, camera);
        frameId = requestAnimationFrame(frame);
      };

      frameId = requestAnimationFrame((now) => {
        startTime = now;
        lastTime = now;
        frame(now);
      });
    } catch (error) {
      shutdown();
      window.alert(
        `The Graph Awakens couldn't start: ${
          error instanceof Error ? error.message : "The WebGL scene could not be initialized."
        }`,
      );
    }
  };
  image.onerror = () => {
    if (disposed) return;
    shutdown();
    window.alert("The Graph Awakens couldn't decode the captured page image.");
  };
  image.src = dataUrl;
}
