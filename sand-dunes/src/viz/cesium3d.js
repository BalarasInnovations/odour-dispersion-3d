/**
 * DunePulse True Terrain-Locked CesiumJS 3D Globe Engine (Balaras Innovations)
 * - REAL 3D World Terrain via Cesium.CustomHeightmapTerrainProvider decoding live SRTM/Copernicus Terrarium DEM tiles
 * - Real Esri World Satellite Imagery basemap (zero fake floating brown rectangles!)
 * - Analytical overlays (DoD with transparent <LoD95, Slope/Slip-Faces, Vegetation CHM, Elevation) draped
 *   100% terrain-locked onto the real 3D dunes via Cesium.SingleTileImageryProvider
 * - Strictly terrain-clamped vectors (clampToGround: true), GCP pins (CLAMP_TO_GROUND), and real-elevation LiDAR clouds
 */

import {
  colorElevation,
  colorDoDEx,
  colorSlope,
  colorCHM,
  colorASPRS
} from './colormaps.js';
import { fetchTerrariumTile, lonLatToTileF } from '../engine/realTerrain.js';

export class DuneCesiumViewer {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.onGlobeProbe = callbacks.onGlobeProbe || (() => {});
    this.viewer = null;
    this.supported = typeof window.Cesium !== 'undefined';

    this._overlayLayer = null;
    this._pointCollection = null;
    this._overlayEntities = [];
    this._currentScenarioId = null;
    this._lastPayload = null;
    this._hasPositionedOnce = false;
    this._basemapMode = 'satellite';

    this.state = {
      renderMode: 'mesh', // 'mesh' (Terrain-locked Draped Ortho/DoD) | 'hybrid' | 'lidar'
      colorMode: 'dod',
      overlayOpacity: 0.62,
      zExag: 1.5,
      showAssets: true,
      showVectors: true,
      showTransect: true
    };

    if (this.supported) {
      this._initCesium();
    }
  }

  _buildTerrariumTerrainProvider() {
    const Cesium = window.Cesium;
    const tilingScheme = new Cesium.WebMercatorTilingScheme();

    return new Cesium.CustomHeightmapTerrainProvider({
      width: 33,
      height: 33,
      tilingScheme,
      callback: async (x, y, level) => {
        const w = 33;
        const h = 33;
        const heights = new Float32Array(w * h);

        // Terrarium global tiles are sharpest up to z=14; clamp higher zooms to z=14 sub-regions
        const demZ = Math.min(14, Math.max(0, level));
        const rect = tilingScheme.tileXYToRectangle(x, y, level);
        const westDeg = Cesium.Math.toDegrees(rect.west);
        const eastDeg = Cesium.Math.toDegrees(rect.east);
        const southDeg = Cesium.Math.toDegrees(rect.south);
        const northDeg = Cesium.Math.toDegrees(rect.north);

        try {
          const midLon = (westDeg + eastDeg) * 0.5;
          const midLat = (southDeg + northDeg) * 0.5;
          const tfCenter = lonLatToTileF(midLon, midLat, demZ);
          const demX = Math.floor(tfCenter.x);
          const demY = Math.floor(tfCenter.y);
          const arr = await fetchTerrariumTile(demZ, demX, demY);

          const tl = lonLatToTileF(westDeg, northDeg, demZ);
          const br = lonLatToTileF(eastDeg, southDeg, demZ);

          for (let row = 0; row < h; row++) {
            const v = row / (h - 1);
            const tyF = tl.y + v * (br.y - tl.y);
            const py = Math.min(255, Math.max(0, Math.round((tyF - demY) * 255)));
            for (let col = 0; col < w; col++) {
              const u = col / (w - 1);
              const txF = tl.x + u * (br.x - tl.x);
              const px = Math.min(255, Math.max(0, Math.round((txF - demX) * 255)));
              const val = arr[py * 256 + px];
              heights[row * w + col] = isFinite(val) ? val : 0;
            }
          }
        } catch {
          heights.fill(0);
        }
        return heights;
      }
    });
  }

  _initCesium() {
    const Cesium = window.Cesium;
    const creditDiv = document.createElement('div');
    creditDiv.style.display = 'none';

    const terrainProvider = this._buildTerrariumTerrainProvider();

    this.viewer = new Cesium.Viewer(this.container, {
      baseLayer: false,
      terrainProvider,
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      selectionIndicator: false,
      infoBox: false,
      creditContainer: creditDiv,
      msaaSamples: 4
    });

    const scene = this.viewer.scene;
    scene.globe.enableLighting = false;
    // TRUE TERRAIN LOCKING: depth-test vectors, pins, and LiDAR points against real 3D elevation
    scene.globe.depthTestAgainstTerrain = true;
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#14171c');
    scene.verticalExaggeration = this.state.zExag;
    scene.skyAtmosphere.show = true;
    scene.fog.enabled = true;
    scene.fog.density = 0.00014;

    const ctrl = scene.screenSpaceCameraController;
    ctrl.minimumZoomDistance = 45;
    ctrl.maximumZoomDistance = 25000000;

    this._pointCollection = scene.primitives.add(new Cesium.PointPrimitiveCollection());

    this.setBasemap('satellite');
    this._bindMouseProbe();
  }

  async setBasemap(mode) {
    if (!this.viewer) return;
    const Cesium = window.Cesium;
    this._basemapMode = mode;
    const layers = this.viewer.imageryLayers;

    // Remove existing base layer(s) while preserving draped analytical overlay if present
    while (layers.length > 0) {
      layers.remove(layers.get(0), false);
    }
    this._overlayLayer = null;

    try {
      if (mode === 'satellite') {
        const esri = await Cesium.ArcGisMapServerImageryProvider.fromUrl(
          'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
        );
        layers.addImageryProvider(esri, 0);
      } else if (mode === 'streets') {
        const osm = new Cesium.OpenStreetMapImageryProvider({
          url: 'https://tile.openstreetmap.org/'
        });
        layers.addImageryProvider(osm, 0);
      } else {
        const dark = new Cesium.UrlTemplateImageryProvider({
          url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
          maximumLevel: 19
        });
        layers.addImageryProvider(dark, 0);
      }
    } catch {
      const fallback = new Cesium.OpenStreetMapImageryProvider({
        url: 'https://tile.openstreetmap.org/'
      });
      layers.addImageryProvider(fallback, 0);
    }

    if (this._lastPayload) {
      this._updateDrapedOverlay(this._lastPayload);
    }
  }

  _localToLonLat(wx, wy, scenario, epoch) {
    const bounds = scenario.bounds;
    const worldW = (epoch.nx - 1) * epoch.cellSize;
    const worldH = (epoch.ny - 1) * epoch.cellSize;
    const u = wx / worldW;
    const v = wy / worldH;
    return {
      lon: bounds.west + u * (bounds.east - bounds.west),
      lat: bounds.north - v * (bounds.north - bounds.south)
    };
  }

  _bindMouseProbe() {
    const Cesium = window.Cesium;
    const handler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);
    handler.setInputAction((movement) => {
      if (!this._lastPayload || !this._lastPayload.scenario.bounds) return;
      const ray = this.viewer.camera.getPickRay(movement.endPosition);
      if (!ray) return;
      const cartesian = this.viewer.scene.globe.pick(ray, this.viewer.scene);
      if (!cartesian) {
        this.onGlobeProbe(null);
        return;
      }

      const carto = Cesium.Cartographic.fromCartesian(cartesian);
      const lat = Cesium.Math.toDegrees(carto.latitude);
      const lon = Cesium.Math.toDegrees(carto.longitude);
      const { scenario, targetEpoch, dod, slopeData } = this._lastPayload;
      const b = scenario.bounds;

      if (lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north) {
        const u = (lon - b.west) / (b.east - b.west);
        const v = (b.north - lat) / (b.north - b.south);
        const gx = Math.min(targetEpoch.nx - 1, Math.max(0, Math.round(u * (targetEpoch.nx - 1))));
        const gy = Math.min(targetEpoch.ny - 1, Math.max(0, Math.round(v * (targetEpoch.ny - 1))));
        const idx = gy * targetEpoch.nx + gx;
        const wx = u * (targetEpoch.nx - 1) * targetEpoch.cellSize;
        const wy = v * (targetEpoch.ny - 1) * targetEpoch.cellSize;
        this.onGlobeProbe({
          inAOI: true,
          lat,
          lon,
          utmZone: scenario.utmZone,
          utmE: Math.round((scenario.utmE0 || 0) + wx),
          utmN: Math.round((scenario.utmN0 || 0) - wy),
          targetZ: targetEpoch.dtm[idx],
          deltaZ: dod.dodRaw[idx],
          sigChange: Math.abs(dod.dodRaw[idx]) >= dod.lodThresholdM,
          slope: slopeData.slopeDeg[idx]
        });
      } else {
        this.onGlobeProbe({
          inAOI: false,
          lat,
          lon,
          globeHeight: carto.height
        });
      }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
  }

  setPreset(preset, instant = false) {
    if (!this.viewer || !this._lastPayload) return;
    const Cesium = window.Cesium;
    const sc = this._lastPayload.scenario;
    const midElev = ((sc.realZMin || sc.baseElevAsl || 140) + (sc.realZMax || (sc.baseElevAsl || 140) + 20)) * 0.5;
    const center = Cesium.Cartesian3.fromDegrees(sc.lon0, sc.lat0, midElev * this.state.zExag);

    let headingDeg = 22;
    let pitchDeg = -32;
    let range = 760;

    if (preset === 'perspective') {
      headingDeg = 22; pitchDeg = -32; range = 760;
    } else if (preset === 'oblique') {
      headingDeg = 55; pitchDeg = -18; range = 560;
    } else if (preset === 'west') {
      headingDeg = 92; pitchDeg = -22; range = 660;
    } else if (preset === 'top') {
      headingDeg = 0; pitchDeg = -89; range = 840;
    }

    const offset = new Cesium.HeadingPitchRange(
      Cesium.Math.toRadians(headingDeg),
      Cesium.Math.toRadians(pitchDeg),
      range
    );

    if (instant) {
      this.viewer.camera.lookAt(center, offset);
      this.viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    } else {
      const bs = new Cesium.BoundingSphere(center, 260);
      this.viewer.camera.flyToBoundingSphere(bs, { offset, duration: 1.1 });
    }
  }

  /**
   * Drape the analytical raster directly onto the real 3D Cesium terrain as a transparent ImageryLayer!
   * Pixels below LoD95 (or bare sand in CHM mode) have alpha=0 so real Esri World Satellite Imagery shines through.
   */
  _updateDrapedOverlay(payload) {
    if (!this.viewer) return;
    const Cesium = window.Cesium;
    const { scenario, targetEpoch, dod, slopeData, options } = payload;
    if (!scenario.bounds) return;

    if (this._overlayLayer) {
      this.viewer.imageryLayers.remove(this._overlayLayer, true);
      this._overlayLayer = null;
    }

    const mode = options.colorMode;
    // In pure Satellite/Ortho mode or Point-Cloud-only mode, show unobstructed real Esri satellite imagery!
    if (mode === 'ortho' || options.overlayOpacity <= 0.01) {
      return;
    }

    const { nx, ny } = targetEpoch;
    const grid = options.surfaceMode === 'dsm' ? targetEpoch.dsm : targetEpoch.dtm;
    const canvas = document.createElement('canvas');
    canvas.width = nx;
    canvas.height = ny;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(nx, ny);
    const data = img.data;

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
          // Smooth alpha ramp with change magnitude so subtle edges feather organically into satellite sand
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

    ctx.putImageData(img, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    const b = scenario.bounds;
    const provider = new Cesium.SingleTileImageryProvider({
      url: dataUrl,
      tileWidth: nx,
      tileHeight: ny,
      rectangle: Cesium.Rectangle.fromDegrees(b.west, b.south, b.east, b.north)
    });

    this._overlayLayer = this.viewer.imageryLayers.addImageryProvider(provider);
    this._overlayLayer.alpha = options.overlayOpacity;
  }

  updateData(payload) {
    this._lastPayload = payload;
    if (!this.supported || !this.viewer) return;

    const Cesium = window.Cesium;
    const { scenario, targetEpoch, dod, slopeData, migration, transect, options } = payload;
    if (!scenario.bounds) return;

    this.state = { ...this.state, ...options };
    this.viewer.scene.verticalExaggeration = this.state.zExag;

    const scenarioChanged = this._currentScenarioId !== scenario.id;
    this._currentScenarioId = scenario.id;

    // 1. Drape 100% Terrain-Locked Analytical Raster onto Real 3D Satellite Globe
    this._updateDrapedOverlay(payload);

    // 2. Rebuild Terrain-Locked 3D UAV LiDAR Point Cloud (Hybrid & Point Cloud modes)
    this._pointCollection.removeAll();
    if (this.state.renderMode === 'lidar' || this.state.renderMode === 'hybrid') {
      const pc = targetEpoch.pointCloud;
      const { nx, ny, cellSize } = targetEpoch;
      const isHybrid = this.state.renderMode === 'hybrid';
      const stride = isHybrid ? 2 : 1;
      const ptSize = isHybrid ? 2.8 : 2.3;
      const exag = this.state.zExag;

      let zMin = scenario.realZMin || 0;
      let zMax = scenario.realZMax || zMin + 20;

      for (let i = 0; i < pc.count; i += stride) {
        const cls = pc.classes[i];
        if (isHybrid && cls === 2 && i % 4 !== 0) continue;

        const px = pc.positions[i * 3];
        const py = pc.positions[i * 3 + 1];
        const pz = pc.positions[i * 3 + 2];

        const { lon, lat } = this._localToLonLat(px, py, scenario, targetEpoch);
        const gx = Math.min(nx - 1, Math.max(0, Math.round(px / cellSize)));
        const gy = Math.min(ny - 1, Math.max(0, Math.round(py / cellSize)));
        const cellIdx = gy * nx + gx;

        let rgb;
        if (this.state.colorMode === 'asprs') {
          rgb = colorASPRS(cls);
        } else if (this.state.colorMode === 'intensity') {
          const iv = Math.max(0.16, Math.min(0.96, pc.intensities[i]));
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

        // Exact terrain-locked WGS84 elevation (scaled with scene verticalExaggeration + tiny 1.5m clearance above terrain mesh)
        this._pointCollection.add({
          position: Cesium.Cartesian3.fromDegrees(lon, lat, pz * exag + 1.8),
          color: new Cesium.Color(rgb[0], rgb[1], rgb[2], 0.94),
          pixelSize: ptSize
        });
      }
    }

    // 3. Strictly Terrain-Clamped Vector Overlays (clampToGround: true & CLAMP_TO_GROUND)
    for (const ent of this._overlayEntities) {
      this.viewer.entities.remove(ent);
    }
    this._overlayEntities = [];

    const addEntity = (opts) => {
      const e = this.viewer.entities.add(opts);
      this._overlayEntities.push(e);
      return e;
    };

    const b = scenario.bounds;
    // Terrain-clamped Survey AOI Perimeter Rectangle
    addEntity({
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArray([
          b.west, b.north,
          b.east, b.north,
          b.east, b.south,
          b.west, b.south,
          b.west, b.north
        ]),
        width: 1.8,
        clampToGround: true,
        material: new Cesium.PolylineDashMaterialProperty({
          color: Cesium.Color.fromCssColorString('rgba(235, 240, 248, 0.72)'),
          dashLength: 14
        })
      }
    });

    // Terrain-clamped Ground Control Points (GCP-01..04)
    if (scenario.gcps) {
      for (const gcp of scenario.gcps) {
        const { lon, lat } = this._localToLonLat(gcp.x, gcp.y, scenario, targetEpoch);
        addEntity({
          position: Cesium.Cartesian3.fromDegrees(lon, lat),
          point: {
            pixelSize: 6,
            color: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          },
          label: {
            text: gcp.id,
            font: '600 10px ui-monospace, monospace',
            fillColor: Cesium.Color.fromCssColorString('#f1f5f9'),
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString('rgba(17, 19, 23, 0.84)'),
            pixelOffset: new Cesium.Cartesian2(0, -14),
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2200)
          }
        });
      }
    }

    // Terrain-clamped Infrastructure ROW Corridors
    if (this.state.showAssets) {
      scenario.assets.forEach((asset, assetIdx) => {
        const degArr = [];
        for (const [ax, ay] of asset.points) {
          const { lon, lat } = this._localToLonLat(ax, ay, scenario, targetEpoch);
          degArr.push(lon, lat);
        }
        addEntity({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray(degArr),
            width: 3.0,
            clampToGround: true,
            material: new Cesium.PolylineDashMaterialProperty({
              color: Cesium.Color.fromCssColorString(asset.color),
              dashLength: 12
            })
          }
        });

        const anchorIdx = assetIdx === 0 ? 1 : Math.min(asset.points.length - 1, Math.max(1, asset.points.length - 2));
        const anchorPt = asset.points[anchorIdx];
        const { lon, lat } = this._localToLonLat(anchorPt[0], anchorPt[1], scenario, targetEpoch);
        addEntity({
          position: Cesium.Cartesian3.fromDegrees(lon, lat),
          label: {
            text: asset.name,
            font: '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
            fillColor: Cesium.Color.WHITE,
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString('rgba(17, 19, 23, 0.88)'),
            backgroundPadding: new Cesium.Cartesian2(7, 3),
            pixelOffset: new Cesium.Cartesian2(0, assetIdx === 0 ? -18 : 16),
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2800)
          }
        });
      });
    }

    // Terrain-clamped PSTP Dune Migration Vectors
    if (this.state.showVectors && migration && migration.vectors.length) {
      for (const v of migration.vectors) {
        const p1 = this._localToLonLat(v.x1, v.y1, scenario, targetEpoch);
        const p2 = this._localToLonLat(v.x1 + v.dx * 1.4, v.y1 + v.dy * 1.4, scenario, targetEpoch);
        addEntity({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray([p1.lon, p1.lat, p2.lon, p2.lat]),
            width: 6,
            clampToGround: true,
            material: new Cesium.PolylineArrowMaterialProperty(
              Cesium.Color.fromCssColorString('#f7e494')
            )
          }
        });
      }
    }

    // Terrain-clamped Cross-Section Transect A -> B
    if (this.state.showTransect && transect) {
      const pA = this._localToLonLat(transect.x0, transect.y0, scenario, targetEpoch);
      const pB = this._localToLonLat(transect.x1, transect.y1, scenario, targetEpoch);
      addEntity({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([pA.lon, pA.lat, pB.lon, pB.lat]),
          width: 2.6,
          clampToGround: true,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.fromCssColorString('#f26a5b'),
            dashLength: 10
          })
        }
      });

      const addPin = (pt, lbl) => {
        addEntity({
          position: Cesium.Cartesian3.fromDegrees(pt.lon, pt.lat),
          label: {
            text: lbl,
            font: '700 11px ui-monospace, monospace',
            fillColor: Cesium.Color.WHITE,
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString('#d64c41'),
            backgroundPadding: new Cesium.Cartesian2(5, 2),
            pixelOffset: new Cesium.Cartesian2(0, -14),
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY
          }
        });
      };
      addPin(pA, 'A');
      addPin(pB, 'B');
    }

    if (scenarioChanged) {
      this.setPreset('perspective', !this._hasPositionedOnce);
      this._hasPositionedOnce = true;
    }
  }

  resize() {
    if (this.viewer) {
      this.viewer.resize();
    }
  }
}
