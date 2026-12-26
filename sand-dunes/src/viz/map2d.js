/**
 * DunePulse 2D Orthometric GIS Map & Interactive Cross-Section Slicer
 * - Renders REAL stitched Esri World Satellite Imagery underneath translucent analytical overlays
 * - Areas below LoD95 are transparent so real Dubai red dunes & highways show unobstructed
 * - Real UTM coordinate ticks, alternating black/white scale bar (100m), GCP survey pins, & drag slicer
 */

import { colorElevation, colorDoDEx, colorSlope, colorCHM } from './colormaps.js';

export class DuneMap2D {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTransectChange = callbacks.onTransectChange || (() => {});
    this.onProbe = callbacks.onProbe || (() => {});

    this.payload = null;
    this._overlayCanvas = document.createElement('canvas');
    this._draggingTransect = false;
    this._dragStart = null;
    this._mapBox = { x: 0, y: 0, size: 100 };

    this._bindInteraction();
  }

  _bindInteraction() {
    const toWorld = (clientX, clientY) => {
      if (!this.payload) return null;
      const rect = this.canvas.getBoundingClientRect();
      const dpr = this.canvas.width / Math.max(1, rect.width);
      const px = (clientX - rect.left) * dpr;
      const py = (clientY - rect.top) * dpr;
      const { x, y, size } = this._mapBox;
      const u = (px - x) / size;
      const v = (py - y) / size;
      if (u < 0 || u > 1 || v < 0 || v > 1) return null;
      const { nx, ny, cellSize } = this.payload.targetEpoch;
      return {
        x: u * (nx - 1) * cellSize,
        y: v * (ny - 1) * cellSize,
        gx: Math.min(nx - 1, Math.max(0, Math.round(u * (nx - 1)))),
        gy: Math.min(ny - 1, Math.max(0, Math.round(v * (ny - 1))))
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      const w = toWorld(e.clientX, e.clientY);
      if (!w) return;
      this._draggingTransect = true;
      this._dragStart = { x: w.x, y: w.y };
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const w = toWorld(e.clientX, e.clientY);
      if (!w) {
        this.onProbe(null);
        return;
      }

      const { scenario, baseEpoch, targetEpoch, dod, slopeData } = this.payload;
      const idx = w.gy * targetEpoch.nx + w.gx;
      this.onProbe({
        x: w.x,
        y: w.y,
        utmE: Math.round((scenario.utmE0 || 0) + w.x),
        utmN: Math.round((scenario.utmN0 || 0) - w.y),
        utmZone: scenario.utmZone || '40R',
        baseZ: baseEpoch.dtm[idx],
        targetZ: targetEpoch.dtm[idx],
        deltaZ: dod.dodRaw[idx],
        sigChange: Math.abs(dod.dodRaw[idx]) >= dod.lodThresholdM,
        slope: slopeData.slopeDeg[idx],
        canopy: targetEpoch.chm ? targetEpoch.chm[idx] : 0
      });

      if (this._draggingTransect && this._dragStart) {
        if (Math.hypot(w.x - this._dragStart.x, w.y - this._dragStart.y) > 12) {
          this.onTransectChange({ x0: this._dragStart.x, y0: this._dragStart.y, x1: w.x, y1: w.y });
        }
      }
    });

    const endDrag = () => { this._draggingTransect = false; this._dragStart = null; };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('pointerleave', () => this.onProbe(null));
  }

  resize() {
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

  updateData(payload) {
    this.payload = payload;
    this._buildOverlayRaster();
    this.render();
  }

  _buildOverlayRaster() {
    if (!this.payload) return;
    const { targetEpoch, dod, slopeData, options } = this.payload;
    const { nx, ny } = targetEpoch;
    const grid = options.surfaceMode === 'dsm' ? targetEpoch.dsm : targetEpoch.dtm;
    const mode = options.colorMode;

    this._overlayCanvas.width = nx;
    this._overlayCanvas.height = ny;
    const octx = this._overlayCanvas.getContext('2d');
    const img = octx.createImageData(nx, ny);
    const data = img.data;

    if (mode === 'ortho') {
      octx.putImageData(img, 0, 0);
      return;
    }

    let zMin = Infinity, zMax = -Infinity;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] < zMin) zMin = grid[i];
      if (grid[i] > zMax) zMax = grid[i];
    }

    for (let i = 0; i < nx * ny; i++) {
      let rgb = null;
      let a = 0;

      if (mode === 'dod') {
        const res = colorDoDEx(dod.dodRaw[i], dod.lodThresholdM, 3.2);
        if (!res.masked && res.rgb) {
          rgb = res.rgb;
          const mag = Math.min(1, Math.abs(dod.dodRaw[i]) / 1.4);
          a = Math.round((0.45 + 0.55 * mag) * 255);
        }
      } else if (mode === 'elevation') {
        rgb = colorElevation(grid[i], zMin, zMax);
        a = 215;
      } else if (mode === 'slope') {
        const deg = slopeData.slopeDeg[i];
        if (deg >= 10) {
          rgb = colorSlope(deg);
          a = deg >= 26 ? 245 : Math.round(((deg - 10) / 16) * 165);
        }
      } else if (mode === 'chm') {
        const c = colorCHM(targetEpoch.chm ? targetEpoch.chm[i] : 0);
        if (c) {
          rgb = c;
          a = 230;
        }
      } else if (mode === 'intensity') {
        const or = targetEpoch.orthoRgba[i * 4];
        const og = targetEpoch.orthoRgba[i * 4 + 1];
        const ob = targetEpoch.orthoRgba[i * 4 + 2];
        const lum = Math.round(0.299 * or + 0.587 * og + 0.114 * ob);
        rgb = [lum / 255, lum / 255, lum / 255];
        a = 225;
      }

      if (rgb && a > 0) {
        data[i * 4] = Math.min(255, Math.round(rgb[0] * 255));
        data[i * 4 + 1] = Math.min(255, Math.round(rgb[1] * 255));
        data[i * 4 + 2] = Math.min(255, Math.round(rgb[2] * 255));
        data[i * 4 + 3] = a;
      }
    }
    octx.putImageData(img, 0, 0);
  }

  render() {
    if (!this.payload) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, w, h);

    const padL = 54 * dpr;
    const padR = 14 * dpr;
    const padT = 14 * dpr;
    const padB = 22 * dpr;
    const size = Math.max(40, Math.min(w - padL - padR, h - padT - padB));
    const ox = Math.floor(padL + (w - padL - padR - size) / 2);
    const oy = Math.floor(padT + (h - padT - padB - size) / 2);
    this._mapBox = { x: ox, y: oy, size };

    const { scenario, targetEpoch, migration, transect, options } = this.payload;
    const worldW = (targetEpoch.nx - 1) * targetEpoch.cellSize;
    const worldH = (targetEpoch.ny - 1) * targetEpoch.cellSize;
    const wx = (x) => ox + (x / worldW) * size;
    const wy = (y) => oy + (y / worldH) * size;

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, size, size);
    ctx.clip();

    // 1. Draw REAL Stitched Esri World Satellite Basemap!
    ctx.imageSmoothingEnabled = true;
    if (scenario.satCanvas) {
      ctx.drawImage(scenario.satCanvas, ox, oy, size, size);
    } else {
      ctx.fillStyle = '#24201b';
      ctx.fillRect(ox, oy, size, size);
    }

    // 2. Composite Transparent Analytical Raster Overlay (DoD / Slope / CHM / Elevation)
    if (options.colorMode !== 'ortho' && options.overlayOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = options.overlayOpacity;
      ctx.drawImage(this._overlayCanvas, ox, oy, size, size);
      ctx.restore();
    }

    // Fine UTM coordinate graticule (every 100 m)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    for (let m = 100; m < worldW; m += 100) {
      ctx.beginPath();
      ctx.moveTo(wx(m), oy);
      ctx.lineTo(wx(m), oy + size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ox, wy(m));
      ctx.lineTo(ox + size, wy(m));
      ctx.stroke();
    }

    // CAD Infrastructure ROW Corridors
    if (options.showAssets) {
      scenario.assets.forEach((asset, assetIdx) => {
        const pxPerM = size / worldW;
        ctx.save();
        ctx.beginPath();
        asset.points.forEach(([ax, ay], idx) => {
          if (idx === 0) ctx.moveTo(wx(ax), wy(ay));
          else ctx.lineTo(wx(ax), wy(ay));
        });
        ctx.strokeStyle = 'rgba(220, 76, 65, 0.14)';
        ctx.lineWidth = asset.bufferDist * 2 * pxPerM;
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.strokeStyle = asset.color;
        ctx.lineWidth = 1.8 * dpr;
        ctx.setLineDash([5 * dpr, 3 * dpr]);
        ctx.stroke();
        ctx.setLineDash([]);

        const anchorIdx = Math.min(asset.points.length - 1, assetIdx === 0 ? 1 : Math.max(1, asset.points.length - 2));
        const anchor = asset.points[anchorIdx];
        ctx.font = `600 ${8.8 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        const label = asset.name;
        const tw = ctx.measureText(label).width;
        const lx = Math.min(ox + size - tw - 8 * dpr, Math.max(ox + 6 * dpr, wx(anchor[0]) - tw / 2));
        const lyOffset = assetIdx === 0 ? -16 * dpr : 22 * dpr;
        const ly = Math.min(oy + size - 8 * dpr, Math.max(oy + 14 * dpr, wy(anchor[1]) + lyOffset));
        ctx.fillStyle = 'rgba(17, 19, 23, 0.86)';
        ctx.fillRect(lx - 4 * dpr, ly - 9.5 * dpr, tw + 8 * dpr, 13 * dpr);
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1;
        ctx.strokeRect(lx - 4 * dpr, ly - 9.5 * dpr, tw + 8 * dpr, 13 * dpr);
        ctx.fillStyle = '#e6e8ec';
        ctx.fillText(label, lx, ly);
        ctx.restore();
      });
    }

    // Survey GCP reticles
    if (scenario.gcps) {
      ctx.save();
      ctx.font = `600 ${7.8 * dpr}px ui-monospace, monospace`;
      for (const gcp of scenario.gcps) {
        const gx = wx(gcp.x), gy = wy(gcp.y);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.1 * dpr;
        ctx.beginPath();
        ctx.moveTo(gx - 4 * dpr, gy); ctx.lineTo(gx + 4 * dpr, gy);
        ctx.moveTo(gx, gy - 4 * dpr); ctx.lineTo(gx, gy + 4 * dpr);
        ctx.stroke();
        ctx.fillStyle = 'rgba(17, 19, 23, 0.80)';
        ctx.fillRect(gx + 4 * dpr, gy - 8 * dpr, 32 * dpr, 10 * dpr);
        ctx.fillStyle = '#e5e7eb';
        ctx.fillText(gcp.id, gx + 6 * dpr, gy);
      }
      ctx.restore();
    }

    // Migration Vectors
    if (options.showVectors && migration && migration.vectors.length) {
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 235, 165, 0.94)';
      ctx.fillStyle = 'rgba(250, 235, 165, 0.94)';
      ctx.lineWidth = 1.3 * dpr;

      for (const v of migration.vectors) {
        const x1 = wx(v.x1), y1 = wy(v.y1);
        const x2 = wx(v.x1 + v.dx * 1.5), y2 = wy(v.y1 + v.dy * 1.5);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const hl = 4.2 * dpr;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - hl * Math.cos(ang - 0.42), y2 - hl * Math.sin(ang - 0.42));
        ctx.lineTo(x2 - hl * Math.cos(ang + 0.42), y2 - hl * Math.sin(ang + 0.42));
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Cross-section Transect A -> B
    if (options.showTransect && transect) {
      const ax = wx(transect.x0), ay = wy(transect.y0);
      const bx = wx(transect.x1), by = wy(transect.y1);
      ctx.save();
      ctx.strokeStyle = '#f26a5b';
      ctx.lineWidth = 1.7 * dpr;
      ctx.setLineDash([5 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);

      const drawPin = (tx, ty, ch) => {
        ctx.fillStyle = '#14171c';
        ctx.strokeStyle = '#f26a5b';
        ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath();
        ctx.arc(tx, ty, 6.5 * dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${8.5 * dpr}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ch, tx, ty + 0.5 * dpr);
      };
      drawPin(ax, ay, 'A');
      drawPin(bx, by, 'B');
      ctx.restore();
    }

    // Alternating Black/White Cartographic Scale Bar (0 - 50 - 100 m)
    const scale100 = (100 / worldW) * size;
    const sx = ox + 10 * dpr;
    const sy = oy + size - 14 * dpr;
    ctx.fillStyle = 'rgba(17, 19, 23, 0.84)';
    ctx.fillRect(sx - 5 * dpr, sy - 14 * dpr, scale100 + 26 * dpr, 21 * dpr);
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(sx, sy, scale100 * 0.5, 3.5 * dpr);
    ctx.fillStyle = '#374151';
    ctx.fillRect(sx + scale100 * 0.5, sy, scale100 * 0.5, 3.5 * dpr);
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 0.8 * dpr;
    ctx.strokeRect(sx, sy, scale100, 3.5 * dpr);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = `500 ${8 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('0', sx, sy - 3 * dpr);
    ctx.textAlign = 'center';
    ctx.fillText('50', sx + scale100 * 0.5, sy - 3 * dpr);
    ctx.fillText('100 m', sx + scale100 + 6 * dpr, sy - 3 * dpr);

    // North arrow
    const nxPos = ox + size - 16 * dpr;
    const nyPos = oy + 18 * dpr;
    ctx.fillStyle = 'rgba(17, 19, 23, 0.82)';
    ctx.beginPath();
    ctx.arc(nxPos, nyPos, 11 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.moveTo(nxPos, nyPos - 7 * dpr);
    ctx.lineTo(nxPos - 3.5 * dpr, nyPos + 3 * dpr);
    ctx.lineTo(nxPos, nyPos + 0.5 * dpr);
    ctx.lineTo(nxPos + 3.5 * dpr, nyPos + 3 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.font = `700 ${7.5 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('N', nxPos, nyPos + 9.5 * dpr);

    ctx.restore();

    // Neatline & UTM Easting/Northing ticks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, size, size);

    ctx.fillStyle = '#8b929e';
    ctx.font = `500 ${7.8 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= 2; i++) {
      const m = (worldW * i) / 2;
      ctx.fillText(`${Math.round((scenario.utmE0 || 0) + m)}E`, wx(m), oy + size + 4 * dpr);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 2; i++) {
      const m = (worldH * i) / 2;
      ctx.fillText(`${Math.round((scenario.utmN0 || 0) - m)}N`, ox - 5 * dpr, wy(m));
    }
  }
}
