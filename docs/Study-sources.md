# Study sources in Skyfoil 1.2

[Start Skyfoil](../README.md) · [Web edition](GitHub-Pages.md) · [Local app](http://localhost:5386/)

**For personal study only.** Check current official publications and services. Skyfoil cannot establish a runway assignment, clearance, airspace activity, obstacle clearance or the absence of restrictions. This release opens no accounts, makes no telephone calls and files no flight plan.

## What works with the standard installation

| Open | What happens on request | Limits |
| --- | --- | --- |
| [0S9 Weather](http://localhost:5386/?airport=0S9&tab=Weather) | Observations and forecasts come from the [Aviation Weather Center](https://aviationweather.gov/data/api/). A verified K0S9 observation is labeled with its reporting ID. | The local AWOS listing, METAR and TAF are separate. Missing coverage stays visible. |
| [KSEA Weather](http://localhost:5386/?airport=KSEA&tab=Weather) → **D-ATIS** → **Check public D-ATIS** | The local server reads a single KSEA slot from the [ATIS Relay public trial](https://atisrelay.com/developers/mcp). | Service and limits can change. The response can be combined, arrival or departure. A slot does not imply coverage of the others. |
| [KPAE Weather](http://localhost:5386/?airport=KPAE&tab=Weather) | Shows the voice frequency and verification links. | The [station page](https://atisrelay.com/airports/KPAE) does not establish licensed ATIS transcription coverage. |
| [KPAE Charts](http://localhost:5386/?airport=KPAE&tab=Charts) | The selected [FAA terminal PDF](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/) is requested by cycle and filename. | Only [reviewed plan views](GitHub-Pages.md#plates) are eligible for placement. |
| **FPL → Profile** | Reads [Mapterhorn](https://mapterhorn.com/attribution) elevation tiles for the requested area. Tile IDs reveal the area. | A cell maximum is limited by source resolution. Missing spans appear as gaps. The separate input altitude remains the reference for terrain comparisons. |
| **Profile → Obstacles → Load obstacles** | The local server reads the national [FAA Daily DOF](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dailydof/). | The route stays on the computer for this check. See the separate limits below. |
| **Flights → NOTAM notebook**, **SUA → Open schedule file** | User-selected files are parsed in the browser. | The notebook stores selected records locally. A schedule is held in memory. Neither grants live coverage. |

For other network activity, including weather layers and maps, see [Data, network and limits](../README.md#data-network-and-limits).

## Optional server settings

Use only feeds you are authorized to access, display and, where applicable, store in a local study summary. Review the provider's current terms before enabling a service. Some checks may count against a paid allowance.

Set the following variables in the **server process environment**. Start the prebuilt server from the project root with `node runtime/server.js`, or restart a background server with `node scripts/control.mjs stop` followed by `node scripts/control.mjs start` in that environment. Double-click launchers may have a different environment. The server does not load a `.env` file automatically.

| Setting | Purpose |
| --- | --- |
| `SKYFOIL_SUA_USER` and `SKYFOIL_SUA_PASSWORD` | A registered [FAA SUA/GW](https://sua.faa.gov/ops/docs/suagwDataFmt.html) login for **Check SUA/GW**. |
| `SKYFOIL_NOTAM_FILE` | Absolute path to an authorized, regularly refreshed query or regional export in the format below. Takes priority over the HTTP adapter. |
| `SKYFOIL_NOTAM_URL` | Full URL of an authorized HTTPS adapter implementing the exact request and response below. No user information, query string, fragment or redirect. |
| `SKYFOIL_NOTAM_TOKEN` | Optional bearer token sent only to that HTTPS adapter. |
| `SKYFOIL_ATISRELAY_KEY` | Enables **Check keyed feed** at KSEA via [ATIS Relay](https://atisrelay.com/api_docs). |
| `SKYFOIL_ATIS_TRANSCRIPTS=1` | With that key, enables an explicit read-only check at KPAE. Use only with transcript display rights. |
| `SKYFOIL_ATIS_NOTAMS=1` | With an appropriately licensed key, enables limited airport queries when neither a file nor an adapter is configured. |

Keep credentials out of the project, browser, links, shell history, ZIP files and any `VITE_` variables. Use a trusted local process environment. A configured server can be used by processes on the same machine. Do not expose it through a remote proxy, public tunnel or LAN. Same-origin requests to `/api/study/*` require `X-Skyfoil-Study: 1`. The local browser checks are additional safeguards. They do not authenticate other local processes.

## Time and provenance

**Weather.** Skyfoil separates download time, observation time, forecast issue time, forecast validity and the planned UTC. The local limits are 20 minutes since the last successful feed retrieval and less than 90 minutes since the observation. A future observation is excluded. The facility ID is tried first, then a supported K-prefixed alias. A METAR must be under 5 NM from the field. A TAF alias also requires a verified position. A nearby report keeps its original identity. These are app rules. See [AWC data help](https://aviationweather.gov/help/data/).

**Broadcasts.** [Data: ATIS Relay](https://atisrelay.com/) · **NOT FOR OPERATIONAL USE**. Read the [provider terms](https://atisrelay.com/terms) and [API conditions](https://atisrelay.com/api_docs). The public button makes one fixed `get_datis` call for KSEA over direct HTTPS to the provider's read-only MCP service. There is no chatbot, route submission, account login or model call. A successful result may be reused locally for two minutes with the original reception time. Keyed checks use `/api/atis_relay_airport`. This endpoint does not initiate a dial. The app does not fetch audio.

The original text, information code, source time and local receipt time remain separate. A printed issue time is associated with a nearby UTC day using the source timestamp. Incomplete or inconsistent fields require review. Skyfoil flags a report locally at 60 minutes and holds it in tab memory for up to six hours. It does not archive broadcasts. A failed refresh can leave a labeled previous result. The KPAE transcript check requires a ready response, identified ATIS, source time and original broadcast time. Quality is labeled unknown when omitted. Verify voice reports on frequency. No broadcast is generated from a METAR.

**Special use airspace.** The app retains the published airspace text. [FAA SUA/GW](https://sua.faa.gov/ops/docs/suagwDataFmt.html) serves registered users. Skyfoil accepts the original non-MTR `n24sua` format with both disclaimers, request and generation stamps, count and ten-field rows. The FAA endpoint requires the credentials in an HTTPS query. Avoid logging upstream URLs. The browser receives the schedule without those credentials. You can also open an authorized text file locally.

The comparison uses matching type and area name, each estimated entry and exit and the 24 hours from generation. A schedule at least five minutes old is marked stale locally. Neither an overlap nor an absent row establishes activity. Check subareas, vertical references, published exceptions, [current changes](https://notams.aim.faa.gov/notamSearch/) and the controlling agency. See the [FAA AIM on special use airspace](https://www.faa.gov/air_traffic/publications/aim_html/chap3_section_4.html).

## NOTAM queries

Open **NOTAMs** at an airport, **Route NOTAMs** in FPL or the corresponding draft in **Flights**. **Query details** shows the exact request before any transfer. **Check configured source** starts one local check. [FAA NMS access](https://www.faa.gov/about/initiatives/notam/faqs) has a separate approval process. Skyfoil ships without credentials. The following interface is a Skyfoil adapter contract. An NMS portal URL or a raw upstream access token alone will not implement it.

### Request

The local client sends `POST /api/study/notams` with `Content-Type: application/json`. An enabled adapter receives the validated object below. The example is a historical software test.

```json
{
  "from": 1797800400000,
  "to": 1797801089730,
  "departure": "KPAE",
  "destination": "0S9",
  "alternate": "KSEA",
  "buffer": 20,
  "route": [
    [
      -122.282094,
      47.907318
    ],
    [
      -122.810639,
      48.053806
    ]
  ]
}
```

- `from` and `to` are UTC milliseconds since the Unix epoch. The window must have positive duration up to 31 days. The arrival estimate rounds up to a millisecond. Match the numerical scope exactly, including all route coordinates.
- An airport request has one point, a departure ID, a 1 NM buffer and six hours beginning at the current UTC hour. A route uses the entered departure through estimated arrival. The active plan uses 20 NM per side. A draft uses its own buffer and optional alternate ID. Changing a draft leaves the active plan alone.
- The route is an ordered array of WGS84 `[longitude, latitude]` pairs, up to 75 points, within longitude −132 to −59 and latitude 20 to 53. Departure and destination must be airports. An alternate is a separate airport lookup. No route leg to the alternate is inferred. Buffer limits are 1–100 NM per side.
- Include applicable locations, areas and changes throughout the window. Preserve identifiers, replacements and cancellations. The request omits notes, draft titles, aircraft names and private point names. The coordinates and times may still be sensitive.

### Response

Return a UTF-8 GeoJSON FeatureCollection up to 2 MiB, at most 300 features, with no custom CRS. The serialized feature array must fit in 2,000,000 characters. The sample is deliberately incomplete. Its timestamp is historical. It cannot produce a current result.

```json
{
  "type": "FeatureCollection",
  "coverage": {
    "source": "Training fixture",
    "generated": 1797795000000,
    "complete": false,
    "truncated": false,
    "total": 1,
    "query": {"from":1797800400000,"to":1797801089730,"departure":"KPAE","destination":"0S9","alternate":"KSEA","buffer":20,"route":[[-122.282094,47.907318],[-122.810639,48.053806]]}
  },
  "features": [
    {
      "type": "Feature",
      "geometry": null,
      "properties": {
        "coreNOTAMData": {
          "notam": {
            "id": "training-001",
            "number": "TEST001",
            "type": "N",
            "icaoLocation": "KPAE",
            "keyword": "AD",
            "issued": "2026-12-20T19:00:00Z",
            "effectiveStart": "2026-12-20T20:00:00Z",
            "effectiveEnd": "2026-12-20T22:00:00Z",
            "text": "AD TRAINING EXAMPLE ONLY"
          }
        }
      }
    }
  ]
}
```

The response must echo the request as `coverage.query`. A file may instead declare `coverage.region` as `CONUS` with `coverage.from` and `coverage.to` covering the entire query, in UTC milliseconds. A partial regional export must not claim completeness. A scoped export is preferable for a small file. When both forms are present they must agree. Use the original generation time, never the copy or download time.

- The required fields inside `properties.coreNOTAMData.notam` are `id`, `number`, `type`, `issued` and `text`. Use ISO timestamps with a zone for record fields. Preserve `lastUpdated` when available. Types `N`, `R` and `C` identify new, replacement and cancellation records. For an explicit link include `replacesId` or `cancelsId` referencing the original record ID. A unique same-station number reference can also be reviewed. Ambiguity, an estimated end or a complex schedule requires verification.
- Use `icaoLocation` or `location` when available. Point, line, polygon, multipart and collection geometries are assessed horizontally. A missing geometry may use an explicit airport reference for an airport facility. The local assessment distinguishes matches, exclusions and review items. Inspect retained fields and shapes before interpreting a match. Text matching for runway ends and procedures can miss references.
- A scoped zero requires a valid, matching, fresh, error-free response with `complete: true`, `truncated: false`, `total: 0`, no outstanding page and an empty feature array. The local age limit is under ten minutes from generation. A failed refresh, failed clock check, malformed record, stale page, changed scope or lost connection prevents a complete result. The provider is responsible for the truth of its coverage declaration.
- The latest response and up to three earlier adapter responses stay in tab memory. Inspect changes and previous source records in the open query. A missing item in a later response does not establish cancellation. **Clear query history** clears temporary query results. A saved study summary can retain excerpts and timing from a non-Relay response. The notebook, saved summaries and backups are separate copies.

**Optional station-only mode.** [Data: ATIS Relay](https://atisrelay.com/) · **NOT FOR OPERATIONAL USE**. The [licensed NOTAM endpoint](https://atisrelay.com/api_docs) is a limited fallback. It requests up to three distinct supported K-prefixed four-character station IDs with `active=false`. It never converts 0S9 to a NOTAM identifier inferred from a weather alias. It sends no corridor coordinates. It cannot confirm route completeness. Temporary results expire after one hour and are excluded from saved reports and query history. Review the original NOTAM service in all cases.

See the [wire checks](../app/noticeFeed.ts), [parser](../app/notamFile.ts), [server handlers](../study-api.ts) and [contract tests](../tests/notice-coverage.test.ts).

## Terrain and obstacle review

The terrain scan reads 512 × 512 elevation tiles at the selected zoom. Longer or wider requests can lower zoom to stay inside the local tile budget. The graph retains the largest scanned height in each slice and marks missing sections. The 257-point trace remains available for comparison. A wider swath may include edge cells. Terrain pixels are measurements at one resolution. Neither sub-cell peaks nor all structures are represented.

The obstacle check posts ordered coordinates and the 0–5 NM half-width to the local server. The national [FAA ZIP](https://aeronav.faa.gov/Obst_Data/DAILY_DOF_CSV.ZIP) is reused in server memory for up to 30 minutes. The UI distinguishes its HTTP modification time from local retrieval. The 36-hour age flag is a local rule. It cannot establish the survey date of each object. The search includes known horizontal tolerances and reports unverified records and accuracy codes. See [FAA file specifications](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/DailyDOF/media/DDOF_README_05-21-2026.pdf). Hits are counted by leg and up to 1,000 are returned in height order. Missing data, omitted structures, positional errors and time delays can change the result.
