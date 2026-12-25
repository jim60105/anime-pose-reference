// Converts the built-in VRM 1.0 dummy into a VRM 0.x file for tests. VRM 0.x models face -Z at
// rest, so the conversion rotates the rest geometry 180 degrees about Y before renaming the
// humanoid extension.
import { readFileSync, writeFileSync } from 'node:fs';

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export function readGlb(bytes) {
  if (bytes.readUInt32LE(0) !== 0x46546c67) throw Error('not a GLB file');
  let offset = 12;
  let json;
  let bin;
  while (offset < bytes.length) {
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === JSON_CHUNK) json = JSON.parse(data.toString('utf8'));
    else if (type === BIN_CHUNK) bin = Buffer.from(data);
    offset += 8 + length;
  }
  return { json, bin };
}

export function writeGlb(json, bin) {
  const pad = (buffer, fill) =>
    Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)]);
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const data = pad(bin, 0);
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(body.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, body]);
  };
  const body = Buffer.concat([chunk(JSON_CHUNK, text), chunk(BIN_CHUNK, data)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

/** Multiplies the float components of each element of a tightly packed accessor by `signs`. */
function scale(json, bin, index, signs) {
  const accessor = json.accessors[index];
  if (accessor.componentType !== 5126 || accessor.sparse) throw Error('unsupported accessor');
  const view = json.bufferViews[accessor.bufferView];
  const stride = view.byteStride ?? signs.length * 4;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  for (let i = 0; i < accessor.count; i++)
    signs.forEach((sign, c) => {
      if (sign === 1) return;
      const at = start + i * stride + c * 4;
      bin.writeFloatLE(bin.readFloatLE(at) * sign, at);
    });
}

// Conjugation by R = diag(-1, 1, -1): vectors flip X and Z, a 4x4 matrix M becomes R M R.
const flip = [-1, 1, -1];
const conjugate = Array.from({ length: 16 }, (_, i) => {
  const f = [-1, 1, -1, 1];
  return f[i % 4] * f[Math.floor(i / 4)];
});

export function writeVrm0(source, destination) {
  const { json, bin } = readGlb(readFileSync(source));
  for (const node of json.nodes) {
    if (node.translation) node.translation = node.translation.map((v, i) => v * flip[i]);
    if (node.rotation)
      node.rotation = [-node.rotation[0], node.rotation[1], -node.rotation[2], node.rotation[3]];
    if (node.matrix) node.matrix = node.matrix.map((v, i) => v * conjugate[i]);
  }
  const done = new Set();
  for (const mesh of json.meshes)
    for (const { attributes } of mesh.primitives)
      for (const name of ['POSITION', 'NORMAL']) {
        const index = attributes[name];
        if (index === undefined || done.has(index)) continue;
        done.add(index);
        scale(json, bin, index, flip);
        const accessor = json.accessors[index];
        if (accessor.min && accessor.max)
          for (const c of [0, 2])
            [accessor.min[c], accessor.max[c]] = [-accessor.max[c], -accessor.min[c]];
      }
  for (const skin of json.skins ?? [])
    if (skin.inverseBindMatrices !== undefined && !done.has(skin.inverseBindMatrices)) {
      done.add(skin.inverseBindMatrices);
      scale(json, bin, skin.inverseBindMatrices, conjugate);
    }
  const { humanBones } = json.extensions.VRMC_vrm.humanoid;
  // VRM 0.x names the thumb joints one step further from the palm.
  const legacy = (name) =>
    name.replace('ThumbProximal', 'ThumbIntermediate').replace('ThumbMetacarpal', 'ThumbProximal');
  json.extensions = {
    VRM: {
      specVersion: '0.0',
      exporterVersion: 'anime-pose-reference test fixture',
      meta: { title: 'Studio 0.x', version: '1', author: 'anime-pose-reference' },
      humanoid: {
        humanBones: Object.entries(humanBones).map(([bone, { node }]) => ({
          bone: legacy(bone),
          node,
          useDefaultValues: true,
        })),
      },
      firstPerson: {},
      blendShapeMaster: { blendShapeGroups: [] },
      secondaryAnimation: { boneGroups: [], colliderGroups: [] },
      materialProperties: [],
    },
  };
  json.extensionsUsed = ['VRM'];
  writeFileSync(destination, writeGlb(json, bin));
}
