/**
 * DunePulse Photorealistic 3D WebGL Terrain & UAV LiDAR Point Cloud Renderer
 * - Renders 144x144 (40,898 triangles) shaded UAV RGB Orthomosaic terrain with subtle analytical blending
 * - Includes geological block pedestal/skirt walls for grounded survey-block presentation
 * - Supports 28,000+ LiDAR points colored by True RGB, Laser Intensity (905nm), ASPRS Class, or DoD
 * - Atmospheric depth fade + restrained technical CAD vector overlays
 */

import {
  colorElevation,
  colorDoDEx,
  colorSlope,
  colorCHM,
  colorASPRS,
  hexToRgb01
} from './colormaps.js';

function mat4Perspective(fovy, aspect, near, far) {
  const f = 1.0 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0
  ]);
}

function mat4LookAt(eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1
  ]);
}

function mat4Mul(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

const MESH_VS = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aColor;
  uniform mat4 uMVP;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vDepth;
  void main() {
    vNorm = aNorm;
    vColor = aColor;
    vec4 clip = uMVP * vec4(aPos, 1.0);
    vDepth = clip.w;
    gl_Position = clip;
  }
`;

const MESH_FS = `
  precision mediump float;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vDepth;
  uniform vec3 uLightDir;
  uniform float uShadeStrength;
  uniform vec3 uBgColor;
  void main() {
    vec3 n = normalize(vNorm);
    float diff = max(dot(n, normalize(uLightDir)), 0.0);
    float lit = mix(1.0, 0.62 + 0.48 * diff, uShadeStrength);
    vec3 col = vColor * lit;
    float fog = clamp((vDepth - 290.0) / 360.0, 0.0, 0.55);
    col = mix(col, uBgColor, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const POINT_VS = `
  attribute vec3 aPos;
  attribute vec3 aColor;
  uniform mat4 uMVP;
  uniform float uPointSize;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    gl_Position = uMVP * vec4(aPos, 1.0);
    gl_PointSize = uPointSize;
  }
`;

const POINT_FS = `
  precision mediump float;
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 0.94);
  }
`;

const LINE_VS = `
  attribute vec3 aPos;
  attribute vec3 aColor;
  uniform mat4 uMVP;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    gl_Position = uMVP * vec4(aPos, 1.0);
  }
`;

const LINE_FS = `
  precision mediump float;
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 0.92);
  }
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export class DuneWebGLViewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    this.supported = Boolean(this.gl);

    this.yaw = -0.62;
    this.pitch = 0.52;
    this.distance = 228;
    this.target = [0, 5, 0];

    this.state = {
      renderMode: 'mesh', // 'mesh' | 'hybrid' | 'lidar'
      colorMode: 'dod', // 'ortho' | 'dod' | 'elevation' | 'slope' | 'chm' | 'intensity' | 'asprs'
      overlayOpacity: 0.52,
      zExag: 1.4,
      showAssets: true,
      showVectors: true,
      showTransect: true
    };

    this._meshIndexCount = 0;
    this._skirtVertCount = 0;
    this._pointCount = 0;
    this._lineVertexCount = 0;

    if (this.supported) {
      this._initGL();
      this._bindControls();
    }
  }

  _initGL() {
    const gl = this.gl;
    this.meshProg = createProgram(gl, MESH_VS, MESH_FS);
    this.pointProg = createProgram(gl, POINT_VS, POINT_FS);
    this.lineProg = createProgram(gl, LINE_VS, LINE_FS);

    this.buffers = {
      meshPos: gl.createBuffer(),
      meshNorm: gl.createBuffer(),
      meshCol: gl.createBuffer(),
      meshIdx: gl.createBuffer(),
      skirtPos: gl.createBuffer(),
      skirtNorm: gl.createBuffer(),
      skirtCol: gl.createBuffer(),
      ptPos: gl.createBuffer(),
      ptCol: gl.createBuffer(),
      linePos: gl.createBuffer(),
      lineCol: gl.createBuffer()
    };

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  _bindControls() {
    let dragging = false;
    let mode = 'orbit';
    let lx = 0, ly = 0;

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      mode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      lx = e.clientX;
      ly = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;

      if (mode === 'orbit') {
        this.yaw -= dx * 0.0065;
        this.pitch = Math.max(0.12, Math.min(1.48, this.pitch + dy * 0.0065));
      } else {
        const scale = this.distance * 0.0018;
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);
        this.target[0] -= (dx * rightX - dy * Math.sin(this.yaw)) * scale;
        this.target[2] -= (dx * rightZ + dy * Math.cos(this.yaw)) * scale;
      }
      this.render();
    });

    const stop = () => { dragging = false; };
    this.canvas.addEventListener('pointerup', stop);
    this.canvas.addEventListener('pointercancel', stop);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.distance = Math.max(60, Math.min(460, this.distance * (1 + e.deltaY * 0.001)));
        this.render();
      },
      { passive: false }
    );

    this.canvas.addEventListener('dblclick', () => this.setPreset('perspective'));
  }

  setPreset(preset) {
    if (preset === 'perspective') {
      this.yaw = -0.62; this.pitch = 0.52; this.distance = 228; this.target = [0, 5, 0];
    } else if (preset === 'top') {
      this.yaw = 0.0; this.pitch = 1.47; this.distance = 246; this.target = [0, 0, 0];
    } else if (preset === 'oblique') {
      this.yaw = -1.12; this.pitch = 0.24; this.distance = 175; this.target = [6, 6, 8];
    } else if (preset === 'west') {
      this.yaw = -1.56; this.pitch = 0.36; this.distance = 205; this.target = [0, 5, 0];
    }
    this.render();
  }

  updateData(payload) {
    if (!this.supported) return;
    const { scenario, targetEpoch, dod, slopeData, migration, transect, options } = payload;
    this.state = { ...this.state, ...options };

    const gl = this.gl;
    const { nx, ny, cellSize, orthoRgba } = targetEpoch;
    const baseAsl = targetEpoch.baseElevAsl || 0;
    const grid = options.surfaceMode === 'dsm' ? targetEpoch.dsm : targetEpoch.dtm;
    const exag = this.state.zExag;
    const alpha = this.state.overlayOpacity;
    const halfW = ((nx - 1) * cellSize) / 2;
    const halfH = ((ny - 1) * cellSize) / 2;

    const vertCount = nx * ny;
    const pos = new Float32Array(vertCount * 3);
    const norm = new Float32Array(vertCount * 3);
    const col = new Float32Array(vertCount * 3);

    let zMin = Infinity, zMax = -Infinity;
    for (let i = 0; i < vertCount; i++) {
      if (grid[i] < zMin) zMin = grid[i];
      if (grid[i] > zMax) zMax = grid[i];
    }

    for (let gy = 0; gy < ny; gy++) {
      for (let gx = 0; gx < nx; gx++) {
        const i = gy * nx + gx;
        const x = gx * cellSize - halfW;
        const zWorld = gy * cellSize - halfH;
        const yElev = (grid[i] - baseAsl) * exag;

        pos[i * 3] = x;
        pos[i * 3 + 1] = yElev;
        pos[i * 3 + 2] = zWorld;

        const xl = Math.max(0, gx - 1);
        const xr = Math.min(nx - 1, gx + 1);
        const yu = Math.max(0, gy - 1);
        const yd = Math.min(ny - 1, gy + 1);
        const dzdx = ((grid[gy * nx + xr] - grid[gy * nx + xl]) * exag) / ((xr - xl) * cellSize);
        const dzdz = ((grid[yd * nx + gx] - grid[yu * nx + gx]) * exag) / ((yd - yu) * cellSize);
        const nLen = Math.hypot(-dzdx, 1, -dzdz) || 1;
        norm[i * 3] = -dzdx / nLen;
        norm[i * 3 + 1] = 1 / nLen;
        norm[i * 3 + 2] = -dzdz / nLen;

        // Base photorealistic UAV Orthomosaic RGB (already includes realistic cast sun shadows!)
        const or = orthoRgba[i * 4] / 255;
        const og = orthoRgba[i * 4 + 1] / 255;
        const ob = orthoRgba[i * 4 + 2] / 255;

        let r = or, g = og, b = ob;
        const mode = this.state.colorMode;

        if (mode === 'dod') {
          const res = colorDoDEx(dod.dodRaw[i], dod.lodThresholdM);
          if (!res.masked && res.rgb) {
            r = or * (1 - alpha) + res.rgb[0] * alpha;
            g = og * (1 - alpha) + res.rgb[1] * alpha;
            b = ob * (1 - alpha) + res.rgb[2] * alpha;
          }
        } else if (mode === 'elevation') {
          const e = colorElevation(grid[i], zMin, zMax);
          r = or * (1 - alpha) + e[0] * alpha;
          g = og * (1 - alpha) + e[1] * alpha;
          b = ob * (1 - alpha) + e[2] * alpha;
        } else if (mode === 'slope') {
          const s = colorSlope(slopeData.slopeDeg[i]);
          const w = slopeData.slopeDeg[i] >= 28 ? Math.max(0.65, alpha) : alpha * 0.72;
          r = or * (1 - w) + s[0] * w;
          g = og * (1 - w) + s[1] * w;
          b = ob * (1 - w) + s[2] * w;
        } else if (mode === 'chm') {
          const c = colorCHM(targetEpoch.chm ? targetEpoch.chm[i] : 0);
          if (c) {
            const w = Math.max(0.45, alpha);
            r = or * (1 - w) + c[0] * w;
            g = og * (1 - w) + c[1] * w;
            b = ob * (1 - w) + c[2] * w;
          }
        } else if (mode === 'intensity') {
          const lum = 0.299 * or + 0.587 * og + 0.114 * ob;
          r = lum; g = lum; b = lum;
        }

        col[i * 3] = r;
        col[i * 3 + 1] = g;
        col[i * 3 + 2] = b;
      }
    }

    if (!this._cachedIdxDim || this._cachedIdxDim !== `${nx}x${ny}`) {
      const idx = new Uint16Array((nx - 1) * (ny - 1) * 6);
      let p = 0;
      for (let gy = 0; gy < ny - 1; gy++) {
        for (let gx = 0; gx < nx - 1; gx++) {
          const i0 = gy * nx + gx;
          const i1 = i0 + 1;
          const i2 = i0 + nx;
          const i3 = i2 + 1;
          idx[p++] = i0; idx[p++] = i2; idx[p++] = i1;
          idx[p++] = i1; idx[p++] = i2; idx[p++] = i3;
        }
      }
      this._meshIndexCount = idx.length;
      this._cachedIdxDim = `${nx}x${ny}`;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.meshIdx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.meshPos);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.meshNorm);
    gl.bufferData(gl.ARRAY_BUFFER, norm, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.meshCol);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);

    // Build grounded subsurface geological skirt walls around the 4 block edges
    const skirtPos = [];
    const skirtNorm = [];
    const skirtCol = [];
    const baseY = -3.8;
    const addWallSeg = (iA, iB, nxW, nzW) => {
      const xA = pos[iA * 3], yA = pos[iA * 3 + 1], zA = pos[iA * 3 + 2];
      const xB = pos[iB * 3], yB = pos[iB * 3 + 1], zB = pos[iB * 3 + 2];
      const topC = [0.24, 0.22, 0.19];
      const botC = [0.11, 0.12, 0.14];
      const pushV = (x, y, z, c) => {
        skirtPos.push(x, y, z);
        skirtNorm.push(nxW, 0, nzW);
        skirtCol.push(c[0], c[1], c[2]);
      };
      pushV(xA, yA, zA, topC); pushV(xA, baseY, zA, botC); pushV(xB, yB, zB, topC);
      pushV(xB, yB, zB, topC); pushV(xA, baseY, zA, botC); pushV(xB, baseY, zB, botC);
    };
    for (let gx = 0; gx < nx - 1; gx++) {
      addWallSeg(gx, gx + 1, 0, -1);
      addWallSeg((ny - 1) * nx + gx + 1, (ny - 1) * nx + gx, 0, 1);
    }
    for (let gy = 0; gy < ny - 1; gy++) {
      addWallSeg((gy + 1) * nx, gy * nx, -1, 0);
      addWallSeg(gy * nx + (nx - 1), (gy + 1) * nx + (nx - 1), 1, 0);
    }
    this._skirtVertCount = skirtPos.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.skirtPos);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(skirtPos), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.skirtNorm);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(skirtNorm), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.skirtCol);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(skirtCol), gl.DYNAMIC_DRAW);

    // 2. Build Classified UAV LiDAR Point Cloud buffers
    const pc = targetEpoch.pointCloud;
    const isHybrid = this.state.renderMode === 'hybrid';
    const ptPositions = [];
    const ptColors = [];

    for (let i = 0; i < pc.count; i++) {
      const cls = pc.classes[i];
      if (isHybrid && cls === 2 && i % 5 !== 0) continue;

      const px = pc.positions[i * 3];
      const py = pc.positions[i * 3 + 1];
      const pz = pc.positions[i * 3 + 2];
      ptPositions.push(px - halfW, (pz - baseAsl) * exag + (isHybrid ? 0.25 : 0.05), py - halfH);

      const gx = Math.min(nx - 1, Math.max(0, Math.round(px / cellSize)));
      const gy = Math.min(ny - 1, Math.max(0, Math.round(py / cellSize)));
      const cellIdx = gy * nx + gx;

      let rgb;
      if (this.state.colorMode === 'asprs') {
        rgb = colorASPRS(cls);
      } else if (this.state.colorMode === 'intensity') {
        const iv = Math.max(0.12, Math.min(0.98, pc.intensities[i]));
        rgb = [iv, iv, iv];
      } else if (this.state.colorMode === 'ortho') {
        rgb = [pc.rgb[i * 3] / 255, pc.rgb[i * 3 + 1] / 255, pc.rgb[i * 3 + 2] / 255];
      } else if (this.state.colorMode === 'dod') {
        const res = colorDoDEx(dod.dodRaw[cellIdx], dod.lodThresholdM);
        rgb = !res.masked && res.rgb
          ? res.rgb
          : [pc.rgb[i * 3] / 255, pc.rgb[i * 3 + 1] / 255, pc.rgb[i * 3 + 2] / 255];
      } else if (this.state.colorMode === 'slope') {
        rgb = colorSlope(slopeData.slopeDeg[cellIdx]);
      } else if (this.state.colorMode === 'chm') {
        const c = colorCHM(targetEpoch.chm[cellIdx]);
        rgb = c || [pc.rgb[i * 3] / 255, pc.rgb[i * 3 + 1] / 255, pc.rgb[i * 3 + 2] / 255];
      } else {
        rgb = colorElevation(pz, zMin, zMax);
      }
      ptColors.push(rgb[0], rgb[1], rgb[2]);
    }

    this._pointCount = ptPositions.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.ptPos);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ptPositions), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.ptCol);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ptColors), gl.DYNAMIC_DRAW);

    // 3. Restrained Technical CAD Line Overlays
    const linePos = [];
    const lineCol = [];
    const pushSeg = (x1, y1, z1, x2, y2, z2, rgb) => {
      linePos.push(x1, y1, z1, x2, y2, z2);
      lineCol.push(rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2]);
    };
    const sampleY = (wx, wy) => {
      const gx = Math.min(nx - 1, Math.max(0, Math.round(wx / cellSize)));
      const gy = Math.min(ny - 1, Math.max(0, Math.round(wy / cellSize)));
      return (grid[gy * nx + gx] - baseAsl) * exag;
    };

    // Infrastructure centerline alignment (subtle crisp CAD trace above surface)
    if (this.state.showAssets) {
      for (const asset of scenario.assets) {
        const rgb = hexToRgb01(asset.color);
        for (let s = 0; s < asset.points.length - 1; s++) {
          const [ax1, ay1] = asset.points[s];
          const [ax2, ay2] = asset.points[s + 1];
          const steps = 18;
          for (let k = 0; k < steps; k++) {
            const t0 = k / steps, t1 = (k + 1) / steps;
            const x0 = ax1 + (ax2 - ax1) * t0, y0 = ay1 + (ay2 - ay1) * t0;
            const x1 = ax1 + (ax2 - ax1) * t1, y1 = ay1 + (ay2 - ay1) * t1;
            pushSeg(x0 - halfW, sampleY(x0, y0) + 0.65, y0 - halfH, x1 - halfW, sampleY(x1, y1) + 0.65, y1 - halfH, rgb);
          }
        }
      }
    }

    // Crisp hairline migration vectors
    if (this.state.showVectors && migration && migration.vectors.length) {
      const vecCol = [0.96, 0.90, 0.62];
      for (const v of migration.vectors) {
        const e1 = sampleY(v.x1, v.y1) + 1.05;
        const e2 = sampleY(v.x2, v.y2) + 1.05;
        const tx = v.x1 + v.dx * 1.15;
        const ty = v.y1 + v.dy * 1.15;
        pushSeg(v.x1 - halfW, e1, v.y1 - halfH, tx - halfW, e2, ty - halfH, vecCol);

        const ang = Math.atan2(ty - v.y1, tx - v.x1);
        const hl = 2.6;
        pushSeg(tx - halfW, e2, ty - halfH, tx - hl * Math.cos(ang - 0.5) - halfW, e2, ty - hl * Math.sin(ang - 0.5) - halfH, vecCol);
        pushSeg(tx - halfW, e2, ty - halfH, tx - hl * Math.cos(ang + 0.5) - halfW, e2, ty - hl * Math.sin(ang + 0.5) - halfH, vecCol);
      }
    }

    // Cross-section Transect A->B trace
    if (this.state.showTransect && transect) {
      const tCol = [0.95, 0.42, 0.36];
      const steps = 32;
      for (let k = 0; k < steps; k++) {
        if (k % 2 === 1) continue; // clean dashed CAD transect line
        const t0 = k / steps, t1 = (k + 1) / steps;
        const x0 = transect.x0 + (transect.x1 - transect.x0) * t0;
        const y0 = transect.y0 + (transect.y1 - transect.y0) * t0;
        const x1 = transect.x0 + (transect.x1 - transect.x0) * t1;
        const y1 = transect.y0 + (transect.y1 - transect.y0) * t1;
        pushSeg(x0 - halfW, sampleY(x0, y0) + 0.75, y0 - halfH, x1 - halfW, sampleY(x1, y1) + 0.75, y1 - halfH, tCol);
      }
    }

    this._lineVertexCount = linePos.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.linePos);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(linePos), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.lineCol);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lineCol), gl.DYNAMIC_DRAW);

    this.render();
  }

  resize() {
    if (!this.supported) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(10, Math.floor(rect.width * dpr));
    const h = Math.max(10, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.render();
  }

  render() {
    if (!this.supported || !this._meshIndexCount) return;
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);

    // Neutral dark engineering slate background (like CloudCompare / Cesium / Pix4D)
    const bg = [0.078, 0.088, 0.104];
    gl.clearColor(bg[0], bg[1], bg[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const eye = [
      this.target[0] + this.distance * Math.cos(this.pitch) * Math.sin(this.yaw),
      this.target[1] + this.distance * Math.sin(this.pitch),
      this.target[2] + this.distance * Math.cos(this.pitch) * Math.cos(this.yaw)
    ];

    const proj = mat4Perspective((40 * Math.PI) / 180, w / Math.max(1, h), 1.0, 1200.0);
    const view = mat4LookAt(eye, this.target, [0, 1, 0]);
    const mvp = mat4Mul(proj, view);

    if (this.state.renderMode === 'mesh' || this.state.renderMode === 'hybrid') {
      gl.useProgram(this.meshProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.meshProg, 'uMVP'), false, mvp);
      gl.uniform3f(gl.getUniformLocation(this.meshProg, 'uLightDir'), -0.62, 0.65, -0.42);
      gl.uniform3f(gl.getUniformLocation(this.meshProg, 'uBgColor'), bg[0], bg[1], bg[2]);
      // Ortho already bakes sun shadows, so keep WebGL shader shading gentle to avoid double-darkening
      gl.uniform1f(gl.getUniformLocation(this.meshProg, 'uShadeStrength'), this.state.colorMode === 'ortho' ? 0.15 : 0.32);

      this._bindAttr(this.meshProg, 'aPos', this.buffers.meshPos, 3);
      this._bindAttr(this.meshProg, 'aNorm', this.buffers.meshNorm, 3);
      this._bindAttr(this.meshProg, 'aColor', this.buffers.meshCol, 3);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.meshIdx);
      gl.drawElements(gl.TRIANGLES, this._meshIndexCount, gl.UNSIGNED_SHORT, 0);

      // Draw grounded survey block skirt
      if (this._skirtVertCount > 0) {
        gl.uniform1f(gl.getUniformLocation(this.meshProg, 'uShadeStrength'), 0.45);
        this._bindAttr(this.meshProg, 'aPos', this.buffers.skirtPos, 3);
        this._bindAttr(this.meshProg, 'aNorm', this.buffers.skirtNorm, 3);
        this._bindAttr(this.meshProg, 'aColor', this.buffers.skirtCol, 3);
        gl.drawArrays(gl.TRIANGLES, 0, this._skirtVertCount);
      }
    }

    if ((this.state.renderMode === 'lidar' || this.state.renderMode === 'hybrid') && this._pointCount > 0) {
      gl.useProgram(this.pointProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.pointProg, 'uMVP'), false, mvp);
      gl.uniform1f(
        gl.getUniformLocation(this.pointProg, 'uPointSize'),
        this.state.renderMode === 'lidar' ? 2.2 : 2.5
      );
      this._bindAttr(this.pointProg, 'aPos', this.buffers.ptPos, 3);
      this._bindAttr(this.pointProg, 'aColor', this.buffers.ptCol, 3);
      gl.drawArrays(gl.POINTS, 0, this._pointCount);
    }

    if (this._lineVertexCount > 0) {
      gl.useProgram(this.lineProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMVP'), false, mvp);
      this._bindAttr(this.lineProg, 'aPos', this.buffers.linePos, 3);
      this._bindAttr(this.lineProg, 'aColor', this.buffers.lineCol, 3);
      gl.drawArrays(gl.LINES, 0, this._lineVertexCount);
    }
  }

  _bindAttr(prog, name, buf, size) {
    const gl = this.gl;
    const loc = gl.getAttribLocation(prog, name);
    if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }
}
