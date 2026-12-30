import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export const BLOOM_LAYER = 1;

export interface SelectiveBloom {
  render(): void;
  dispose(): void;
}

export function createSelectiveBloom(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  pixelRatio: number,
): SelectiveBloom {
  const bloomLayer = new THREE.Layers();
  bloomLayer.set(BLOOM_LAYER);
  const darkMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const savedMaterials = new Map<THREE.Object3D, THREE.Material | THREE.Material[]>();
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 1.1, 0.46, 0.16);
  const bloomComposer = new EffectComposer(renderer);
  bloomComposer.renderToScreen = false;
  bloomComposer.setPixelRatio(pixelRatio);
  bloomComposer.setSize(width, height);
  bloomComposer.addPass(renderPass);
  bloomComposer.addPass(bloomPass);

  const finalComposer = new EffectComposer(renderer);
  finalComposer.setPixelRatio(pixelRatio);
  finalComposer.setSize(width, height);
  finalComposer.addPass(renderPass);
  finalComposer.addPass(
    new ShaderPass(
      new THREE.ShaderMaterial({
        uniforms: {
          baseTexture: { value: null },
          bloomTexture: { value: bloomComposer.renderTarget2.texture },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D baseTexture;
          uniform sampler2D bloomTexture;
          varying vec2 vUv;
          void main() {
            vec4 base = texture2D(baseTexture, vUv);
            vec3 bloom = texture2D(bloomTexture, vUv).rgb;
            gl_FragColor = vec4(base.rgb + bloom * 0.78, base.a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
      "baseTexture",
    ),
  );

  const darkenNonBloomed = (object: THREE.Object3D) => {
    const renderable = object as THREE.Object3D & {
      isMesh?: boolean;
      isSprite?: boolean;
      material?: THREE.Material | THREE.Material[];
    };
    if (
      (renderable.isMesh || renderable.isSprite) &&
      renderable.material &&
      !bloomLayer.test(renderable.layers)
    ) {
      savedMaterials.set(object, renderable.material);
      renderable.material = darkMaterial;
    }
  };
  const restoreMaterial = (object: THREE.Object3D) => {
    const material = savedMaterials.get(object);
    if (!material) return;
    (object as THREE.Object3D & { material: THREE.Material | THREE.Material[] }).material = material;
    savedMaterials.delete(object);
  };

  return {
    render() {
      const previousBackground = scene.background;
      scene.background = null;
      scene.traverse(darkenNonBloomed);
      bloomComposer.render();
      scene.traverse(restoreMaterial);
      scene.background = previousBackground;
      finalComposer.render();
      renderer.setRenderTarget(null);
    },
    dispose() {
      bloomComposer.dispose();
      finalComposer.dispose();
      renderPass.dispose();
      bloomPass.dispose();
      darkMaterial.dispose();
      savedMaterials.clear();
    },
  };
}
