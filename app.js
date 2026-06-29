/* NYC Free WiFi Map — MapLibre GL JS (WebGL / vector tiles) rendering engine.
   Reads window.WIFI = { meta, points }. See build.py for the data contract.

   Why MapLibre: GPU-accelerated WebGL rendering of all 3,319 hotspots at 60fps;
   vector-tile basemaps (CARTO) that overzoom + cache tiles natively and never pixelate;
   fractional-zoom camera with smooth easing; data-driven styling so labels fade/collide
   to declutter on zoom. Coverage circles are sized in real meters via an exponential
   (base-2) zoom expression, so a 46 m LinkNYC radius stays geographically accurate at
   every fractional zoom level. */
(function () {
  "use strict";

  const DATA = window.WIFI;
  const loadingEl = document.getElementById("loading");
  if (!DATA || !Array.isArray(DATA.points) || typeof maplibregl === "undefined") {
    loadingEl.innerHTML =
      '<div style="max-width:360px;text-align:center;line-height:1.6">' +
      "<strong>Couldn't start the map.</strong><br>" +
      (typeof maplibregl === "undefined" ? "MapLibre GL failed to load (check your connection)." :
        "Run <code>python3 build.py</code> to generate <code>data/wifi-data.js</code>, then reload.") +
      "</div>";
    return;
  }

  const META = DATA.meta;
  const POINTS = DATA.points;
  const PROV = META.providers;
  const DEFAULT_COLOR = "#7c89a3";
  const colorFor = (k) => (PROV[k] && PROV[k].color) || DEFAULT_COLOR;
  const labelFor = (k) => (PROV[k] && PROV[k].label) || k;
  const provKeys = Object.keys(PROV).sort((a, b) => (PROV[b].count || 0) - (PROV[a].count || 0));

  /* ---------------------------------------------------------- GeoJSON data */
  const ALL_FEATURES = POINTS.map((p) => {
    const props = Object.assign({}, p);
    props.hay = ((p.n || "") + " " + (p.a || "") + " " + (p.h || "") + " " + (p.b || "") + " " + labelFor(p.p)).toLowerCase();
    return { type: "Feature", geometry: { type: "Point", coordinates: [p.x, p.y] }, properties: props };
  });
  let filteredFC = { type: "FeatureCollection", features: ALL_FEATURES };

  /* ---------------------------------------------------------- style exprs */
  // provider -> color
  const colorExpr = ["match", ["get", "p"]];
  provKeys.forEach((k) => { colorExpr.push(k, PROV[k].color); });
  colorExpr.push(DEFAULT_COLOR);

  // meter-accurate radius: pixels(zoom) = meters * 2^zoom / (156543.03 * cos(lat)).
  // Exponential base-2 interpolation between integer-zoom stops reproduces that curve
  // exactly (each stop is double the previous), so circles track true ground range.
  const LAT = 40.71; // NYC reference latitude
  const MPP0 = 156543.03392 * Math.cos((LAT * Math.PI) / 180); // meters/pixel at zoom 0
  const radiusStops = [];
  for (let z = 0; z <= 22; z++) radiusStops.push(z, ["*", ["get", "r"], Math.pow(2, z) / MPP0]);
  const radiusExpr = ["interpolate", ["exponential", 2], ["zoom"]].concat(radiusStops);

  const sortSmallOnTop = ["-", 0, ["get", "r"]];

  const STYLES = {
    dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
    streets: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
  };
  let currentBase = "dark";

  /* ------------------------------------------------------------------ map */
  const map = new maplibregl.Map({
    container: "map",
    style: STYLES.dark,
    center: [-73.965, 40.7235],
    zoom: 10.6,
    hash: true,             // smooth #zoom/lat/lng deep-link in the URL
    attributionControl: false,
    dragRotate: true,
    cooperativeGestures: false,
    // keep the WebGL buffer fast in production; only preserve it for headless screenshots
    preserveDrawingBuffer: /[?&]shot=1/.test(location.search),
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-left");
  map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
  map.addControl(new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true,
  }), "bottom-left");

  const popup = new maplibregl.Popup({ closeButton: true, maxWidth: "322px", offset: 9 });

  /* --------------------------------------------------------- popup helpers */
  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function typeClass(t) {
    if (/limited/i.test(t)) return "limited";
    if (/partner/i.test(t)) return "partner";
    return "free";
  }
  function fmtRange(m) {
    m = +m;
    if (m >= 1000) return (m / 1000).toFixed(1) + " km";
    return m + " m (~" + Math.round(m * 3.28084) + " ft)";
  }
  // open the device's default maps app with walking directions to the hotspot
  function directionsUrl(lat, lon) {
    const ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod|Macintosh/.test(ua)) return "https://maps.apple.com/?daddr=" + lat + "," + lon + "&dirflg=w";
    return "https://www.google.com/maps/dir/?api=1&destination=" + lat + "," + lon + "&travelmode=walking";
  }
  function buildNotes(p) {
    const prov = PROV[p.p] || {};
    const notes = [];
    if (prov.freeStatus === "fully-free") notes.push("Open and free to the public — no payment required.");
    else if (prov.freeStatus === "time-limited") notes.push("Free but time- or data-limited; see the connection note.");
    else if (prov.freeStatus === "partner-or-restricted") notes.push("Access may be restricted to members, residents, or partner-site visitors.");
    if (p.e === "Subway") notes.push("Coverage is inside the station only (mezzanine/platform) — not in tunnels between stations.");
    else if (p.e === "Indoor") notes.push("Indoor network — you generally need to be inside the building to connect.");
    else if (p.e === "Outdoor") notes.push("Outdoor hotspot — best signal within line of sight of the antenna/kiosk.");
    if (p.m && String(p.m).trim() && !/^SN\s/i.test(p.m)) notes.push("Provider note: " + String(p.m).trim() + ".");
    notes.push("Coverage circle (~" + fmtRange(p.r) + " radius) is an estimate — real range varies with walls, crowds, and weather.");
    return notes;
  }
  function buildPopup(p, lat, lon) {
    const prov = PROV[p.p] || {};
    const acc = colorFor(p.p);
    const tc = typeClass(p.t);
    const ssid = p.s ? '<span class="ssid">' + escapeHtml(p.s) + "</span>" : '<span style="color:var(--ink-faint)">—</span>';
    const area = [p.h, p.z].filter(Boolean).join(" · ");
    const notes = buildNotes(p).map((n) => "<li>" + escapeHtml(n) + "</li>").join("");
    const dir =
      '<a class="pc-dir" href="' + directionsUrl(lat, lon) + '" target="_blank" rel="noopener">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M12 21s-7-6.4-7-11a7 7 0 0 1 14 0c0 4.6-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>' +
        "Directions</a>";
    function row(k, v) { return '<div class="pc-row"><span class="k">' + k + '</span><span class="v">' + v + "</span></div>"; }
    return (
      '<div class="pc" style="--pc-accent:' + acc + '">' +
        '<div class="pc-head" style="--pc-accent:' + acc + '">' +
          '<h2 class="pc-title">' + escapeHtml(p.n || "Unnamed hotspot") + "</h2>" +
          '<div class="pc-badges">' +
            '<span class="badge ' + tc + '">' + escapeHtml(p.t) + "</span>" +
            '<span class="badge env">' + escapeHtml(p.e) + "</span>" +
            '<span class="badge boro">' + escapeHtml(p.b) + "</span>" +
          "</div></div>" +
        '<div class="pc-body">' +
          '<div class="pc-prov"><span class="dot" style="background:' + acc + '"></span>' +
            '<span class="pp-name">' + escapeHtml(prov.programName || labelFor(p.p)) + "</span></div>" +
          '<p class="pc-desc">' + escapeHtml(prov.description || "Public WiFi hotspot.") + "</p>" +
          '<div class="pc-range"><span class="rb"></span><span><strong>~' + fmtRange(p.r) + "</strong> estimated coverage</span></div>" +
          dir +
          '<div class="pc-rows">' +
            row("Connect", ssid + (prov.connectNotes ? '<div style="margin-top:4px;color:var(--ink-dim);font-size:11.5px">' + escapeHtml(prov.connectNotes) + "</div>" : "")) +
            (p.a ? row("Location", escapeHtml(p.a)) : "") +
            (area ? row("Area", escapeHtml(area)) : "") +
          "</div>" +
          '<div class="pc-notes"><h4>Notes</h4><ul>' + notes + "</ul></div>" +
        "</div></div>"
    );
  }

  /* -------------------------------------------------------- layer plumbing */
  function ensureLayers() {
    if (!map.getSource("wifi")) {
      map.addSource("wifi", { type: "geojson", data: filteredFC });
    }
    if (!map.getLayer("wifi-range")) {
      map.addLayer({
        id: "wifi-range", type: "circle", source: "wifi",
        layout: { "circle-sort-key": sortSmallOnTop },
        paint: {
          "circle-radius": radiusExpr,
          "circle-color": colorExpr,
          "circle-opacity": (META.circleStyle && META.circleStyle.fillOpacity) || 0.16,
          "circle-stroke-color": colorExpr,
          "circle-stroke-width": (META.circleStyle && META.circleStyle.strokeWeight) || 1,
          "circle-stroke-opacity": (META.circleStyle && META.circleStyle.strokeOpacity) || 0.55,
          "circle-pitch-alignment": "map",
        },
      });
    }
    if (!map.getLayer("wifi-dots")) {
      map.addLayer({
        id: "wifi-dots", type: "circle", source: "wifi",
        layout: { "circle-sort-key": sortSmallOnTop },
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 2, 13, 3.2, 17, 4.6, 20, 6.5],
          "circle-color": colorExpr,
          "circle-stroke-color": "#0b0f17",
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0.3, 15, 0.9],
          "circle-opacity": 0.95,
        },
      });
    }
    if (!map.getLayer("wifi-labels")) {
      map.addLayer({
        id: "wifi-labels", type: "symbol", source: "wifi", minzoom: 13.5,
        layout: {
          "text-field": ["get", "n"],
          "text-font": ["Open Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10.5, 18, 13.5],
          "text-offset": [0, 1.15], "text-anchor": "top",
          "text-allow-overlap": false, "text-optional": true,
          "symbol-sort-key": sortSmallOnTop,
        },
        paint: {
          "text-color": "#e8edf6", "text-halo-color": "#0b0f17",
          "text-halo-width": 1.3, "text-halo-blur": 0.4,
          "text-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 15, 1],
        },
      });
    }
  }

  function applyRangeVisibility() {
    const on = document.getElementById("rangeToggle").checked;
    if (map.getLayer("wifi-range")) map.setLayoutProperty("wifi-range", "visibility", on ? "visible" : "none");
  }
  function applyLabelColors() {
    if (!map.getLayer("wifi-labels")) return;
    const dark = currentBase === "dark";
    map.setPaintProperty("wifi-labels", "text-color", dark ? "#e8edf6" : "#17202e");
    map.setPaintProperty("wifi-labels", "text-halo-color", dark ? "#0b0f17" : "#ffffff");
  }

  /* --------------------------------------------------------- filter state */
  const state = {
    boro: new Set(META.boroughs),
    type: new Set(META.types),
    env: new Set(META.envs),
    provider: new Set(Object.keys(PROV)),
    q: "",
  };
  function matches(p) {
    if (!state.boro.has(p.b)) return false;
    if (!state.type.has(p.t)) return false;
    if (!state.env.has(p.e)) return false;
    if (!state.provider.has(p.p)) return false;
    if (state.q && p.hay.indexOf(state.q) === -1) return false;
    return true;
  }
  function applyFilters() {
    filteredFC = { type: "FeatureCollection", features: ALL_FEATURES.filter((f) => matches(f.properties)) };
    const src = map.getSource("wifi");
    if (src) src.setData(filteredFC);
    document.getElementById("statVisible").textContent = filteredFC.features.length.toLocaleString();
  }

  /* ----------------------------------------------------------- UI: chips */
  function makeChips(containerId, values, set, counts) {
    const el = document.getElementById(containerId);
    el.innerHTML = "";
    values.forEach((v) => {
      const chip = document.createElement("button");
      chip.className = "chip on";
      chip.dataset.val = v;
      const cnt = counts && counts[v] != null ? '<span class="cnt">' + counts[v].toLocaleString() + "</span>" : "";
      chip.innerHTML = "<span>" + v + "</span>" + cnt;
      chip.addEventListener("click", () => {
        if (set.has(v)) { set.delete(v); chip.classList.remove("on"); }
        else { set.add(v); chip.classList.add("on"); }
        applyFilters();
      });
      el.appendChild(chip);
    });
  }
  makeChips("boroFilters", META.boroughs, state.boro, META.counts && META.counts.byBoro);
  makeChips("typeFilters", META.types, state.type, META.counts && META.counts.byType);
  makeChips("envFilters", META.envs, state.env, META.counts && META.counts.byEnv);

  const provEl = document.getElementById("providerFilters");
  provKeys.forEach((k) => {
    const info = PROV[k];
    const row = document.createElement("div");
    row.className = "prov";
    row.dataset.key = k;
    row.innerHTML =
      '<span class="dot" style="background:' + info.color + '"></span>' +
      '<span class="pname" title="' + escapeHtml(info.programName || info.label) + '">' + escapeHtml(info.label) + "</span>" +
      '<span class="pcnt">' + (info.count || 0).toLocaleString() + "</span>";
    row.addEventListener("click", () => {
      if (state.provider.has(k)) { state.provider.delete(k); row.classList.add("off"); }
      else { state.provider.add(k); row.classList.remove("off"); }
      applyFilters();
    });
    provEl.appendChild(row);
  });

  document.querySelectorAll(".mini-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const group = btn.dataset.group, action = btn.dataset.action;
      if (group === "provider") {
        if (action === "all") { provKeys.forEach((k) => state.provider.add(k)); document.querySelectorAll(".prov").forEach((r) => r.classList.remove("off")); }
        else { state.provider.clear(); document.querySelectorAll(".prov").forEach((r) => r.classList.add("off")); }
      } else {
        const m = { boro: ["boro", "boroFilters", META.boroughs], type: ["type", "typeFilters", META.types], env: ["env", "envFilters", META.envs] };
        const [skey, cid, vals] = m[group];
        state[skey] = new Set(vals);
        document.querySelectorAll("#" + cid + " .chip").forEach((c) => c.classList.add("on"));
      }
      applyFilters();
    });
  });

  /* --------------------------------------------------------------- search */
  const searchEl = document.getElementById("search");
  const searchWrap = searchEl.closest(".search-wrap");
  let searchT;
  searchEl.addEventListener("input", () => {
    searchWrap.classList.toggle("has-text", !!searchEl.value);
    clearTimeout(searchT);
    searchT = setTimeout(() => { state.q = searchEl.value.trim().toLowerCase(); applyFilters(); }, 130);
  });
  document.getElementById("clearSearch").addEventListener("click", () => {
    searchEl.value = ""; state.q = ""; searchWrap.classList.remove("has-text"); applyFilters(); searchEl.focus();
  });

  /* -------------------------------------------------------------- legend */
  const legendBody = document.getElementById("legendBody");
  provKeys.forEach((k) => {
    const info = PROV[k];
    const r = document.createElement("div");
    r.className = "legend-row";
    r.innerHTML =
      '<span class="dot" style="background:' + info.color + '"></span>' +
      "<span>" + escapeHtml(info.label) + "</span>" +
      '<span class="lr-cnt">' + (info.count || 0).toLocaleString() + "</span>";
    legendBody.appendChild(r);
  });
  document.getElementById("legendNote").textContent = META.legendNote || META.rangeCaveat || "";
  document.getElementById("rangeCaveat").textContent = META.rangeCaveat || "";
  if (META.source) {
    document.getElementById("srcLine").innerHTML =
      "Source: " + (META.source.url ? '<a href="' + META.source.url + '" target="_blank" rel="noopener">' + escapeHtml(META.source.name) + "</a>" : escapeHtml(META.source.name)) +
      (META.generated ? " · " + escapeHtml(META.generated) : "");
  }

  /* -------------------------------------------------------------- toggles */
  document.getElementById("basemapSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.dataset.base === currentBase) return;
    currentBase = b.dataset.base;
    document.querySelectorAll("#basemapSeg button").forEach((x) => x.classList.toggle("active", x === b));
    document.body.classList.toggle("light-base", currentBase !== "dark");
    map.setStyle(STYLES[currentBase]); // style.load re-adds our layers
  });
  document.getElementById("rangeToggle").addEventListener("change", applyRangeVisibility);

  document.getElementById("legendToggle").addEventListener("click", function () {
    document.body.classList.toggle("legend-collapsed");
    this.textContent = document.body.classList.contains("legend-collapsed") ? "+" : "–";
  });

  /* ---------------------------------------------------- sidebar / mobile */
  const backdrop = document.getElementById("backdrop");
  const expandBtn = document.getElementById("expandBtn");
  const isMobile = () => window.matchMedia("(max-width:760px)").matches;
  function closeSidebar() {
    document.body.classList.add("collapsed");
    expandBtn.hidden = false; backdrop.hidden = true;
    setTimeout(() => map.resize(), 300);
  }
  function openSidebar() {
    document.body.classList.remove("collapsed");
    expandBtn.hidden = true; if (isMobile()) backdrop.hidden = false;
    setTimeout(() => map.resize(), 300);
  }
  document.getElementById("collapseBtn").addEventListener("click", closeSidebar);
  expandBtn.addEventListener("click", openSidebar);
  backdrop.addEventListener("click", closeSidebar);
  if (isMobile()) {
    closeSidebar();
    document.body.classList.add("legend-collapsed");
    document.getElementById("legendToggle").textContent = "+";
  }

  /* ---------------------------------------------------- interactions */
  function onFeatureClick(e) {
    const f = e.features && e.features[0];
    if (!f) return;
    const c = f.geometry.coordinates.slice();
    popup.setLngLat(c).setHTML(buildPopup(f.properties, c[1], c[0])).addTo(map);
  }
  ["wifi-dots", "wifi-range"].forEach((id) => {
    map.on("click", id, onFeatureClick);
    map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
  });

  function handleHotspotDeepLink() {
    try {
      const hid = new URLSearchParams(location.search).get("hotspot");
      if (hid == null) return;
      const f = ALL_FEATURES.find((ff) => String(ff.properties.i) === String(hid));
      if (!f) return;
      const c = f.geometry.coordinates;
      map.flyTo({ center: c, zoom: Math.max(map.getZoom(), 16), duration: 1300, essential: true });
      popup.setLngLat(c).setHTML(buildPopup(f.properties, c[1], c[0])).addTo(map);
    } catch (e) { /* no-op */ }
  }

  /* ------------------------------------------------------------- boot */
  let booted = false;
  map.on("style.load", () => {
    ensureLayers();
    applyRangeVisibility();
    applyLabelColors();
    if (!booted) {
      booted = true;
      applyFilters();
      document.getElementById("statTotal").textContent = (META.counts ? META.counts.total : POINTS.length).toLocaleString();
      document.getElementById("statProviders").textContent = provKeys.length;
      loadingEl.classList.add("hidden");
      handleHotspotDeepLink();
    }
  });
  map.on("error", (e) => { if (e && e.error) console.warn("[map]", e.error.message || e.error); });
})();
