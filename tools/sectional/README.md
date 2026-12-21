# Wide VFR Sectional views

Skyfoil reads prebuilt WebP tiles from `public/sectional/<effective-date>`. The app needs no geographic tools or original rasters at runtime. The map is a study aid. Small type and features are lost in reduction. The national mosaic, online chart imagery, and airport data may come from different editions.

## Rebuild an edition

Use a C++17 compiler with libtiff and libwebp development files, curl, Python 3.11 or newer with pyshp 3 and Shapely 2.1 or newer, and Node.js. On an Apple silicon Mac with Homebrew, the default library paths are supported. Use the project’s setup instructions for the Python environment. Allow about 3.5 GB of scratch space per release.

From the project root, choose a published date on the [FAA VFR raster charts page](https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/). For example, to recreate the December 24, 2026 release while it is still available, run the following command.

```sh
python tools/sectional/build.py 2026-12-24 ../skyfoil-sectionals
```

The builder fetches 37 FAA GeoTIFF archives and the 1:5,000,000 [2025 US Census state boundaries](https://www.census.gov/geographies/mapping-files/2025/geo/carto-boundary-file.html). To reuse these downloads, pass `--offline --archives path/to/official-zips --states path/to/cb_2025_us_state_5m.zip` and use a fresh output directory. The builder checks each chart’s embedded dates, raster layout and projection. The unchanged raw charts are outside the app.

1. `project.cpp` reads each NAD83 Lambert conformal conic GeoTIFF, averages its palette colors and samples a common Web Mercator grid. The Northwest Angle uses a separate registration from printed grid ticks on the Twin Cities inset.
2. `footprints.py` builds geographic cutlines from the sheet grid, removes insets and marginal text, and crops the mosaic around the contiguous states with a margin. It checks state coverage including DC.
3. `atlas.cpp` assembles the sheets before reducing and tiling. Each level uses 512-pixel tiles covering ordinary XYZ cells at logical levels 3 through 7. The builder checks every facility position in both bundled catalogs at every level. It decodes each WebP and checks its dimensions and transparency against the mosaic.
4. Review the sheet borders, Northwest Angle grid, southern Arizona, Maine, Great Lakes, California coast and Gulf insets. Check alignment at known airports and compare the cutlines with the new sheets before installing. Passing the geometry checks alone cannot establish chart currency or accuracy.

To install the reviewed example, use the first effective date and the first day of the next edition. The program checks that the dates follow existing editions without gaps or overlaps. Review the changed tiles and index before recording the updated release manifest. The manifest tools require Python 3.11 or later.

```sh
node tools/sectional/install.mjs ../skyfoil-sectionals/2026-12-24/tiles 2026-12-24 2027-02-18
python3 tools/release.py record
npm run verify:data
npm run check
npm test
npm run build
```

Restart the local server after rebuilding and check [the nationwide map](http://localhost:5386/?us=1&chart=sectional). Try the Labels control, zoom from the whole country to an airport, and press U to return. Verify that the local date badge changes at 09:01 UTC on the effective date. The online detail and Lens are served independently. The app continues to flag the most recent local mosaic after it expires.
