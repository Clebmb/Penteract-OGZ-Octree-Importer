# Test report

Every number below was printed by a run of this plugin's own code. Nothing here is estimated.

## The suite

```
npx vitest run tests/ogz-
Test Files  14 passed (14)
     Tests  70 passed (70)
```

| Test file | Phase | What it proves |
| --- | --- | --- |
| `tests/ogz-reader.test.ts` | OGZ02 | Header, variables, game identity, extras, MRU, entities, octree, lightmaps, PVS, blendmap; a bad field is named, not a crash |
| `tests/ogz-mesh.test.ts` | OGZ03 | Vertices from the edge spans, culling, water inset, chunking, a PNG preview |
| `tests/ogz-materials.test.ts` | OGZ04 | Volume, clip and flag bits to surfaces |
| `tests/ogz-textures.test.ts` | OGZ05 | Configs, `exec`, texture numbers to files, every missing path |
| `tests/ogz-environment.test.ts` | OGZ06 | Sky, fog, light, liquid colours, lightmaps counted and not faked |
| `tests/ogz-objects.test.ts` | OGZ07 | Every entity kind, unknown entities kept |
| `tests/ogz-models.test.ts` | OGZ08 | md2, md3, mdl, iqm, obj; skin; folder walk; missing paths |
| `tests/ogz-sounds.test.ts` | OGZ09 | `mapsound` table, sound entities, `mapmusic`, missing files |
| `tests/ogz-script.test.ts` | OGZ10 | The map config, every `exec`, trigger bits, untranslated lines |
| `tests/ogz-import.test.ts` | OGZ11 | Read → mesh → configs → textures → models → sounds → script → report; preview; archive across a reload |
| `tests/ogz-scale.test.ts` | OGZ12 | 1:1 for every world size, the 14-unit player |
| `tests/ogz-performance.test.ts` | OGZ13 | 4,096 cubes in one measured import; a face cap that stops a hostile file |
| `tests/ogz-versions.test.ts` | OGZ14 | Versions 9–33, a bare `.oct`, a fork's game name and entity extra bytes, refusals by number |
| `tests/ogz-real-maps.test.ts` | OGZ15 | Three real community maps, to the last byte |

## Real maps

Three maps written by the game itself, in `fixtures/real/`, imported with no game folder (so every texture is honestly
missing):

| Map | Version | World size | Cubes | Faces | Triangles | Chunks | Entities | Missing items | Bytes left | Time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `academy` — *The Academy*, by Nieb & makkE | 29 | 1024 | 23,367 | 22,990 | 39,755 | 578 | 132 | 44 | 0 | 302 ms |
| `complex` — *The Complex*, by Destroyer & Nieb | 29 | 1024 | 25,754 | 36,413 | 66,132 | 614 | 108 | 38 | 0 | 312 ms |
| `aard3c` | 29 | 4096 | 15,380 | 15,997 | 29,493 | 89 | 46 | 26 | 0 | 140 ms |

Entity kinds in those maps: `academy` 90 lights, 20 spawns, 16 pickups, 2 teleports, 2 destinations, 2 jumppads;
`complex` 78 lights, 18 pickups, 10 spawns, one teleport and its destination; `aard3c` 18 pickups, 15 lights, 7 spawns,
3 teleports and 3 destinations. Each map's PVS was read past and measured: `aard3c` alone has 518 PVS cells.

`leftover 0` on all three means the reader consumed every byte the file holds — the sections before the octree, the
octree itself, the lightmaps, the PVS and the blendmap all line up with the engine's writer.

Example maps are read the same way: `fixtures/example.ogz`, the 110-byte map from
`incoherency.co.uk/interest/sauer_map.html`, is a version-29 map with no geometry of consequence, and it is the case
that proves an empty map is not mistaken for a broken one.

## A measured import

`tests/ogz-performance.test.ts` builds a 4,096-cube map and imports it whole:

```
OGZ13: 4096 cubes, 3584 faces, 64 chunks in 92 ms
OGZ13: 4096 cubes, 3584 faces, 64 chunks in 122 ms
```

The test holds the import under five seconds rather than assuming it, and a map over the face cap stops with a sentence
instead of exhausting memory.

## Typecheck

`npx tsc --noEmit` reports no error in `plugins/ogz-importer/`. The repository-wide run still reports errors in
`plugins/unity-scene-importer/`, which is a separate plugin and is not touched by this work.
