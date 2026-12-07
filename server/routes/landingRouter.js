const express = require('express');
const router = express.Router();
const appLinks = require('../config/appLinks');

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

// GET /mobile/location?lat=..&lng=.. — this path is only ever reached in a
// browser: either the app isn't installed, or Android/iOS haven't verified
// this domain yet (see .well-known/*). When the App Link / Universal Link
// verification succeeds, the OS opens the app directly and this page never
// loads. Must never 404 here — a 404 also breaks link-verification checks.
router.get('/location', (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const hasCoords = !Number.isNaN(lat) && !Number.isNaN(lng);

    const coordsLabel = hasCoords ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : null;
    const mapStyleUrl = `https://${appLinks.domain}/map-styles/style.json`;

    res.type('html').send(`<!doctype html>
<html lang="tk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hayyrly — paýlaşylan ýerleşiş</title>
${hasCoords ? '<link href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.css" rel="stylesheet">' : ''}
<style>
  :root {
    color-scheme: light dark;
    --bg: #f4f6f8;
    --card: #ffffff;
    --text: #16181d;
    --muted: #6b7280;
    --brand: #1a73e8;
    --brand-dark: #1558b0;
    --border: #e5e7eb;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f1115;
      --card: #1a1d23;
      --text: #f2f3f5;
      --muted: #9aa0ab;
      --border: #2a2e37;
    }
  }
  * { box-sizing: border-box; }
  @keyframes gradientShift {
    0%   { background-position: 0% 50%; }
    50%  { background-position: 100% 50%; }
    100% { background-position: 0% 50%; }
  }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: linear-gradient(120deg, #dceaff, #f4f6f8, #d8f3e6, #f4f6f8);
    background-size: 300% 300%;
    animation: gradientShift 16s ease infinite;
  }
  @media (prefers-color-scheme: dark) {
    body {
      background: linear-gradient(120deg, #12203a, #0f1115, #10261d, #0f1115);
      background-size: 300% 300%;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    body { animation: none; }
  }
  .card {
    width: 100%;
    max-width: 400px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 8px 24px rgba(0,0,0,0.08);
  }
  .map {
    width: 100%;
    height: 200px;
    border: 0;
    display: block;
    background: var(--border);
  }
  .pin {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    background: #fff;
    border-radius: 50% 50% 50% 0;
    transform: rotate(-45deg);
    box-shadow: 0 2px 6px rgba(0,0,0,0.3);
  }
  .pin span { transform: rotate(45deg); }
  .body {
    padding: 24px;
    text-align: center;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: rgba(26,115,232,0.12);
    color: var(--brand);
    font-size: 22px;
    margin-bottom: 12px;
  }
  h1 {
    font-size: 17px;
    font-weight: 600;
    margin: 0 0 6px;
  }
  p.desc {
    font-size: 14px;
    color: var(--muted);
    margin: 0 0 16px;
    line-height: 1.5;
  }
  .coords {
    display: inline-block;
    font-size: 13px;
    color: var(--muted);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 12px;
    margin-bottom: 20px;
    font-variant-numeric: tabular-nums;
  }
  a.button {
    display: block;
    width: 100%;
    padding: 14px;
    background: var(--brand);
    color: #fff;
    border-radius: 10px;
    text-decoration: none;
    font-weight: 600;
    font-size: 15px;
    transition: background 0.15s ease;
  }
  a.button:active { background: var(--brand-dark); }
  .hint {
    margin-top: 14px;
    font-size: 12px;
    color: var(--muted);
  }
</style>
</head>
<body>
  <div class="card">
    ${hasCoords ? '<div class="map" id="map"></div>' : ''}
    <div class="body">
      <div class="badge">📍</div>
      <h1>Paýlaşylan ýerleşiş</h1>
      <p class="desc">Bu ýerleşişi kartada görmek we ugry gurmak üçin Hayyrly programmasy gerek.</p>
      ${coordsLabel ? `<div class="coords">${escapeHtml(coordsLabel)}</div>` : ''}
      <a class="button" href="${appLinks.apkUrl}">Programmany ýükle</a>
      <div class="hint">Programma eýýäm gurlan bolsa, has soň synanyşyň.</div>
    </div>
  </div>
  ${hasCoords ? `<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.js"></script>
  <script>
    (function () {
      var map = new maplibregl.Map({
        container: 'map',
        style: ${JSON.stringify(mapStyleUrl)},
        center: [${lng}, ${lat}],
        zoom: 14,
        attributionControl: false,
        interactive: true,
      });
      map.on('load', function () {
        var el = document.createElement('div');
        el.className = 'pin';
        el.innerHTML = '<span>📍</span>';
        new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([${lng}, ${lat}])
          .addTo(map);
      });
      map.on('error', function () {
        var el = document.getElementById('map');
        if (el) el.style.display = 'none';
      });
    })();
  </script>` : ''}
</body>
</html>`);
});

module.exports = router;
