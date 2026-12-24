import * as T from 'three';
import { canvas, png } from './projection.js';
import type { Pose, Vec } from './pose.js';

export function sheet(r: T.WebGLRenderer, scene: T.Scene, main: T.Camera, box: T.Box3, pose: Pose) {
  const W = 1120,
    H = 1336,
    tile = 528,
    h = 578;
  const ctx = canvas(W, H);
  const ink = '#182938',
    muted = '#6e7b83';
  function rect(x: number, y: number, w: number, h: number, c: string) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  }
  function text(s: string, x: number, y: number, size = 16, color = ink, bold = false) {
    ctx.fillStyle = color;
    ctx.font = (bold ? 'bold ' : '') + size + 'px ' + (bold ? 'Arial, sans-serif' : 'monospace');
    ctx.fillText(s, x, y);
  }
  rect(0, 0, W, H, '#e6ebeb');
  rect(24, 26, 7, 53, '#168d93');
  text('POSE  /  STUDIO', 47, 42, 16, muted);
  text(pose.id.slice(0, 32), 46, 79, 32, ink, true);
  rect(828, 55, 13, 13, '#23a6ae');
  text('LEFT', 853, 67, 17);
  rect(958, 55, 13, 13, '#fa724b');
  text('RIGHT', 983, 67, 17);
  const grid = new T.GridHelper(12, 60, 0x96a5ac, 0xd5dfdf);
  grid.material.transparent = true;
  grid.material.opacity = 0.65;
  scene.add(grid);
  const center = box.getCenter(new T.Vector3()),
    span = box.getSize(new T.Vector3()).length() * 1.14;
  const views: Vec[] = [
    [0, 0, 1],
    [0, 0, 1],
    [-1, 0, 0],
    [0, 1, 1],
  ];
  views.forEach((v, i) => {
    const x = 24 + (i % 2) * (tile + 16),
      y = 106 + Math.floor(i / 2) * (h + 16);
    const cam =
      i === 0
        ? main
        : new T.OrthographicCamera(-span * 0.5, span * 0.5, span * 0.5, -span * 0.5, 0.01, span * 8);
    if (i) {
      cam.position.copy(center).addScaledVector(new T.Vector3(...v).normalize(), span * 3);
      cam.lookAt(center);
      cam.updateMatrixWorld();
    }
    const [w0, h0] = pose.camera.resolution;
    const aspect = i ? 1 : w0 / h0;
    const w = Math.max(1, Math.min(tile, Math.round(tile * aspect))),
      hh = Math.max(1, Math.min(tile, Math.round(tile / aspect)));
    rect(x, y, tile, h, '#f9fbfa');
    rect(x, y + 49, tile, 1, '#dfe6e6');
    text('0' + (i + 1), x + 18, y + 32, 16, '#168d93');
    text(['Camera', 'Front', 'Right', 'Elevation'][i], x + 62, y + 33, 20, ink, true);
    text([pose.camera.focalLengthMm + ' mm', '+Z', '−X', '45°'][i], x + tile - 88, y + 31, 15, muted);
    r.setSize(w * 2, hh * 2, false);
    r.setClearColor(0xf4f7f6);
    r.render(scene, cam);
    ctx.drawImage(r.domElement, x + (tile - w) / 2, y + 50 + (tile - hh) / 2, w, hh);
    const ox = x + 54,
      oy = y + h - 51;
    ctx.fillStyle = '#ffffffde';
    ctx.beginPath();
    ctx.arc(ox, oy, 43, 0, Math.PI * 2);
    ctx.fill();
    const axis = new T.Vector3();
    ['X', 'Y', 'Z'].forEach((s, j) => {
      axis.set(0, 0, 0).setComponent(j, 1).transformDirection(cam.matrixWorldInverse);
      const color = ['#da583e', '#008d78', '#4263ce'][j];
      const a = axis.x,
        b = -axis.y;
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + 23 * a, oy + 23 * b);
      ctx.stroke();
      text(s, ox + 32 * a - 5, oy + 32 * b + 5, 14, color, true);
    });
  });
  text('XYZ   /   WORLD · m', 24, H - 24, 15, muted);
  text(pose.camera.resolution.join(' × ') + ' px', W - 190, H - 24, 15, muted);
  return png(ctx.canvas);
}
