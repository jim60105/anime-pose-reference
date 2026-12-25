// Gives the built-in dummy MToon materials for lighting tests, as VRM 1.0 or VRM 0.x files.
import { readFileSync, writeFileSync } from 'node:fs';
import { readGlb, writeGlb, writeVrm0 } from './vrm0-fixture.mjs';

export const LIT = [0.87, 0.72, 0.65]; // linear RGB
export const SHADE = [0.6, 0.45, 0.42]; // linear RGB

/** Writes a VRM 1.0 copy of `source` whose materials at `indices` (all by default) use MToon. */
export function writeMToon(source, destination, indices) {
  const { json, bin } = readGlb(readFileSync(source));
  json.materials.forEach((material, i) => {
    if (indices && !indices.includes(i)) return;
    material.pbrMetallicRoughness = { ...material.pbrMetallicRoughness, baseColorFactor: [...LIT, 1] };
    material.extensions = {
      ...material.extensions,
      VRMC_materials_mtoon: { specVersion: '1.0', shadeColorFactor: SHADE },
    };
  });
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'VRMC_materials_mtoon'])];
  writeFileSync(destination, writeGlb(json, bin));
}

const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Writes a VRM 0.x copy of `source` whose materials all use the VRM/MToon shader. */
export function writeMToonVrm0(source, destination) {
  writeVrm0(source, destination);
  const { json, bin } = readGlb(readFileSync(destination));
  json.extensions.VRM.materialProperties = json.materials.map((_, i) => ({
    name: 'mtoon-' + i,
    shader: 'VRM/MToon',
    renderQueue: 2000,
    keywordMap: {},
    tagMap: { RenderType: 'Opaque' },
    floatProperties: {},
    // VRM 0.x stores these colours in sRGB; the loader converts them back to linear.
    vectorProperties: { _Color: [...LIT.map(srgb), 1], _ShadeColor: [...SHADE.map(srgb), 1] },
    textureProperties: {},
  }));
  writeFileSync(destination, writeGlb(json, bin));
}
