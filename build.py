#!/usr/bin/env python3
"""Build data/wifi-data.js from the NYC Open Data WiFi dataset + researched metadata.

Reads data/_slim.json (slimmed copy of NYC Open Data resource yjub-udmw) and emits
data/wifi-data.js, which sets a `window.WIFI = {meta, points}` global so the map works
straight from file:// with no server. Range radii and provider descriptions come from a
research pass (see README) and are intentionally documented estimates.
"""
import json, os, collections

HERE = os.path.dirname(os.path.abspath(__file__))
SLIM = os.path.join(HERE, "data", "_slim.json")
OUT  = os.path.join(HERE, "data", "wifi-data.js")

GENERATED = "2026-06-29"
SOURCE = {
    "name": "NYC Open Data — Wi-Fi Hotspot Locations (yjub-udmw)",
    "url": "https://data.cityofnewyork.us/Social-Services/NYC-Wi-Fi-Hotspot-Locations/yjub-udmw",
}
RANGE_CAVEAT = ("Coverage circles are rough estimates of typical usable WiFi range in good "
                "conditions. Real reach varies with antenna height, walls, crowds, weather and "
                "network load — treat circles as approximate, not exact boundaries.")
LEGEND_NOTE = "Circle size ≈ estimated WiFi range (not signal strength). Color = network / provider."

# --- estimated coverage radius (meters) -----------------------------------
# Ordered, specific location types first. Provider overrides applied on top.
def radius_for(loc_t, provider):
    if provider == "LinkNYC - Citybridge":
        return 46          # LinkNYC advertised ~150 ft per kiosk
    if provider == "Transit Wireless":
        return 40          # in-station only (platform/mezzanine), not tunnels
    if loc_t == "Outdoor Kiosk":      return 46
    if loc_t == "Outdoor TWC Aerial": return 80   # elevated pole/aerial antennas
    if loc_t == "Subway Station":     return 40
    if loc_t == "Library":            return 30
    if loc_t.startswith("Indoor AP"): return 25
    if loc_t == "Indoor":             return 25
    if loc_t.startswith("Outdoor"):   return 55   # generic outdoor AP
    if loc_t.startswith("Indoor"):    return 25
    return 45                                       # sensible default

def env_for(loc_t):
    if "Subway" in loc_t:        return "Subway"
    if loc_t.startswith("Outdoor"): return "Outdoor"
    return "Indoor"   # Library, Indoor, Indoor AP - ...

# --- provider metadata (label, color, program blurb, how-to-connect) ------
# colors: accessible 17-hue palette; blurbs: researched descriptions of each NYC program.
PROVIDERS = {
  "LinkNYC - Citybridge": {
    "label": "LinkNYC", "color": "#0EA5C9", "programName": "LinkNYC",
    "description": "NYC's free public network of sidewalk kiosks (on former payphone sites), run under franchise by the CityBridge consortium. Each kiosk offers free gigabit WiFi, free domestic phone calls, USB charging and a city-services tablet.",
    "connectNotes": "Outdoors near a kiosk, pick 'LinkNYC Free Wi-Fi' and enter an email once; devices auto-reconnect after. No session time limit. (An encrypted 'LinkNYC Private' option needs a config profile.)",
    "freeStatus": "fully-free"},
  "SPECTRUM": {
    "label": "Spectrum (parks)", "color": "#2F4FCC", "programName": "Spectrum WiFi (Charter / ex-Time Warner Cable)",
    "description": "Spectrum (Charter, which absorbed Time Warner Cable) runs WiFi access points in NYC, including pole-mounted aerial antennas in parks — the 'Outdoor TWC Aerial' points here. A commercial ISP network, not a city program.",
    "connectNotes": "Free & unlimited for Spectrum/Charter internet subscribers. For the public in parks: about three free 10-minute sessions per 30 days, or a ~$0.99 day pass.",
    "freeStatus": "time-limited"},
  "Transit Wireless": {
    "label": "Subway stations", "color": "#7B3FE4", "programName": "TransitWirelessWiFi (subway-station WiFi)",
    "description": "The MTA's franchised neutral-host provider (now part of Boldyn Networks) that wired the underground subway. Free WiFi at ~280 underground stations — coverage is on platforms/mezzanines, NOT in tunnels between stations.",
    "connectNotes": "In a station, pick 'TransitWirelessWiFi' and accept the splash page. Sessions run ~1 hour; just reconnect for another free hour. Station-only.",
    "freeStatus": "fully-free"},
  "ALTICEUSA": {
    "label": "Optimum (Altice)", "color": "#E11D74", "programName": "Optimum WiFi (Altice USA / ex-Cablevision)",
    "description": "Altice USA runs the Optimum WiFi hotspot network (former Cablevision/Optimum brand) and is a city contractor for NYCHA common-area service. Appears here as a commercial provider of public hotspots, including in parks.",
    "connectNotes": "Free & unlimited for Optimum internet subscribers (connect to 'optimum'/'optimumwifi'). For non-subscribers in parks: ~three free 10-minute sessions per 30 days, or a ~$0.99 day pass.",
    "freeStatus": "time-limited"},
  "Harlem": {
    "label": "Harlem Free WiFi", "color": "#F4511E", "programName": "Harlem Free Wi-Fi",
    "description": "A free outdoor network covering ~95 blocks of Harlem (about 110th–138th St), launched 2013 under Mayor Bloomberg via NYC DoITT and the NYC Tech Development Corp (vendor Sky-Packets). At launch, billed as the nation's largest continuous free outdoor public WiFi network.",
    "connectNotes": "Open to anyone outdoors in the coverage zone — connect to the public network free. Serves residents (incl. NYCHA), businesses and visitors.",
    "freeStatus": "fully-free"},
  "Downtown Brooklyn": {
    "label": "Downtown Brooklyn", "color": "#2E9E4F", "programName": "Downtown Brooklyn Free WiFi",
    "description": "A free outdoor network run by the Downtown Brooklyn Partnership BID. Started on the Fulton Mall / Albee Square shopping corridor and expanded across Downtown Brooklyn public spaces and some adjacent NYCHA grounds.",
    "connectNotes": "Open to anyone in the covered outdoor public spaces — connect free, no subscription required.",
    "freeStatus": "fully-free"},
  "NYPL": {
    "label": "NY Public Library", "color": "#C62828", "programName": "New York Public Library WiFi",
    "description": "Free wireless inside New York Public Library branches (serving Manhattan, the Bronx and Staten Island). Library-funded public infrastructure in the public areas of each branch.",
    "connectNotes": "Indoors when a branch is open, pick the open 'NYPL' network (no password). Some branches also lend take-home hotspot kits (a separate program).",
    "freeStatus": "fully-free"},
  "QPL": {
    "label": "Queens Public Library", "color": "#EFB000", "programName": "Queens Public Library WiFi",
    "description": "Free wireless across Queens Public Library's 60+ branches. Many branches have extended antennas that reach outside the building.",
    "connectNotes": "Connect to 'QPL_Wi-Fi' — no sign-in. At extended-service branches the signal reaches ~450 ft, so it can work from just outside even when the branch is closed.",
    "freeStatus": "fully-free"},
  "BPL": {
    "label": "Brooklyn Public Library", "color": "#00897B", "programName": "Brooklyn Public Library WiFi (BKLYN Reach)",
    "description": "Free wireless at Brooklyn Public Library's Central Library and all branches. Through BKLYN Reach, rooftop antennas at high-need branches push the signal into the surrounding neighborhood.",
    "connectNotes": "Pick 'BPLUNWIRED', open a browser and click 'Agree & Continue'. Extended outdoor coverage reaches ~300 ft into the community at participating branches (e.g. Brownsville, Bushwick, Coney Island, Red Hook).",
    "freeStatus": "fully-free"},
  "Manhattan Down Alliance": {
    "label": "Downtown Alliance", "color": "#9C27B0", "programName": "Downtown Alliance Free WiFi",
    "description": "A free outdoor network by the Alliance for Downtown New York (Lower Manhattan BID), first launched in 2003. Covers Financial District public spaces and waterfront corridors, and extends into Battery Park City.",
    "connectNotes": "Open outdoors in covered public spaces (Water St, the esplanades, Stone St, area plazas) — connect to '#DwtwnAllianceFreeWiFi' free.",
    "freeStatus": "fully-free"},
  "Fiberless": {
    "label": "Fiberless (Governors Is.)", "color": "#8D6E63", "programName": "Fiberless Free Public WiFi (Governors Island)",
    "description": "A wireless ISP providing free public WiFi on Governors Island via the Trust for Governors Island's connectivity efforts, serving visitors in the island's outdoor public spaces.",
    "connectNotes": "Free to the public on Governors Island — connect to the Fiberless network. Free-tier speeds are capped (~5 Mbps); coverage is limited to the island.",
    "freeStatus": "fully-free"},
  "Chelsea": {
    "label": "Chelsea Free WiFi", "color": "#A4B400", "programName": "Chelsea Free Wi-Fi (Google-sponsored)",
    "description": "A free outdoor network in southwest Chelsea (around Google's NYC HQ), launched 2013 and funded by Google with the Chelsea Improvement Company. At launch, one of the city's largest free WiFi zones.",
    "connectNotes": "Open outdoors in the covered area (~Gansevoort to 19th St, Eighth Ave to the West Side Hwy, incl. Chelsea Triangle and Gansevoort Plaza) — free, no subscription.",
    "freeStatus": "fully-free"},
  "NYCHA": {
    "label": "NYCHA Housing", "color": "#607D8B", "programName": "NYCHA Public-Area WiFi",
    "description": "WiFi from the NYC Housing Authority in common/public areas of public-housing developments and community centers — part of the city's digital-inclusion work (related to Big Apple Connect and connected-community centers).",
    "connectNotes": "In NYCHA development grounds, lobbies and community-center spaces, oriented to residents. Free where available but tied to specific housing sites, not open citywide.",
    "freeStatus": "partner-or-restricted"},
  "AT&T": {
    "label": "AT&T Parks WiFi", "color": "#F57C00", "programName": "AT&T WiFi in NYC Parks (attwifi)",
    "description": "Free public WiFi from AT&T in NYC parks under a City/AT&T initiative — roughly 26 locations across ~20 parks in all five boroughs. Unlike the cable-ISP park hotspots, AT&T's park service is fully free and unlimited.",
    "connectNotes": "Open in participating parks: pick 'attwifi'. No username, password, or time limit.",
    "freeStatus": "fully-free"},
  "Spot On Networks": {
    "label": "Spot On Networks", "color": "#57A639", "programName": "Spot On Networks Managed WiFi",
    "description": "A managed-WiFi ISP that builds and runs building-wide networks for multifamily and affordable housing, including NYCHA developments (notably Queensbridge Houses), using UserSafe tech to isolate each unit's traffic.",
    "connectNotes": "Resident-focused property networks, not open streetscape WiFi. Free to residents at served developments but tied to those specific buildings/campuses.",
    "freeStatus": "partner-or-restricted"},
  "City Tech": {
    "label": "City Tech (CUNY)", "color": "#C9A227", "programName": "City Tech (CUNY) Campus WiFi",
    "description": "Wireless on the City Tech (NYC College of Technology, CUNY) campus at 300 Jay St, Downtown Brooklyn — an open 'CityTech-Wifi' network, a secured 'NYCCT' network, and CUNY-wide eduroam.",
    "connectNotes": "Indoor campus service mainly for CUNY students, faculty and staff. Visitors need guest credentials from campus IT, so it's not open public access.",
    "freeStatus": "partner-or-restricted"},
  "Partner": {
    "label": "Partner site", "color": "#9E9E9E", "programName": "Partner-Operated Hotspot Site",
    "description": "A small catch-all for hotspots run by a partner organization rather than one of the primary citywide providers — individual partner-managed access points.",
    "connectNotes": "Access depends on the specific partner site and may be restricted by the operating organization; not a uniform public network.",
    "freeStatus": "partner-or-restricted"},
}

BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"]
TYPES    = ["Free", "Limited Free", "Partner Site"]
ENVS     = ["Outdoor", "Subway", "Indoor"]

def main():
    rows = json.load(open(SLIM))
    points = []
    byBoro = collections.Counter()
    byType = collections.Counter()
    byEnv  = collections.Counter()
    byProv = collections.Counter()
    unknown_prov = collections.Counter()

    for r in rows:
        prov = r["provider"]
        if prov not in PROVIDERS:
            unknown_prov[prov] += 1
            continue  # should not happen; keeps data consistent with palette
        loc_t = r["loc_t"]
        env = env_for(loc_t)
        rad = radius_for(loc_t, prov)
        name = r["name"] or r["address"] or "WiFi hotspot"
        points.append({
            "i": int(r["id"]) if str(r["id"]).isdigit() else r["id"],
            "n": name,
            "p": prov,
            "t": r["type"],
            "e": env,
            "a": r["address"],
            "s": r["ssid"],
            "r": rad,
            "m": r["remarks"],
            "b": r["boro"],
            "h": r["nta"],
            "z": r["zip"],
            "y": r["lat"],
            "x": r["lon"],
        })
        byBoro[r["boro"]] += 1
        byType[r["type"]] += 1
        byEnv[env] += 1
        byProv[prov] += 1

    # attach live counts to provider metadata
    providers_out = {}
    for k, v in PROVIDERS.items():
        providers_out[k] = dict(v, count=byProv.get(k, 0))

    meta = {
        "generated": GENERATED,
        "source": SOURCE,
        "rangeCaveat": RANGE_CAVEAT,
        "legendNote": LEGEND_NOTE,
        "boroughs": BOROUGHS,
        "types": TYPES,
        "envs": ENVS,
        "providers": providers_out,
        "circleStyle": {"fillOpacity": 0.16, "strokeWeight": 1, "strokeOpacity": 0.6},
        "counts": {
            "total": len(points),
            "byBoro": dict(byBoro),
            "byType": dict(byType),
            "byEnv": dict(byEnv),
            "byProvider": dict(byProv),
        },
    }

    # largest circles first so small, specific points draw on top and stay clickable
    points.sort(key=lambda p: -p["r"])

    payload = {"meta": meta, "points": points}
    js = "window.WIFI=" + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n"
    with open(OUT, "w") as f:
        f.write(js)

    print(f"wrote {OUT}")
    print(f"points: {len(points)}  size: {round(os.path.getsize(OUT)/1024)} KB")
    print(f"byBoro: {dict(byBoro)}")
    print(f"byType: {dict(byType)}")
    print(f"byEnv : {dict(byEnv)}")
    if unknown_prov:
        print("WARNING unknown providers skipped:", dict(unknown_prov))

if __name__ == "__main__":
    main()
