// 月白绡纱。上缘沿鼻梁和两颊固定，纱摆的形变权重自上而下增加。
import * as THREE from 'three';
import { canvas, plum } from './fabric.js';
import { mulberry32 } from '../noise.js';

function silk() {
  const w = 1024, h = 512;
  const cv = canvas(w, h);
  const g = cv.getContext('2d');
  const random = mulberry32(26);
  const dye = g.createLinearGradient(0, 0, 0, h);
  dye.addColorStop(0, 'rgba(255,249,230,.65)');
  dye.addColorStop(0.35, 'rgba(222,235,250,.48)');
  dye.addColorStop(1, 'rgba(171,201,229,.74)');
  g.fillStyle = dye;
  g.fillRect(0, 0, w, h);
  // 交错的经纬丝、上下两道金线滚边。
  for (let i = 0; i < w; i += 2) {
    g.fillStyle = 'rgba(255,254,244,' + (0.03 + random() * 0.1) + ')';
    g.fillRect(i, 0, 1, h);
    if (i < h) g.fillRect(0, i, w, 1);
  }
  g.fillStyle = '#bf904d';
  for (const [y, thick] of [[0, 4], [9, 1.7], [h - 13, 1.6], [h - 4, 4]]) g.fillRect(0, y, w, thick);
  g.fillStyle = '#fff2bf';
  g.fillRect(0, 4, w, 3);
  g.fillRect(0, h - 7, w, 3);
  for (let i = 0; i < w; i += 18) {
    g.beginPath();
    g.arc(i, 16, 1.9, 0, 2 * Math.PI);
    g.fill();
  }
  // 两角绣折枝梅，中央留白。
  for (const side of [-1, 1]) {
    g.save();
    g.translate(side < 0 ? w : 0, h);
    g.scale(side, side < 0 ? 0.78 : 1);
    g.strokeStyle = '#976236';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(100, -16);
    g.bezierCurveTo(199, -74, 222, -30, 319, -127);
    g.moveTo(196, -51);
    g.quadraticCurveTo(241, -100, 230, -163);
    g.moveTo(271, -85);
    g.quadraticCurveTo(313, -78, 368, -103);
    g.stroke();
    for (const [x, y, r] of [[180,-48,13], [229,-113,23], [228,-166,9], [271,-85,17], [318,-127,14], [364,-104,9]]) {
      plum(g, x, y, r * 1.08, r > 15 ? '#fffcef' : '#e69c8d', '#a76231');
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 0.4;
        g.fillRect(x + Math.sin(a) * r * 0.39, y - Math.cos(a) * r * 0.39, 2, 2);
      }
    }
    g.restore();
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshPhysicalMaterial({
    map, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    roughness: 0.62, sheen: 0.65, sheenColor: 0xc3d0e0, sheenRoughness: 0.55,
  });
}

export class SilkVeil extends THREE.Group {
  constructor() {
    super();
    this.name = 'silkVeil';
    const cols = 112, rows = 32;
    const geo = new THREE.PlaneGeometry(1, 1, cols, rows);
    const pos = geo.attributes.position;
    const sway = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    const billow = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    const gold = new THREE.MeshStandardMaterial({ color: 0xe7b867, metalness: 0.85, roughness: 0.33 });
    const pearl = new THREE.MeshPhysicalMaterial({ color: 0xfff3e5, roughness: 0.26, clearcoat: 0.45 });
    for (let i = 0; i <= cols; i++) {
      const t = 2 * i / cols - 1;
      const theta = t * 1.64;
      const s = Math.sin(theta), c = Math.cos(theta);
      const bridge = Math.exp(-56 * t * t);
      const top = -21 - 8 * Math.sin(Math.PI * t) ** 2 + 6 * t ** 4;
      const length = 134 - 48 * t * t - 85.5 * t ** 8;
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const k = j * (cols + 1) + i;
        const phase = 23 * t + 0.7 * Math.sin(7 * t) - 0.65 * v;
        const fold = (Math.sin(phase) + 0.31 * Math.sin(phase * 2 + 1)) * (0.6 + v * 5.2) * (1 - t ** 12);
        const x = s * (72.5 + fold + v * 7 * (1 - t ** 8));
        const y = top - length * v + v * fold * 0.57;
        const z = 2 + c * (84 * (1 + 0.25 * s * s) + fold)
          + bridge * (10 + 5 * Math.sin(Math.min(1, v * 10) * Math.PI / 2)) * (1 - v) ** 2
          + length * v * (0.34 - 0.13 * s * s);
        pos.setXYZ(k, x / 1000, y / 1000, z / 1000);
        const free = v * v * (1 - t ** 6);
        sway.setXYZ(k, 0.009 * free, 0.003 * free * s, -0.003 * free * s);
        billow.setXYZ(k, 0, 0.002 * free, 0.006 * free * c);
        if (!j && (i === 0 || i === cols)) {
          const pin = new THREE.Mesh(new THREE.SphereGeometry(0.0044, 16, 12), gold);
          pin.position.fromBufferAttribute(pos, k);
          pin.position.x += t * 0.003;
          const bead = new THREE.Mesh(new THREE.SphereGeometry(0.003, 14, 10), pearl);
          bead.position.set(t * 0.0025, 0, 0.0025);
          pin.add(bead);
          this.add(pin);
        }
      }
    }
    geo.computeVertexNormals();
    geo.morphTargetsRelative = true;
    geo.morphAttributes.position = [sway, billow];
    this.panel = new THREE.Mesh(geo, silk());
    this.panel.renderOrder = 2;
    this.add(this.panel);
  }

  update(dt, time, angularVelocity) {
    if (!this.visible) return;
    const weights = this.panel.morphTargetInfluences;
    const k = 1 - Math.exp(-dt * 6);
    const swing = THREE.MathUtils.clamp(-angularVelocity.y * 0.75 + angularVelocity.z, -0.8, 0.8);
    const nod = THREE.MathUtils.clamp(angularVelocity.x, -0.65, 0.65);
    weights[0] += k * (swing + 0.13 * Math.sin(time * 1.1) - weights[0]);
    weights[1] += k * (nod + 0.35 * Math.sin(time * 1.6) - weights[1]);
  }
}
