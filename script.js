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

    var osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      crossOrigin: 'anonymous'
    });

    var satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri, Maxar, Earthstar Geographics',
      maxZoom: 19,
      crossOrigin: 'anonymous'
    });

    var terrain = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenTopoMap contributors',
      maxZoom: 17,
      crossOrigin: 'anonymous'
    });

    var dark = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; CartoDB',
      maxZoom: 19,
      crossOrigin: 'anonymous'
    });

    var googleSat = L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      attribution: '&copy; Google',
      maxZoom: 20,
      subdomains: '0123',
      crossOrigin: 'anonymous'
    });

    var googleHybrid = L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      attribution: '&copy; Google',
      maxZoom: 20,
      subdomains: '0123',
      crossOrigin: 'anonymous'
    });

    osm.addTo(map);

    var baseMaps = {
      'OpenStreetMap': osm,
      'Satelit (Esri)': satellite,
      'Satelit (Google)': googleSat,
      'Hybrid (Google)': googleHybrid,
      'Terrain': terrain,
      'Dark Mode': dark
    };

    L.control.layers(baseMaps, null, { position: 'topright', collapsed: true }).addTo(map);

    map.on('contextmenu', function(e) {
      var lat = e.latlng.lat.toFixed(6);
      var lng = e.latlng.lng.toFixed(6);
      var popupContent =
        '<div style="text-align:center;min-width:160px">' +
        '<div style="font-weight:700;font-size:13px;margin-bottom:8px;color:#1f2937">Lokasi</div>' +
        '<div style="font-size:11px;color:#6b7280;margin-bottom:8px">' + lat + ', ' + lng + '</div>' +
        '<a href="https://www.google.com/maps/@' + lat + ',' + lng + ',3a,75y,90h,90t/data=!3m6!1e1!3m4!1s!2e0!7i16384!8i8192" ' +
        'target="_blank" rel="noopener" ' +
        'style="display:inline-block;background:#4285f4;color:#fff;padding:6px 14px;border-radius:6px;text-decoration:none;font-size:12px;font-weight:600;margin-bottom:6px">' +
        'Buka Street View</a><br>' +
        '<a href="https://www.google.com/maps/search/?api=1&query=' + lat + ',' + lng + '" ' +
        'target="_blank" rel="noopener" ' +
        'style="display:inline-block;background:#34a853;color:#fff;padding:6px 14px;border-radius:6px;text-decoration:none;font-size:12px;font-weight:600">' +
        'Buka di Google Maps</a>' +
        '</div>';
      L.popup().setLatLng(e.latlng).setContent(popupContent).openOn(map);
    });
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
          var isMobile = window.innerWidth < 768;
          layer.bindTooltip(tip, { sticky: !isMobile, className: 'rt-tooltip', opacity: 0.95 });

          layer.bindPopup('<div class="popup-title">' + rt + '</div>' +
            '<div class="popup-dusun">Dusun ' + dusun + '</div>' +
            '<div class="popup-stats">' +
            '<div class="popup-stat"><span class="popup-stat-value" style="color:#3b82f6">' + w + '</span><span class="popup-stat-label">Wasting</span></div>' +
            '<div class="popup-stat"><span class="popup-stat-value" style="color:#ef4444">' + s + '</span><span class="popup-stat-label">Stunting</span></div>' +
            '<div class="popup-stat"><span class="popup-stat-value" style="color:#111827">' + total + '</span><span class="popup-stat-label">Total</span></div></div>');

          layer.on('mouseover', function(e) { e.target.setStyle({ weight: 3, fillOpacity: 0.85 }); if (e.target.bringToFront) e.target.bringToFront(); });
          layer.on('mouseout', function(e) { rtLayer.resetStyle(e.target); });
          layer.on('click', function(e) { L.DomEvent.stopPropagation(e); fillFormFromClick(dusun, rt); });
        }
      }).addTo(map);

      renderRTList(allRTFeatures);
      if (villageBoundaryLayer) {
        villageBoundaryLayer.eachLayer(function(l) { if (l.bringToFront) l.bringToFront(); });
      }
      if (dusunBoundaryLayer) {
        dusunBoundaryLayer.eachLayer(function(l) { if (l.bringToFront) l.bringToFront(); });
      }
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

  // Single source of truth for geo -> canvas conversion. Every export element
  // (polygons, labels, legend, AND the basemap tiles) must go through this
  // exact same function with the exact same bounds, otherwise elements drift
  // apart from each other on the exported image.
  function projectToCanvas(lat, lng, bounds, canvasW, canvasH, padding) {
    var latRange = bounds.maxLat - bounds.minLat;
    var lngRange = bounds.maxLng - bounds.minLng;
    var drawW = canvasW - padding * 2;
    var drawH = canvasH - padding * 2;
    var scale = Math.min(drawW / lngRange, drawH / latRange);
    var offsetX = padding + (drawW - lngRange * scale) / 2;
    var offsetY = padding + (drawH - latRange * scale) / 2;
    return {
      x: offsetX + (lng - bounds.minLng) * scale,
      y: offsetY + (bounds.maxLat - lat) * scale
    };
  }

  function drawExportPolygon(ctx, ring, bounds, canvasW, canvasH, padding, fillColor, strokeColor, weight, opacity) {
    if (!ring || ring.length < 3) return;
    ctx.beginPath();
    for (var i = 0; i < ring.length; i++) {
      var p = projectToCanvas(ring[i][1], ring[i][0], bounds, canvasW, canvasH, padding);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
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

  var DUSUN_ABBR = { 'Bogelan': 'Bg', 'Depok': 'Dp', 'Kebondalem': 'Kd', 'Kemiri': 'Km' };

  function rectsOverlap(a, b, gap) {
    gap = gap || 0;
    return !(a.x + a.w + gap < b.x || b.x + b.w + gap < a.x || a.y + a.h + gap < b.y || b.y + b.h + gap < a.y);
  }

  // Computes a readable, non-overlapping position for every RT label as a
  // comic-style callout: the label box sits OFFSET away from the RT
  // (never directly on top of it), fanned outward from its Dusun cluster's
  // center so labels in a tight group spread apart, then nudged further
  // if it still collides with another label. Each one points back to its
  // RT with an arrow, like a speech-bubble tail.
  function layoutExportLabels(ctx, features, bounds, canvasW, canvasH, padding) {
    ctx.font = 'bold 8px Segoe UI, system-ui, sans-serif';

    var items = [];
    var groupSum = {}, groupCount = {};
    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      var ring = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates[0][0] : f.geometry.coordinates[0];
      if (!ring || ring.length < 3) continue;
      var cx = 0, cy = 0;
      for (var r = 0; r < ring.length; r++) { cx += ring[r][0]; cy += ring[r][1]; }
      cx /= ring.length; cy /= ring.length;
      var anchor = projectToCanvas(cy, cx, bounds, canvasW, canvasH, padding);

      var dusun = f.properties.Dusun;
      var rtNum = (f.properties.RT || '').replace(/\D/g, '');
      var text = (DUSUN_ABBR[dusun] || dusun.substring(0, 2)) + rtNum;

      var data = getCaseData(dusun, f.properties.RT);
      var dataText = null;
      if (data) {
        var wv = parseInt(data.wasting) || 0, sv = parseInt(data.stunting) || 0;
        dataText = 'W' + wv + ' S' + sv;
      }

      ctx.font = 'bold 8px Segoe UI, system-ui, sans-serif';
      var textW = ctx.measureText(text).width;
      var dataW = 0;
      if (dataText) { ctx.font = '7px Segoe UI, system-ui, sans-serif'; dataW = ctx.measureText(dataText).width; }
      var w = Math.max(textW, dataW) + 8;
      var h = dataText ? 22 : 13;

      if (!groupSum[dusun]) { groupSum[dusun] = { x: 0, y: 0 }; groupCount[dusun] = 0; }
      groupSum[dusun].x += anchor.x; groupSum[dusun].y += anchor.y; groupCount[dusun]++;

      items.push({ anchor: anchor, text: text, dataText: dataText, w: w, h: h, dusun: dusun });
    }

    var groupCenter = {};
    for (var d in groupSum) groupCenter[d] = { x: groupSum[d].x / groupCount[d], y: groupSum[d].y / groupCount[d] };

    // Direction each label fans out: away from its Dusun cluster's center.
    var dusunIndex = {};
    var baseDist = 24;
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var gc = groupCenter[it.dusun];
      var dx = it.anchor.x - gc.x, dy = it.anchor.y - gc.y;
      var mag = Math.sqrt(dx * dx + dy * dy);
      if (mag < 1) {
        // Anchor sits exactly at its cluster center (e.g. lone RT) — spread
        // evenly by index so multiple such labels don't stack.
        var idx = dusunIndex[it.dusun] || 0;
        dusunIndex[it.dusun] = idx + 1;
        var ang = idx * 137.5 * Math.PI / 180;
        dx = Math.cos(ang); dy = Math.sin(ang); mag = 1;
      }
      it.dir = { x: dx / mag, y: dy / mag };
    }

    // Try the preferred fan-out spot first, then spiral outward from there
    // (never back toward the RT) until a collision-free spot is found.
    var placed = [];
    var ring1 = [[0, 0]];
    var step = 6;
    for (var radius = step; radius <= 70; radius += step) {
      for (var ang2 = 0; ang2 < 360; ang2 += 30) {
        var rad = ang2 * Math.PI / 180;
        ring1.push([Math.cos(rad) * radius, Math.sin(rad) * radius]);
      }
    }

    for (var m = 0; m < items.length; m++) {
      var itm = items[m];
      var baseX = itm.anchor.x + itm.dir.x * baseDist;
      var baseY = itm.anchor.y + itm.dir.y * baseDist;
      var chosen = null;
      for (var o = 0; o < ring1.length; o++) {
        var cx2 = baseX + ring1[o][0], cy2 = baseY + ring1[o][1];
        var test = { x: cx2 - itm.w / 2, y: cy2 - itm.h / 2, w: itm.w, h: itm.h };
        var collides = false;
        for (var p = 0; p < placed.length; p++) {
          if (rectsOverlap(test, placed[p].box, 3)) { collides = true; break; }
        }
        if (!collides) { chosen = test; break; }
      }
      if (!chosen) chosen = { x: baseX - itm.w / 2, y: baseY - itm.h / 2, w: itm.w, h: itm.h };
      itm.box = chosen;
      placed.push(itm);
    }

    return placed;
  }

  function drawArrowLine(ctx, from, to) {
    var angle = Math.atan2(to.y - from.y, to.x - from.x);
    var headLen = 5, headAngle = 0.45;

    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    ctx.fillStyle = '#374151';
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headLen * Math.cos(angle - headAngle), to.y - headLen * Math.sin(angle - headAngle));
    ctx.lineTo(to.x - headLen * Math.cos(angle + headAngle), to.y - headLen * Math.sin(angle + headAngle));
    ctx.closePath();
    ctx.fill();
  }

  // Returns the point on a rect's border closest to an external point —
  // used so the arrow starts at the callout's edge, not its center.
  function nearestBoxEdgePoint(box, toward) {
    var cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    var dx = toward.x - cx, dy = toward.y - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };
    var halfW = box.w / 2, halfH = box.h / 2;
    var scale = Math.min(Math.abs(halfW / (dx || 1e-6)), Math.abs(halfH / (dy || 1e-6)));
    return { x: cx + dx * scale, y: cy + dy * scale };
  }

  function drawExportLabels(ctx, labels) {
    // Comic-style arrows first, so the callout pill draws cleanly on top.
    for (var i = 0; i < labels.length; i++) {
      var l = labels[i];
      var edgeStart = nearestBoxEdgePoint(l.box, l.anchor);
      drawArrowLine(ctx, edgeStart, l.anchor);
    }

    for (var j = 0; j < labels.length; j++) {
      var lb = labels[j];
      var radius = 4;
      ctx.beginPath();
      ctx.moveTo(lb.box.x + radius, lb.box.y);
      ctx.arcTo(lb.box.x + lb.box.w, lb.box.y, lb.box.x + lb.box.w, lb.box.y + lb.box.h, radius);
      ctx.arcTo(lb.box.x + lb.box.w, lb.box.y + lb.box.h, lb.box.x, lb.box.y + lb.box.h, radius);
      ctx.arcTo(lb.box.x, lb.box.y + lb.box.h, lb.box.x, lb.box.y, radius);
      ctx.arcTo(lb.box.x, lb.box.y, lb.box.x + lb.box.w, lb.box.y, radius);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#374151';
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1f2937';
      if (lb.dataText) {
        ctx.font = 'bold 8px Segoe UI, system-ui, sans-serif';
        ctx.fillText(lb.text, lb.box.x + lb.box.w / 2, lb.box.y + 8);
        ctx.font = '7px Segoe UI, system-ui, sans-serif';
        ctx.fillStyle = '#4b5563';
        ctx.fillText(lb.dataText, lb.box.x + lb.box.w / 2, lb.box.y + 17);
      } else {
        ctx.font = 'bold 8px Segoe UI, system-ui, sans-serif';
        ctx.fillText(lb.text, lb.box.x + lb.box.w / 2, lb.box.y + lb.box.h / 2 + 0.5);
      }
    }
  }

  // Draws the legend inside its OWN panel area (panelX..panelX+panelW), never
  // overlapping the map drawing area, so the map stays fully visible.
  function drawExportLegend(ctx, panelX, panelY, panelW, panelH) {
    var caseItems = [
      { color: '#22c55e', label: '0 kasus' },
      { color: '#eab308', label: '1-2 kasus' },
      { color: '#f97316', label: '3-4 kasus' },
      { color: '#dc2626', label: '5+ kasus' },
      { color: '#d1d5db', label: 'Belum ada data' }
    ];
    var lineItems = [
      { color: '#1e40af', label: 'Batas Desa' },
      { color: '#7c3aed', label: 'Batas Dusun' }
    ];

    // Panel background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(panelX, panelY, panelW, panelH);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(panelX, panelY);
    ctx.lineTo(panelX, panelY + panelH);
    ctx.stroke();

    var x = panelX + 14;

    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 12px Segoe UI, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Legenda', x, panelY + 24);

    ctx.strokeStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.moveTo(x, panelY + 32);
    ctx.lineTo(panelX + panelW - 14, panelY + 32);
    ctx.stroke();

    ctx.fillStyle = '#6b7280';
    ctx.font = '9px Segoe UI, system-ui, sans-serif';
    ctx.fillText('Jumlah Kasus', x, panelY + 48);

    var cursorY = panelY + 66;
    for (var i = 0; i < caseItems.length; i++) {
      ctx.fillStyle = caseItems[i].color;
      ctx.fillRect(x, cursorY - 10, 14, 14);
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.strokeRect(x, cursorY - 10, 14, 14);
      ctx.fillStyle = '#374151';
      ctx.font = '10px Segoe UI, system-ui, sans-serif';
      ctx.fillText(caseItems[i].label, x + 20, cursorY + 1);
      cursorY += 22;
    }

    cursorY += 8;
    ctx.fillStyle = '#6b7280';
    ctx.font = '9px Segoe UI, system-ui, sans-serif';
    ctx.fillText('Garis Batas', x, cursorY);
    cursorY += 18;

    for (var j = 0; j < lineItems.length; j++) {
      ctx.strokeStyle = lineItems[j].color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(x, cursorY - 4);
      ctx.lineTo(x + 16, cursorY - 4);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#374151';
      ctx.font = '10px Segoe UI, system-ui, sans-serif';
      ctx.fillText(lineItems[j].label, x + 24, cursorY);
      cursorY += 20;
    }

    cursorY += 8;
    ctx.strokeStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.moveTo(x, cursorY - 8);
    ctx.lineTo(panelX + panelW - 14, cursorY - 8);
    ctx.stroke();

    ctx.fillStyle = '#6b7280';
    ctx.font = '9px Segoe UI, system-ui, sans-serif';
    ctx.fillText('Kode Label RT (Dusun+No.)', x, cursorY + 4);
    cursorY += 20;

    var dusunKeys = Object.keys(DUSUN_ABBR);
    for (var d = 0; d < dusunKeys.length; d++) {
      ctx.fillStyle = '#374151';
      ctx.font = 'bold 9px Segoe UI, system-ui, sans-serif';
      ctx.fillText(DUSUN_ABBR[dusunKeys[d]], x, cursorY);
      ctx.font = '9px Segoe UI, system-ui, sans-serif';
      ctx.fillStyle = '#6b7280';
      ctx.fillText('= ' + dusunKeys[d], x + 20, cursorY);
      cursorY += 15;
    }
    ctx.font = '8px Segoe UI, system-ui, sans-serif';
    ctx.fillStyle = '#9ca3af';
    var afterY = wrapText(ctx, 'Contoh: "Bg3" = Bogelan RT 3', x, cursorY + 4, panelW - 28, 10);
    afterY += 14;
    wrapText(ctx, 'Angka di bawahnya: W = jumlah Wasting, S = jumlah Stunting', x, afterY, panelW - 28, 10);
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    var words = text.split(' ');
    var line = '';
    for (var i = 0; i < words.length; i++) {
      var testLine = line + words[i] + ' ';
      if (ctx.measureText(testLine).width > maxWidth && line !== '') {
        ctx.fillText(line, x, y);
        line = words[i] + ' ';
        y += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, x, y);
    return y;
  }

  // IMPORTANT: this is geo-referenced. Each tile's on-screen rectangle is
  // converted to real lat/lng via the Leaflet map itself (map.containerPointToLatLng),
  // then projected onto the canvas with the exact same projectToCanvas()
  // function used for the boundary polygons. That guarantees the basemap
  // lines up with the RT/Dusun/Desa boundaries no matter what zoom/pan
  // position the interactive map was left at (this was the cause of the
  // boundaries "shifting" on export: the old code just stretched whatever
  // was currently visible on screen to fill the canvas, ignoring real
  // coordinates and ignoring the padding/letterboxing used for the polygons).
  function tryDrawTiles(ctx, bounds, canvasW, canvasH, padding, callback) {
    var mapEl = document.getElementById('map');
    var tiles = mapEl.querySelectorAll('.leaflet-tile-pane img.leaflet-tile');
    var totalTiles = tiles.length;
    var loaded = 0;

    if (totalTiles === 0 || !map) { callback(false); return; }

    var testCanvas = document.createElement('canvas');
    testCanvas.width = 1;
    testCanvas.height = 1;
    var testCtx = testCanvas.getContext('2d');

    try {
      testCtx.drawImage(tiles[0], 0, 0, 1, 1);
      testCanvas.toDataURL();
    } catch (e) {
      log('Tiles CORS blocked, using solid background');
      callback(false);
      return;
    }

    var mapRect = mapEl.getBoundingClientRect();

    function onTileDone() {
      loaded++;
      if (loaded >= totalTiles) callback(true);
    }

    function placeTile(img, tileEl) {
      try {
        var r = tileEl.getBoundingClientRect();
        var topLeft = map.containerPointToLatLng(L.point(r.left - mapRect.left, r.top - mapRect.top));
        var bottomRight = map.containerPointToLatLng(L.point(r.right - mapRect.left, r.bottom - mapRect.top));
        var p1 = projectToCanvas(topLeft.lat, topLeft.lng, bounds, canvasW, canvasH, padding);
        var p2 = projectToCanvas(bottomRight.lat, bottomRight.lng, bounds, canvasW, canvasH, padding);
        ctx.drawImage(img, p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
      } catch (e) {}
      onTileDone();
    }

    for (var i = 0; i < tiles.length; i++) {
      (function(tile) {
        if (tile.complete && tile.naturalWidth > 0) {
          placeTile(tile, tile);
        } else {
          var img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = function() { placeTile(img, tile); };
          img.onerror = function() { onTileDone(); };
          img.src = tile.src;
        }
      })(tiles[i]);
    }
  }

  // Forces the interactive map to the full village extent (same view used
  // on first load) before capturing, so all tiles needed to cover the
  // exported area are actually loaded, then restores whatever view the
  // user had before exporting.
  function prepareMapForExport(callback) {
    try {
      if (!map || !villageBoundaryLayer) { callback(); return function() {}; }
      var savedCenter = map.getCenter();
      var savedZoom = map.getZoom();
      var restore = function() {
        try { map.setView(savedCenter, savedZoom, { animate: false }); } catch (e) {}
      };
      var done = false;
      var finish = function() { if (done) return; done = true; setTimeout(callback, 350); };
      map.once('moveend', finish);
      map.fitBounds(villageBoundaryLayer.getBounds(), { padding: [20, 20], animate: false });
      setTimeout(finish, 600); // fallback in case moveend doesn't fire (view unchanged)
      return restore;
    } catch (e) { callback(); return function() {}; }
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

    var labels = layoutExportLabels(ctx, features, bounds, canvasW, canvasH, padding);
    drawExportLabels(ctx, labels);
  }

  function exportPNG() {
    try {
      var bounds = getVillageBounds();
      if (!bounds) { log('No village bounds'); return; }

      var btn = document.getElementById('btnPNG');
      if (btn) { btn.disabled = true; btn.textContent = 'Memproses...'; }

      var restore = prepareMapForExport(function() {
        var canvasW = 800, canvasH = 600, padding = 30, legendW = 170;
        var totalW = canvasW + legendW;
        var canvas = document.createElement('canvas');
        canvas.width = totalW * 2;
        canvas.height = canvasH * 2;
        var ctx = canvas.getContext('2d');
        ctx.scale(2, 2);

        tryDrawTiles(ctx, bounds, canvasW, canvasH, padding, function(hasTiles) {
          if (!hasTiles) {
            ctx.fillStyle = '#e8f5e9';
            ctx.fillRect(0, 0, canvasW, canvasH);
          }

          drawExportContent(ctx, bounds, canvasW, canvasH, padding);
          drawExportLegend(ctx, canvasW, 0, legendW, canvasH);

          var link = document.createElement('a');
          link.download = 'peta-stunting-wasting-sukorejo.png';
          link.href = canvas.toDataURL('image/png');
          link.click();
          log('PNG exported' + (hasTiles ? ' with basemap' : ' without basemap'));

          restore();
          if (btn) { btn.disabled = false; btn.textContent = 'Download PNG'; }
        });
      });
    } catch (e) { log('Error exportPNG: ' + e.message); }
  }

  function exportPDF() {
    try {
      var bounds = getVillageBounds();
      if (!bounds) { log('No village bounds'); return; }

      var btn = document.getElementById('btnPDF');
      if (btn) { btn.disabled = true; btn.textContent = 'Memproses...'; }

      var restore = prepareMapForExport(function() {
      var canvasW = 800, canvasH = 600, padding = 30, legendW = 170;
      var totalW = canvasW + legendW;
      var canvas = document.createElement('canvas');
      canvas.width = totalW * 2;
      canvas.height = canvasH * 2;
      var ctx = canvas.getContext('2d');
      ctx.scale(2, 2);

      tryDrawTiles(ctx, bounds, canvasW, canvasH, padding, function(hasTiles) {
        if (!hasTiles) {
          ctx.fillStyle = '#e8f5e9';
          ctx.fillRect(0, 0, canvasW, canvasH);
        }

        drawExportContent(ctx, bounds, canvasW, canvasH, padding);
        drawExportLegend(ctx, canvasW, 0, legendW, canvasH);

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
        var imgH = (canvasH / totalW) * imgW;
        if (imgH > pageH - 60) { imgH = pageH - 60; imgW = (totalW / canvasH) * imgH; }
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

        restore();
        if (btn) { btn.disabled = false; btn.textContent = 'Download PDF'; }
      });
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

    // Mobile panel toggles
    var sidebar = document.getElementById('sidebar');
    var overlay = document.getElementById('sidebarOverlay');
    var rtPanel = document.getElementById('rtPanel');
    var legend = document.getElementById('legend');
    var legendContent = document.getElementById('legendContent');

    function openSidebar() {
      sidebar.classList.add('open');
      overlay.classList.remove('hidden');
    }
    function closeSidebar() {
      sidebar.classList.remove('open');
      overlay.classList.add('hidden');
    }
    function openRT() {
      rtPanel.classList.add('open');
      setTimeout(function() { map.invalidateSize(); }, 350);
    }
    function closeRT() {
      rtPanel.classList.remove('open');
      setTimeout(function() { map.invalidateSize(); }, 350);
    }
    function toggleRT() {
      if (rtPanel.classList.contains('open')) closeRT(); else openRT();
    }
    function toggleLegend() {
      if (legendContent) legendContent.classList.toggle('legend-content-mobile');
      legend.classList.toggle('open');
    }

    document.getElementById('btnOpenSidebar').addEventListener('click', openSidebar);
    document.getElementById('btnCloseSidebar').addEventListener('click', closeSidebar);
    overlay.addEventListener('click', closeSidebar);
    document.getElementById('btnToggleRT').addEventListener('click', toggleRT);
    document.getElementById('btnCloseRT').addEventListener('click', closeRT);
    document.getElementById('btnToggleLegend').addEventListener('click', toggleLegend);
    document.getElementById('btnCloseLegend').addEventListener('click', function() {
      if (legendContent) legendContent.classList.add('legend-content-mobile');
      legend.classList.remove('open');
    });

    // Close panels on map click (mobile)
    map.on('click', function() {
      if (window.innerWidth < 768) {
        closeSidebar();
        closeRT();
      }
    });

    // Long-press for Street View on mobile
    var longPressTimer = null;
    var longPressFired = false;
    map.on('touchstart', function(e) {
      if (e.originalEvent.touches.length !== 1) return;
      longPressFired = false;
      var touch = e.originalEvent.touches[0];
      var latlng = map.containerPointToLatLng(L.point(touch.clientX - map._container.getBoundingClientRect().left, touch.clientY - map._container.getBoundingClientRect().top));
      longPressTimer = setTimeout(function() {
        longPressFired = true;
        var lat = latlng.lat.toFixed(6);
        var lng = latlng.lng.toFixed(6);
        var popupContent =
          '<div style="text-align:center;min-width:160px">' +
          '<div style="font-weight:700;font-size:13px;margin-bottom:8px;color:#1f2937">Lokasi</div>' +
          '<div style="font-size:11px;color:#6b7280;margin-bottom:8px">' + lat + ', ' + lng + '</div>' +
          '<a href="https://www.google.com/maps/@' + lat + ',' + lng + ',3a,75y,90h,90t/data=!3m6!1e1!3m4!1s!2e0!7i16384!8i8192" ' +
          'target="_blank" rel="noopener" ' +
          'style="display:inline-block;background:#4285f4;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-size:14px;font-weight:600;margin-bottom:8px">' +
          'Buka Street View</a><br>' +
          '<a href="https://www.google.com/maps/search/?api=1&query=' + lat + ',' + lng + '" ' +
          'target="_blank" rel="noopener" ' +
          'style="display:inline-block;background:#34a853;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-size:14px;font-weight:600">' +
          'Buka di Google Maps</a>' +
          '</div>';
        L.popup().setLatLng(latlng).setContent(popupContent).openOn(map);
      }, 600);
    });
    map.on('touchend', function() {
      clearTimeout(longPressTimer);
    });
    map.on('touchmove', function() {
      clearTimeout(longPressTimer);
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
