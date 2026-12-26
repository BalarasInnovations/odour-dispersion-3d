/**
 * Balaras Sand Dune Analytics — Main Application Controller (Balaras Innovations)
 */

import { createAllScenarios } from './engine/datasets.js';
import { hydrateScenarioWithRealTerrain } from './engine/realTerrain.js';
import {
  computeAutoLoD95Meters,
  computeDoD,
  computeSlopeAndSlipFaces,
  computeMigrationVectors,
  evaluateInfrastructureRisk,
  extractCrossSection,
  computeTimelineSeries,
  parseUploadedUAVData,
  computePredictiveForecast
} from './engine/analytics.js';
import { DuneCesiumViewer } from './viz/cesium3d.js';
import { DuneMap2D } from './viz/map2d.js';
import { CrossSectionChart, TimeSeriesChart, ForecastChart } from './viz/charts.js';

const scenarios = createAllScenarios();

const state = {
  scenarioIndex: 0,
  baseEpochIndex: 0,
  targetEpochIndex: 5,
  surfaceMode: 'dtm',
  layout: 'split',
  renderMode: 'mesh',
  colorMode: 'dod',
  overlayOpacity: 0.62,
  lodOverrideM: null,
  zExag: 1.5,
  showAssets: true,
  showVectors: true,
  showTransect: true,
  transect: { ...scenarios[0].defaultTransect },
  playing: false,
  playTimer: null,
  lastAnalytics: null
};

const el = {
  scenarioSelect: document.getElementById('scenarioSelect'),
  baseEpochSelect: document.getElementById('baseEpochSelect'),
  targetEpochSelect: document.getElementById('targetEpochSelect'),
  playTimelineBtn: document.getElementById('playTimelineBtn'),
  surfaceModeToggle: document.getElementById('surfaceModeToggle'),
  layoutToggle: document.getElementById('layoutToggle'),
  renderModeToggle: document.getElementById('renderModeToggle'),
  colorModeSelect: document.getElementById('colorModeSelect'),
  opacitySlider: document.getElementById('opacitySlider'),
  opacityValueLabel: document.getElementById('opacityValueLabel'),
  legendBox: document.getElementById('legendBox'),
  lodSlider: document.getElementById('lodSlider'),
  lodValueLabel: document.getElementById('lodValueLabel'),
  lodFormulaHint: document.getElementById('lodFormulaHint'),
  autoLodBtn: document.getElementById('autoLodBtn'),
  exagSlider: document.getElementById('exagSlider'),
  exagValueLabel: document.getElementById('exagValueLabel'),
  toggleAssets: document.getElementById('toggleAssets'),
  toggleVectors: document.getElementById('toggleVectors'),
  toggleTransect: document.getElementById('toggleTransect'),
  basemapSelect: document.getElementById('basemapSelect'),
  telemetryContent: document.getElementById('telemetryContent'),
  eventBannerText: document.getElementById('eventBannerText'),
  viewportsGrid: document.getElementById('viewportsGrid'),
  mapProbe: document.getElementById('mapProbe'),
  kpiGrid: document.getElementById('kpiGrid'),
  vegBiasAlert: document.getElementById('vegBiasAlert'),
  riskCards: document.getElementById('riskCards'),
  openUploadBtn: document.getElementById('openUploadBtn'),
  openGapBtn: document.getElementById('openGapBtn'),
  openForecastBtn: document.getElementById('openForecastBtn'),
  exportReportBtn: document.getElementById('exportReportBtn'),
  uploadModal: document.getElementById('uploadModal'),
  gapModal: document.getElementById('gapModal'),
  forecastModal: document.getElementById('forecastModal'),
  forecastSeverityBadge: document.getElementById('forecastSeverityBadge'),
  forecastRiskScorePill: document.getElementById('forecastRiskScorePill'),
  forecastSubHeader: document.getElementById('forecastSubHeader'),
  forecastDisasterCard: document.getElementById('forecastDisasterCard'),
  forecastFinanceCard: document.getElementById('forecastFinanceCard'),
  forecastHorizons: document.getElementById('forecastHorizons'),
  forecastAssetTable: document.getElementById('forecastAssetTable'),
  forecastActionsCard: document.getElementById('forecastActionsCard'),
  replaySimBtn: document.getElementById('replaySimBtn'),
  exportForecastBtn: document.getElementById('exportForecastBtn'),
  dropZone: document.getElementById('dropZone'),
  uavFileInput: document.getElementById('uavFileInput'),
  uploadStatus: document.getElementById('uploadStatus'),
  downloadSampleCsvBtn: document.getElementById('downloadSampleCsvBtn')
};

const viewer3D = new DuneCesiumViewer(document.getElementById('cesiumContainer'), {
  onGlobeProbe: (info) => {
    if (!info) return;
    if (info.inAOI) {
      const sign = info.deltaZ >= 0 ? '+' : '';
      const sigTag = info.sigChange ? '' : ' [LoD]';
      el.mapProbe.textContent = `WGS84 ${info.lat.toFixed(5)}°, ${info.lon.toFixed(5)}° | UTM ${info.utmZone} ${info.utmE}E ${info.utmN}N | Z ${info.targetZ.toFixed(2)}m | ΔZ ${sign}${info.deltaZ.toFixed(2)}m${sigTag}`;
    } else {
      el.mapProbe.textContent = `Cesium WGS84 ${info.lat.toFixed(5)}°, ${info.lon.toFixed(5)}° (Outside UAV AOI)`;
    }
  }
});
const crossChart = new CrossSectionChart(document.getElementById('crossSectionCanvas'));
const timeChart = new TimeSeriesChart(document.getElementById('timeSeriesCanvas'));
const forecastChart = new ForecastChart(document.getElementById('forecastChartCanvas'));
const map2D = new DuneMap2D(document.getElementById('canvas2d'), {
  onTransectChange: (newTransect) => {
    state.transect = newTransect;
    updateTransectOnly();
  },
  onProbe: (info) => {
    if (!info) {
      el.mapProbe.textContent = 'Move cursor over 2D Ortho to inspect UTM / Z / ΔZ · Drag to slice A–B';
      return;
    }
    const sign = info.deltaZ >= 0 ? '+' : '';
    const sigTag = info.sigChange ? '' : ' [LoD]';
    el.mapProbe.textContent = `UTM ${info.utmZone} ${info.utmE}E ${info.utmN}N | Z ${info.targetZ.toFixed(2)}m | ΔZ ${sign}${info.deltaZ.toFixed(2)}m${sigTag} | Slope ${info.slope.toFixed(1)}°`;
  }
});

function getScenario() {
  return scenarios[state.scenarioIndex];
}

function populateScenarios() {
  el.scenarioSelect.innerHTML = scenarios
    .map((s, i) => `<option value="${i}">${s.name}</option>`)
    .join('');
  el.scenarioSelect.value = String(state.scenarioIndex);
}

function populateEpochs() {
  const sc = getScenario();
  const opts = sc.epochs.map((ep, idx) => `<option value="${idx}">${ep.label}</option>`).join('');
  el.baseEpochSelect.innerHTML = opts;
  el.targetEpochSelect.innerHTML = opts;
  state.baseEpochIndex = Math.min(state.baseEpochIndex, sc.epochs.length - 1);
  state.targetEpochIndex = Math.min(state.targetEpochIndex, sc.epochs.length - 1);
  el.baseEpochSelect.value = String(state.baseEpochIndex);
  el.targetEpochSelect.value = String(state.targetEpochIndex);
}

function renderLegend() {
  const mode = state.colorMode;
  if (mode === 'dod') {
    el.legendBox.innerHTML = `
      <div class="legend-bar" style="background:linear-gradient(90deg,#851424,#c73b36,#e07a5c,#787d85,#61abd6,#2975b8,#123d7d)"></div>
      <div class="legend-labels mono"><span>−3.5m Ero.</span><span>LoD₉₅ Ortho</span><span>+3.5m Acc.</span></div>
    `;
  } else if (mode === 'ortho') {
    el.legendBox.innerHTML = `
      <div class="legend-labels"><span>Natural UAV RGB Orthomosaic (22° Sun Shadowing)</span></div>
    `;
  } else if (mode === 'elevation') {
    const asl = getScenario().baseElevAsl || 0;
    el.legendBox.innerHTML = `
      <div class="legend-bar" style="background:linear-gradient(90deg,#38576b,#758069,#bda678,#d19661,#ebdec7)"></div>
      <div class="legend-labels mono"><span>${asl}m ASL</span><span>Mid Slope</span><span>${asl + 18}m ASL</span></div>
    `;
  } else if (mode === 'slope') {
    el.legendBox.innerHTML = `
      <div class="legend-bar" style="background:linear-gradient(90deg,#3d454f,#6b7d85,#cca657,#d95c36,#bd242e)"></div>
      <div class="legend-labels mono"><span>0° Flat</span><span>15° Stoss</span><span>≥28° Slip</span></div>
    `;
  } else if (mode === 'chm') {
    el.legendBox.innerHTML = `
      <div class="legend-bar" style="background:linear-gradient(90deg,#a3947d,#73965c,#3d854a,#1a5933)"></div>
      <div class="legend-labels mono"><span>0m Sand</span><span>0.8m Grass</span><span>1.8m+ Shrub</span></div>
    `;
  } else if (mode === 'intensity') {
    el.legendBox.innerHTML = `
      <div class="legend-bar" style="background:linear-gradient(90deg,#1f2329,#6b7280,#e5e7eb)"></div>
      <div class="legend-labels mono"><span>Low (Asphalt)</span><span>Sand</span><span>High (Steel)</span></div>
    `;
  } else {
    el.legendBox.innerHTML = `
      <div class="asprs-legend">
        <div class="asprs-item"><span class="swatch" style="background:#c2a67d"></span>Cls 2: Bare Sand</div>
        <div class="asprs-item"><span class="swatch" style="background:#70a361"></span>Cls 3: Low Veg</div>
        <div class="asprs-item"><span class="swatch" style="background:#337542"></span>Cls 4: High Veg</div>
        <div class="asprs-item"><span class="swatch" style="background:#6b9ed6"></span>Cls 6: Assets</div>
      </div>
    `;
  }
}

function formatCompass(deg) {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}

function recomputeAndRender() {
  const sc = getScenario();
  const baseEpoch = sc.epochs[state.baseEpochIndex];
  const targetEpoch = sc.epochs[state.targetEpochIndex];

  const autoLoD = computeAutoLoD95Meters(baseEpoch, targetEpoch);
  const activeLoD = state.lodOverrideM !== null ? state.lodOverrideM : autoLoD;

  el.lodSlider.value = String(Math.round(activeLoD * 100));
  el.lodValueLabel.textContent = `${(activeLoD * 100).toFixed(1)} cm`;
  el.lodFormulaHint.textContent = `Auto LoD₉₅ = ${(autoLoD * 100).toFixed(1)} cm (σ₁=${baseEpoch.meta.gcpRmseCm}, σ₂=${targetEpoch.meta.gcpRmseCm} cm)`;

  const dod = computeDoD(baseEpoch, targetEpoch, {
    surfaceMode: state.surfaceMode,
    lodOverrideM: activeLoD
  });
  const slopeData = computeSlopeAndSlipFaces(targetEpoch, state.surfaceMode, 28);
  const migration = computeMigrationVectors(baseEpoch, targetEpoch, state.surfaceMode);
  const risks = evaluateInfrastructureRisk(sc, baseEpoch, targetEpoch, dod, migration);
  const profile = extractCrossSection(baseEpoch, targetEpoch, state.transect);
  const series = computeTimelineSeries(sc, state.surfaceMode);

  state.lastAnalytics = { sc, baseEpoch, targetEpoch, dod, slopeData, migration, risks, profile, series };

  el.eventBannerText.innerHTML = `<strong>${sc.name}</strong> · ${sc.location} · ${targetEpoch.meta.eventNote}`;

  const m = targetEpoch.meta;
  el.telemetryContent.innerHTML = `
    <div class="tel-row"><span>Platform</span><strong>${m.uavPlatform}</strong></div>
    <div class="tel-row"><span>Ortho GSD</span><strong class="mono">${m.gsdCm} cm/px</strong></div>
    <div class="tel-row"><span>LiDAR Density</span><strong class="mono">${m.pointDensity} pts/m²</strong></div>
    <div class="tel-row"><span>GCP Z-RMSE</span><strong class="mono">±${m.gcpRmseCm} cm</strong></div>
    <div class="tel-row"><span>RTK / ICP Lock</span><strong class="mono">${m.rtkFixPct}%</strong></div>
    <div class="tel-row"><span>Anemometer</span><strong class="mono">${m.windSpeedMs} m/s · ${m.windAzimuthDeg}° (${formatCompass(m.windAzimuthDeg)})</strong></div>
  `;

  const netSign = dod.netVolume >= 0 ? '+' : '';
  const netClass = dod.netVolume >= 0 ? 'val-blue' : 'val-red';
  el.kpiGrid.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Erosion</div>
      <div class="kpi-value val-red">−${Math.round(dod.erosionVol).toLocaleString()} m³</div>
      <div class="kpi-sub">Max scour −${dod.maxErosion.toFixed(2)} m</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total Accretion</div>
      <div class="kpi-value val-blue">+${Math.round(dod.accretionVol).toLocaleString()} m³</div>
      <div class="kpi-sub">Max gain +${dod.maxAccretion.toFixed(2)} m</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Sediment</div>
      <div class="kpi-value ${netClass}">${netSign}${Math.round(dod.netVolume).toLocaleString()} m³</div>
      <div class="kpi-sub">${dod.sigAreaPct.toFixed(1)}% area &gt; LoD₉₅</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Migration Rate</div>
      <div class="kpi-value val-amber">${migration.meanRateMYr.toFixed(1)} m/yr</div>
      <div class="kpi-sub">${Math.round(migration.meanAzimuth)}° (${formatCompass(migration.meanAzimuth)}) · ${migration.vectors.length} pts</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Active Slip Faces</div>
      <div class="kpi-value val-amber">${Math.round(slopeData.slipFaceAreaM2).toLocaleString()} m²</div>
      <div class="kpi-sub">Max slope ${slopeData.maxSlope.toFixed(1)}°</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">LoD₉₅ Masked</div>
      <div class="kpi-value">${dod.maskedAreaPct.toFixed(1)}%</div>
      <div class="kpi-sub">Floor ±${(dod.lodThresholdM * 100).toFixed(1)} cm</div>
    </div>
  `;

  const activeModeLabel = state.surfaceMode === 'dtm' ? 'LiDAR Bare-Earth DTM' : 'Photogrammetry DSM';
  el.vegBiasAlert.innerHTML = `
    <strong>SfM vs. LiDAR Fusion (${activeModeLabel}):</strong>
    Canopy covers <strong>${dod.vegCoverPct.toFixed(1)}%</strong> (mean +${dod.meanCanopyH.toFixed(2)} m).
    Uncorrected SfM DSM introduces <strong>${Math.round(dod.dsmVegBiasVol).toLocaleString()} m³</strong> bias vs LiDAR bare-earth DTM.
  `;

  el.riskCards.innerHTML = risks
    .map((r) => {
      const ttiText =
        r.ttiMonths <= 0.5
          ? 'IMPACTING'
          : r.ttiMonths < 24
          ? `${r.ttiMonths.toFixed(1)} mo`
          : `${r.ttiYears.toFixed(1)} yr`;
      return `
        <div class="risk-card sev-${r.severity}">
          <div class="risk-head">
            <div class="risk-name">${r.name}</div>
            <span class="sev-pill ${r.severity}">${r.severity}</span>
          </div>
          <div class="risk-metrics mono">
            <div><span>Clearance</span><strong>${r.minClearanceM.toFixed(1)} m</strong></div>
            <div><span>TTI</span><strong>${ttiText}</strong></div>
            <div><span>ROW Sand</span><strong>+${Math.round(r.bufferAccretionVol).toLocaleString()} m³</strong></div>
          </div>
          <div class="risk-rec">${r.recommendation}</div>
        </div>
      `;
    })
    .join('');

  const vizPayload = {
    scenario: sc,
    baseEpoch,
    targetEpoch,
    dod,
    slopeData,
    migration,
    transect: state.transect,
    options: {
      surfaceMode: state.surfaceMode,
      renderMode: state.renderMode,
      colorMode: state.colorMode,
      overlayOpacity: state.overlayOpacity,
      zExag: state.zExag,
      showAssets: state.showAssets,
      showVectors: state.showVectors,
      showTransect: state.showTransect
    }
  };

  viewer3D.updateData(vizPayload);
  map2D.updateData(vizPayload);
  crossChart.update(profile);
  timeChart.update(series, state.targetEpochIndex);
  renderLegend();
}

function updateTransectOnly() {
  if (!state.lastAnalytics) return;
  const { sc, baseEpoch, targetEpoch, dod, slopeData, migration } = state.lastAnalytics;
  const profile = extractCrossSection(baseEpoch, targetEpoch, state.transect);
  crossChart.update(profile);

  const vizPayload = {
    scenario: sc,
    baseEpoch,
    targetEpoch,
    dod,
    slopeData,
    migration,
    transect: state.transect,
    options: {
      surfaceMode: state.surfaceMode,
      renderMode: state.renderMode,
      colorMode: state.colorMode,
      overlayOpacity: state.overlayOpacity,
      zExag: state.zExag,
      showAssets: state.showAssets,
      showVectors: state.showVectors,
      showTransect: state.showTransect
    }
  };
  viewer3D.updateData(vizPayload);
  map2D.updateData(vizPayload);
}

function resizeAll() {
  viewer3D.resize();
  map2D.resize();
  crossChart.resize();
  timeChart.resize();
}

function stopPlayback() {
  if (state.playTimer) {
    clearInterval(state.playTimer);
    state.playTimer = null;
  }
  state.playing = false;
  el.playTimelineBtn.querySelector('span').textContent = 'Play';
}

function openForecastModal() {
  if (!state.lastAnalytics) return;
  const { sc, baseEpoch, targetEpoch, dod, migration, risks, series } = state.lastAnalytics;
  const fc = computePredictiveForecast(sc, baseEpoch, targetEpoch, dod, migration, risks, series);
  const ex = fc.executiveAnalytics;
  state.lastForecast = fc;

  el.forecastSeverityBadge.textContent = `${fc.overallSeverity} RISK`;
  el.forecastSeverityBadge.className = `sev-pill ${fc.overallSeverity}`;
  el.forecastRiskScorePill.textContent = `RISK INDEX ${ex.riskScore}/100`;
  el.forecastSubHeader.textContent = `${fc.siteName} · Span ${fc.epochSpan} · Velocity ${fc.rateMYr.toFixed(1)} m/yr (${fc.azimuthDeg}° ${formatCompass(fc.azimuthDeg)})`;

  // Pillar 1 & 2: Risk & Unmitigated Disaster Scenario
  el.forecastDisasterCard.innerHTML = `
    <div class="exec-kicker">
      <span>1. Risk &amp; Unmitigated Disaster Scenario</span>
      <span class="val-red mono">~${ex.downtimeDaysYr} days/yr outage risk</span>
    </div>
    <div class="exec-headline">${ex.disasterTitle}</div>
    <div class="exec-body">${ex.disasterImpact}</div>
  `;

  // Pillar 3 & 4: Economic Loss vs Proactive Expenditure & ROI
  el.forecastFinanceCard.innerHTML = `
    <div class="exec-kicker">
      <span>2. Economic Loss vs. Proactive Expenditure (12-Mo)</span>
      <span class="mono" style="color:#a9deb1;">${ex.roiMultiple}× ROI</span>
    </div>
    <div class="fin-grid">
      <div class="fin-metric">
        <span>Unmitigated Disaster Loss</span>
        <strong class="val-red mono">AED ${(ex.unmitigatedLossAed / 1e6).toFixed(2)}M</strong>
        <small class="mono">USD $${(ex.unmitigatedLossUsd / 1e6).toFixed(2)}M (reactive + outage)</small>
      </div>
      <div class="fin-metric">
        <span>Proactive Mitigation Capex</span>
        <strong class="val-amber mono">AED ${(ex.proactiveExpAed / 1e6).toFixed(2)}M</strong>
        <small class="mono">USD $${(ex.proactiveExpUsd / 1e6).toFixed(2)}M (grading + ${ex.fenceMeters}m fence)</small>
      </div>
    </div>
    <div class="roi-banner">
      <span><strong>Net Avoided Loss (12-Mo):</strong> AED ${(ex.avoidedLossAed / 1e6).toFixed(2)}M (USD $${(ex.avoidedLossUsd / 1e6).toFixed(2)}M)</span>
      <span class="mono"><strong>${ex.roiMultiple}× Return</strong></span>
    </div>
  `;

  el.forecastHorizons.innerHTML = fc.horizons
    .map(
      (h) => `
      <div class="horizon-card">
        <div class="horizon-label">
          <span>${h.label} Horizon</span>
          <span class="mono">${h.breachedCount}/${h.totalAssets} Breached</span>
        </div>
        <div class="horizon-main mono">+${h.advanceM.toFixed(1)} m</div>
        <div class="horizon-meta">
          Band: ${h.advanceLowM.toFixed(1)}–${h.advanceHighM.toFixed(1)} m · ROW Load: <strong class="mono">${Math.round(h.projectedRowVolM3).toLocaleString()} m³</strong>
        </div>
      </div>
    `
    )
    .join('');

  const tbody = el.forecastAssetTable.querySelector('tbody');
  tbody.innerHTML = fc.assetProjections
    .map((a) => {
      const fmtC = (v) =>
        v <= 0.5 ? '<span class="val-red">BREACH</span>' : `${v.toFixed(1)} m`;
      return `
        <tr>
          <td><strong>${a.name}</strong></td>
          <td class="mono">${fmtC(a.currentClearanceM)}</td>
          <td class="mono">${fmtC(a.clr6)}</td>
          <td class="mono">${fmtC(a.clr12)}</td>
          <td class="mono">${fmtC(a.clr24)}</td>
          <td class="mono">+${a.vol12mM3.toLocaleString()} m³</td>
        </tr>
      `;
    })
    .join('');

  // Pillar 5: Time-Boxed Immediate Action Plan
  el.forecastActionsCard.innerHTML = `
    <div class="panel-title" style="margin-bottom:5px;">
      <span>3. Immediate Action Plan</span>
      <span class="val-amber mono">${fc.actionWindow}</span>
    </div>
    <div class="action-list">
      ${ex.immediateActions
        .map(
          (a) => `
        <div class="action-item">
          <div class="action-win mono">${a.window}<br/><span style="color:var(--text-3)">${a.priority}</span></div>
          <div>${a.action}</div>
        </div>
      `
        )
        .join('')}
    </div>
  `;

  el.forecastModal.classList.remove('hidden');
  requestAnimationFrame(() => forecastChart.update(fc.chartData));
}

function togglePlayback() {
  if (state.playing) {
    stopPlayback();
    return;
  }
  state.playing = true;
  el.playTimelineBtn.querySelector('span').textContent = 'Pause';
  const sc = getScenario();

  // Always start a clean playback sweep from Epoch 2 (or baseline+1) through final epoch
  state.targetEpochIndex = Math.min(sc.epochs.length - 1, state.baseEpochIndex + 1);
  el.targetEpochSelect.value = String(state.targetEpochIndex);
  recomputeAndRender();

  state.playTimer = setInterval(() => {
    const s = getScenario();
    if (state.targetEpochIndex >= s.epochs.length - 1) {
      stopPlayback();
      setTimeout(() => openForecastModal(), 450);
      return;
    }
    state.targetEpochIndex += 1;
    el.targetEpochSelect.value = String(state.targetEpochIndex);
    recomputeAndRender();
  }, 900);
}

function handleUploadedFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const sc = getScenario();
      const refEpoch = sc.epochs[sc.epochs.length - 1];
      const newEpoch = parseUploadedUAVData(file.name, String(reader.result), sc, refEpoch);
      newEpoch.index = sc.epochs.length;
      sc.epochs.push(newEpoch);
      populateEpochs();
      state.targetEpochIndex = sc.epochs.length - 1;
      el.targetEpochSelect.value = String(state.targetEpochIndex);
      el.uploadStatus.style.color = '#7bc286';
      el.uploadStatus.textContent = `Ingested "${file.name}" (${newEpoch.pointCloud.count.toLocaleString()} pts) as Epoch ${sc.epochs.length}.`;
      recomputeAndRender();
    } catch (err) {
      el.uploadStatus.style.color = '#e26d63';
      el.uploadStatus.textContent = `Import error: ${err.message}`;
    }
  };
  reader.readAsText(file);
}

function downloadSampleCSV() {
  const sc = getScenario();
  const ep = sc.epochs[sc.epochs.length - 1];
  const lines = ['# Balaras Sand Dune Analytics — Sample UAV LiDAR Point Cloud (x_m,y_m,z_m,asprs_class)'];
  const step = 2;
  for (let gy = 0; gy < ep.ny; gy += step) {
    for (let gx = 0; gx < ep.nx; gx += step) {
      const shiftedGx = Math.max(0, gx - 4);
      const idx = gy * ep.nx + shiftedGx;
      const x = (gx * ep.cellSize).toFixed(2);
      const y = (gy * ep.cellSize).toFixed(2);
      const z = (ep.dtm[idx] + 0.1).toFixed(3);
      const cls = ep.chm[idx] > 0.25 ? 3 : 2;
      lines.push(`${x},${y},${z},${cls}`);
    }
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `balaras_sand_dune_sample_uav_${sc.id}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportJsonReport() {
  if (!state.lastAnalytics) return;
  const { sc, baseEpoch, targetEpoch, dod, slopeData, migration, risks } = state.lastAnalytics;
  const report = {
    platform: 'Balaras Sand Dune Analytics — UAV Photogrammetry & LiDAR Platform',
    organization: 'Balaras Innovations (https://balaras.in)',
    generatedAt: new Date().toISOString(),
    site: { id: sc.id, name: sc.name, location: sc.location },
    comparison: {
      baselineEpoch: baseEpoch.label,
      targetEpoch: targetEpoch.label,
      surfaceModel: state.surfaceMode.toUpperCase(),
      lod95ThresholdCm: +(dod.lodThresholdM * 100).toFixed(2)
    },
    sedimentBudget: {
      erosionVolumeM3: Math.round(dod.erosionVol),
      accretionVolumeM3: Math.round(dod.accretionVol),
      netVolumeM3: Math.round(dod.netVolume),
      maxErosionDepthM: +dod.maxErosion.toFixed(2),
      maxAccretionHeightM: +dod.maxAccretion.toFixed(2),
      significantAreaPct: +dod.sigAreaPct.toFixed(1),
      dsmVsDtmVegetationBiasM3: Math.round(dod.dsmVegBiasVol)
    },
    duneMigration: {
      meanVelocityMYr: +migration.meanRateMYr.toFixed(2),
      maxVelocityMYr: +migration.maxRateMYr.toFixed(2),
      meanAzimuthDeg: Math.round(migration.meanAzimuth),
      trackedCrestPairs: migration.vectors.length,
      activeSlipFaceAreaM2: Math.round(slopeData.slipFaceAreaM2),
      maxSlopeDeg: +slopeData.maxSlope.toFixed(1)
    },
    infrastructureRiskAlerts: risks.map((r) => ({
      asset: r.name,
      type: r.type,
      severity: r.severity,
      minClearanceM: +r.minClearanceM.toFixed(1),
      timeToImpactMonths: +r.ttiMonths.toFixed(1),
      bufferAccretionM3: Math.round(r.bufferAccretionVol),
      recommendation: r.recommendation
    })),
    predictiveForecast24Mo: state.lastForecast || computePredictiveForecast(sc, baseEpoch, targetEpoch, dod, migration, risks, state.lastAnalytics.series)
  };

  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `balaras_sand_dune_report_${sc.id}_${targetEpoch.date}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// Event Bindings
el.scenarioSelect.addEventListener('change', async () => {
  stopPlayback();
  state.scenarioIndex = Number(el.scenarioSelect.value);
  const sc = getScenario();
  state.baseEpochIndex = 0;
  state.targetEpochIndex = sc.epochs.length - 1;
  state.lodOverrideM = null;
  state.transect = { ...sc.defaultTransect };
  populateEpochs();
  await ensureScenarioHydratedAndRender();
});

el.baseEpochSelect.addEventListener('change', () => {
  state.baseEpochIndex = Number(el.baseEpochSelect.value);
  state.lodOverrideM = null;
  recomputeAndRender();
});

el.targetEpochSelect.addEventListener('change', () => {
  state.targetEpochIndex = Number(el.targetEpochSelect.value);
  state.lodOverrideM = null;
  recomputeAndRender();
});

el.playTimelineBtn.addEventListener('click', togglePlayback);

el.surfaceModeToggle.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]');
  if (!btn) return;
  state.surfaceMode = btn.dataset.mode;
  el.surfaceModeToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
  recomputeAndRender();
});

el.layoutToggle.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-layout]');
  if (!btn) return;
  state.layout = btn.dataset.layout;
  el.layoutToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
  el.viewportsGrid.className = `viewports-grid layout-${state.layout}`;
  requestAnimationFrame(resizeAll);
});

el.renderModeToggle.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-render]');
  if (!btn) return;
  state.renderMode = btn.dataset.render;
  el.renderModeToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
  recomputeAndRender();
});

el.colorModeSelect.addEventListener('change', () => {
  state.colorMode = el.colorModeSelect.value;
  recomputeAndRender();
});

el.opacitySlider.addEventListener('input', () => {
  state.overlayOpacity = Number(el.opacitySlider.value) / 100;
  el.opacityValueLabel.textContent = `${el.opacitySlider.value}%`;
  recomputeAndRender();
});

el.lodSlider.addEventListener('input', () => {
  state.lodOverrideM = Number(el.lodSlider.value) / 100;
  recomputeAndRender();
});

el.autoLodBtn.addEventListener('click', () => {
  state.lodOverrideM = null;
  recomputeAndRender();
});

el.exagSlider.addEventListener('input', () => {
  state.zExag = Number(el.exagSlider.value);
  el.exagValueLabel.textContent = `${state.zExag.toFixed(1)}×`;
  recomputeAndRender();
});

el.toggleAssets.addEventListener('change', () => { state.showAssets = el.toggleAssets.checked; recomputeAndRender(); });
el.toggleVectors.addEventListener('change', () => { state.showVectors = el.toggleVectors.checked; recomputeAndRender(); });
el.toggleTransect.addEventListener('change', () => { state.showTransect = el.toggleTransect.checked; recomputeAndRender(); });

document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => viewer3D.setPreset(btn.dataset.cam));
});

el.basemapSelect.addEventListener('change', () => {
  viewer3D.setBasemap(el.basemapSelect.value);
});

el.openUploadBtn.addEventListener('click', () => el.uploadModal.classList.remove('hidden'));
el.openGapBtn.addEventListener('click', () => el.gapModal.classList.remove('hidden'));
el.openForecastBtn.addEventListener('click', openForecastModal);
el.exportReportBtn.addEventListener('click', exportJsonReport);
el.exportForecastBtn.addEventListener('click', exportJsonReport);
el.replaySimBtn.addEventListener('click', () => {
  el.forecastModal.classList.add('hidden');
  togglePlayback();
});
el.downloadSampleCsvBtn.addEventListener('click', downloadSampleCSV);

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.add('hidden'));
});
[el.uploadModal, el.gapModal, el.forecastModal].forEach((m) => {
  m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); });
});

el.dropZone.addEventListener('click', () => el.uavFileInput.click());
el.dropZone.addEventListener('dragover', (e) => { e.preventDefault(); el.dropZone.classList.add('dragover'); });
el.dropZone.addEventListener('dragleave', () => el.dropZone.classList.remove('dragover'));
el.dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  el.dropZone.classList.remove('dragover');
  if (e.dataTransfer.files && e.dataTransfer.files[0]) handleUploadedFile(e.dataTransfer.files[0]);
});
el.uavFileInput.addEventListener('change', () => {
  if (el.uavFileInput.files && el.uavFileInput.files[0]) handleUploadedFile(el.uavFileInput.files[0]);
});

window.addEventListener('resize', resizeAll);

async function ensureScenarioHydratedAndRender() {
  const sc = getScenario();
  if (!sc._realHydrated) {
    el.eventBannerText.innerHTML = `<strong>${sc.name}</strong> · Streaming real SRTM/Terrarium 3D DEM & Esri World Satellite tiles...`;
    try {
      await hydrateScenarioWithRealTerrain(sc);
    } catch (err) {
      console.error('Terrain hydration warning:', err);
    }
  }
  recomputeAndRender();
  requestAnimationFrame(resizeAll);
}

el.opacitySlider.value = String(Math.round(state.overlayOpacity * 100));
el.opacityValueLabel.textContent = `${Math.round(state.overlayOpacity * 100)}%`;
el.exagSlider.value = String(state.zExag);
el.exagValueLabel.textContent = `${state.zExag.toFixed(1)}×`;

populateScenarios();
populateEpochs();
ensureScenarioHydratedAndRender();
