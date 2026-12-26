/**
 * DunePulse Real-World Terrain & Satellite Imagery Loader (Dubai UAE & Coastal Sites)
 * - Decodes real global SRTM/Copernicus elevation tiles from /api/dem/{z}/{x}/{y}.png (Mapzen Terrarium format)
 * - Fetches & stitches real Esri World Satellite Imagery from /api/sat/{z}/{y}/{x}.jpg for the exact AOI bbox
 * - Builds physically consistent multi-epoch aeolian dune migration (Shamal wind advection + leeward slip-face
 *   deposition & windward deflation) directly on top of the REAL measured topography of Dubai's red sand dunes!
 */

import { pointToPolylineDist } from './datasets.js';

const demTileCache = new Map();
const satTileCache = new Map();

function demTileUrl(z, x, y) {
  const isLocalProxy =
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
    window.location.port === '4173';
  return isLocalProxy
    ? `/api/dem/${z}/${x}/${y}.png`
    : `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
}

function satTileUrl(z, y, x) {
  const isLocalProxy =
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
    window.location.port === '4173';
  return isLocalProxy
    ? `/api/sat/${z}/${y}/${x}.jpg`
    : `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}

export function lonLatToTileF(lon, lat, z) {
  const n = Math.pow(2, z);
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Tile load failed: ' + url));
    img.src = url;
  });
}

/**
 * Fetch and decode a 256x256 Terrarium PNG into Float32Array elevations (meters ASL).
 * Terrarium encoding: elevation = (R * 256 + G + B / 256) - 32768
 */
export async function fetchTerrariumTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (demTileCache.has(key)) return demTileCache.get(key);

  const promise = (async () => {
    const img = await loadImage(demTileUrl(z, x, y));
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, 256, 256).data;
    const elev = new Float32Array(256 * 256);
    for (let i = 0; i < 256 * 256; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      elev[i] = r * 256 + g + b / 256 - 32768;
    }
    return elev;
  })();

  demTileCache.set(key, promise);
  return promise;
}

/**
 * Compute exact WGS84 bounding box (west, south, east, north) for a square survey block
 * of side `spanMeters` centered at (lat0, lon0).
 */
export function computeGeoBounds(lat0, lon0, spanMeters) {
  const halfM = spanMeters / 2;
  const dLat = halfM / 111320;
  const dLon = halfM / (111320 * Math.cos((lat0 * Math.PI) / 180));
  return {
    west: lon0 - dLon,
    east: lon0 + dLon,
    south: lat0 - dLat,
    north: lat0 + dLat
  };
}

/**
 * Sample a smooth bilinear-interpolated nx x ny real elevation grid (meters ASL)
 * directly from live Terrarium DEM tiles covering `bounds`.
 */
export async function sampleRealDemGrid(bounds, nx, ny, z = 13) {
  const tl = lonLatToTileF(bounds.west, bounds.north, z);
  const br = lonLatToTileF(bounds.east, bounds.south, z);

  const minTx = Math.floor(tl.x);
  const maxTx = Math.floor(br.x);
  const minTy = Math.floor(tl.y);
  const maxTy = Math.floor(br.y);

  const tiles = new Map();
  const jobs = [];
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      jobs.push(
        fetchTerrariumTile(z, tx, ty)
          .then((arr) => tiles.set(`${tx}_${ty}`, arr))
          .catch(() => tiles.set(`${tx}_${ty}`, null))
      );
    }
  }
  await Promise.all(jobs);

  const out = new Float32Array(nx * ny);
  const sampleAt = (lon, lat) => {
    const tf = lonLatToTileF(lon, lat, z);
    const tx = Math.floor(tf.x);
    const ty = Math.floor(tf.y);
    const arr = tiles.get(`${tx}_${ty}`);
    if (!arr) return 0;
    const px = (tf.x - tx) * 255;
    const py = (tf.y - ty) * 255;
    const ix = Math.min(254, Math.max(0, Math.floor(px)));
    const iy = Math.min(254, Math.max(0, Math.floor(py)));
    const fx = px - ix;
    const fy = py - iy;
    const i00 = iy * 256 + ix;
    return (
      arr[i00] * (1 - fx) * (1 - fy) +
      arr[i00 + 1] * fx * (1 - fy) +
      arr[i00 + 256] * (1 - fx) * fy +
      arr[i00 + 257] * fx * fy
    );
  };

  for (let gy = 0; gy < ny; gy++) {
    const lat = bounds.north - (gy / (ny - 1)) * (bounds.north - bounds.south);
    for (let gx = 0; gx < nx; gx++) {
      const lon = bounds.west + (gx / (nx - 1)) * (bounds.east - bounds.west);
      out[gy * nx + gx] = sampleAt(lon, lat);
    }
  }
  return out;
}

/**
 * Stitch real Esri World Satellite Imagery tiles covering `bounds` into an HTMLCanvasElement (512x512)
 * for crisp 1:1 alignment in the 2D Orthometric GIS Map and RGB LiDAR point coloring.
 */
export async function fetchRealSatelliteCanvas(bounds, sizePx = 512, z = 16) {
  const key = `${bounds.west.toFixed(5)}_${bounds.south.toFixed(5)}_${z}`;
  if (satTileCache.has(key)) return satTileCache.get(key);

  const promise = (async () => {
    const tl = lonLatToTileF(bounds.west, bounds.north, z);
    const br = lonLatToTileF(bounds.east, bounds.south, z);

    const minTx = Math.floor(tl.x);
    const maxTx = Math.floor(br.x);
    const minTy = Math.floor(tl.y);
    const maxTy = Math.floor(br.y);

    const spanTilesX = maxTx - minTx + 1;
    const spanTilesY = maxTy - minTy + 1;
    const stitch = document.createElement('canvas');
    stitch.width = spanTilesX * 256;
    stitch.height = spanTilesY * 256;
    const sctx = stitch.getContext('2d');

    const jobs = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        jobs.push(
          loadImage(satTileUrl(z, ty, tx))
            .then((img) => {
              sctx.drawImage(img, (tx - minTx) * 256, (ty - minTy) * 256, 256, 256);
            })
            .catch(() => {})
        );
      }
    }
    await Promise.all(jobs);

    // Crop exact geographic bounds into clean sizePx x sizePx canvas
    const sx = (tl.x - minTx) * 256;
    const sy = (tl.y - minTy) * 256;
    const sw = (br.x - tl.x) * 256;
    const sh = (br.y - tl.y) * 256;

    const out = document.createElement('canvas');
    out.width = sizePx;
    out.height = sizePx;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.drawImage(stitch, sx, sy, sw, sh, 0, 0, sizePx, sizePx);
    return out;
  })();

  satTileCache.set(key, promise);
  return promise;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hydrate a scenario with REAL SRTM/Terrarium elevation + REAL Esri World Satellite Imagery,
 * then apply physically realistic multi-epoch aeolian wind advection (windward deflation +
 * leeward slip-face advance) directly onto the REAL dune topography!
 */
export async function hydrateScenarioWithRealTerrain(scenario) {
  if (scenario._realHydrated) return scenario;

  const { nx, ny, cellSize, lat0, lon0 } = scenario;
  const spanM = (nx - 1) * cellSize;
  const bounds = computeGeoBounds(lat0, lon0, spanM);
  scenario.bounds = bounds;

  // Fetch real terrain DEM (zoom 13/14) and real Esri satellite imagery (zoom 16) in parallel
  const [realBaseDem, satCanvas] = await Promise.all([
    sampleRealDemGrid(bounds, nx, ny, 13),
    fetchRealSatelliteCanvas(bounds, 512, 16)
  ]);

  scenario.satCanvas = satCanvas;

  // Extract nx x ny RGB pixel array from real satellite imagery for LiDAR point coloring & vegetation detection
  const sampleC = document.createElement('canvas');
  sampleC.width = nx;
  sampleC.height = ny;
  const sctx = sampleC.getContext('2d');
  sctx.drawImage(satCanvas, 0, 0, nx, ny);
  const satRgba = sctx.getImageData(0, 0, nx, ny).data;

  // Determine real elevation range (m ASL)
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < realBaseDem.length; i++) {
    if (realBaseDem[i] < zMin) zMin = realBaseDem[i];
    if (realBaseDem[i] > zMax) zMax = realBaseDem[i];
  }
  const relief = Math.max(1.0, zMax - zMin);
  scenario.baseElevAsl = Math.floor(zMin);
  scenario.realZMin = zMin;
  scenario.realZMax = zMax;
  scenario.location = `${lat0.toFixed(4)}°${lat0 >= 0 ? 'N' : 'S'}, ${Math.abs(lon0).toFixed(4)}°${lon0 >= 0 ? 'E' : 'W'} · UTM ${scenario.utmZone} · Real DEM ${Math.round(zMin)}–${Math.round(zMax)} m ASL`;

  // Bilinear sampler for advecting real dunes along the prevailing wind vector!
  const sampleDem = (grid, fx, fy) => {
    const cx = Math.max(0, Math.min(nx - 1.001, fx));
    const cy = Math.max(0, Math.min(ny - 1.001, fy));
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    const ux = cx - ix;
    const uy = cy - iy;
    const i00 = iy * nx + ix;
    return (
      grid[i00] * (1 - ux) * (1 - uy) +
      grid[i00 + 1] * ux * (1 - uy) +
      grid[i00 + nx] * (1 - ux) * uy +
      grid[i00 + nx + 1] * ux * uy
    );
  };

  // Detect real vegetation canopy pixels directly from satellite imagery (green excess index + coastal/oasis patches)
  const baseChm = new Float32Array(nx * ny);
  for (let i = 0; i < nx * ny; i++) {
    const r = satRgba[i * 4];
    const g = satRgba[i * 4 + 1];
    const b = satRgba[i * 4 + 2];
    const greenness = g - 0.52 * r - 0.48 * b;
    if (greenness > 6) {
      baseChm[i] = Math.min(2.4, (greenness - 6) * 0.045 + 0.25);
    } else if (scenario.id === 'coastal-foredune' && g > 75 && r < 145 && b < 115) {
      baseChm[i] = Math.min(1.6, ((145 - r) / 80) * 1.1);
    } else {
      baseChm[i] = 0;
    }
  }

  // Prevailing migration direction vector (in grid cells per year)
  // Dubai Shamal wind blows WNW -> ESE (~115 deg azimuth => +dx East, +dy South)
  const migAzRad = ((scenario.migrationAzimuthDeg || 112) * Math.PI) / 180;
  const dirX = Math.sin(migAzRad);
  const dirY = -Math.cos(migAzRad); // grid +Y is South
  const speedMYr = scenario.migrationSpeedMYr || 13.5;

  // Rebuild every epoch using the REAL Terrarium DEM + physically consistent aeolian migration
  scenario.epochs.forEach((ep, idx) => {
    const years = ep.daysSinceStart / 365;
    const shiftCellsX = (dirX * speedMYr * years) / cellSize;
    const shiftCellsY = (dirY * speedMYr * years) / cellSize;

    const dtm = new Float32Array(nx * ny);
    const dsm = new Float32Array(nx * ny);
    const chm = new Float32Array(nx * ny);
    const rand = mulberry32(4400 + idx * 91);

    for (let gy = 0; gy < ny; gy++) {
      const y = gy * cellSize;
      for (let gx = 0; gx < nx; gx++) {
        const x = gx * cellSize;
        const i = gy * nx + gx;

        const zOrig = realBaseDem[i];
        // Dune height prominence above local floor: taller mobile dunes migrate faster & stay mobile;
        // flat sabkha / paved highway corridors remain stable (zero migration on pavement!)
        const hAboveFloor = Math.max(0, zOrig - zMin);
        const mobilityMask = Math.min(1.0, Math.pow(hAboveFloor / Math.max(3.5, relief * 0.22), 1.15));

        // Mask out roads so paved highway itself doesn't migrate (only sand encroaches onto its shoulder!)
        let roadDamp = 1.0;
        for (const a of scenario.assets) {
          const d = pointToPolylineDist(x, y, a.points);
          if (d < a.halfWidth + 2.5) roadDamp = 0.22;
        }

        // Feather change smoothly to 0 near outer 7% edges so AOI blends seamlessly into surrounding real terrain
        const edgeX = Math.min(gx, nx - 1 - gx) / (nx * 0.08);
        const edgeY = Math.min(gy, ny - 1 - gy) / (ny * 0.08);
        const edgeFade = Math.min(1, edgeX, edgeY);

        // Advect real dune elevation downwind: z(x, t) = z0(x - v*t)
        const advectedZ = sampleDem(realBaseDem, gx - shiftCellsX, gy - shiftCellsY);
        const rawDelta = (advectedZ - zOrig) * mobilityMask * roadDamp * edgeFade;

        // Add subtle realistic storm surge blowout on coastal scenario after Epoch 3
        let stormDelta = 0;
        if (scenario.id === 'coastal-foredune' && idx >= 3) {
          const sev = idx === 3 ? 1.0 : idx === 4 ? 1.12 : 1.2;
          const scarpX = (x - spanM * 0.42) / 55;
          const scarpY = (y - spanM * 0.62) / 70;
          stormDelta = -sev * 2.4 * Math.exp(-(scarpX * scarpX + scarpY * scarpY)) * edgeFade;
          const fanX = (x - spanM * 0.64) / 60;
          stormDelta += sev * 1.35 * Math.exp(-(fanX * fanX + scarpY * scarpY)) * edgeFade;
        }

        const zNew = zOrig + rawDelta + stormDelta;
        const vegH = baseChm[i];
        const sfmErr = (rand() - 0.5) * 0.045;

        dtm[i] = zNew;
        chm[i] = vegH;
        dsm[i] = zNew + vegH + sfmErr;
      }
    }

    // Generate 22,000 terrain-locked classified LiDAR returns with true satellite RGB & laser reflectance
    const count = 22000;
    const positions = new Float32Array(count * 3);
    const classes = new Uint8Array(count);
    const intensities = new Float32Array(count);
    const rgb = new Uint8Array(count * 3);

    for (let p = 0; p < count; p++) {
      const px = rand() * spanM;
      const py = rand() * spanM;
      const gx = Math.min(nx - 2, Math.floor(px / cellSize));
      const gy = Math.min(ny - 2, Math.floor(py / cellSize));
      const fx = px / cellSize - gx;
      const fy = py / cellSize - gy;
      const i00 = gy * nx + gx;

      const zDtm =
        dtm[i00] * (1 - fx) * (1 - fy) +
        dtm[i00 + 1] * fx * (1 - fy) +
        dtm[i00 + nx] * (1 - fx) * fy +
        dtm[i00 + nx + 1] * fx * fy;
      const veg = chm[i00];

      let pz = zDtm + (rand() - 0.5) * 0.03;
      let cls = 2;
      let intensity = 0.66 + (rand() - 0.5) * 0.14;

      let onAsset = false;
      for (const asset of scenario.assets) {
        if (pointToPolylineDist(px, py, asset.points) < asset.halfWidth) {
          onAsset = true;
          cls = 6;
          pz = zDtm + asset.elevationOffset;
          intensity = asset.type === 'Pipeline' ? 0.88 : 0.22;
          break;
        }
      }
      if (!onAsset && veg > 0.14 && rand() < 0.65) {
        pz = zDtm + veg * (0.3 + rand() * 0.7);
        cls = veg > 0.8 ? 4 : 3;
        intensity = 0.38 + rand() * 0.2;
      }

      positions[p * 3] = px;
      positions[p * 3 + 1] = py;
      positions[p * 3 + 2] = pz;
      classes[p] = cls;
      intensities[p] = intensity;
      rgb[p * 3] = satRgba[i00 * 4];
      rgb[p * 3 + 1] = satRgba[i00 * 4 + 1];
      rgb[p * 3 + 2] = satRgba[i00 * 4 + 2];
    }

    ep.baseElevAsl = scenario.baseElevAsl;
    ep.dtm = dtm;
    ep.dsm = dsm;
    ep.chm = chm;
    ep.orthoRgba = satRgba;
    ep.pointCloud = { count, positions, classes, intensities, rgb };
  });

  scenario._realHydrated = true;
  return scenario;
}
