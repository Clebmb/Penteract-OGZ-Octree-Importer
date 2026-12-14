# OGZ Octree Importer

This is an official Penteract plugin. It reads a `.ogz` octree map from Cube 2: Sauerbraten, Platinum ARTS Sandbox or any
other Cube 2 engine fork and imports it at the size the source game shows: **one map unit is one Penteract unit**,
the same 1:1 rule GMod maps follow.

## What it imports

- **Geometry**, to the last byte: solid cubes, empties, children, pushed corners (the twelve edge spans) and heightfield
  corners, meshed at true size, welded where the engine welds, culled only where the engine would cull.
- **Materials**: every face's texture number and its material bits — water, lava, glass, clip, noclip, death — become
  Penteract surfaces, with water and glass inset so they cannot z-fight with the wall behind them.
- **Textures**, resolved through the game's own configs (`data/`, `packages/`, the map's config), each one found by five
  prefixes and by stem, and each one that is not there reported with every path it was looked for under.
- **Sky, fog and light**: the skybox sides and cloud layer, the fog colour and distance, ambient and sky light, the sun
  and every light entity, and the water, lava and waterfall colours.
- **Entities**: light, spotlight, mapmodel, player start, sound, particles, teleport and its destination, jumppad,
  pickups and the rest, each as a typed object with all five attributes kept. An entity the importer does not model is
  kept too and listed by its name.
- **Models**: `.md2`, `.md3`, `.mdl`, `.iqm` and `.obj` from the map's packages, with skin, frame count and bounds, so a
  placement becomes an object of its real size.
- **Sounds and music**, from `mapsound` lines and the map's `mapmusic`.
- **CubeScript**: the map's own config and every `exec` it reaches, kept whole as text, its triggers translated to
  their engine names, and every other line listed with its file, line and the reason it was not translated.

Nothing is dropped in silence. Every texture, model, skin, sound, music track, skybox side and script line is either
imported or in one list with its full path — see [docs/WHAT-AN-IMPORT-KEEPS.md](docs/WHAT-AN-IMPORT-KEEPS.md).

## Install

1. Pack the plugin from the Penteract repository root:

   ```sh
   npm.cmd run plugin:pack -- plugins/ogz-importer/package
   ```

   The archive lands in `plugins/ogz-importer/dist/`.
2. In Penteract, open **Plugins → Discover → Add Plugin via Archive**, pick the zip, read the sheet and choose **Install**.
3. Open **Plugins → Installed → OGZ Octree Importer → Configure** and set the **game folder**: the folder that holds
   `data/` and `packages/`, for example `C:/Games/Sauerbraten`. The other settings are the preview size, whether to
   keep the map's CubeScript text, and whether to use the map's baked lightmaps.

The plugin installs, lists and keeps its settings. The import button is the one piece that still needs the host: see
**The button the host still has to open** at the end of this page. Nothing fails in silence, and the panel says what is
missing.

## Formats

| File | What it is |
| --- | --- |
| `.ogz` | A Cube 2 map: gzip-compressed octree, header, variables, extras, entities, lightmaps, PVS and blendmap. |
| `.oct` | The same map, uncompressed. |
| `.cfg` | The map's own config, and every `exec` it reaches, read as CubeScript text. |
| `.png`, `.jpg` | Textures and skybox sides, found through the game's own configs. |
| `.md2`, `.md3`, `.mdl`, `.iqm`, `.obj` | Map models, with the skin picture beside them. |

## Docs

- [docs/roadmap.md](docs/roadmap.md) points at the roadmap in the repository root: the sixteen phases and the state of
  each one.
- [docs/WHAT-AN-IMPORT-KEEPS.md](docs/WHAT-AN-IMPORT-KEEPS.md) lists everything an import keeps, and the full path of
  everything it does not.
- [docs/format.md](docs/format.md) records the byte layout of the `.ogz` file and every place the sources disagree.
- [docs/TEST-REPORT.md](docs/TEST-REPORT.md) is the test report: synthetic maps, the real `example.ogz` and three
  community maps.

## Where the code is

| File | What it owns |
| --- | --- |
| `src/reader.ts` | The whole file: gzip (or a bare `.oct`), header, variables, game identity, extras, MRU, entities, octree, lightmaps, PVS, blendmap, and a `leftover 0` check |
| `src/mesh.ts` | The octree to a chunked mesh with one index run per texture and material |
| `src/materials.ts` | Material bits to Penteract surfaces |
| `src/configs.ts`, `src/textures.ts` | The game's CubeScript configs, and texture numbers to real files |
| `src/environment.ts` | Sky, fog, light and the liquid colours |
| `src/objects.ts` | Entities to objects |
| `src/models.ts` | md2, md3, mdl, iqm, obj |
| `src/sounds.ts` | Sound table, map sounds and music |
| `src/script.ts` | The map's CubeScript, its triggers and its untranslated lines |
| `src/scale.ts` | The 1:1 scale and the source game's own player |
| `src/import.ts` | One call that runs all of it and returns one report |
| `src/archive.ts` | The archive of imports, in the browser's storage, so a reload and a restart find them |
| `src/preview.ts`, `src/png.ts` | A 320-pixel isometric preview of the mesh, with no dependency |

## Tests

`tests/ogz-*.test.ts` — synthetic maps built byte by byte, the real 110-byte `example.ogz`, and three real community
maps in `fixtures/real/`. 66 tests for the phases, plus the three real maps. See [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

## Package

`package/plugin.json` is the manifest, with the settings this plugin needs: the game folder, the preview size, whether
to keep the script text, and whether to use the map's baked lightmaps. `npm.cmd run plugin:pack -- plugins/ogz-importer/package`
writes the archive under `dist/`.

Reading a map and importing it are two halves of one job, and the second half needs a slot in the editor's own map
import dialog for the `.ogz` format: `PLUGIN_IMPORTER_FORMATS` is `["bsp"]`, so a plugin cannot yet name a map format the
host does not parse, and `PLUGIN_PANEL_ACTIONS` has no map-import action for a panel to offer. The reader, the report,
the preview and the archive are finished and tested; the button that runs them is the one piece the host has to open.

## Planned features

The roadmap has 16 phases and **15 are done (94%)**. The open one is a host gap, not a reader gap.

- **The import button (OGZ11, OGZ16).** Everything behind the button works: reading, meshing, textures, materials, models, sounds, script, report, preview and the archive. The editor's map dialog accepts only the map formats Penteract itself parses (`PLUGIN_IMPORTER_FORMATS` is `["bsp"]`), and a panel's actions are a closed list with no map-import action. That work belongs to the editor, and it needs one more slot there before the button can appear.
- **The wizard around it.** The same slot brings the dialog the roadmap asks for: a game folder, the maps it holds, and what each map will lose, all shown before an import starts.
- **Baked light.** The map's own lightmaps are read and counted today. The setting that uses them exists and defaults to off, so a map's baked light is a choice you make, not a surprise.

## Test data

The tests live in Penteract's tree (`tests/ogz-*.test.ts`), because they drive the editor's map path. The real maps
they read are not copied here: three community maps and the example map are other people's work, and whether they may
be redistributed is not settled. `fixtures/real/SOURCES.md` in the Penteract tree names each map, its author and where
it came from.
