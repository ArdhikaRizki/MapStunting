(function() {
  'use strict';

  var STORAGE_KEY = 'stunting_wasting_data';

  var RW_CONFIG = {
    '1': { dusun: 'Bogelan', rtVar: 'dataRTBogelan', boundaryVar: 'dataBogelan' },
    '2': { dusun: 'Depok', rtVar: 'dataRTDepok', boundaryVar: 'dataDepok' },
    '3': { dusun: 'Kebondalem', rtVar: 'dataRTKebondalem', boundaryVar: 'dataKebondalem' },
    '4': { dusun: 'Kemiri', rtVar: 'dataRTKemiri', boundaryVar: 'dataKemiri' }
  };

  var COLOR_MAP = [
    { min: 0, max: 0, color: '#22c55e', label: '0 kasus' },
    { min: 1, max: 2, color: '#eab308', label: '1-2 kasus' },
    { min: 3, max: 4, color: '#f97316', label: '3-4 kasus' },
    { min: 5, max: Infinity, color: '#dc2626', label: '5+ kasus' }
  ];
  var COLOR_NODATA = '#d1d5db';

  var map, rtLayer, villageBoundaryLayer, dusunBoundaryLayer;
  var savedData = {};
  var debugLines = [];

  function log(msg) {
    var ts = new Date().toLocaleTimeString('id-ID');
    debugLines.push('[' + ts + '] ' + msg);
    if (debugLines.length > 200) debugLines.shift();
    var el = document.getElementById('debugLog');
    if (el) el.textContent = debugLines.join('\n');
  }

  function getColor(total) {
    if (total === null || total === undefined) return COLOR_NODATA;
    for (var i = 0; i < COLOR_MAP.length; i++) {
      if (total >= COLOR_MAP[i].min && total <= COLOR_MAP[i].max) return COLOR_MAP[i].color;
    }
    return COLOR_NODATA;
  }

  function getColorLabel(total) {
    if (total === null || total === undefined) return 'Belum ada data';
    for (var i = 0; i < COLOR_MAP.length; i++) {
      if (total >= COLOR_MAP[i].min && total <= COLOR_MAP[i].max) return COLOR_MAP[i].label;
    }
    return 'Belum ada data';
  }

  function toWgs84Coord(coord) {
    try {
      if (!Array.isArray(coord) || coord.length < 2) throw new Error('Invalid');
      var result = proj4('EPSG:32749', 'WGS84', coord);
      if (isNaN(result[0]) || isNaN(result[1])) throw new Error('NaN');
      return result;
    } catch (e) { return coord; }
  }

  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function convertRing(ring) {
    var converted = [];
    for (var i = 0; i < ring.length; i++) converted.push(toWgs84Coord([ring[i][0], ring[i][1]]));
    return converted;
  }

  function convertCoordinates(geometry) {
    var type = geometry.type;
    var coords = geometry.coordinates;
    if (type === 'Polygon') {
      var newCoords = [];
      for (var i = 0; i < coords.length; i++) newCoords.push(convertRing(coords[i]));
      return { type: type, coordinates: newCoords };
    } else if (type === 'MultiPolygon') {
      var newMulti = [];
      for (var i = 0; i < coords.length; i++) {
        var poly = [];
        for (var j = 0; j < coords[i].length; j++) poly.push(convertRing(coords[i][j]));
        newMulti.push(poly);
      }
      return { type: type, coordinates: newMulti };
    }
    return geometry;
  }

  function convertGeoJSON(geojson) {
    var cloned = deepClone(geojson);
    var result = { type: 'FeatureCollection', features: [] };
    for (var i = 0; i < cloned.features.length; i++) {
      var f = cloned.features[i];
      result.features.push({ type: 'Feature', geometry: convertCoordinates(f.geometry), properties: f.properties || {} });
    }
    return result;
  }

  function getPolygonCentroid(ring) {
    var cx = 0, cy = 0, n = ring.length;
    for (var i = 0; i < n; i++) { cx += ring[i][0]; cy += ring[i][1]; }
    return [cx / n, cy / n];
  }

  function getBoundsFromFeatures(features) {
    var minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    for (var i = 0; i < features.length; i++) {
      var coords = features[i].geometry.coordinates;
      var type = features[i].geometry.type;
      var rings = type === 'MultiPolygon' ? coords[0] : [coords[0]];
      for (var r = 0; r < rings.length; r++) {
        for (var j = 0; j < rings[r].length; j++) {
          var lat = rings[r][j][1];
          var lng = rings[r][j][0];
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
        }
      }
    }
    return { minLat: minLat, maxLat: maxLat, minLng: minLng, maxLng: maxLng };
  }

  function loadSavedData() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) savedData = JSON.parse(raw);
    } catch (e) { savedData = {}; }
  }

  function saveToStorage() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(savedData)); } catch (e) {}
  }

  function getDataKey(dusun, rt) { return dusun + '-' + rt; }
  function getCaseData(dusun, rt) { return savedData[getDataKey(dusun, rt)] || null; }
  function getCaseColor(dusun, rt) {
    var data = getCaseData(dusun, rt);
    if (!data) return COLOR_NODATA;
    return getColor((parseInt(data.wasting) || 0) + (parseInt(data.stunting) || 0));
  }

  function populateRTDropdown() {
    var rwSelect = document.getElementById('selectRW');
    var rtSelect = document.getElementById('selectRT');
    var rw = rwSelect.value;
    rtSelect.innerHTML = '<option value="">-- Pilih RT --</option>';
    if (!rw || !RW_CONFIG[rw]) { rtSelect.disabled = true; return; }
    var data = window[RW_CONFIG[rw].rtVar];
    if (!data || !data.features) { rtSelect.disabled = true; return; }
    var rtNames = [];
    for (var i = 0; i < data.features.length; i++) {
      if (data.features[i].properties.RT) rtNames.push(data.features[i].properties.RT);
    }
    rtNames.sort(function(a, b) { return parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, '')); });
    for (var j = 0; j < rtNames.length; j++) {
      var opt = document.createElement('option');
      opt.value = rtNames[j]; opt.textContent = rtNames[j];
      rtSelect.appendChild(opt);
    }
    rtSelect.disabled = false;
  }

  function fillFormFromClick(dusun, rt) {
    var rwKey = null;
    for (var k in RW_CONFIG) { if (RW_CONFIG[k].dusun === dusun) { rwKey = k; break; } }
    if (!rwKey) return;
    document.getElementById('selectRW').value = rwKey;
    populateRTDropdown();
    document.getElementById('selectRT').value = rt;
    var data = getCaseData(dusun, rt);
    document.getElementById('inputWasting').value = data ? data.wasting : 0;
    document.getElementById('inputStunting').value = data ? data.stunting : 0;
  }

  function initMap() {
    map = L.map('map', { zoomControl: true, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
      crossOrigin: 'anonymous'
    }).addTo(map);
  }

  function addBoundaryLayers() {
    try {
      var villageRaw = window.dataBatasSukorejo;
      if (villageRaw) {
        var villageData = convertGeoJSON(villageRaw);
        villageBoundaryLayer = L.geoJSON(villageData, {
          style: { color: '#1e40af', weight: 3.5, dashArray: '8 6', fill: false, interactive: false }
        }).addTo(map);
        map.fitBounds(villageBoundaryLayer.getBounds(), { padding: [20, 20] });
      }
    } catch (e) { log('Error village: ' + e.message); }

    try {
      dusunBoundaryLayer = L.layerGroup();
      var dusunVars = ['dataBogelan', 'dataDepok', 'dataKebondalem', 'dataKemiri'];
      for (var i = 0; i < dusunVars.length; i++) {
        var raw = window[dusunVars[i]];
        if (raw) L.geoJSON(convertGeoJSON(raw), { style: { color: '#7c3aed', weight: 2, dashArray: '6 4', fill: false, interactive: false } }).addTo(dusunBoundaryLayer);
      }
      dusunBoundaryLayer.addTo(map);
    } catch (e) { log('Error dusun: ' + e.message); }
  }

  function renderRTLayer() {
    try {
      if (rtLayer) { map.removeLayer(rtLayer); rtLayer = null; }

      var allRTFeatures = [];
      var rtDataMap = { 'Bogelan': 'dataRTBogelan', 'Depok': 'dataRTDepok', 'Kebondalem': 'dataRTKebondalem', 'Kemiri': 'dataRTKemiri' };

      for (var dusun in rtDataMap) {
        var rawData = window[rtDataMap[dusun]];
        if (!rawData || !rawData.features) continue;
        var data = deepClone(rawData);
        for (var i = 0; i < data.features.length; i++) {
          var f = data.features[i];
          if (!f.geometry || !f.geometry.coordinates) continue;
          allRTFeatures.push({
            type: 'Feature',
            geometry: convertCoordinates(f.geometry),
            properties: { RT: f.properties.RT || ('RT ' + (i + 1)), Dusun: dusun }
          });
        }
      }

      if (allRTFeatures.length === 0) { updateFeatureCount(); return; }

      rtLayer = L.geoJSON({ type: 'FeatureCollection', features: allRTFeatures }, {
        style: function(f) {
          return { fillColor: getCaseColor(f.properties.Dusun, f.properties.RT), fillOpacity: 0.6, color: '#374151', weight: 1.5, opacity: 0.8 };
        },
        onEachFeature: function(f, layer) {
          var dusun = f.properties.Dusun, rt = f.properties.RT;
          var data = getCaseData(dusun, rt);
          var w = data ? data.wasting : 0, s = data ? data.stunting : 0, total = w + s;
          var caseColor = getColor(total);

          var tip = '<div style="text-align:center;font-size:12px;line-height:1.4">' +
            '<strong style="font-size:13px">' + rt + '</strong><br>' +
            '<span style="color:#6b7280">Dusun ' + dusun + '</span><br>' +
            '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' + caseColor + ';margin-right:4px"></span>' +
            '<span style="color:' + caseColor + ';font-weight:600">' + getColorLabel(total) + '</span>';
          if (data) tip += '<br><span style="font-size:11px">W:' + w + ' S:' + s + ' Total:' + total + '</span>';
          tip += '</div>';
          layer.bindTooltip(tip, { sticky: true, className: 'rt-tooltip', opacity: 0.95 });

          layer.bindPopup('<div class="popup-title">' + rt + '</div>' +
            '<div class="popup-dusun">Dusun ' + dusun + '</div>' +
            '<div class="popup-stats">' +
            '<div class="popup-stat"><span class="popup-stat-value" style="color:#3b82f6">' + w + '</span><span class="popup-stat-label">Wasting</span></div>' +
            '<div class="popup-stat"><span class="popup-stat-value" style="color:#ef4444">' + s + '</span><span class="popup-stat-label">Stunting</span></div>' +
            '<div class="popup-stat"><span class="popup-stat-value" style="color:#111827">' + total + '</span><span class="popup-stat-label">Total</span></div></div>');

          layer.on('mouseover', function(e) { e.target.setStyle({ weight: 3, fillOpacity: 0.85 }); e.target.bringToFront(); });
          layer.on('mouseout', function(e) { rtLayer.resetStyle(e.target); });
          layer.on('click', function(e) { L.DomEvent.stopPropagation(e); fillFormFromClick(dusun, rt); });
        }
      }).addTo(map);

      renderRTList(allRTFeatures);
      if (villageBoundaryLayer) villageBoundaryLayer.bringToFront();
      if (dusunBoundaryLayer) dusunBoundaryLayer.bringToFront();
      updateFeatureCount();
    } catch (e) { log('Error render: ' + e.message); updateFeatureCount(); }
  }

  function renderRTList(features) {
    var container = document.getElementById('rtListContainer');
    if (!container) return;
    var grouped = {};
    for (var i = 0; i < features.length; i++) {
      var d = features[i].properties.Dusun, r = features[i].properties.RT;
      var data = getCaseData(d, r);
      var w = data ? data.wasting : 0, s = data ? data.stunting : 0, total = w + s;
      if (!grouped[d]) grouped[d] = [];
      grouped[d].push({ rt: r, w: w, s: s, total: total, color: getColor(total), hasData: !!data });
    }
    var html = '', dusunOrder = ['Bogelan', 'Depok', 'Kebondalem', 'Kemiri'];
    for (var di = 0; di < dusunOrder.length; di++) {
      var dusun = dusunOrder[di];
      if (!grouped[dusun]) continue;
      html += '<div class="rt-group"><div class="rt-group-header"><span class="rt-group-dot" style="background:#7c3aed"></span>Dusun ' + dusun + '</div>';
      grouped[dusun].sort(function(a, b) { return parseInt(a.rt.replace(/\D/g, '')) - parseInt(b.rt.replace(/\D/g, '')); });
      for (var r = 0; r < grouped[dusun].length; r++) {
        var item = grouped[dusun][r];
        html += '<div class="rt-item ' + (item.hasData ? '' : 'rt-item-nodata') + '" data-dusun="' + dusun + '" data-rt="' + item.rt + '">' +
          '<span class="rt-item-color" style="background:' + item.color + '"></span>' +
          '<span class="rt-item-name">' + item.rt + '</span>';
        if (item.hasData) html += '<span class="rt-item-cases">W:' + item.w + ' S:' + item.s + '</span><span class="rt-item-total">' + item.total + '</span>';
        else html += '<span class="rt-item-nodata-text">-</span>';
        html += '</div>';
      }
      html += '</div>';
    }
    container.innerHTML = html;
    var items = container.querySelectorAll('.rt-item');
    for (var i = 0; i < items.length; i++) {
      items[i].addEventListener('click', function() {
        var dd = this.getAttribute('data-dusun'), rr = this.getAttribute('data-rt');
        fillFormFromClick(dd, rr);
        var layer = findRTLayer(dd, rr);
        if (layer) { map.fitBounds(layer.getBounds(), { padding: [50, 50] }); layer.openPopup(); }
      });
    }
  }

  function updateFeatureCount() {
    try {
      var total = 0, rec = 0;
      var m = { 'dataRTBogelan': 'Bogelan', 'dataRTDepok': 'Depok', 'dataRTKebondalem': 'Kebondalem', 'dataRTKemiri': 'Kemiri' };
      for (var v in m) {
        var d = window[v];
        if (d && d.features) for (var j = 0; j < d.features.length; j++) { total++; if (getCaseData(m[v], d.features[j].properties.RT)) rec++; }
      }
      document.getElementById('featureCount').textContent = total + ' RT | ' + rec + ' terdata';
    } catch (e) {}
  }

  function renderSummary() {
    try {
      var tbody = document.getElementById('summaryBody'), tfoot = document.getElementById('summaryFoot');
      tbody.innerHTML = ''; tfoot.innerHTML = '';
      var keys = Object.keys(savedData).sort(), gw = 0, gs = 0, gt = 0;
      for (var i = 0; i < keys.length; i++) {
        var parts = keys[i].split('-'), d = savedData[keys[i]];
        var w = parseInt(d.wasting) || 0, s = parseInt(d.stunting) || 0, t = w + s;
        gw += w; gs += s; gt += t;
        var tr = document.createElement('tr');
        tr.className = 'summary-row border-t border-gray-100';
        tr.innerHTML = '<td class="py-1.5 px-2 text-gray-700">' + parts[0] + '</td><td class="py-1.5 px-2 text-gray-700">' + parts.slice(1).join('-') + '</td><td class="py-1.5 px-2 text-center text-blue-600 font-medium">' + w + '</td><td class="py-1.5 px-2 text-center text-red-600 font-medium">' + s + '</td><td class="py-1.5 px-2 text-center font-bold">' + t + '</td>';
        tbody.appendChild(tr);
      }
      if (keys.length > 0) {
        var ft = document.createElement('tr');
        ft.className = 'grand-total-row border-t border-gray-200';
        ft.innerHTML = '<td colspan="2" class="py-2 px-2 text-gray-800">Total</td><td class="py-2 px-2 text-center text-blue-700">' + gw + '</td><td class="py-2 px-2 text-center text-red-700">' + gs + '</td><td class="py-2 px-2 text-center text-emerald-700">' + gt + '</td>';
        tfoot.appendChild(ft);
      }
    } catch (e) {}
  }

  function saveData() {
    try {
      var rw = document.getElementById('selectRW').value, rt = document.getElementById('selectRT').value;
      if (!rw || !rt) { alert('Pilih Dusun dan RT terlebih dahulu.'); return; }
      var cfg = RW_CONFIG[rw];
      var w = parseInt(document.getElementById('inputWasting').value) || 0, s = parseInt(document.getElementById('inputStunting').value) || 0;
      savedData[getDataKey(cfg.dusun, rt)] = { wasting: w, stunting: s };
      saveToStorage();
      log('Saved: ' + cfg.dusun + '-' + rt + ' W:' + w + ' S:' + s);
      renderRTLayer();
      renderSummary();
      setTimeout(function() { var layer = findRTLayer(cfg.dusun, rt); if (layer) layer.openPopup(); }, 100);
    } catch (e) { log('Error save: ' + e.message); }
  }

  function findRTLayer(dusun, rt) {
    if (!rtLayer) return null;
    var found = null;
    rtLayer.eachLayer(function(l) { if (l.feature && l.feature.properties.Dusun === dusun && l.feature.properties.RT === rt) found = l; });
    return found;
  }

  function clearAllData() {
    if (!confirm('Hapus semua data tersimpan?')) return;
    savedData = {}; saveToStorage(); renderRTLayer(); renderSummary();
  }

  // ============ EXPORT FUNCTIONS - NO TILE, POLYGON ONLY ============

  function getExportFeatures() {
    var features = [];
    if (rtLayer) {
      rtLayer.eachLayer(function(l) { if (l.feature) features.push(l.feature); });
    }
    return features;
  }

  function getVillageBounds() {
    var villageRaw = window.dataBatasSukorejo;
    if (!villageRaw) return null;
    var converted = convertGeoJSON(villageRaw);
    return getBoundsFromFeatures(converted.features);
  }

  function drawExportPolygon(ctx, ring, bounds, canvasW, canvasH, padding, fillColor, strokeColor, weight, opacity) {
    if (!ring || ring.length < 3) return;
    var latRange = bounds.maxLat - bounds.minLat;
    var lngRange = bounds.maxLng - bounds.minLng;
    var drawW = canvasW - padding * 2;
    var drawH = canvasH - padding * 2;
    var scale = Math.min(drawW / lngRange, drawH / latRange);
    var offsetX = padding + (drawW - lngRange * scale) / 2;
    var offsetY = padding + (drawH - latRange * scale) / 2;

    ctx.beginPath();
    for (var i = 0; i < ring.length; i++) {
      var x = offsetX + (ring[i][0] - bounds.minLng) * scale;
      var y = offsetY + (bounds.maxLat - ring[i][1]) * scale;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    if (fillColor) { ctx.fillStyle = fillColor; ctx.globalAlpha = opacity; ctx.fill(); ctx.globalAlpha = 1; }
    if (strokeColor) { ctx.strokeStyle = strokeColor; ctx.lineWidth = weight; ctx.stroke(); }
  }

  function drawExportGeometry(ctx, geometry, bounds, canvasW, canvasH, padding, fillColor, strokeColor, weight, opacity) {
    var coords = geometry.coordinates;
    if (geometry.type === 'Polygon') {
      drawExportPolygon(ctx, coords[0], bounds, canvasW, canvasH, padding, fillColor, strokeColor, weight, opacity);
    } else if (geometry.type === 'MultiPolygon') {
      for (var i = 0; i < coords.length; i++) drawExportPolygon(ctx, coords[i][0], bounds, canvasW, canvasH, padding, fillColor, strokeColor, weight, opacity);
    }
  }

  function drawExportLabel(ctx, ring, label, bounds, canvasW, canvasH, padding) {
    if (!ring || ring.length < 3) return;
    var latRange = bounds.maxLat - bounds.minLat;
    var lngRange = bounds.maxLng - bounds.minLng;
    var drawW = canvasW - padding * 2;
    var drawH = canvasH - padding * 2;
    var scale = Math.min(drawW / lngRange, drawH / latRange);
    var offsetX = padding + (drawW - lngRange * scale) / 2;
    var offsetY = padding + (drawH - latRange * scale) / 2;

    var cx = 0, cy = 0;
    for (var i = 0; i < ring.length; i++) { cx += ring[i][0]; cy += ring[i][1]; }
    cx /= ring.length; cy /= ring.length;

    var x = offsetX + (cx - bounds.minLng) * scale;
    var y = offsetY + (bounds.maxLat - cy) * scale;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 9px Segoe UI, system-ui, sans-serif';
    ctx.fillStyle = '#1f2937';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeText(label, x, y);
    ctx.fillText(label, x, y);
  }

  function drawExportLegend(ctx, canvasW, canvasH) {
    var items = [
      { color: '#22c55e', label: '0 kasus' },
      { color: '#eab308', label: '1-2 kasus' },
      { color: '#f97316', label: '3-4 kasus' },
      { color: '#dc2626', label: '5+ kasus' },
      { color: '#d1d5db', label: 'Belum ada data' }
    ];
    var x = canvasW - 130, y = canvasH - 130;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.15)';
    ctx.shadowBlur = 8;
    ctx.fillRect(x, y, 120, items.length * 18 + 24);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#374151';
    ctx.font = 'bold 10px Segoe UI, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Legenda', x + 8, y + 14);
    for (var i = 0; i < items.length; i++) {
      var iy = y + 22 + i * 18;
      ctx.fillStyle = items[i].color;
      ctx.fillRect(x + 8, iy, 12, 12);
      ctx.fillStyle = '#4b5563';
      ctx.font = '9px Segoe UI, system-ui, sans-serif';
      ctx.fillText(items[i].label, x + 26, iy + 6);
    }
  }

  function tryDrawTiles(ctx, canvasW, canvasH, callback) {
    var mapEl = document.getElementById('map');
    var tiles = mapEl.querySelectorAll('.leaflet-tile-pane img.leaflet-tile');
    var totalTiles = tiles.length;
    var loaded = 0;

    if (totalTiles === 0) { callback(false); return; }

    var testCanvas = document.createElement('canvas');
    testCanvas.width = 1;
    testCanvas.height = 1;
    var testCtx = testCanvas.getContext('2d');

    var firstTile = tiles[0];
    try {
      testCtx.drawImage(firstTile, 0, 0, 1, 1);
      testCanvas.toDataURL();
    } catch (e) {
      log('Tiles CORS blocked, using solid background');
      callback(false);
      return;
    }

    var mapW = mapEl.offsetWidth;
    var mapH = mapEl.offsetHeight;
    var scaleX = canvasW / mapW;
    var scaleY = canvasH / mapH;

    function onTileDone() {
      loaded++;
      if (loaded >= totalTiles) callback(true);
    }

    for (var i = 0; i < tiles.length; i++) {
      (function(tile) {
        var left = parseFloat(tile.style.left) || 0;
        var top = parseFloat(tile.style.top) || 0;
        var tileW = tile.naturalWidth || 256;
        var tileH = tile.naturalHeight || 256;

        if (tile.complete && tile.naturalWidth > 0) {
          try { ctx.drawImage(tile, left * scaleX, top * scaleY, tileW * scaleX, tileH * scaleY); } catch (e) {}
          onTileDone();
        } else {
          var img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = function() {
            try { ctx.drawImage(img, left * scaleX, top * scaleY, tileW * scaleX, tileH * scaleY); } catch (e) {}
            onTileDone();
          };
          img.onerror = function() { onTileDone(); };
          img.src = tile.src;
        }
      })(tiles[i]);
    }
  }

  function drawExportContent(ctx, bounds, canvasW, canvasH, padding) {
    var features = getExportFeatures();

    if (villageBoundaryLayer) {
      villageBoundaryLayer.eachLayer(function(layer) {
        if (layer.eachLayer) layer.eachLayer(function(sub) { if (sub.feature) drawExportGeometry(ctx, sub.feature.geometry, bounds, canvasW, canvasH, padding, null, '#1e40af', 3, 1); });
        else if (layer.feature) drawExportGeometry(ctx, layer.feature.geometry, bounds, canvasW, canvasH, padding, null, '#1e40af', 3, 1);
      });
    }

    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      var color = getCaseColor(f.properties.Dusun, f.properties.RT);
      drawExportGeometry(ctx, f.geometry, bounds, canvasW, canvasH, padding, color, '#374151', 1.5, 0.7);
    }

    if (dusunBoundaryLayer) {
      dusunBoundaryLayer.eachLayer(function(layer) {
        if (layer.eachLayer) layer.eachLayer(function(sub) { if (sub.feature) drawExportGeometry(ctx, sub.feature.geometry, bounds, canvasW, canvasH, padding, null, '#7c3aed', 2, 1); });
        else if (layer.feature) drawExportGeometry(ctx, layer.feature.geometry, bounds, canvasW, canvasH, padding, null, '#7c3aed', 2, 1);
      });
    }

    for (var j = 0; j < features.length; j++) {
      var ring = features[j].geometry.coordinates[0];
      drawExportLabel(ctx, ring, features[j].properties.RT, bounds, canvasW, canvasH, padding);
    }

    drawExportLegend(ctx, canvasW, canvasH);
  }

  function exportPNG() {
    try {
      var bounds = getVillageBounds();
      if (!bounds) { log('No village bounds'); return; }

      var canvasW = 800, canvasH = 600, padding = 40;
      var canvas = document.createElement('canvas');
      canvas.width = canvasW * 2;
      canvas.height = canvasH * 2;
      var ctx = canvas.getContext('2d');
      ctx.scale(2, 2);

      tryDrawTiles(ctx, canvasW, canvasH, function(hasTiles) {
        if (!hasTiles) {
          ctx.fillStyle = '#e8f5e9';
          ctx.fillRect(0, 0, canvasW, canvasH);
        }

        drawExportContent(ctx, bounds, canvasW, canvasH, padding);

        var link = document.createElement('a');
        link.download = 'peta-stunting-wasting-sukorejo.png';
        link.href = canvas.toDataURL('image/png');
        link.click();
        log('PNG exported' + (hasTiles ? ' with basemap' : ' without basemap'));
      });
    } catch (e) { log('Error exportPNG: ' + e.message); }
  }

  function exportPDF() {
    try {
      var bounds = getVillageBounds();
      if (!bounds) { log('No village bounds'); return; }

      var canvasW = 800, canvasH = 600, padding = 40;
      var canvas = document.createElement('canvas');
      canvas.width = canvasW * 2;
      canvas.height = canvasH * 2;
      var ctx = canvas.getContext('2d');
      ctx.scale(2, 2);

      tryDrawTiles(ctx, canvasW, canvasH, function(hasTiles) {
        if (!hasTiles) {
          ctx.fillStyle = '#e8f5e9';
          ctx.fillRect(0, 0, canvasW, canvasH);
        }

        drawExportContent(ctx, bounds, canvasW, canvasH, padding);

        var jsPDF = window.jspdf.jsPDF;
        var pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        var pageW = pdf.internal.pageSize.getWidth();
        var pageH = pdf.internal.pageSize.getHeight();

        pdf.setFontSize(16);
        pdf.setFont(undefined, 'bold');
        pdf.text('Peta Kerentanan Stunting & Wasting', pageW / 2, 15, { align: 'center' });
        pdf.setFontSize(11);
        pdf.setFont(undefined, 'normal');
        pdf.text('Desa Sukorejo, Kecamatan Sukorejo', pageW / 2, 22, { align: 'center' });

        var imgW = pageW - 20;
        var imgH = (canvasH / canvasW) * imgW;
        if (imgH > pageH - 60) { imgH = pageH - 60; imgW = (canvasW / canvasH) * imgH; }
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', (pageW - imgW) / 2, 28, imgW, imgH);

        var tableY = 28 + imgH + 5;
        if (tableY < pageH - 40) {
          pdf.setFontSize(9);
          pdf.setFont(undefined, 'bold');
          pdf.text('Ringkasan Data:', 14, tableY);
          var keys = Object.keys(savedData).sort();
          if (keys.length > 0) {
            var rowY = tableY + 5;
            pdf.setFont(undefined, 'bold');
            pdf.text('Dusun', 14, rowY); pdf.text('RT', 54, rowY); pdf.text('Wasting', 84, rowY); pdf.text('Stunting', 114, rowY); pdf.text('Total', 144, rowY);
            rowY += 4; pdf.setFont(undefined, 'normal');
            for (var k = 0; k < keys.length && rowY < pageH - 15; k++) {
              var parts = keys[k].split('-'), d = savedData[keys[k]];
              var w = parseInt(d.wasting) || 0, s = parseInt(d.stunting) || 0, t = w + s;
              pdf.text(parts[0], 14, rowY); pdf.text(parts.slice(1).join('-'), 54, rowY);
              pdf.text('' + w, 84, rowY); pdf.text('' + s, 114, rowY); pdf.text('' + t, 144, rowY);
              rowY += 4;
            }
          }
        }

        pdf.setFontSize(8);
        pdf.setTextColor(150);
        pdf.text('Dicetak: ' + new Date().toLocaleString('id-ID'), 14, pageH - 5);
        pdf.save('peta-stunting-wasting-sukorejo.pdf');
        log('PDF exported' + (hasTiles ? ' with basemap' : ' without basemap'));
      });
    } catch (e) { log('Error exportPDF: ' + e.message); }
  }

  function bindEvents() {
    document.getElementById('selectRW').addEventListener('change', function() {
      populateRTDropdown();
      document.getElementById('inputWasting').value = 0;
      document.getElementById('inputStunting').value = 0;
    });
    document.getElementById('selectRT').addEventListener('change', function() {
      var rw = document.getElementById('selectRW').value, rt = this.value;
      if (rw && rt && RW_CONFIG[rw]) {
        var data = getCaseData(RW_CONFIG[rw].dusun, rt);
        document.getElementById('inputWasting').value = data ? data.wasting : 0;
        document.getElementById('inputStunting').value = data ? data.stunting : 0;
      }
    });
    document.getElementById('btnSave').addEventListener('click', saveData);
    document.getElementById('btnPNG').addEventListener('click', exportPNG);
    document.getElementById('btnPDF').addEventListener('click', exportPDF);
    document.getElementById('btnClearAll').addEventListener('click', clearAllData);
    document.getElementById('btnDebug').addEventListener('click', function() {
      var panel = document.getElementById('debugPanel'), arrow = document.getElementById('debugArrow');
      if (panel.classList.contains('hidden')) { panel.classList.remove('hidden'); arrow.style.transform = 'rotate(180deg)'; }
      else { panel.classList.add('hidden'); arrow.style.transform = 'rotate(0deg)'; }
    });
  }

  function init() {
    try { proj4.defs('EPSG:32749', '+proj=utm +zone=49 +south +datum=WGS84 +units=m +no_defs'); } catch (e) {}
    try { proj4('EPSG:32749', 'WGS84', [378000, 9189000]); } catch (e) {}
    loadSavedData();
    initMap();
    addBoundaryLayers();
    renderRTLayer();
    renderSummary();
    bindEvents();
    log('App initialized');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
