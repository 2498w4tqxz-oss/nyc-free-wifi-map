# NYC Free WiFi Map 🗽📶

An interactive, **GPU-accelerated** map of **every free / public WiFi hotspot in New York
City** — all **3,319** of them — each drawn as a translucent **circle sized to its estimated
WiFi coverage range**, color-coded by network, and clickable for a **description, notes, and
one-tap directions**.

![NYC Free WiFi map](preview.png)

## Open it

Just open **`index.html`** in any browser — no server or build step. The data is bundled as a
plain JS global (`data/wifi-data.js`) so it works straight from `file://`.

```
open index.html        # macOS
```

## Rendering — MapLibre GL JS (WebGL + vector tiles)

The map is built on **[MapLibre GL JS](https://maplibre.org/)** for a smooth, modern feel:

- **GPU-accelerated WebGL rendering** — all 3,319 hotspots draw on the graphics card, so
  pan/zoom stays at ~60 fps.
- **Vector-tile basemaps** (CARTO) instead of static raster images — they scale to any zoom
  **without pixelation**, and MapLibre **overzooms** parent tiles as instant placeholders
  while fetching higher-detail tiles in the background (progressive tile caching, built in).
- **Fractional, eased zoom** — the camera glides through continuous zoom levels rather than
  snapping to integer steps.
- **Continuous client-side styling** — coverage circles are sized in **real meters** via an
  exponential (base-2) zoom expression, so a 46 m LinkNYC radius stays geographically
  accurate at every zoom. Hotspot **labels fade in and collide/declutter** as you zoom.

## On the map

- **3,319 hotspots** from the official NYC Open Data "Wi-Fi Hotspot Locations" dataset.
- **Coverage circles** — radius is an *estimate* of usable WiFi range (see model below);
  **color = network/provider**.
- **Click any hotspot** for a card with: the network/program, what it is, how to connect
  (SSID + catches like time limits or indoor-only), estimated coverage, address, neighborhood,
  contextual **notes**, and a **📍 Directions** button that opens your device's default maps
  app (Apple Maps on iOS/Mac, Google Maps elsewhere) with walking directions.

### Controls
- 🔍 **Search** name / address / neighborhood
- 🗽 **Borough**, **Access** (Free / Limited Free / Partner Site), **Setting** (Outdoor /
  Subway / Indoor) filters
- 🎨 **Network / provider** multi-select (17 networks) with live counts
- 🗺️ Vector basemap toggle — **Dark / Light / Streets**
- ⭕ **Show / hide coverage range** circles · 📍 **Locate me** (geolocation)
- 📱 **Mobile-friendly** — the filter panel becomes a slide-in drawer; the map is full-bleed
- 🔗 **Deep links** — the URL tracks `#zoom/lat/lng` as you move; `?hotspot=<id>` flies to and
  opens a specific hotspot's popup

## The 17 networks

| Group | Networks |
|---|---|
| Citywide | **LinkNYC** (1,868 kiosks), **Spectrum** (parks), **Subway / Transit Wireless**, **Optimum/Altice**, **AT&T** (parks) |
| Public libraries | **NYPL**, **Queens PL**, **Brooklyn PL** |
| Neighborhood / BID | **Harlem**, **Downtown Brooklyn**, **Downtown Alliance**, **Chelsea**, **Fiberless** (Governors Island), **Spot On Networks**, **City Tech** |
| Housing & other | **NYCHA**, **Partner** sites |

## Coverage-range model (estimates)

WiFi range is **not** in the source data, so range is estimated per location type, grounded in
how each network is deployed. **These are approximate**, not measured coverage.

| Location type | Est. radius | Why |
|---|---|---|
| Outdoor Kiosk (LinkNYC) | **46 m** (~150 ft) | LinkNYC's own advertised per-kiosk range |
| Outdoor TWC Aerial (Spectrum) | **80 m** | Elevated pole/aerial antennas in parks reach farther |
| Outdoor (generic) | **55 m** | Street-level wall/pole APs |
| Subway Station (Transit Wireless) | **40 m** | In-station only (platform/mezzanine) — **not** tunnels |
| Library | **30 m** | Indoor, limited to ~building footprint |
| Indoor / Indoor AP | **25 m** | Walls heavily attenuate signal |

> Real reach varies with antenna height, walls, crowds, weather and network load.
> **Note:** the underlying NYC Open Data snapshot was last refreshed by the city in **2019**,
> so some hotspots may have changed on the street since.

## Files

```
index.html            # the app (open this)
styles.css            # styling
app.js                # MapLibre GL rendering, filters, legend, popups (no build tooling)
build.py              # transforms the raw dataset + researched metadata → data/wifi-data.js
data/_slim.json       # slimmed copy of the NYC Open Data dataset (build input)
data/wifi-data.js     # generated: window.WIFI = { meta, points }  (app input)
```

## Rebuild / refresh the data

```bash
# 1. (re)download the latest dataset from NYC Open Data
curl -s "https://data.cityofnewyork.us/resource/yjub-udmw.json?\$limit=60000" -o raw_wifi.json
# 2. slim + 3. regenerate the bundled app data
python3 build.py
```

## Data source & credits

- **Data:** [NYC Open Data — Wi-Fi Hotspot Locations (`yjub-udmw`)](https://data.cityofnewyork.us/Social-Services/NYC-Wi-Fi-Hotspot-Locations/yjub-udmw)
- **Map:** [MapLibre GL JS](https://maplibre.org/) · vector basemaps © OpenStreetMap & CARTO
- Network descriptions and range estimates compiled from public program documentation.
  Coverage circles are estimates for visualization, not guarantees of service.
