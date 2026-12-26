/**
 * ColorBrewer-inspired muted scientific geospatial ramps for DunePulse.
 * Designed for high legibility over photorealistic UAV RGB orthomosaics.
 * All functions return [r, g, b] in 0..1 range.
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleStops(stops, t) {
  const c = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [p0, c0] = stops[i];
    const [p1, c1] = stops[i + 1];
    if (c >= p0 && c <= p1) {
      const f = (c - p0) / Math.max(1e-6, p1 - p0);
      return [lerp(c0[0], c1[0], f), lerp(c0[1], c1[1], f), lerp(c0[2], c1[2], f)];
    }
  }
  return stops[stops.length - 1][1];
}

// Natural Hypsometric Elevation Ramp (muted terrain cartography)
const ELEV_STOPS = [
  [0.0, [0.22, 0.34, 0.42]],
  [0.20, [0.46, 0.50, 0.41]],
  [0.45, [0.74, 0.65, 0.47]],
  [0.72, [0.82, 0.59, 0.38]],
  [1.0, [0.92, 0.87, 0.78]]
];

// ColorBrewer RdBu Scientific Diverging Ramp for DEM of Difference (DoD)
const EROSION_STOPS = [
  [0.0, [0.89, 0.76, 0.67]],
  [0.30, [0.88, 0.48, 0.36]],
  [0.65, [0.78, 0.23, 0.21]],
  [1.0, [0.52, 0.08, 0.14]]
];

const ACCRETION_STOPS = [
  [0.0, [0.70, 0.82, 0.89]],
  [0.30, [0.38, 0.67, 0.84]],
  [0.65, [0.16, 0.46, 0.72]],
  [1.0, [0.07, 0.24, 0.49]]
];

// Slope & Angle-of-Repose Slip-Face Ramp (muted slate -> ochre -> rust-red >=30°)
const SLOPE_STOPS = [
  [0.0, [0.24, 0.27, 0.31]],
  [0.42, [0.42, 0.49, 0.52]],
  [0.72, [0.80, 0.65, 0.34]],
  [0.86, [0.85, 0.36, 0.21]],
  [1.0, [0.74, 0.14, 0.18]]
];

// Vegetation Canopy Height Model (CHM: natural sage -> forest olive)
const CHM_STOPS = [
  [0.0, [0.64, 0.58, 0.49]],
  [0.20, [0.45, 0.59, 0.36]],
  [0.55, [0.24, 0.52, 0.29]],
  [1.0, [0.10, 0.35, 0.20]]
];

export function colorElevation(z, zMin = 0, zMax = 16) {
  return sampleStops(ELEV_STOPS, (z - zMin) / Math.max(0.1, zMax - zMin));
}

/**
 * Returns { rgb, masked } so renderers can keep masked (<LoD95) areas showing clean orthophoto underneath.
 */
export function colorDoDEx(dz, lodM, maxAbs = 3.5) {
  if (Math.abs(dz) < lodM) {
    return { rgb: null, masked: true };
  }
  if (dz < 0) {
    return { rgb: sampleStops(EROSION_STOPS, Math.min(1, -dz / maxAbs)), masked: false };
  }
  return { rgb: sampleStops(ACCRETION_STOPS, Math.min(1, dz / maxAbs)), masked: false };
}

export function colorSlope(deg) {
  return sampleStops(SLOPE_STOPS, Math.min(1, deg / 36));
}

export function colorCHM(chmMeters) {
  if (chmMeters < 0.12) return null;
  return sampleStops(CHM_STOPS, Math.min(1, chmMeters / 1.8));
}

export function colorASPRS(cls) {
  switch (cls) {
    case 2:
      return [0.76, 0.65, 0.49]; // Class 2: Bare Ground / Sand
    case 3:
      return [0.44, 0.64, 0.38]; // Class 3: Low Vegetation
    case 4:
      return [0.20, 0.46, 0.26]; // Class 4: High Veg / Scrub
    case 6:
      return [0.42, 0.62, 0.84]; // Class 6: Infrastructure
    default:
      return [0.60, 0.63, 0.68];
  }
}

export function hexToRgb01(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
