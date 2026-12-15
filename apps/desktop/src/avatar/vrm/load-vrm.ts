/**
 * VRM / 通用骨骼 GLB 加载器
 *
 * - 标准 .vrm：通过 @pixiv/three-vrm 的 VRMLoaderPlugin 加载。
 * - 通用带骨骼 .glb（如 Mixamo / Sketchfab / 卡通战士模型）：
 *   自动扫描骨骼层级并映射到 VRM Humanoid 标准骨骼接口（hips / spine / head / jaw / 四肢），
 *   使无面部 BlendShape 的通用 .glb 也能直接接入呼吸、视线跟随、桌面散步与内置动画播放。
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

const BONE_PATTERNS: Readonly<Record<string, readonly RegExp[]>> = {
  hips: [/^hips?$/i, /^pelvis$/i, /mixamorig.*hips/i],
  spine: [/^spine$/i, /^spine0?1$/i, /mixamorig.*spine$/i],
  chest: [/^chest$/i, /^spine0?2$/i, /upper.?chest/i, /mixamorig.*spine1/i],
  neck: [/^neck$/i, /mixamorig.*neck/i],
  head: [/^head$/i, /mixamorig.*head/i],
  jaw: [/^jaw$/i, /mouth.?open/i, /chin/i],
  leftUpperArm: [/^l_?upperarm$/i, /^left.?upper.?arm$/i, /^upperarm_l$/i, /mixamorig.*leftarm/i],
  rightUpperArm: [/^r_?upperarm$/i, /^right.?upper.?arm$/i, /^upperarm_r$/i, /mixamorig.*rightarm/i],
  leftLowerArm: [/^l_?forearm$/i, /^l_?lowerarm$/i, /^left.?fore.?arm$/i, /mixamorig.*leftforearm/i],
  rightLowerArm: [/^r_?forearm$/i, /^r_?lowerarm$/i, /^right.?fore.?arm$/i, /mixamorig.*rightforearm/i],
  leftUpperLeg: [/^l_?thigh$/i, /^l_?upleg$/i, /^left.?up.?leg$/i, /^left.?thigh$/i, /mixamorig.*leftupleg/i],
  rightUpperLeg: [/^r_?thigh$/i, /^r_?upleg$/i, /^right.?up.?leg$/i, /^right.?thigh$/i, /mixamorig.*rightupleg/i],
  leftLowerLeg: [/^l_?calf$/i, /^l_?shin$/i, /^left.?leg$/i, /^left.?calf$/i, /mixamorig.*leftleg/i],
  rightLowerLeg: [/^r_?calf$/i, /^r_?shin$/i, /^right.?leg$/i, /^right.?calf$/i, /mixamorig.*rightleg/i],
};

function buildBoneLookup(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const allNodes: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj.name) allNodes.push(obj);
  });

  const mapped = new Map<string, THREE.Object3D>();
  for (const [vrmBone, patterns] of Object.entries(BONE_PATTERNS)) {
    for (const re of patterns) {
      const hit = allNodes.find((n) => re.test(n.name.trim()));
      if (hit) {
        mapped.set(vrmBone, hit);
        break;
      }
    }
  }
  return mapped;
}

function wrapGenericGlbAsVrm(scene: THREE.Group, animations: THREE.AnimationClip[]): VRM {
  const boneMap = buildBoneLookup(scene);
  const mixer = animations.length > 0 ? new THREE.AnimationMixer(scene) : null;
  if (mixer && animations[0]) {
    mixer.clipAction(animations[0]).play();
  }

  return {
    scene,
    humanoid: {
      getNormalizedBoneNode(boneName: string): THREE.Object3D | null {
        return boneMap.get(boneName) ?? null;
      },
      getRawBoneNode(boneName: string): THREE.Object3D | null {
        return boneMap.get(boneName) ?? null;
      },
    },
    expressionManager: null,
    lookAt: null,
    update(delta: number) {
      mixer?.update(delta);
    },
  } as unknown as VRM;
}

/**
 * 从 URL 加载 VRM 或通用带骨骼 GLB 模型
 */
export async function loadVrm(url: string): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));

  const gltf = await loader.loadAsync(url);
  const vrm = gltf.userData.vrm as VRM | undefined;

  if (vrm) {
    // VRM 0.x 模型默认面朝 -Z（背对相机），统一转到与 VRM 1.0 相同朝向
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.name = "VOID";
    vrm.scene.frustumCulled = false;
    vrm.scene.traverse((object) => {
      object.frustumCulled = false;
      if ("castShadow" in object) (object as unknown as { castShadow: boolean }).castShadow = true;
      if ("receiveShadow" in object) (object as unknown as { receiveShadow: boolean }).receiveShadow = true;
    });
    vrm.scene.updateMatrixWorld(true);
    return vrm;
  }

  // 回退：尝试作为通用带骨骼 .glb 适配为 VRM 兼容接口
  const wrapped = wrapGenericGlbAsVrm(gltf.scene, gltf.animations ?? []);
  const hasSkeleton =
    wrapped.humanoid.getNormalizedBoneNode("hips") !== null ||
    wrapped.humanoid.getNormalizedBoneNode("head") !== null ||
    wrapped.humanoid.getNormalizedBoneNode("spine") !== null;

  if (!hasSkeleton) {
    throw new Error(`[VOID] File does not contain VRM or humanoid skeleton: ${url}`);
  }

  wrapped.scene.name = "VOID_GLB";
  wrapped.scene.frustumCulled = false;
  wrapped.scene.traverse((object) => {
    object.frustumCulled = false;
    if ("castShadow" in object) (object as unknown as { castShadow: boolean }).castShadow = true;
    if ("receiveShadow" in object) (object as unknown as { receiveShadow: boolean }).receiveShadow = true;
  });
  wrapped.scene.updateMatrixWorld(true);
  return wrapped;
}

/**
 * 彻底释放 VRM / GLB 资源（切换/卸载时调用）
 */
export function disposeVrm(vrm: VRM): void {
  VRMUtils.deepDispose(vrm.scene);
}
