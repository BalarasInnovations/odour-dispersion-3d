# Industrial Odour Dispersion & 3D Plume Visualisation System
### Balaras Innovations

An interactive, web-based 3D atmospheric dispersion simulation platform for industrial odour impact assessments (landfills, wastewater treatment plants, and industrial processing units).

---

## 🌟 Key Capabilities
- **Live Meteorological Ingestion**: Connects to the free Open-Meteo API for real-time wind speed, wind direction, ambient temperature, relative humidity, and atmospheric stability.
- **Odour Science Formulations**:
  - **Peak-to-Mean Ratio (PMR)**: Converts 1-hour Gaussian averages to sub-hourly 5-second human inhalation peaks.
  - **Photolytic & Chemical Decay**: Models atmospheric degradation via exponential half-life kinetics ($C(t) = C_0 \cdot e^{-kt}$).
- **3D Cesium Earth Visualization**:
  - Multi-source emission facilities (Landfill active face, STP aeration/sludge basins, elevated stacks).
  - Volumetric 3D isopleth cylinders color-coded by odour intensity ($OU/m^3$).
  - Concentric glowing distance rings from **1 km to 10 km**.
  - **72-Hour Kinematic Back-Trajectory Path (NOAA HYSPLIT method)** for incident complaint attribution.
- **Directional Odour Matrix**: Real-time table quantifying concentrations across 16 cardinal/ordinal compass directions out to 10 km.
- **Vector GIS Export**: One-click GeoJSON export for QGIS and ArcGIS Pro.

---

## 🚀 Live Demo & Deployment

This project is configured to run directly on **GitHub Pages** with zero backend infrastructure needed.

### Running Locally
```bash
# Clone the repository
git clone https://github.com/BalarasInnovations/odour-dispersion-3d.git
cd odour-dispersion-3d

# Start with any static server, or Node.js:
node server.js
# Then open http://localhost:8080 in your browser
```

---

## 🛠️ Technology Stack
- **CesiumJS (v1.114)**: 3D geospatial globe & volumetric rendering.
- **Open-Meteo API**: Free real-time & historical global weather ingestion.
- **ArcGIS Global Satellite Imagery & Cartographic Boundaries**: Basemap & place name layers.
- **Pure JavaScript Physics Engine**: Gaussian dispersion, Peak-to-Mean transformations, and kinematic trajectory calculation.

---

© 2026 Balaras Innovations. All rights reserved.
