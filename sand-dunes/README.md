# Balaras Sand Dune Analytics — Turnkey UAV Photogrammetry & LiDAR Platform

A browser-native, zero-dependency web application prototype uniting **UAV Structure-from-Motion (SfM) photogrammetry**, **multi-return UAV LiDAR point clouds**, **DEM-of-Difference (DoD) erosion/accretion budgeting with $LoD_{95}$ statistical noise masking**, **automated dune crest migration tracking (PSTP)**, and **geofenced infrastructure encroachment alerting**.

## Quick Start

Requires Node.js (v12+ compatible, zero `npm install` needed):

```powershell
cd "C:\Users\TLN RAO\.gemini\antigravity\scratch\dune-analytics-platform"
node server.js
```

Then open **http://127.0.0.1:4173** in any modern browser.

## Key Capabilities

- **3 Multi-Epoch Monitoring Scenarios (6 UAV Sorties Each):**
  1. *Liwa Desert Barchan Corridor* — Crescentic barchan dunes migrating ESE toward Highway N-4 & a 48" Export Oil Pipeline.
  2. *Outer Banks Vegetated Foredune* — Coastal storm-surge scarping, blowout overwash, dense marram grass canopy (highlighting LiDAR bare-earth DTM vs. Photogrammetry DSM volume bias), Highway 12 & North Seawall.
  3. *Transverse Dune Field (250 MW Solar Farm)* — Sinuous transverse ridges advancing toward a PV perimeter fence & 132 kV substation road.
- **Zero-Dependency WebGL 3D Engine (`src/viz/webgl3d.js`):** Interactive orbit/pan/zoom 3D shaded terrain mesh, 16,000+ classified ASPRS LiDAR points, Hybrid Fusion mode, draped 3D asset corridors, and 3D migration vector arrows.
- **Synchronized 2D Analytical Map & Slicer (`src/viz/map2d.js`):** Hover elevation/DoD/slope/canopy probe, contour lines, geofence buffers, and drag-to-slice custom Cross-Section Transect A→B.
- **Geomorphic & Uncertainty Engine (`src/engine/analytics.js`):**
  - Auto $LoD_{95} = 1.96\sqrt{\sigma_1^2 + \sigma_2^2}$ error threshold masking
  - Horn's 3×3 finite-difference slope & active slip-face ($>28^\circ\text{–}34^\circ$) detection
  - Automated crestline peak matching (PSTP) for migration velocity (m/yr) and azimuth
  - Geofenced asset clearance, buffer accretion volume, and Time-to-Impact (TTI) alerts
- **Real Client-Side Data Ingestion & Export:** Upload `.asc` (ESRI ASCII Grid) or `.csv` / `.xyz` UAV point clouds directly in the browser, download a sample UAV CSV sortie, and export structured JSON compliance reports.
