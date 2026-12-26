/**
 * DunePulse Real-World Middle East (Dubai, UAE) & Coastal Monitoring Scenarios
 * Each site is centered on real satellite-verified coordinates and hydrated live with:
 *  - Real SRTM/Copernicus 30m Terrarium Elevation DEM (meters ASL)
 *  - Real Esri World Satellite Imagery basemap (1:1 aligned in both CesiumJS 3D & 2D Ortho Map)
 *  - Multi-epoch aeolian advection / erosion analytics along prevailing Shamal / coastal winds
 */

export function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function pointToPolylineDist(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pointToSegmentDist(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

function makeSkeletonEpochs(dates, nx, ny, cellSize, baseElevAsl, metaFn) {
  const t0 = new Date(dates[0]);
  return dates.map((date, idx) => ({
    index: idx,
    id: `E${idx}`,
    label: `Epoch ${idx + 1} (${date})`,
    shortLabel: `Q${(idx % 4) + 1} '${date.slice(2, 4)}`,
    date,
    daysSinceStart: Math.round((new Date(date) - t0) / 86400000),
    nx,
    ny,
    cellSize,
    baseElevAsl,
    dtm: new Float32Array(nx * ny).fill(baseElevAsl),
    dsm: new Float32Array(nx * ny).fill(baseElevAsl),
    chm: new Float32Array(nx * ny),
    orthoRgba: new Uint8ClampedArray(nx * ny * 4),
    pointCloud: {
      count: 0,
      positions: new Float32Array(0),
      classes: new Uint8Array(0),
      intensities: new Float32Array(0),
      rgb: new Uint8Array(0)
    },
    meta: metaFn(idx)
  }));
}

/**
 * Scenario 1 (Default): Dubai — Al Badayer "Big Red" Red Dune Corridor (E44 Dubai-Hatta Hwy, UAE)
 * Real coordinates centered right on the iconic Al Badayer red mega-dunes flanking E44 Highway!
 * In the real Esri satellite tile, E44 runs NW->SE across the SW quadrant while massive red dunes rise NE.
 */
function buildDubaiBigRedScenario() {
  const nx = 128;
  const ny = 128;
  const cellSize = 4.2; // 533.4 m x 533.4 m real Dubai UAV corridor block (28.5 ha)
  const baseElevAsl = 165.0;
  const dates = [
    '2024-03-15',
    '2024-06-15',
    '2024-09-15',
    '2024-12-15',
    '2025-03-15',
    '2025-06-15'
  ];

  // Aligned to the real E44 Dubai-Hatta Highway & parallel utility corridor visible in Esri Satellite Imagery
  const assets = [
    {
      id: 'dubai-e44',
      name: 'E44 Dubai–Hatta Highway',
      type: 'Highway',
      color: '#60a5fa',
      halfWidth: 11.0,
      bufferDist: 42,
      elevationOffset: 0.35,
      points: [
        [28, 198],
        [195, 315],
        [365, 434],
        [510, 526]
      ]
    },
    {
      id: 'dubai-utility-corridor',
      name: 'DEWA 132 kV Desert Feeder',
      type: 'Pipeline',
      color: '#e0a238',
      halfWidth: 5.5,
      bufferDist: 32,
      elevationOffset: 0.8,
      points: [
        [95, 118],
        [262, 234],
        [432, 355],
        [530, 424]
      ]
    }
  ];

  const gcps = [
    { id: 'GCP-01', x: 54, y: 58 },
    { id: 'GCP-02', x: 478, y: 64 },
    { id: 'GCP-03', x: 64, y: 468 },
    { id: 'GCP-04', x: 476, y: 462 }
  ];

  const epochs = makeSkeletonEpochs(dates, nx, ny, cellSize, baseElevAsl, (idx) => ({
    uavPlatform: 'Matrice 350 RTK · Zenmuse L2 + P1',
    gsdCm: 2.1,
    pointDensity: 295 + idx * 10,
    gcpRmseCm: +(2.3 + (idx % 3) * 0.2).toFixed(1),
    rtkFixPct: +(99.4 + (idx % 2) * 0.3).toFixed(1),
    windSpeedMs: +(10.4 + Math.sin(idx * 1.2) * 2.6).toFixed(1),
    windAzimuthDeg: 302 + (idx % 3) * 4,
    eventNote:
      idx === 3
        ? 'Winter Shamal gust front (+32% saltation flux along Big Red lee slope)'
        : idx === 5
        ? 'Active red dune slip face encroaching E44 Dubai–Hatta shoulder ROW'
        : 'Quarterly Dubai E44 UAV photogrammetry + LiDAR corridor sortie'
  }));

  return {
    id: 'dubai-albadayer',
    name: 'Dubai · Al Badayer "Big Red" (E44, UAE)',
    location: '24.9565°N, 55.7138°E · UTM 40R · Real SRTM/Terrarium DEM',
    lat0: 24.9565,
    lon0: 55.7138,
    utmZone: '40R',
    utmE0: 370040,
    utmN0: 2760880,
    baseElevAsl,
    migrationAzimuthDeg: 132, // Shamal NW->SE sand transport directly toward E44 Highway!
    migrationSpeedMYr: 16.5,
    nx,
    ny,
    cellSize,
    assets,
    gcps,
    defaultTransect: { x0: 425, y0: 95, x1: 165, y1: 425 },
    epochs
  };
}

/**
 * Scenario 2: Dubai — Lehbab Red Dune Highway Corridor (UAE)
 * Pure wind-rippled Arabian red sand dunes flanking the real straight NNW-SSE desert highway
 * visible along the western edge of tile (10726, 7019).
 */
function buildDubaiLehbabScenario() {
  const nx = 128;
  const ny = 128;
  const cellSize = 4.2; // 533.4 m x 533.4 m
  const baseElevAsl = 148.0;
  const dates = [
    '2024-01-20',
    '2024-04-20',
    '2024-07-20',
    '2024-10-20',
    '2025-01-20',
    '2025-04-20'
  ];

  // Matches the real straight NNW-SSE desert highway on the western side of 24.9332N, 55.6828E
  const assets = [
    {
      id: 'lehab-road',
      name: 'Lehbab Desert Access Road',
      type: 'Highway',
      color: '#60a5fa',
      halfWidth: 9.0,
      bufferDist: 38,
      elevationOffset: 0.3,
      points: [
        [24, 0],
        [56, 178],
        [88, 356],
        [120, 533]
      ]
    },
    {
      id: 'lehab-pipeline',
      name: '36" Desert Gas Trunkline',
      type: 'Pipeline',
      color: '#e0a238',
      halfWidth: 5.0,
      bufferDist: 30,
      elevationOffset: 0.7,
      points: [
        [108, 0],
        [142, 178],
        [176, 356],
        [210, 533]
      ]
    }
  ];

  const gcps = [
    { id: 'GCP-01', x: 52, y: 54 },
    { id: 'GCP-02', x: 472, y: 54 },
    { id: 'GCP-03', x: 64, y: 474 },
    { id: 'GCP-04', x: 472, y: 474 }
  ];

  const epochs = makeSkeletonEpochs(dates, nx, ny, cellSize, baseElevAsl, (idx) => ({
    uavPlatform: 'Matrice 350 RTK · YellowScan Mapper+',
    gsdCm: 1.9,
    pointDensity: 270 + idx * 8,
    gcpRmseCm: +(2.4 + (idx % 2) * 0.2).toFixed(1),
    rtkFixPct: 99.5,
    windSpeedMs: +(9.2 + (idx % 3) * 1.8).toFixed(1),
    windAzimuthDeg: 288 + (idx % 2) * 5,
    eventNote:
      idx >= 4
        ? 'Transverse sand ridges advancing across gas trunkline ROW corridor'
        : 'Quarterly Lehbab desert dune corridor LiDAR patrol'
  }));

  return {
    id: 'dubai-lehab',
    name: 'Dubai · Lehbab Red Dune Corridor (UAE)',
    location: '24.9332°N, 55.6828°E · UTM 40R · Real SRTM/Terrarium DEM',
    lat0: 24.9332,
    lon0: 55.6828,
    utmZone: '40R',
    utmE0: 366880,
    utmN0: 2758320,
    baseElevAsl,
    migrationAzimuthDeg: 108,
    migrationSpeedMYr: 14.2,
    nx,
    ny,
    cellSize,
    assets,
    gcps,
    defaultTransect: { x0: 44, y0: 265, x1: 492, y1: 285 },
    epochs
  };
}

/**
 * Scenario 3: Outer Banks Coastal Foredune (NC, USA — Atlantic Storm Erosion)
 */
function buildCoastalScenario() {
  const nx = 128;
  const ny = 128;
  const cellSize = 4.0; // 508 m x 508 m coastal strip
  const baseElevAsl = 0.0;
  const dates = [
    '2024-05-10',
    '2024-07-12',
    '2024-09-08',
    '2024-10-04',
    '2024-12-18',
    '2025-03-20'
  ];

  const assets = [
    {
      id: 'coastal-hwy-12',
      name: 'NC Highway 12 Coastal Corridor',
      type: 'Highway',
      color: '#60a5fa',
      halfWidth: 9.0,
      bufferDist: 36,
      elevationOffset: 0.3,
      points: [
        [295, 0],
        [312, 170],
        [330, 340],
        [348, 508]
      ]
    },
    {
      id: 'north-seawall',
      name: 'Foredune Geotextile Revetment',
      type: 'Coastal Asset',
      color: '#a78bfa',
      halfWidth: 5.0,
      bufferDist: 28,
      elevationOffset: 1.0,
      points: [
        [220, 45],
        [235, 195],
        [252, 345]
      ]
    }
  ];

  const gcps = [
    { id: 'GCP-01', x: 430, y: 55 },
    { id: 'GCP-02', x: 435, y: 255 },
    { id: 'GCP-03', x: 440, y: 455 },
    { id: 'GCP-04', x: 180, y: 455 }
  ];

  const epochs = makeSkeletonEpochs(dates, nx, ny, cellSize, baseElevAsl, (idx) => ({
    uavPlatform: 'WingtraOne GEN II · Riegl miniVUX-3UAV',
    gsdCm: 1.5,
    pointDensity: 350 + idx * 10,
    gcpRmseCm: +(2.0 + (idx % 2) * 0.3).toFixed(1),
    rtkFixPct: 99.6,
    windSpeedMs: idx === 3 ? 26.8 : +(8.1 + idx * 0.6).toFixed(1),
    windAzimuthDeg: 255 + idx * 3,
    eventNote:
      idx === 3
        ? 'Post-storm sortie: Cat-2 surge scarp erosion & landward overwash fan'
        : idx === 5
        ? 'Overwash sand apron encroaching NC Highway 12 shoulder'
        : 'Seasonal coastal foredune & sediment budget sortie'
  }));

  return {
    id: 'coastal-foredune',
    name: 'Outer Banks Coastal Foredune (NC, USA)',
    location: '35.5604°N, 75.4682°W · UTM 18S · Real SRTM/Terrarium DEM',
    lat0: 35.5604,
    lon0: -75.4682,
    utmZone: '18S',
    utmE0: 457560,
    utmN0: 3935420,
    baseElevAsl,
    migrationAzimuthDeg: 250,
    migrationSpeedMYr: 9.8,
    nx,
    ny,
    cellSize,
    assets,
    gcps,
    defaultTransect: { x0: 95, y0: 295, x1: 455, y1: 295 },
    epochs
  };
}

export function createAllScenarios() {
  return [
    buildDubaiBigRedScenario(),
    buildDubaiLehbabScenario(),
    buildCoastalScenario()
  ];
}

// Re-export no-op stub for analytics.js uploaded data compatibility
export function synthesizeOrthoRGB(scType, nx, ny, cellSize, dtm, dsm, chm) {
  const rgba = new Uint8ClampedArray(nx * ny * 4);
  for (let i = 0; i < nx * ny; i++) {
    rgba[i * 4] = 198;
    rgba[i * 4 + 1] = 162;
    rgba[i * 4 + 2] = 118;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
