const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const url = require('url');
const OdourDispersionEngine = require('./odourEngine.js');

const PORT = 8080;
const PUBLIC_DIR = __dirname;
const odourEngine = new OdourDispersionEngine();

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

// Helper: Fetch JSON via HTTPS
function fetchJson(targetUrl) {
  return new Promise((resolve, reject) => {
    https.get(targetUrl, { headers: { 'User-Agent': 'Cesium-Odour-Simulation/1.0' } }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  let pathname = parsedUrl.pathname;

  // Set CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // API 1: Live Open-Meteo Weather Ingestion (100% Free, No Key Required)
  if (pathname === '/api/odour/weather') {
    const lat = parsedUrl.query.lat || 28.625;
    const lon = parsedUrl.query.lon || 77.215;
    const apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_direction_10m,cloud_cover&hourly=wind_speed_10m,wind_direction_10m&timezone=auto`;

    try {
      const data = await fetchJson(apiUrl);
      if (data && data.current) {
        // Sync weather with odour dispersion physics engine
        odourEngine.metData.windSpeed = data.current.wind_speed_10m || 3.0;
        odourEngine.metData.windDirection = data.current.wind_direction_10m || 240;
        odourEngine.metData.temperature = data.current.temperature_2m || 25;
        odourEngine.metData.relativeHumidity = data.current.relative_humidity_2m || 60;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, liveWeather: data.current, currentEngineMet: odourEngine.metData }));
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, fallback: true, currentEngineMet: odourEngine.metData }));
    }
    return;
  }

  // API 2: Odour Sources & Plume Grid Computation
  if (pathname === '/api/odour/plume') {
    const centerLat = parseFloat(parsedUrl.query.lat) || 28.625;
    const centerLon = parseFloat(parsedUrl.query.lon) || 77.215;

    // Build dense grid up to 10 km downwind
    const gridPoints = [];
    const radiusKm = 10.0;
    const stepKm = 0.5;

    for (let dx = -radiusKm; dx <= radiusKm; dx += stepKm) {
      for (let dy = -radiusKm; dy <= radiusKm; dy += stepKm) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > radiusKm) continue;

        const ptLat = centerLat + (dy * 1000) / 111320;
        const ptLon = centerLon + (dx * 1000) / (111320 * Math.cos(centerLat * Math.PI / 180));
        const conc = odourEngine.calculateConcentrationAt(ptLat, ptLon, 1.5);

        if (conc >= 0.5) { // Threshold for noticeable odour contour
          gridPoints.push({
            lat: parseFloat(ptLat.toFixed(5)),
            lon: parseFloat(ptLon.toFixed(5)),
            concOU: conc,
            distKm: parseFloat(dist.toFixed(2))
          });
        }
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      sources: odourEngine.sources,
      meteorology: odourEngine.metData,
      gridCount: gridPoints.length,
      plumePoints: gridPoints
    }));
    return;
  }

  // API 3: 1 km to 10 km Directional Odour Concentration Matrix
  if (pathname === '/api/odour/radial-matrix') {
    const centerLat = parseFloat(parsedUrl.query.lat) || 28.625;
    const centerLon = parseFloat(parsedUrl.query.lon) || 77.215;
    const matrix = odourEngine.generateRadialMatrix(centerLat, centerLon);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      center: { lat: centerLat, lon: centerLon },
      meteorology: odourEngine.metData,
      radialTable: matrix
    }));
    return;
  }

  // API 4: 24h, 48h, 72h Back-Trajectory Analysis (HYSPLIT-style)
  if (pathname === '/api/odour/back-trajectory') {
    const lat = parseFloat(parsedUrl.query.lat) || 28.625;
    const lon = parseFloat(parsedUrl.query.lon) || 77.215;
    const duration = parseInt(parsedUrl.query.durationHours) || 72;

    const trajectory = odourEngine.calculateBackTrajectory(lat, lon, duration, 1);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      incidentOrigin: { lat, lon },
      durationHours: duration,
      trajectoryPoints: trajectory
    }));
    return;
  }

  // API 5: Forwarding Xweather endpoints if keys are present
  if (pathname.startsWith('/api/xweather/')) {
    const endpointPath = pathname.replace('/api/xweather/', '');
    const client_id = parsedUrl.query.client_id;
    const client_secret = parsedUrl.query.client_secret;

    let targetUrl = `https://data.api.xweather.com/${endpointPath}`;
    const queryParams = [];
    if (client_id && client_secret) {
      queryParams.push(`client_id=${encodeURIComponent(client_id)}`);
      queryParams.push(`client_secret=${encodeURIComponent(client_secret)}`);
    }
    if (queryParams.length > 0) {
      targetUrl += (targetUrl.includes('?') ? '&' : '?') + queryParams.join('&');
    }

    https.get(targetUrl, {
      headers: { 'User-Agent': 'Cesium-3D-Weather-Monitor/1.0', 'Accept': 'application/json' }
    }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      proxyRes.pipe(res);
    }).on('error', (err) => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Proxy request failed', details: err.message }));
    });
    return;
  }

  // Static File Serving
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.join(PUBLIC_DIR, pathname);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = mimeTypes[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500);
        res.end(`Server Error: ${err.code}`);
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
      res.end(content, 'utf-8');
    }
  });
});

server.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`Odour Dispersion & Cesium 3D Server running at: http://localhost:${PORT}`);
  console.log(`====================================================`);
});
