// 女乐师的连续面部曲面。轮廓、五官和妆面统一用毫米，写入 Three.js 时换算成米。
import * as THREE from 'three';
import { curveY, radialGeometry, radialParam, Noise3, weldSeamNormals } from './sdf.js';

const sq = x => x * x;
const bell = (x, w) => Math.exp(-sq(x / w));
const spot = (x, y, w, h) => Math.exp(-sq(x / w) - sq(y / h));
const smooth = (a, b, x) => THREE.MathUtils.smoothstep((x - a) / (b - a), 0, 1);

// 水平截面控制点：高度、半宽、前缘、后缘、正面展平量。下颌从耳下逐渐向前收拢。
const profile = [
  [112, 0, -12, -12, 0], [110, 16, 9, -34, 0], [100, 37, 36, -65, 0.06],
  [82, 54, 60, -89, 0.13], [60, 64, 75, -104, 0.17], [38, 68, 81, -110, 0.2],
  [20, 69, 82, -111, 0.21], [4, 69.5, 79, -108, 0.23], [-15, 70, 79, -100, 0.25],
  [-32, 68.5, 80, -89, 0.24], [-48, 65, 81, -73, 0.21], [-62, 60, 80, -54, 0.17],
  [-74, 54, 78, -31, 0.12], [-84, 46, 75.5, -8, 0.09], [-93, 36, 76, 15, 0.06],
  [-101, 25, 74, 36, 0.03], [-106, 15, 68, 47, 0], [-109, 0, 57, 57, 0],
];

function sculpt(P, { NU, NV, CENTER }) {
  const { taper } = P.portrait;
  const [width, front, back, flat] = [1, 2, 3, 4].map(i => curveY(profile.map(row => [row[0], row[i]])));
  // 两侧太阳穴、颧弓和下颌都落在同一条光滑截面上。
  const radius = y => width(y) - taper * smooth(-25, -80, y) * smooth(-109, -93, y);
  function section(x, y, rear, w = radius(y)) {
    const f = front(y), b = back(y);
    const t = Math.min(1, sq(x / Math.max(0.001, w)));
    const c = Math.sqrt(1 - t);
    return (f + b + (f - b) * c * (rear ? -1 : 1 + flat(y) * t)) / 2;
  }
  // 先求不含五官的基面半径，供原有发壳、髻、簪采样。细节沿 z 雕刻，避开径向投影折叠。
  const param = radialParam(0.32, [[1.24, 1.65, 1.6], [1.71, 2.45, 2.4]]);
  const R = new Float32Array((NU + 1) * (NV + 1));
  const d = [];
  for (let j = 0; j <= NV; j++) {
    for (let i = 0; i <= NU / 2; i++) {
      param.dir(i / NU, j / NV, d);
      let lo = 0, hi = 160;
      for (let k = 0; k < 19; k++) {
        const r = (lo + hi) / 2;
        const x = Math.abs(d[0]) * r, y = CENTER[1] * 1000 + d[1] * r, z = CENTER[2] * 1000 + d[2] * r;
        const w = radius(y);
        if (x < w && z < section(x, y, false, w) && z > section(x, y, true, w)) lo = r;
        else hi = r;
      }
      R[j * (NU + 1) + i] = R[j * (NU + 1) + NU - i] = lo / 1000;
    }
  }
  const geo = radialGeometry(R, param, NU, NV, CENTER);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 1000, y = pos.getY(i) * 1000, z = pos.getZ(i) * 1000;
    const mask = smooth(10, 48, z) * smooth(64, 52, Math.abs(x));
    if (mask > 0) pos.setZ(i, (z + mask * relief(P, Math.abs(x), y)) / 1000);
    // 平面投影，在面颊边缘过渡至无妆底色。
    const edge = uv.getX(i) < 0.5 ? 0 : 1;
    uv.setXY(i, THREE.MathUtils.lerp(edge, 0.5 + x / 160, smooth(14, 40, z)), (y + 120) / 220);
  }
  geo.computeVertexNormals();
  weldSeamNormals(geo.attributes.normal, NU, NV);
  return { R, param, geo, depth: (x, y) => section(x, y, false) + relief(P, x, y) };
}

function mouth(P, x) {
  const t = Math.min(1, x / (P.lips.w * 1000));
  const bow = bell(t - 0.26, 0.19);
  const seam = P.lips.y * 1000 + P.portrait.smile * t ** 3 + 0.56 * bow - 0.28 * bell(t, 0.18);
  const top = (5.3 + 1.05 * bow) * (1 - t ** 1.6);
  const bottom = (7 + bow * 0.55) * (1 - t * t);
  return { seam, top, bottom, t };
}

const bridge = curveY([[54, 0], [33, 2.5], [21, 6], [12, 9.5], [6, 13],
  [2, 16], [-1, 16.3], [-4, 13.8], [-8, 6.4], [-12, 1.8], [-18, 0]]);

function relief(P, x, y) {
  const u = x - P.eye.c[0] * 1000, v = y - P.eye.c[1] * 1000;
  let h = 1.65 * spot(u, v - 17, 22, 11) - 4.55 * spot(u, v, 21, 14)
    + 4.6 * spot(u, v, 14.5, 9.5) + 3.2 * spot(u - 6, v + 24, 20, 18);
  // 下睑紧贴眼球的弧形隆起，向颧部平缓过渡。
  const lid = v + 6.4 - 0.017 * u * u;
  h += 0.45 * spot(u, lid, 12, 2.8) - 0.22 * spot(u + 3, lid + 3.3, 10, 2.4);
  if (x > 40) return h;
  // 鼻根、鼻梁、鼻头、鼻翼、鼻小柱与鼻孔。
  const ny = y - P.nose.tip[1] * 1000;
  const width = 8.6 + 3.9 * smooth(0, 40, ny) - 4.1 * smooth(-3, -11, ny);
  h += bridge(ny) * bell(x, width) * (P.nose.tip[2] * 1000 - 80) / 19;
  h += 5.2 * spot(x - 9.5, ny + 4.1, 5.2, 5.6) - 0.9 * spot(x - 6.8, ny + 8.1, 2.8, 1.5);
  if (y > -27) return h;
  // 人中、唇珠、下唇和下唇沟。唇峰与色界共用同一条曲线。
  const { seam, top, bottom, t } = mouth(P, x);
  const dy = y - seam;
  h -= 0.85 * spot(x, dy - 12, 2.7, 5.5);
  h += 2.3 * spot(x, dy, 16, 13) - 0.8 * spot(x, dy + 12, 12, 4.5);
  h += (1 - t * t) * (3.4 * bell(dy - top * 0.43, top * 0.62 + 0.7)
    + 3.1 * bell(dy + bottom * 0.5, bottom * 0.56 + 0.7) - 1.15 * bell(dy, 1.25));
  return h - 1.3 * spot(x - P.lips.w * 1000, dy, 3, 2.5);
}

function texture(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const k = 4 * (j * size + i);
      const c = paint((i + 0.5) / size, 1 - (j + 0.5) / size, k);
      img.data[k] = c[0];
      img.data[k + 1] = c[1];
      img.data[k + 2] = c[2];
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

const rgb = hex => new THREE.Color(hex).convertLinearToSRGB().toArray().map(x => x * 255);
function tint(c, color, alpha) {
  for (let i = 0; i < 3; i++) c[i] += (color[i] - c[i]) * alpha;
}

function makeup(P, look) {
  const noise = new Noise3(look.seed);
  const skin = rgb(look.skin), rouge = rgb(look.blush), brow = rgb(look.brow), lip = rgb(look.lip);
  // 同一遍采样得到肤色、毛孔高度（R）和粗糙度（G）。数据贴图与画布同向。
  const size = 1024;
  const surface = new Uint8ClampedArray(size * size * 4);
  const map = texture(size, (u, v, k) => {
    const sx = 160 * (u - 0.5), x = Math.abs(sx), y = v * 220 - 120;
    const c = skin.slice();
    const fade = smooth(74, 58, x);
    const pores = noise.noise(sx * 2.8, y * 2.8, 1) * fade;
    const mottling = noise.fbm(sx / 9, y / 9, 3, 3) * fade;
    const grain = pores * 6 + noise.noise(sx * 0.65, y * 0.65, 2) * 4 * fade;
    c[0] += grain + 5 * mottling;
    c[1] += grain + 13 * mottling;
    c[2] += grain + 10 * mottling;
    const dx = x - P.eye.c[0] * 1000, dy = y - P.eye.c[1] * 1000;
    const oil = spot(x, y + 22, 13, 32) + 0.66 * spot(x, y - 33, 30, 21);
    surface[k] = 128 + 54 * pores + 14 * mottling;
    surface[k + 1] = 172 - 49 * oil + 16 * mottling + 14 * pores;
    surface[k + 3] = 255;
    tint(c, rouge, (look.cheekBlush + 0.09 * mottling) * spot(dx - 7, dy + 24 - dx * 0.26, 25, 16));
    tint(c, [168, 71, 74], 0.26 * spot(dx - 9, dy - 2, 15, 8) + 0.13 * spot(dx, dy, 18, 10));
    tint(c, [129, 70, 79], 0.16 * spot(dx + 5, dy + 8 - 0.018 * dx * dx, 12, 3.2));
    tint(c, [255, 227, 216], 0.24 * spot(dx, dy + 6, 11, 1.7));
    tint(c, [162, 85, 68], 0.11 * spot(x - 12, y + 24, 5, 15));
    // 眉头虚，眉腹实，眉梢沿弧线收尖。
    const t = (x - 1000 * look.browX0) / (1000 * look.browLen);
    if (t > -0.07 && t < 1.04) {
      const arch = Math.sin(Math.PI * (0.6 * t + 0.38 * t * t));
      const by = 1000 * (look.browY + look.browArch * arch) - 3.1 * t ** 4 + 1.1 * (1 - t) ** 3;
      const w = look.browW * 1000 * (1 - 0.96 * t ** 3);
      const d = Math.abs(y - by);
      const fiber = noise.noise((y - by - x * 0.16) * 3, x * 0.38, Math.sign(sx));
      const m = smooth(-0.06, 0.25, t) * smooth(1.03, 0.87, t);
      tint(c, brow, m * smooth(w + 1.45, w * 0.3, d) * (0.72 + fiber * 0.25));
    }
    const ny = y - P.nose.tip[1] * 1000;
    tint(c, rouge, 0.18 * spot(x, ny + 2, 11, 8));
    tint(c, [81, 35, 43], 0.71 * spot(x - 6.8, ny + 8.1 - (x - 6.8) * 0.15, 2.85, 1.35));
    if (x < 24 && Math.abs(y - P.lips.y * 1000) < 16) {
      const { seam, top, bottom, t } = mouth(P, x);
      const h = y - seam;
      const a = smooth(top + 1.7, top - 1, h) * smooth(-bottom - 1.5, -bottom + 1, h);
      const lines = noise.noise(sx * 2.2, y * 0.3, 3);
      const pigment = a * smooth(1, 0.88, t);
      tint(c, lip, pigment * (0.79 - 0.38 * t ** 3 + 0.06 * lines));
      tint(c, [88, 12, 36], 0.59 * bell(h, 1.25) * smooth(1.07, 0.78, x / (1000 * P.lips.w)));
      surface[k] += pigment * lines * 54;
      surface[k + 1] -= pigment * (55 + 22 * bell(h + 4, 2));
    }
    if (look.huadian && x < 8 && y > 26 && y < 53) {
      const h = y - 40;
      const petal = Math.min(sq(x / 1.7) + sq((h - 1.5) / 4.2),
        sq((x - 3 - h * 0.68) / 1.65) + sq((h + 0.7) / 2.7));
      tint(c, [178, 17, 42], smooth(1.18, 0.8, petal));
      tint(c, [192, 34, 47], smooth(1.35, 0.85, Math.hypot(x, h + 6)));
      tint(c, [255, 195, 79], smooth(1, 0.5, Math.hypot(x, h + 1)));
    }
    return c;
  });
  const detail = new THREE.DataTexture(new Uint8Array(surface.buffer), size, size);
  detail.flipY = detail.generateMipmaps = true;
  detail.minFilter = THREE.LinearMipmapLinearFilter;
  detail.magFilter = THREE.LinearFilter;
  detail.needsUpdate = true;
  return { map, roughnessMap: detail, bumpMap: detail };
}

// 让明暗交界处的漫反射稍向背光面延伸，红光扩散略远。保留舞台的阴影与镜面反射。
function skinLighting(shader) {
  const include = '#include <lights_physical_pars_fragment>';
  shader.fragmentShader = shader.fragmentShader.replace(include, include + /* glsl */ `
    #undef RE_Direct
    #define RE_Direct skinDirect
    void skinDirect(IncidentLight light, vec3 pos, vec3 n, vec3 viewDir, vec3 coatNormal,
                    PhysicalMaterial mat, inout ReflectedLight reflected) {
      RE_Direct_Physical(light, pos, n, viewDir, coatNormal, mat, reflected);
      float nl = dot(n, light.direction);
      vec3 width = vec3(0.32, 0.26, 0.24);
      vec3 wrap = max(vec3(0.), (nl + width) / (1. + width)) - max(nl, 0.);
      reflected.directDiffuse += 0.65 * wrap * light.color * BRDF_Lambert(mat.diffuseContribution);
    }
  `);
}

// 虹膜纤维、瞳孔与外缘色环。
function irisMap(look) {
  const iris = rgb(look.iris);
  const noise = new Noise3(look.seed);
  return texture(256, (u, v) => {
    const x = (u - 0.5) * 48, y = (v - 0.5) * 48;
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const c = [221, 217, 232];
    if (r < 7.1) {
      const fiber = noise.noise(Math.cos(a) * 29, Math.sin(a) * 29, r * 0.6);
      const k = (0.97 - y * 0.052) * (1 + 0.26 * fiber + 0.17 * bell(r - 4.1, 0.55));
      const color = iris.map(t => t * k);
      tint(color, [26, 17, 26], smooth(5, 6.35, r) * 0.92);
      tint(color, [12, 9, 15], smooth(3.55, 2.85, r + 0.16 * fiber));
      tint(c, color, smooth(7.1, 6.3, r));
    }
    return c;
  });
}

// 角膜的球面法线随视线偏转。用世界空间的窗光补足低头时被上睑遮住的顶灯反射。
// 眼线与睫毛的 UV 固定在 (0,0)，不参与角膜反光。
function corneaLighting(shader) {
  const include = '#include <opaque_fragment>';
  shader.fragmentShader = shader.fragmentShader.replace(include, /* glsl */ `
    if (vMapUv.y > 0.1) {
      vec3 windowDir = normalize(vec3(-0.35, -0.36, 1.));
      vec3 halfDir = normalize(normalize(vViewPosition) + mat3(viewMatrix) * windowDir);
      vec3 delta = normalize(vCornea) - halfDir;
      float glint = exp(-dot(delta, delta) * 143.);
      float wetEdge = smoothstep(1., 1.15, vColor.r) * 0.11;
      outgoingLight += vec3(1., 0.94, 0.83) * (glint * 1.45 * smoothstep(0.10, 0.62, vColor.r) + wetEdge);
    }
    ` + include);
  shader.vertexShader = 'varying vec3 vCornea;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\n vCornea = normalMatrix * vec3((uv - 0.5) * 48., 9.);');
  shader.fragmentShader = 'varying vec3 vCornea;\n' + shader.fragmentShader;
}

// 眼裂贴合眼窝曲率。上睑、眼尾、褶线与下睑使用同一列采样点，闭眼时上下缘相合。
function eyes(mesh, P, look, depth) {
  const { eyeWidth, rise, aperture } = P.portrait;
  const cols = 48, rows = 8, stride = rows + 7;
  const lidCount = (cols + 1) * stride * 2;
  const lashes = 24, firstLash = cols - lashes - 3;
  const count = lidCount + lashes * 2 * 3;
  const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  uv.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', pos);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('color', color);
  geometry.setAttribute('normal', normal);
  const idx = [];
  const columns = [];
  const ink = new THREE.Color(0x412d32), crease = new THREE.Color(0xd19c96), rim = new THREE.Color(0xdca59a);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= cols; i++) {
      const base = columns.length * stride;
      const t = i / cols, s = t * 2 - 1;
      const x = P.eye.c[0] * 1000 + s * eyeWidth / 2;
      const arc = Math.pow(1 - s * s, 0.82);
      const low = P.eye.c[1] * 1000 + rise * s / 2 - aperture * 0.38 * arc * (1 + s * 0.27);
      const height = aperture * arc * (1 - 0.09 * s + 0.014 * side);
      columns.push({ col: i, base, side, t, s, x, arc, low, height });
      const strip = j => {
        const a = base + j, b = a + stride;
        if (i < cols) {
          if (side > 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
          else idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      };
      for (let j = 0; j <= rows; j++) {
        const f = j / rows;
        const light = (j === 0 ? 1.16 : 1 - 0.8 * f ** 2.4) * (1 - 0.64 * s ** 4);
        const tear = smooth(0.15, 0, t);
        color.setXYZ(base + j, light, light * (1 - 0.22 * s ** 4 - 0.47 * tear), light * (1 - 0.28 * s ** 4 - 0.3 * tear));
        normal.setXYZ(base + j, side * (0.15 + 0.9 * s), (f - 0.45) * arc * 0.54 + 0.1, 1);
        if (j < rows) strip(j);
      }
      for (const [j, shade] of [[rows + 1, ink], [rows + 3, crease], [rows + 5, rim]]) {
        strip(j);
        for (const k of [base + j, base + j + 1]) {
          color.setXYZ(k, shade.r, shade.g, shade.b);
          normal.setXYZ(k, side * (0.3 + 0.24 * s), j === rows + 5 ? 0.24 : 0, 1);
          uv.setXY(k, 0, 0);
        }
      }
    }
  }
  // 睫毛从上睑边缘生出，向外眼角渐长。
  for (let k = lidCount; k < count; k += 3) {
    idx.push(k, k + 1, k + 2);
    for (let j = k; j < k + 3; j++) {
      color.setXYZ(j, ink.r, ink.g, ink.b);
      normal.setXYZ(j, 0, 0, 1);
    }
  }
  geometry.setIndex(idx);
  const eye = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
    map: irisMap(look), side: THREE.DoubleSide, vertexColors: true, roughness: 0.5,
    specularIntensity: 0.14, envMapIntensity: 0.74,
  }));
  eye.material.onBeforeCompile = corneaLighting;
  eye.name = 'eyes';
  mesh.add(eye);
  // 上睑圆弧从睫毛根部翻向眼窝，沿用面部的妆色与细纹。
  const lidSteps = 7;
  const lids = new THREE.BufferGeometry();
  const lidPos = new THREE.BufferAttribute(new Float32Array(columns.length * lidSteps * 3), 3);
  const lidUV = new THREE.BufferAttribute(new Float32Array(columns.length * lidSteps * 2), 2);
  const lidColor = new THREE.BufferAttribute(new Float32Array(columns.length * lidSteps * 3), 3);
  const lidIdx = [];
  columns.forEach(({ col, side }, i) => {
    for (let j = 0; j < lidSteps; j++) {
      const a = i * lidSteps + j, b = a + lidSteps;
      const occlusion = 1 - 0.29 * bell(j - 3.2, 0.92) - 0.24 * bell(j, 0.7);
      lidColor.setXYZ(a, occlusion, occlusion ** 1.5, occlusion ** 1.3);
      if (j === lidSteps - 1 || col === cols) continue;
      if (side > 0) lidIdx.push(a, b, a + 1, a + 1, b, b + 1);
      else lidIdx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });
  lids.setIndex(lidIdx);
  lids.setAttribute('position', lidPos.setUsage(THREE.DynamicDrawUsage));
  lids.setAttribute('uv', lidUV.setUsage(THREE.DynamicDrawUsage));
  lids.setAttribute('color', lidColor);
  mesh.add(new THREE.Mesh(lids, mesh.material));
  let previousPitch, previousBlink, previousYaw;
  function pose(yaw, pitch, blink) {
    // 水平扫视只更新虹膜 UV，眼睑不动时避免重复计算曲面。
    const moved = pitch !== previousPitch || blink !== previousBlink;
    if (!moved && yaw === previousYaw) return;
    previousYaw = yaw;
    previousPitch = pitch;
    previousBlink = blink;
    let lash = lidCount;
    const down = smooth(0, -0.39, pitch);
    for (const { col, base, side, t, s, x, arc, low, height } of columns) {
      const h = height * (1 - blink) * (0.95 - down * 0.42);
      const bottom = low + (blink * 0.95 - down * 0.64) * arc - down * 0.72 * s;
      const top = bottom + h;
      const put = (k, xx, yy, lift) => pos.setXYZ(k, side * xx / 1000, yy / 1000, (depth(xx, yy) + lift) / 1000);
      for (let j = 0; j <= rows; j++) {
        const f = j / rows, y = bottom + h * f;
        const dx = side * (s * eyeWidth / 2 + 0.35) - 5.2 * yaw;
        const dy = y - P.eye.c[1] * 1000 - 6.7 * pitch - 0.72;
        uv.setXY(base + j, 0.5 + dx / 48, 0.5 + dy / 48);
        if (moved) put(base + j, x, y, 0.19 + 0.46 * arc * 4 * f * (1 - f) * (1 - blink));
      }
      if (!moved) continue;
      const wing = t ** 9;
      const w = (0.82 + 1.85 * t) * (1 - wing) * smooth(0, 0.2, t);
      const curl = 1.45 * wing;
      const k = base + rows + 1;
      put(k, x + curl, top + 0.39 * curl - 0.34 * w, 0.66);
      put(k + 1, x + curl, top + 0.39 * curl + 0.66 * w, 0.7);
      if (col >= firstLash && col < firstLash + lashes) {
        const len = (2 + 3.6 * t + Math.sin(col * 8) * 0.85) * (1 - 0.34 * blink);
        const root = top + 0.47 * curl;
        const xx = x + curl;
        put(lash++, xx - 0.32, root, 0.52);
        put(lash++, xx + 0.32, root, 0.52);
        pos.setXYZ(lash++, side * (xx + len * t) / 1000, (root + len * (0.65 - blink * 0.96)) / 1000,
          (depth(xx, root) + len * 0.9) / 1000);
      }
      const breadth = 1.5 + (2.2 + down * 0.6) * arc;
      const fold = top + breadth;
      for (let j = 0; j < lidSteps; j++) {
        const k = base / stride * lidSteps + j;
        const y = top + breadth * j / 3;
        const lift = (0.68 * bell(j - 1.1, 1.5) + 0.16 * bell(j - 4.5, 1.1)) * (1 - blink * 0.83);
        lidPos.setXYZ(k, side * x / 1000, y / 1000, (depth(x, y) + arc * (0.13 + lift) - 0.11) / 1000);
        lidUV.setXY(k, 0.5 + side * x / 160, (y + 120) / 220);
      }
      put(k + 2, x, fold, 0.24);
      put(k + 3, x, fold + 0.52 * arc * (1 - blink), 0.24);
      put(k + 4, x, bottom - (0.57 + t * 0.67) * arc, 0.28);
      put(k + 5, x, bottom + 0.14, 0.28);
    }
    if (moved) {
      pos.needsUpdate = lidPos.needsUpdate = lidUV.needsUpdate = true;
      lids.computeVertexNormals();
    }
    uv.needsUpdate = true;
  }
  pose(0, 0, 0);
  return pose;
}

export function portrait(P, look, grid) {
  const { R, param, geo, depth } = sculpt(P, grid);
  const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
    ...makeup(P, look), bumpScale: 0.16, specularIntensity: 0.52, envMapIntensity: 0.82,
    emissive: 0x947685, emissiveIntensity: 0.16,
  }));
  mesh.material.onBeforeCompile = skinLighting;
  mesh.castShadow = mesh.receiveShadow = true;
  const ear = P.ear;
  for (const side of [-1, 1]) {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(1, 26, 22), new THREE.MeshStandardMaterial({
      color: look.skin, roughness: 0.7,
    }));
    lobe.position.set(side * (ear.c[0] - 0.0045), ear.c[1], ear.c[2]);
    lobe.scale.set(ear.t * 1.35, ear.h, ear.w * 0.78);
    lobe.rotation.y = side * -0.32;
    mesh.add(lobe);
  }
  return { R, param, mesh, poseEyes: eyes(mesh, P, look, depth) };
}
