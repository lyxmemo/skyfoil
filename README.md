# Skyfoil 1.3.0

Skyfoil is an English-language map and aviation study planner for the 48 contiguous US states and Washington, DC. It runs on GitHub Pages or a local server and is independent of ForeFlight, Jeppesen, the FAA and NOAA.

**For study only.** Do not use Skyfoil for navigation, dispatch, a preflight briefing, clearance, flight following or obstacle avoidance. Chart dates can differ. Reports, terrain, airspace and restrictions can be incomplete or delayed. Check current official sources.

[Open Skyfoil](https://lyxmemo.github.io/skyfoil/) · [US 48 VFR](https://lyxmemo.github.io/skyfoil/?us=1&chart=sectional) · [Airport weather](https://lyxmemo.github.io/skyfoil/?airport=KJFK&tab=weather) · [Royal City](https://lyxmemo.github.io/skyfoil/?checkpoint=royal-city-wa) · [Web edition and deployment](docs/GitHub-Pages.md) · [Local source setup](docs/Study-sources.md)

## Explore the VFR charts

Open the [web map](https://lyxmemo.github.io/skyfoil/) for a national view. Zoom in or choose **Lens** for detail. **Sheet** opens a full chart with its border notes, legend and insets. Choose the other edition to compare changes. Search by checkpoint, aviation identifier, chart text, place name or obstacle number. Select a flag, the pole or its printed name to inspect the reference.

In **Layers**, turn on **Flight activity** at zoom 8 or closer. **Obstacles** and **Geographic names** appear from zoom 9.5. The obstacle elevations are in feet MSL. FAA obstacle records and USGS place names are independent of the printed chart. Zoom in or inspect a point for additional records when labels overlap.

The web pack covers 37 FAA sectionals and 31 TAC sheets in two editions. The October 2026 printing has 2,817 flag positions linked to 2,345 distinct checkpoints. The December printing has 2,822 positions linked to 2,350 checkpoints. A printed flag can be offset from an associated published fix. Only a matched directory record supplies a navigation ID. Machine-read text, symbols and positions may be missing or wrong. Check the image and the FAA publication.

**Web limits.** Chart images use web compression. Browser weather comes directly from NOAA and NWS with partial forecast coverage. Review [FAA TFRs](https://tfr.faa.gov/tfr3/) and [NOTAMs](https://notams.aim.faa.gov/notamSearch/) separately. The web profile uses a dated obstacle snapshot. Personal plans stay in the browser for that origin. They do not sync between GitHub Pages and localhost. The exercises below use the local edition with its optional data pack.

## Run a local copy from source

Use Node.js 22.13 or later. With a fresh checkout, run `npm ci`, `npm run build` and `npm start`. Open [localhost:5386](http://localhost:5386/). For live editing use `npm run dev` instead. The local server binds to loopback only.

The source tree includes two FAA directory cycles, national VFR overviews, airport and waypoint search, checkpoint registrations and planning tools. Large offline files in `local-charts/` stay out of Git. Without the optional pack the local viewer uses online FAA tiles for detailed charts. A private local install can also use server-side products that require a network connection or credentials. Keep keys and personal data out of the repository.

## Start and stop

The following instructions apply after building the app or unpacking a prebuilt local distribution. Keep the folder together.

| On macOS | What it does |
| --- | --- |
| **Open VFR Sectional.command** | Starts the background server and opens the national sectional. |
| **Open Skyfoil.command** | Starts the server and opens [localhost](http://localhost:5386/). |
| **Stop Skyfoil.command** | Stops the background server started from this folder. |

From a terminal in the app folder, run `node runtime/server.js`. Press Control-C to stop a foreground run. For a background run, use `node scripts/control.mjs start`, `status` or `stop`. The server binds to 127.0.0.1 and ::1. The launchers add no login items. Stop the previous copy from its own folder before switching versions, then reload the page.

Keep using the same browser profile, host and port for your work. [127.0.0.1](http://127.0.0.1:5386/) and [localhost](http://localhost:5386/) have separate storage even on the same machine. See [Keep your work](#keep-your-work) before changing browsers or clearing site data.

## First session

**Help → Practice** walks through an airport, a route change, weather, data sources and a GPX export in a separate example. You can exit without changing your active plan.

### Try the Seattle exercise

Start with [Paine Field](http://localhost:5386/?airport=KPAE&chart=sectional&zoom=10). These examples use a study route. They change your active plan. Use a separate origin for a clean test if you have a plan in progress.

1. Enter `KPAE 0S9` in an empty **FPL**. Choose the first leg's plus sign and enter `48.038, -122.403`. Select the coordinate result, check the preview and confirm the named action. The direct leg is about 23.0 NM. With this manual point it becomes two legs of 9.2 and 16.4 NM.
2. Use the pencil beside PT 2 or drag the point. Hold a finger on a point before dragging on touch screens. Dragging the line inserts a new point. Press Escape to cancel. An edit normally changes only that occurrence. Saving a private copy or changing its library entry is a separate choice. Route undo leaves the library entry and saved snapshots alone. To change only the private library, choose **Saved → Library → User waypoints → View → Edit user waypoint** or search for the point. Edit Latitude and Longitude, check the displacement, then select the named library update.
3. Try `Langley`, `Priest Point` and `Bush Point`. The first two are approximate Seattle TAC flag positions. Bush Point uses the published VPBSH position. The typed coordinate above is a separate point. Select the actual result you intend to use. Editing the input or changing the leg clears the old choice.
4. Search for `W237A` or `Olympic MOA`. Inspect the selected area, published limits, agency, schedule evidence and original text. **Fit boundary** and the return action preserve the prior view. The keyboard crosshair is separate from a selected location. **Hide route labels** temporarily clears the tags for chart reading.
5. At [KPAE Runways](http://localhost:5386/?airport=KPAE&tab=Runways), expand 34L for its indexed approach. **Charts** explains overlay eligibility. Open a reviewed plan, place it on the map, adjust opacity, hide and show it or remove it. Then try [0S9 Weather](http://localhost:5386/?airport=0S9&tab=Weather) and [KSEA Weather](http://localhost:5386/?airport=KSEA&tab=Weather). KSEA offers an on-demand public D-ATIS trial. [Source access and limits](docs/Study-sources.md) apply.
6. A draft in **Flights** has its own route, departure UTC, optional alternate, weather and notices. Compare it with the active plan from either **Flights** or **Navlog**. Choose a direction and specific differences. Review the recomputed totals before adopting. **Undo adoption** restores the prior version while it remains the latest edit. Older summaries keep their original version.

### Read the map

- Choose **VFR Sectional** and **US 48**. The national view keeps the printed charts visible. **Labels** adds digital airport IDs and airspace limits at wide scales. Use **Lens** to inspect a small area at higher resolution without moving the main map. Close the inset to resume normal point selection.
- **US 48** retains your chosen chart. **VFR Terminal** falls back to a sectional at wide scales and where terminal coverage is missing. Read the chart badge and **Details** for what is actually displayed. Compare [Atlanta](http://localhost:5386/?airport=KATL&chart=terminal&zoom=10.5) and [Salina](http://localhost:5386/?airport=KSLN&chart=terminal&zoom=11.2).
- Click a point to inspect indexed airspace, including hidden layers. **Layers** offers label density, chart-specific overlays and an altitude filter. Unknown limits and AGL limits stay visible. The plan altitude is separate. **Legend** identifies colors, boundary patterns and shelf notation.
- Search by airport, city, radio aid, fix, custom point or coordinates. Check the action above the results before choosing a match. Pin a card to keep it while exploring the map. Airport tabs cover runways, radio frequencies, weather, charts and field details. Unknown or out-of-area links keep the requested ID visible.
- **Weather** shows station conditions, imagery, reports and restrictions. A nearby station is labeled with its own ID and distance. Check the frame time of each overlay, observation time, issue time and validity. **Status** lists source health, last retrieval, local data dates and retry options.

### Plan a study flight

1. In an empty **FPL → Route**, try `KPAO KHAF KMRY`. To see why identifiers need review, try `KATL AA KSAV` and compare the two AA candidates. Only confirmed points enter the plan. Batch input is limited to 75 total points.
2. Drag a route leg or choose its insert button. Review the waypoint, coordinates and distance change, then confirm or cancel. Use **Fit route** to expose the map on a narrow display. **Edit** returns to the list. Turn on **Add points on map** for multiple taps. Use `37.5, -122.25` or `3730N12215W` for coordinates and `N41 DCT W75` for two airport IDs. Try `MZB V25 JARRD` to review airway expansion.
3. **Aircraft** supports simple estimates or a saved aircraft with power and phase assumptions. **Navlog** shows distance, true course, ground speed, leg time, UTC arrival and fuel. Enter a UTC departure for arrival times. **CSV** preserves one row per leg. **Phase CSV** adds the per-phase inputs, time, fuel and TOC / TOD events. GPX exports only real route points. Invalid estimates pause saving and export until corrected or explicitly reset. Use **Profile** to compare terrain, obstacles and airspace at a shared route position.
4. Choose **Flights → New from plan** to create a local draft with an alternate. Review **Study summary** and its coverage gaps before archiving it. **Watch** compares local snapshots while the app is running. The **NOTAM notebook** accepts your own excerpts and selected fields from supported GeoJSON. Nothing is filed, activated, closed or sent to a dispatcher.
5. **Plates** searches the full terminal index. Both `KSFO 28L` and `KSFO 28R` find the shared TIPP TOE chart. Read, search, rotate, annotate or bookmark a PDF. **Binder** groups plates and can store selected copies offline. **Docs** organizes personal PDFs. Only [reviewed plan views](docs/GitHub-Pages.md#plates) that pass the cycle, page and file checks can be overlaid.

### Read the profile

- Choose a saved aircraft to supply phase times, fuel rates and groundspeeds. Fixed minutes allocate horizontal distances. They do not establish height along the route. **Rate study** additionally requires reviewed endpoint elevations, climb and descent rates, true airspeeds and a constant true wind. The model assumes a constant wind and a representative course per leg. A short route or unsupported combination displays the fallback reason and omits invalid phase events.
- Select TOC or TOD on the map, in the profile or in Navlog. The graph, route and log use the same distance scale. The cursor responds to pointer movement, touch and arrow keys. Select a terrain exceedance or airspace interval for location and source detail. A constant input line and a modelled altitude have different meanings.
- The grid scan compares the input altitude with the highest reported terrain cell for each route interval. Width is measured on **each** side. A wider area or longer route can reduce tile resolution. Inspect zoom, gaps, affected spans and the original 257 samples in the terrain details. **Obstacles** runs a separate, optional FAA Daily DOF scan on the local server. Neither dataset establishes obstacle clearance.

### Keep your work

Use **Saved → Library → Backup & import** for a versioned JSON export. Preview changes and review conflicts before merging. A recovered plan can be reviewed before loading. GPX carries ordered positions. Store the JSON privately as it can contain notes and personal records. Keep original PDFs, track files and any source files separately. JSON contains document metadata, never the PDF bytes.

- This version reads valid `skyfoil-1-` records without deleting them. New edits use individual `skyfoil-2-` revisions. Same-origin windows can share revisions. Review competing edits and restore or save a separate version as needed.
- **Session only** means the browser did not confirm a write. Retry or export before leaving. Unsubmitted route text uses per-tab session storage. Copy pending edits before switching cycles if the app reports a problem. Closing a private window, clearing storage or cache eviction can remove local work.
- **Saved** also contains a logbook with reviewed entries and CSV exchange, session-only timed GPX replay under **Tracks**, and personal practice checklists under **Checks**. No account, cloud sync or background tracking is involved. Location requests ask for one device fix with sample time and accuracy.

### Keyboard and display

Use **Map settings** for low light, units, coordinate format, clock display and shortcuts. Use single keys, require Alt (Option on macOS), or turn global shortcuts off. Escape remains available. **Focus map crosshair** enables arrow-key panning and Enter to inspect a point or measure.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| / | Search | U | Fit the contiguous US |
| L | Layers | Z | Chart lens |
| M | Measure distance and true bearing | F | Flight plan |
| P | Plates | + / − | Zoom |
| Esc | Exit the current mode or panel | ? | Help |

## Data, network and limits

**Included locally.** The directory, indexes, two overview editions and a small base map and terrain subset are part of the build. **Status** reports what is available for the current route. The server verifies packaged public data against its release manifest at startup. A complete installation cannot establish the currency of any source.

**Local server network use.** Skyfoil fetches public weather and restrictions for the map. Map, imagery and terrain providers receive requests for viewed tiles. The installed chart pack covers VFR detail and Lens. Without it those views need connectivity. Terminal PDFs need a connection unless a supported copy is already stored. TFR details and live products require network access. The optional GFS lookup sends a rounded grid point, run and valid time to the upstream service when you request it. Following an external link opens the provider directly. View links omit private records and include the center only by choice. Import and backup files are handled locally. The optional FAA Daily DOF check downloads a national file. Your route stays on the local server for that check. Public D-ATIS sends KSEA only. An authorized NOTAM adapter receives the selected query details, including route coordinates and UTC, only when you request it. Review [network destinations, permissions and retention](docs/Study-sources.md).

| Bundle | First edition | Second edition | End of bundled coverage |
| --- | --- | --- | --- |
| Directory and d-TPP index | 2612 · 2026-11-26 | 2613 · 2026-12-24 | 2027-01-21 |
| VFR charts and overview | 2026-10-29 | 2026-12-24 | 2027-02-18 |

The app uses 09:01 UTC boundaries and the device clock. A fresh page selects the applicable edition. An open page offers a reload when the next package is ready. Review pending work and recheck saved points when changing cycles. Expired data is flagged. Archived, integrity-checked binder PDFs remain available for reading with their edition warning. Expired or mismatched sheets cannot be placed on the map.

- [FAA NASR](https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/) supplies facility, frequency, navigation, procedure, route and airspace records. Some source tables have earlier effective dates. The 2612 AWY, DP, STAR and PFR records carry 2026-10-29. Route coverage is partial. See the coverage report for gaps. Procedure references and optional user-supplied [FAA CIFP](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/) files do not establish a flyable path.
- The [FAA special use airspace](https://adds-faa.opendata.arcgis.com/datasets/dd0d1b726e504137ab3c41b21835d05b_0) snapshot dates to 2026-10-29. Simplified boundaries, missing shading and horizontal intersections cannot establish airspace class, activation, clearance or separation. Check schedules and source text independently.
- Each overview uses 37 [FAA sectional charts](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/) and [US Census boundaries](https://www.census.gov/geographies/mapping-files/2025/geo/carto-boundary-file.html). A downsampled mosaic of 294 tiles covers zooms 3–7 for orientation. [FAA online VFR imagery](https://www.arcgis.com/home/item.html?id=6ab79dc5de5743adb3e3b6e3c803aa59), other online charts, Lens and digital labels have independent dates. The mosaic date applies only to its local tiles.
- [FAA d-TPP](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/) PDFs are fetched for the selected cycle. The reviewed set now covers 23 approach plan views for 2612 and 22 for 2613 at 16 airports, including every indexed IAP at KPAE and 0S9. Insets, other pages and unmatched files are excluded. File checks and control points do not establish positional accuracy.
- [FAA TFR notices](https://tfr.faa.gov/tfr3/) can have several shapes, no geometry or multiple validity windows. The notebook holds local excerpts and file imports. A separate on-demand query can use an authorized feed. The default installation has no general NOTAM credentials. Unconfirmed coverage stays unknown. See [FAA NOTAM Search](https://notams.aim.faa.gov/notamSearch/) and the [FAA NMS FAQ](https://www.faa.gov/about/initiatives/notam/faqs).
- The [NOAA Aviation Weather Center](https://aviationweather.gov/data/api/) supplies bulk observations, forecasts, pilot reports, SIGMETs and G-AIRMETs. Source status and report age are separate. The app excludes feeds older than 20 minutes from current layers and marks observations at least 90 minutes old as stale. These are display thresholds. Check the original reports and [FAA weather guidance](https://www.faa.gov/air_traffic/publications/aim_html/chap7_section_1.html).
- [NOAA radar](https://radar.weather.gov/), [nowCOAST](https://nowcoast.noaa.gov/), [lightning density](https://ocean.weather.gov/lightning/lightning_pdd.php) and [ProbSevere](https://mrms.ncep.noaa.gov/ProbSevere/PROBSEVERE/) have different timestamps. Storm tracks connect approximate centers from earlier frames. Optional [Unidata](https://www.unidata.ucar.edu/data/guidelines-data-use) GFS samples are for education and research. A single 0.25° grid point cannot model winds, icing or turbulence along a route.
- [USGS aerial imagery](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) includes USDA NAIP coverage from different years. OpenFreeMap uses [OpenMapTiles](https://openmaptiles.org/) and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. Terrain and shaded relief use [Mapterhorn and its elevation sources](https://mapterhorn.com/attribution). See [Inter](public/fonts/inter-LICENSE.txt) and [software notices](THIRD-PARTY-NOTICES.txt).
- Profile traverses native cells of the selected terrain tiles and keeps the 257-point trace for comparison. Missing data makes gaps. Peaks and obstacles can still be missed. Horizontal airspace tests use simplified polygons and great-circle segments. Vertical comparisons distinguish MSL, surface, AGL, flight levels and unknown values. Read the [FAA Daily DOF limitations](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dailydof/).
- Wind comparisons use verified station positions and true runway headings. The 0.5 kt headwind tie band is a display rule. Gusts, direction ranges and missing headings have their own indicators. A favorable wind provides no evidence of runway availability. The budget separates taxi, trip, alternate and reserve inputs. The app does not compute runway performance or a weight-and-balance envelope.

## Verify or rebuild

Use the prebuilt server for normal use. To rebuild from source, use a current Node.js release meeting the engine requirement. Data verification also needs Python 3.11 or newer. From the project root, with the earlier server stopped, run the following commands.

```sh
npm ci
npm run check
npm test
npm run verify:data
npm run build
node scripts/control.mjs start
npm run verify:local
```

In a source-only checkout, tests that need the optional chart SQLite databases or generated Pages pack are skipped. The local verifier compares the running app to this folder's build and checks both loopback names. It makes no remote requests. To test a second copy, set `SKYFOIL_PORT=5390` for both the server and verifier. For live client editing use `npm run dev` on a free port 5386. The development server lacks the packaged server's startup integrity report.

The optional replay scripts in `scripts/` take local evidence directories as parameters. No provider credentials or private test captures are included.

## Maintain the data

Create a backup before replacing source data. Use a **new** ZIP name and a **new** recovery directory. Verify an archive's SHA-256 against a known copy separately. The embedded manifest checks for content mismatches and does not authenticate a source.

```sh
python3 tools/release.py pack --zip ../skyfoil-data.zip
python3 tools/release.py restore --zip ../skyfoil-data.zip --dest ../recovered
```

The data-only archive holds `app/cycles.json`, `app/sectional.json`, and `public/aero`, `public/terrain` and `public/sectional`. To roll back, replace those paths together in a separate copy of the matching source version, verify, rebuild and test on another port. Switch back to your usual origin after checking the recovery. Personal browser data and PDF files need separate backups.

For a new edition, work in a copy of the project. Verify all source dates before generating data. Use a new source cache for each release. The following example describes the included 2613 inputs. Older upstream releases may become unavailable.

```sh
python3 -m venv ../skyfoil-data-env
source ../skyfoil-data-env/bin/activate
python -m pip install 'shapely>=2.1' 'pyshp>=3' numpy requests
python tools/faa_data.py ../skyfoil-data-2613 --effective 2026-12-24 --dtpp 2613 --sua-date 2026-10-29
python tools/field_info.py ../skyfoil-data-2613 2613
python tools/routes.py ../skyfoil-routes 2613
python tools/release.py record --source 2613=../skyfoil-data-2613 --route-cache ../skyfoil-routes
python tools/release.py verify
```

Review source dates, count differences, missing and moved IDs, airway gaps, chart indexes and individual airports. Keep the separate Chart Supplement date lookup current. Only regenerate the manifest after reviewing intentional changes, then repeat the checks and build above. Restart the server to load a new build.

The [sectional build guide](tools/sectional/README.md) covers the independent VFR editions. `tools/base_tiles.py` builds the initial map subset. `tools/register_plates.py` uses NumPy, pypdf, pyproj and individually reviewed source PDFs to regenerate plan-view transforms. Review each crop, file digest and control point for every edition. The current nationwide visual registrations are in `app/checkpoint-data.json`. `tests/checkpoints.test.ts` covers both editions. The original Seattle TAC audit records are in `app/seattle.json`. `tools/verify_checkpoints.py` checks their GeoTIFF hashes, controls, anchors and published ID against both original FAA archives. The data-only ZIP excludes derivative reviews and private files. External PDFs and raw CIFP files are excluded from the app package.
