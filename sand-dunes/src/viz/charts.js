/**
 * DunePulse Technical Engineering Charts (Real ASL Elevations & Tabular Monospace Axes)
 */

export class CrossSectionChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.data = null;
    this._hoverX = null;

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this._hoverX = (e.clientX - rect.left) / Math.max(1, rect.width);
      this.render();
    });
    canvas.addEventListener('pointerleave', () => {
      this._hoverX = null;
      this.render();
    });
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

  update(profileData) {
    this.data = profileData;
    this.render();
  }

  render() {
    if (!this.data || !this.data.points.length) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, w, h);

    const padL = 46 * dpr;
    const padR = 14 * dpr;
    const padT = 16 * dpr;
    const padB = 22 * dpr;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    if (pw <= 10 || ph <= 10) return;

    const pts = this.data.points;
    let zMin = Infinity, zMax = -Infinity;
    for (const p of pts) {
      zMin = Math.min(zMin, p.baseDtm, p.targetDtm);
      zMax = Math.max(zMax, p.baseDtm, p.targetDtm, p.targetDsm);
    }
    zMin = Math.floor(zMin - 0.8);
    zMax = Math.ceil(zMax + 1.0);
    const zSpan = Math.max(2, zMax - zMin);

    const sx = (dist) => padL + (dist / Math.max(1, this.data.totalLen)) * pw;
    const sy = (z) => padT + (1 - (z - zMin) / zSpan) * ph;

    // Hairline grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.font = `500 ${8.5 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#8b929e';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const ticks = 4;
    for (let t = 0; t <= ticks; t++) {
      const zv = zMin + (zSpan * t) / ticks;
      const y = sy(zv);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(`${zv.toFixed(0)}m`, padL - 6 * dpr, y);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= 4; i++) {
      const d = (this.data.totalLen * i) / 4;
      ctx.fillText(`${Math.round(d)} m`, sx(d), h - padB + 5 * dpr);
    }

    // Muted scientific erosion / accretion fill
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const midDelta = (a.deltaZ + b.deltaZ) * 0.5;
      if (Math.abs(midDelta) < 0.06) continue;
      ctx.fillStyle = midDelta < 0 ? 'rgba(214, 76, 65, 0.30)' : 'rgba(59, 130, 196, 0.30)';
      ctx.beginPath();
      ctx.moveTo(sx(a.dist), sy(a.baseDtm));
      ctx.lineTo(sx(b.dist), sy(b.baseDtm));
      ctx.lineTo(sx(b.dist), sy(b.targetDtm));
      ctx.lineTo(sx(a.dist), sy(a.targetDtm));
      ctx.closePath();
      ctx.fill();
    }

    // Canopy envelope
    ctx.fillStyle = 'rgba(104, 159, 98, 0.32)';
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(sx(p.dist), sy(p.targetDsm));
      else ctx.lineTo(sx(p.dist), sy(p.targetDsm));
    });
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(sx(pts[i].dist), sy(pts[i].targetDtm));
    ctx.closePath();
    ctx.fill();

    // Base DTM (dashed silver)
    ctx.strokeStyle = 'rgba(209, 213, 219, 0.65)';
    ctx.lineWidth = 1.3 * dpr;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(sx(p.dist), sy(p.baseDtm));
      else ctx.lineTo(sx(p.dist), sy(p.baseDtm));
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Target Photogrammetry DSM (subtle sage)
    ctx.strokeStyle = 'rgba(116, 178, 108, 0.72)';
    ctx.lineWidth = 1.1 * dpr;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(sx(p.dist), sy(p.targetDsm));
      else ctx.lineTo(sx(p.dist), sy(p.targetDsm));
    });
    ctx.stroke();

    // Target Bare-Earth DTM (solid sand-gold)
    ctx.strokeStyle = '#e0b366';
    ctx.lineWidth = 2.0 * dpr;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(sx(p.dist), sy(p.targetDtm));
      else ctx.lineTo(sx(p.dist), sy(p.targetDtm));
    });
    ctx.stroke();

    ctx.fillStyle = '#f26a5b';
    ctx.font = `700 ${8.5 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('A', padL + 3 * dpr, padT - 11 * dpr);
    ctx.textAlign = 'right';
    ctx.fillText('B', w - padR - 3 * dpr, padT - 11 * dpr);

    if (this._hoverX !== null) {
      const frac = Math.max(0, Math.min(1, (this._hoverX * w - padL) / pw));
      const idx = Math.round(frac * (pts.length - 1));
      const p = pts[idx];
      if (p) {
        const cx = sx(p.dist);
        ctx.strokeStyle = 'rgba(229, 231, 235, 0.35)';
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath();
        ctx.moveTo(cx, padT);
        ctx.lineTo(cx, h - padB);
        ctx.stroke();

        ctx.fillStyle = '#e0b366';
        ctx.beginPath();
        ctx.arc(cx, sy(p.targetDtm), 3 * dpr, 0, Math.PI * 2);
        ctx.fill();

        const sign = p.deltaZ >= 0 ? '+' : '';
        const text = `Station ${p.dist.toFixed(1)}m | Z ${p.targetDtm.toFixed(2)}m ASL | ΔZ ${sign}${p.deltaZ.toFixed(2)}m | CHM ${p.canopy.toFixed(2)}m`;
        ctx.font = `500 ${8.5 * dpr}px ui-monospace, monospace`;
        const tw = ctx.measureText(text).width;
        const bx = Math.min(w - padR - tw - 8 * dpr, Math.max(padL + 4 * dpr, cx - tw / 2));
        ctx.fillStyle = 'rgba(20, 23, 28, 0.94)';
        ctx.fillRect(bx - 5 * dpr, padT + 2 * dpr, tw + 10 * dpr, 15 * dpr);
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.strokeRect(bx - 5 * dpr, padT + 2 * dpr, tw + 10 * dpr, 15 * dpr);
        ctx.fillStyle = '#f3f4f6';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(text, bx, padT + 5 * dpr);
      }
    }
  }
}

export class TimeSeriesChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.series = [];
    this.activeIndex = 5;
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

  update(series, activeIndex) {
    this.series = series;
    this.activeIndex = activeIndex;
    this.render();
  }

  render() {
    if (!this.series.length) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, w, h);

    const padL = 42 * dpr;
    const padR = 12 * dpr;
    const padT = 14 * dpr;
    const padB = 22 * dpr;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    if (pw <= 10 || ph <= 10) return;

    let maxVol = 500;
    for (const s of this.series) maxVol = Math.max(maxVol, s.erosionVol, s.accretionVol);
    maxVol *= 1.15;

    const midY = padT + ph * 0.5;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, midY);
    ctx.lineTo(w - padR, midY);
    ctx.stroke();

    ctx.font = `500 ${8 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#8b929e';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${(maxVol / 1000).toFixed(0)}k`, padL - 5 * dpr, padT + 4 * dpr);
    ctx.fillText('0 m³', padL - 5 * dpr, midY);
    ctx.fillText(`-${(maxVol / 1000).toFixed(0)}k`, padL - 5 * dpr, h - padB - 4 * dpr);

    const n = this.series.length;
    const step = pw / n;
    const barW = Math.max(5 * dpr, step * 0.40);

    this.series.forEach((s, i) => {
      const cx = padL + step * (i + 0.5);
      const accH = (s.accretionVol / maxVol) * (ph * 0.48);
      const eroH = (s.erosionVol / maxVol) * (ph * 0.48);
      const isActive = i === this.activeIndex;

      if (isActive) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fillRect(cx - step * 0.44, padT, step * 0.88, ph);
      }

      ctx.fillStyle = isActive ? '#3b82c4' : 'rgba(59, 130, 196, 0.62)';
      ctx.fillRect(cx - barW / 2, midY - accH, barW, accH);

      ctx.fillStyle = isActive ? '#d64c41' : 'rgba(214, 76, 65, 0.62)';
      ctx.fillRect(cx - barW / 2, midY, barW, eroH);

      ctx.fillStyle = isActive ? '#f3f4f6' : '#8b929e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(s.label, cx, h - padB + 5 * dpr);
    });

    ctx.strokeStyle = '#e0b366';
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    this.series.forEach((s, i) => {
      const cx = padL + step * (i + 0.5);
      const ny = midY - (s.netVolume / maxVol) * (ph * 0.48);
      if (i === 0) ctx.moveTo(cx, ny);
      else ctx.lineTo(cx, ny);
    });
    ctx.stroke();
  }
}

/**
 * Predictive 24-Month Corridor Sand Accumulation Chart with +/-15% Confidence Cone
 */
export class ForecastChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.chartData = null;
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

  update(chartData) {
    this.chartData = chartData;
    this.resize();
  }

  render() {
    if (!this.chartData) return;
    const { historyPoints, forecastPoints, capacityThresholdM3 } = this.chartData;
    const allPts = [...historyPoints, ...forecastPoints];
    if (allPts.length < 2) return;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#11141a';
    ctx.fillRect(0, 0, w, h);

    const padL = 62 * dpr;
    const padR = 22 * dpr;
    const padT = 22 * dpr;
    const padB = 28 * dpr;
    const pw = w - padL - padR;
    const ph = h - padT - padB;
    if (pw <= 10 || ph <= 10) return;

    let maxV = capacityThresholdM3 * 1.15;
    for (const p of allPts) {
      maxV = Math.max(maxV, p.highM3 || p.volM3);
    }
    maxV = Math.max(1000, maxV * 1.12);

    const sx = (idx) => padL + (idx / (allPts.length - 1)) * pw;
    const sy = (v) => padT + (1 - v / maxV) * ph;
    const splitIdx = historyPoints.length - 1;

    // Horizontal gridlines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.font = `600 ${11 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let t = 0; t <= 4; t++) {
      const v = (maxV * t) / 4;
      const y = sy(v);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      const lbl = v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${Math.round(v)}`;
      ctx.fillText(`${lbl} m³`, padL - 6 * dpr, y);
    }

    // Forecast zone subtle tint
    const nowX = sx(splitIdx);
    ctx.fillStyle = 'rgba(214, 76, 65, 0.06)';
    ctx.fillRect(nowX, padT, w - padR - nowX, ph);

    // Vertical NOW separator
    ctx.strokeStyle = 'rgba(230, 232, 236, 0.35)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    ctx.beginPath();
    ctx.moveTo(nowX, padT);
    ctx.lineTo(nowX, h - padB);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('NOW', nowX, padT - 16 * dpr);

    // ROW Capacity Threshold Line
    const thrY = sy(capacityThresholdM3);
    ctx.strokeStyle = 'rgba(226, 109, 99, 0.85)';
    ctx.lineWidth = 1.4 * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(padL, thrY);
    ctx.lineTo(w - padR, thrY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f88a80';
    ctx.textAlign = 'left';
    ctx.fillText('ROW Clearance Threshold', padL + 8 * dpr, thrY - 15 * dpr);

    // +/- 15% Confidence Cone polygon
    const anchorPt = historyPoints[splitIdx];
    ctx.fillStyle = 'rgba(224, 179, 102, 0.20)';
    ctx.beginPath();
    ctx.moveTo(sx(splitIdx), sy(anchorPt.volM3));
    forecastPoints.forEach((fp, j) => ctx.lineTo(sx(splitIdx + 1 + j), sy(fp.highM3)));
    for (let j = forecastPoints.length - 1; j >= 0; j--) {
      ctx.lineTo(sx(splitIdx + 1 + j), sy(forecastPoints[j].lowM3));
    }
    ctx.closePath();
    ctx.fill();

    // Historical solid blue curve
    ctx.strokeStyle = '#3b82c4';
    ctx.lineWidth = 2.2 * dpr;
    ctx.beginPath();
    historyPoints.forEach((hp, i) => {
      if (i === 0) ctx.moveTo(sx(i), sy(hp.volM3));
      else ctx.lineTo(sx(i), sy(hp.volM3));
    });
    ctx.stroke();

    // Projected dashed amber/red curve
    ctx.strokeStyle = '#e0b366';
    ctx.lineWidth = 2.2 * dpr;
    ctx.setLineDash([6 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(sx(splitIdx), sy(anchorPt.volM3));
    forecastPoints.forEach((fp, j) => ctx.lineTo(sx(splitIdx + 1 + j), sy(fp.volM3)));
    ctx.stroke();
    ctx.setLineDash([]);

    // Data point dots + X-axis labels (auto-thin ticks on narrow mobile viewports)
    const denseMobile = pw / allPts.length < 48 * dpr;
    allPts.forEach((p, i) => {
      const px = sx(i);
      const py = sy(p.volM3);
      ctx.fillStyle = p.isForecast ? '#e0b366' : '#67a7dc';
      ctx.beginPath();
      ctx.arc(px, py, 3.2 * dpr, 0, Math.PI * 2);
      ctx.fill();

      const showTick =
        !denseMobile ||
        i === 0 ||
        i === splitIdx ||
        i === allPts.length - 1 ||
        (i < splitIdx && i % 2 === 0 && splitIdx - i >= 2) ||
        (i > splitIdx && (i - splitIdx) % 2 === 0);

      if (showTick) {
        ctx.fillStyle = p.isForecast ? '#e0b366' : '#cbd5e1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(p.label, px, h - padB + 5 * dpr);
      }
    });

    // Final +24m callout value
    const last = forecastPoints[forecastPoints.length - 1];
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${11.5 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`+${(last.volM3 / 1000).toFixed(1)}k m³`, sx(allPts.length - 1), sy(last.volM3) - 8 * dpr);
  }
}

