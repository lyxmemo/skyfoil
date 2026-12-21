# Skyfoil on GitHub Pages

[Open the 48-state map](https://lyxmemo.github.io/skyfoil/) · [Inspect Royal City](https://lyxmemo.github.io/skyfoil/?checkpoint=royal-city-wa) · [Check an airport](https://lyxmemo.github.io/skyfoil/?airport=KPAE&tab=Weather) · [Source](https://github.com/lyxmemo/skyfoil)

**For study only.** Do not use the site for navigation, briefing, clearance, dispatch or obstacle avoidance. Confirm current conditions and restrictions with official sources. Check the edition in the map toolbar. Dates for the directory, charts and other products differ.

## What the web edition includes

- The first visit opens the national VFR Sectional. **US 48** returns to the national extent. **Lens** magnifies a location. **Sheet** opens the complete printed page with marginalia, original scale, edition selector and the FAA ZIP link. The VFR guide covers the first 41 pages of the [FAA Chart Users’ Guide](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/aero_guide/).
- All 37 sectionals and 31 terminal area charts are available in the 2026-10-29 and 2026-12-24 [FAA printings](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/). They use web compression at the original pixel dimensions and scaled previews. Compression can alter fine lines and colors. Use the FAA download to verify the original.
- The index covers both printings. Selecting a flag, one of its printed labels or a reviewed facility can open the corresponding record. A printed name can be offset from its geographic position. A machine-read mark can be missed or misidentified. The full sheet remains available even where no object is indexed.
- Regional indexes add 921,942 [USGS GNIS](https://www.usgs.gov/us-board-on-geographic-names/download-gnis-data) names and 636,279 [FAA DOF](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dailydof/) records. These independent datasets can include objects absent from the FAA image. The profile uses the **2026-12-16** obstacle snapshot. The local server offers a separate on-demand check for a newer daily file.
- The directory includes airspace, airport details, runway information, frequencies, procedures, fixes and navaids. See the [edition table and source credits](../README.md#data-network-and-limits).

### Weather and restrictions

The browser requests [NOAA aviation weather](https://mapservices.weather.noaa.gov/vector/rest/services/aviation/awc_aviation_weather/MapServer), radar, satellite, lightning and MRMS ProbSevere history directly. The advisory service can provide only one G-AIRMET forecast time. Check the full advisory. The map requests METARs in two regions. If a region fails, available reports remain visible with a partial coverage warning. When needed, opening an airport also queries NOAA for that station. A successful station query does not clear the regional warning. The bulk TAF layer is partial. Opening an airport with a K-prefixed four-character ID checks the [NWS text product index](https://www.weather.gov/documentation/services-web-api) for that station. An empty result cannot establish that a forecast or advisory does not exist. Weather and imagery can be unavailable or delayed.

Live TFR geometry and lists, configured NOTAM and broadcast providers, the SUA gateway and point GFS queries require [local server features](Study-sources.md). Use [FAA TFRs](https://tfr.faa.gov/tfr3/), [FAA NOTAM Search](https://notams.aim.faa.gov/notamSearch/), [FAA SUA](https://sua.faa.gov/) and [Aviation Weather Center](https://aviationweather.gov/) to check the original sources. A blank overlay never establishes clearance.

### Plates

The full d-TPP index is searchable. The web pack includes the [registered approaches](../app/registrations.json) for the two supported cycles. Page 1, the active cycle and the PDF file digest must match for an overlay. Other plates open directly in the FAA PDF viewer supplied by your browser. If embedded PDFs are disabled, choose the **FAA** link. Use **Docs** to keep and annotate a downloaded PDF separately. A personal document cannot supply a reviewed plan overlay.

### Storage and privacy

A site visit requests public data from GitHub Pages and, depending on the view, third-party map, weather and FAA services. Requests can reveal the chosen region, query prefixes, station ID or PDF. Pages does not receive a submitted flight plan. Browser storage is scoped to the origin. The public site and localhost have separate storage, and other Pages projects on the same host can share that origin. Avoid storing sensitive information on a shared origin. Use **Saved → Library → Backup & import** to move your own records. Keep private PDFs and exports off GitHub.

## Build the web edition

The repository uses `main` for source and `gh-pages` for the published static files. A source push alone leaves the deployed version unchanged. Use Node.js 22.13 or newer with npm. An existing public release supplies the large chart data without the original local pack.

```sh
npm ci
git fetch origin gh-pages
git worktree add --detach .cache/site-input origin/gh-pages
SKYFOIL_PAGES_PACK=.cache/site-input npm run build:pages
npm run preview:pages
```

In another terminal, run `SKYFOIL_PAGES_URL=http://127.0.0.1:5392/skyfoil/ npm run verify:pages`. The verifier compares the served bytes with the build and exercises project-relative data lookups on both editions. If you use another project slug, set `SKYFOIL_PAGES_BASE=/your-project/` for both build and preview. Update the source and deployment links in the web configuration and documentation.

To regenerate data instead, start with an installed `local-charts/` pack including its atlas tiles, geography and printed SQLite indexes and the complete guide. The Python tools use Python 3.11+, NumPy, a Pillow build with AVIF and WebP, and PyMuPDF. The plate task requires FAA network access to the reviewed editions.

```sh
python3 tools/pages/build_images.py --jobs 4
python3 tools/pages/build_indexes.py
python3 tools/pages/guide.py
node tools/pages/build_plates.mjs
npm run build:pages
```

The build copies only public chart assets, web files and licenses into `pages-dist/`. It verifies the source editions, file sets, lookup block digests and registered PDFs. No account credentials are compiled into this site. Keep optional keys in the local server environment.

## Publish and verify

Publish the **contents** of `pages-dist/` from the root of the `gh-pages` branch. Keep `.nojekyll`. Retain the preceding release’s hashed scripts and styles during cache rollover so a cached page can still open its panels. Use an isolated worktree for that branch and review the staged files before pushing. Keep the site under the [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). The app fetches individual chart tiles and regional blocks on demand.

After the Pages deployment succeeds, run `npm run verify:pages` against the public URL using the same local build. Check the root, a checkpoint link, a weather tab, a full sheet and a reviewed plate in a browser. Review the source dates again before replacing any chart package.
