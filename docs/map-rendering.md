# Map rendering — smoothness, the default view, and the metro sweep

Canvas2D only (no WebGL). Code: `src/ui/mapScene.ts` (the picture), `src/ui/PlaceViews.tsx` (the Map node), `src/nms/render.ts` (`renderChunk`, `layoutLabelsSteps`),
`src/nms/tiles.ts` + `tileBuild.ts` + `tileWorker.ts` (tile queue and decoding), `src/nms/transit.ts` (metro lines).

## 1. Smoothness and data speed

**What was measured (before).** Headless Chromium, software compositing, DPR 2, 960×640 at z11 Taipei. The JavaScript of a drag is a few ms (CPU profile: ~86 ms of `drawImage`
in 2.5 s, everything else native). The main thread was blocked in the compositor **`Commit`** (1.6 s of 1.77 s): the map was two ~18 MB canvases (ground, names), and every refill of
their margin copied the ground onto itself and redrew the names, so both bitmaps went to the compositor (50–105 ms a commit). The frames were **raster/commit-bound, not JS-bound**.
A second finding: the compositor charges a fixed ~0.2 ms *per canvas per frame* (40 canvases → 8.5 ms in every frame of a drag, 0.3 ms with them hidden), and software commit is
~12 ms per 1 MB bitmap.

**What changed.**
- The picture is a grid of 256 px **chunks** (one canvas each, ground + names + metro + place border together). A drag moves one layer by `translate3d` and draws only the chunks that
  enter (nearest the middle first, ≤ 5 ms a frame). Nothing is copied, nothing big is uploaded.
- **Zoom** builds a new layer for the new zoom; the old one stays under it, scaled by CSS (animated by the compositor, 150 ms), and goes when the new one covers the window. A burst of
  wheel steps draws nothing until the view has rested 90 ms (it would be thrown away); empty layers are dropped.
- **Reduced resolution only while moving**: chunks drawn during a drag or a zoom burst use 1 px per CSS px (a quarter of the bytes); the moment the view rests (90 ms) they are drawn
  again at full resolution, two chunks a frame. At rest nothing differs from before.
- **Names** are laid out in slices (`layoutLabelsSteps` is a generator, ≤ 4 ms a frame), only when the view has been still, never during a drag, and only chunks whose names changed are
  drawn again (a signature per chunk).
- **Data**: the tile queue is ordered by distance from the view centre (it was last-in-first-out), 10 in flight; MVT decoding + `buildTile` run in an inline Web Worker
  (`tileWorker.ts`, falls back to the main thread where there is none), so a tile that arrives mid-drag costs the page only the hand-over.
- `window.__nmsPerf` now records every unit of drawing work (ground batch, layout slice, names batch); `__nmsPerfTag` says which.

| phase | before (avg / p50 / p95 / max) | after, 3 runs (avg / p50 / p95 / max) |
|---|---|---|
| drag | 23.5–24.4 / 16.7 / 66.7–83.3 / 100–116.6 ms | 17.4–17.9 / 16.7 / 16.8–33.3 / 33.4 ms |
| zoom | 17.3–17.5 / 16.7 / 16.8 / 83–100 ms | 16.7–16.9 / 16.7 / 16.8 / 33.4 ms |
| longest paint call | 81 ms (drag), 37 ms (zoom) | 21 ms (drag), 26.5 ms (zoom) |

JS-bound vs raster-bound after the change: the remaining 33 ms frames are single compositor commits of freshly drawn chunks; the JS of a frame is 1–7 ms.

## 2. Default view is centred on the locator pin

`MapView` used the *bounding box centre* for places with an outline or a line (roads, areas), so the pin of a road sat at the edge of the view. The view now opens on
`place.lat/lon` for every kind of place; the fit zoom is computed for the place's box mirrored about the pin (`homeZoom`), so a place still fits (a place whose pin is the middle
of its box fits exactly as before). Checked by screenshot and by measuring the locator against the map box (480, 320 of 960×640) for `台北市忠孝東路`, `Jakarta`,
`Zhongxiao E Rd, Taipei`, `台北車站`.

## 3. Borders when zoomed in

The border of a place (accent colour) is smooth at every zoom (z19 checked): corners between long segments are rounded through the middle of each segment (`tracePlace`),
nothing is thinned that a pixel could show. What is angular at z19 is the *underlying OpenStreetMap tile geometry* (z14 data drawn 32× bigger) — a data-precision limit that was
there before and was left as it is (no change at rest).

## 4. Metro sweep

`node scripts/metro-sweep.mjs list | fetch [minutes] | status` (network, resumable) → `qa-tools/metro` (system list from Wikidata's rapid transit systems, the list behind
Wikipedia's "List of metro systems"; one gzipped fixture of route geometry per system). `WRITE_REPORT=1 npx vitest run src/nms/metro.sweep.test.ts` (offline) runs every fixture
through the real `readRoutes → segmentsOf → drawTransit` at zoom 8–18 and writes `docs/metro-sweep.md` (system → lines → status).
Overpass is flaky here, so the fetch is resumable and the check never touches the network.

**Defects found and fixed in `transit.ts`:**
1. Platforms and stops listed in a route relation were drawn as track (19 294 such ways in the 119 fixtures fetched) → only track members are kept.
2. A `null` point in a member's geometry would throw → such points are dropped.
3. Operator colours given as CSS names outside a 35-name list (`darkorange`, `lightgrey`, `rgb()`, `#rgba`) were replaced with a made-up hue → every CSS colour is kept.

**Coverage (honest):** see the top of `docs/metro-sweep.md`. Systems the sweep has not fetched yet are listed as "not fetched yet", not as passing; run `fetch` again to complete the set.
Systems whose position has no subway/light-rail/monorail route in OpenStreetMap are listed as such (a data gap — tram or heavy-rail networks, planned systems — not a rendering result).
