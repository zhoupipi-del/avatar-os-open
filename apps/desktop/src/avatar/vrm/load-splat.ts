/**
 * load-splat —— 3DGS (.splat) 高斯点云模型解析与 VRM 兼容适配
 *
 * 标准 `.splat` 二进制格式：每个高斯点占 32 字节（Little-Endian）：
 *   [0..12)  float32 x 3  (position: x, y, z)
 *   [12..24) float32 x 3  (scale)
 *   [24..28) uint8 x 4    (color: r, g, b, a)
 *   [28..32) uint8 x 4    (rotation quaternion)
 *
 * 解析后封装为 THREE.Points 并适配到 VRM 兼容接口，支持直接拖入桌面窗口渲染与呼吸微动。
 */

import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";

export const SPLAT_STRIDE_BYTES = 32;

export function parseSplatBuffer(buffer: ArrayBuffer): THREE.Points {
  const byteLen = buffer.byteLength;
  const count = Math.floor(byteLen / SPLAT_STRIDE_BYTES);
  if (count <= 0) {
    throw new Error("不是有效的 .splat 高斯点云文件（文件过小）");
  }

  const view = new DataView(buffer);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const base = i * SPLAT_STRIDE_BYTES;
    positions[i * 3] = view.getFloat32(base, true);
    positions[i * 3 + 1] = -view.getFloat32(base + 4, true); // Y 轴翻转对齐 Three.js 坐标系
    positions[i * 3 + 2] = view.getFloat32(base + 8, true);

    colors[i * 3] = view.getUint8(base + 24) / 255;
    colors[i * 3 + 1] = view.getUint8(base + 25) / 255;
    colors[i * 3 + 2] = view.getUint8(base + 26) / 255;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingBox();

  const material = new THREE.PointsMaterial({
    size: 0.025,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
  });

  const points = new THREE.Points(geometry, material);
  points.name = "VOID_SPLAT";
  points.frustumCulled = false;
  return points;
}

export async function loadSplatAsVrm(url: string): Promise<VRM> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`加载 .splat 失败（HTTP ${res.status}）`);
  }
  const buffer = await res.arrayBuffer();
  const points = parseSplatBuffer(buffer);
  const group = new THREE.Group();
  group.name = "VOID_SPLAT_ROOT";
  group.add(points);

  let elapsed = 0;
  return {
    scene: group,
    humanoid: {
      getNormalizedBoneNode(boneName: string): THREE.Object3D | null {
        // 让模型体检（inspectModel）与基础呼吸微动识别到根节点
        return boneName === "hips" || boneName === "head" ? group : null;
      },
      getRawBoneNode(): THREE.Object3D | null {
        return group;
      },
    },
    expressionManager: null,
    lookAt: null,
    update(delta: number) {
      elapsed += delta;
      group.position.y = Math.sin(elapsed * 1.8) * 0.015;
    },
  } as unknown as VRM;
}
