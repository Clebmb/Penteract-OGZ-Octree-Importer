# What an import keeps, and what it loses

The rule for this plugin: everything a map carries is either imported, or listed with its full path and the reason.
This page is the complete list, so a missing texture is never a surprise and a dropped script line is never silent.

## Kept

| What the map carries | Where it goes | Notes |
| --- | --- | --- |
| Solid, empty and children cubes | Mesh, chunked | One map unit is one Penteract unit |
| Pushed corners (twelve edge spans) | Mesh vertices | `edgeget()` semantics, integer units |
| Heightfield corners | Mesh | The 12 edge spans are the heightfield; the roadmap's `vdelta` does not exist and is noted in `docs/format.md` |
| Six texture numbers per face | Material per group | 16-bit ids, both under-32 and 32+ block encodings |
| Material bits: volume, clip, flags | Penteract surfaces | Water, lava, glass, clip, noclip, death |
| Texture slot layers, scale, rotation, scroll, alpha, colour | Reported per texture id | Read and reported; a shader is not run |
| Lights, spotlights | Objects with colour and radius | Their attributes are kept whole |
| Map models | Objects with the model's real bounds | md2, md3, mdl, iqm, obj, with skin |
| Player starts | Spawn objects | With the map's own yaw |
| Teleports and destinations, jumppads | Objects, paired by tag | |
| Item pickups (i-* entities) | Objects of their own kind | Fifteen item types named by the engine |
| Sounds and music | Sound objects and a music track | `mapsound` table in load order, `mapmusic` from the variable or the map's config |
| Skybox, cloud layer, sky yaw and spin | Environment | All six faces resolved by name |
| Fog colour and distance, water, lava and waterfall colour | Environment | The map's own values, not a preset |
| Ambient, sky light, sun angle and sunlight | Environment | |
| The map's CubeScript | Kept whole as text | Its own config and every `exec` it reaches |
| Triggers | Named trigger list | `TRIG_*` bits decoded, including evaluated types like `2 + 16` |
| The game identity, version, world size, PVS, blendmap | The report | Nothing is guessed from a filename |

## Listed, never dropped

| What | Where it appears | Why |
| --- | --- | --- |
| A texture number no config names | `missing`, category `texture` | The map is not drawn with a substitute colour in silence |
| A texture a config names but the folder does not have | `missing`, with every prefix tried | |
| A map model folder that is not there, or a skin that is not there | `missing`, with every prefix tried | The engine looks one folder up; the report says both |
| A sound or music file that is not there | `missing` | |
| A skybox side that is not there | `missing`, by side (`ft`, `bk`, …) | |
| An `exec` that is not there | `missing` and `script.missingExecs` | |
| A CubeScript line that is not translated | `script.untranslated`, with file, line and reason | |
| An entity type this importer does not model | `objects.unknown`, with its count and attributes kept | |
| Baked lightmaps | The report, as a count | They are read past, not applied: the map's own baked light is not used (the `bakeLightmaps` setting can change that later) |
| An unknown material volume | `missing`, by number | |

## What a map does not carry

- **Shaders.** Cube 2's GLSL is not run. The slot parameters are read and reported; the surface is drawn with its
  texture, not with a shader.
- **Physics and game logic of the fork.** Doors, elevators and platforms that a fork implements in code are objects and
  script lines here; the script is kept, not executed.
- **Baked light.** The lightmaps are measured and skipped, and the report says how many there were.
- **The engine's own assets.** The sky default, the missing-texture default and `textures/notexture` belong to the game
  folder; a map that names them gets them only when the folder is there.
