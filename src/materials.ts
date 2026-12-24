import * as T from 'three';
import type { VRM } from '@pixiv/three-vrm';

export const palette = {
  torso: '8896a8',
  head: 'f7cf76',
  leftUpperArm: '2dc5ce',
  leftLowerArm: '16859e',
  leftHand: '73efce',
  rightUpperArm: 'ff784e',
  rightLowerArm: 'c64b46',
  rightHand: 'ffb583',
  leftUpperLeg: '7589ee',
  leftLowerLeg: '5066ba',
  leftFoot: '99aeff',
  rightUpperLeg: 'c574bc',
  rightLowerLeg: '944f94',
  rightFoot: 'ffabdb',
};
type Part = keyof typeof palette;
function part(name: string): Part {
  if (/head|neck|eye|jaw/i.test(name)) return 'head';
  if (!/^(left|right)/.test(name)) return 'torso';
  const side = name.startsWith('left') ? 'left' : 'right';
  if (/Shoulder/.test(name)) return (side + 'UpperArm') as Part;
  if (/Toes/.test(name)) return (side + 'Foot') as Part;
  return name in palette ? (name as Part) : ((side + 'Hand') as Part);
}
export function assignParts(mesh: T.Mesh, vrm: VRM) {
  const map = new Map<T.Object3D, Part>();
  for (const [name, b] of Object.entries(vrm.humanoid.rawHumanBones)) map.set(b.node, part(name));
  function region(o: T.Object3D | null) {
    while (o) {
      const value = map.get(o);
      if (value) return value;
      o = o.parent;
    }
    return 'torso' as const;
  }
  const skin = mesh as T.SkinnedMesh;
  const parts = skin.skeleton?.bones.map(region);
  const { skinWeight: w, skinIndex: j, position } = mesh.geometry.attributes;
  const ids = new Float32Array(position.count * 3),
    side = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    let key: Part;
    if (w && j && parts) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (w.getComponent(i, k) > w.getComponent(i, best)) best = k;
      key = parts[j.getComponent(i, best)] ?? 'torso';
    } else key = region(mesh);
    new T.Color('#' + palette[key]).convertLinearToSRGB().toArray(ids, i * 3);
    const tint = key.startsWith('left')
      ? '23a6ae'
      : key.startsWith('right')
        ? 'fa724b'
        : key === 'head'
          ? 'e7e2d5'
          : 'bdc6ca';
    new T.Color('#' + tint).toArray(side, i * 3);
  }
  mesh.geometry.setAttribute('partColor', new T.BufferAttribute(ids, 3));
  mesh.geometry.setAttribute('sideColor', new T.BufferAttribute(side, 3));
}
export type Pass = 'color' | 'mannequin' | 'debug' | 'depth' | 'normal' | 'silhouette' | 'part_id';
export function material(
  source: T.Material,
  pass: Pass,
  min: number,
  max: number,
  normalX: 'right' | 'left',
  normalY: 'up' | 'down',
) {
  if (pass === 'color') return source;
  const original = source as T.MeshStandardMaterial & { isOutline?: boolean };
  const m = new T.MeshStandardMaterial({
    color: pass === 'mannequin' ? 0xbfc4cc : 0xffffff,
    roughness: 0.77,
    side: original.side,
    alphaTest: original.alphaTest || (original.transparent ? 0.5 : 0),
    map: original.map ?? null,
    alphaMap: original.alphaMap ?? null,
    opacity: original.opacity,
  });
  m.visible = original.visible && !original.isOutline;
  m.customProgramCacheKey = () => pass;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 partColor; attribute vec3 sideColor; flat varying vec3 vPart; varying vec3 vSide;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vPart=partColor; vSide=sideColor;',
      );
    shader.fragmentShader =
      'flat varying vec3 vPart; varying vec3 vSide; uniform vec2 uRange; uniform float uX, uY;\n' +
      shader.fragmentShader;
    shader.uniforms.uRange = { value: new T.Vector2(min, Math.max(0.000001, max - min)) };
    shader.uniforms.uX = { value: normalX === 'right' ? 1 : -1 };
    shader.uniforms.uY = { value: normalY === 'up' ? 1 : -1 };
    if (pass === 'debug' || pass === 'mannequin') {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        '#include <alphatest_fragment>\n diffuseColor.rgb=' +
          (pass === 'debug' ? 'vSide' : 'diffuse') +
          ';',
      );
      return;
    }
    const value = {
      silhouette: 'vec3(1.0)',
      depth: 'vec3(1.0-0.85*clamp((vViewPosition.z-uRange.x)/uRange.y,0.0,1.0))',
      normal: '0.5+0.5*normalize(normal)*vec3(uX,uY,1.0)',
      part_id: 'vPart',
    }[pass];
    shader.fragmentShader =
      shader.fragmentShader.split('#include <opaque_fragment>')[0] +
      'gl_FragColor=vec4(' +
      value +
      ',1.0);\n}';
  };
  return m;
}
