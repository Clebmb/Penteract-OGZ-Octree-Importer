# The `.ogz` map format, from the engine sources

Written 2026-12-14 for OGZ01. Every number here comes from the Cube 2 sources, not from a summary:

| File | Where it came from |
| --- | --- |
| `worldio.cpp` | <https://raw.githubusercontent.com/embeddedc/sauerbraten/master/src/engine/worldio.cpp> (SVN mirror of the Sauerbraten repository) |
| `world.h` | `src/engine/world.h` — `MAPVERSION 33`, `octaheader`, `compatheader` |
| `octa.h` | `src/engine/octa.h` — `struct cube`, edge macros, `OCTSAV_*` order |
| `octa.cpp` | `src/engine/octa.cpp` — `genfaceverts`, `edgeget`, material rules |
| `lightmap.h`, `pvs.cpp`, `blend.cpp` | lightmap size, PVS and blendmap sections |
| `src/shared/ents.h` | `struct entity`, quoted in `worldio.cpp`'s own loader |
| `fpsgame/entities.cpp` | `extraentinfosize()`, entity types for the `fps` game |

An `.ogz` is one gzip stream. Inside it is a bare `.oct`: the same bytes without gzip. The reader
accepts both (OGZ14). Every multi-byte value is little-endian.

## 1. Header

`load_world()` reads **7 ints first**, then branches on the version:

```cpp
octaheader hdr;
if(f->read(&hdr, 7*sizeof(int)) != 7*sizeof(int)) ... // magic, version, headersize, worldsize,
                                                      // numents, numpvs, lightmaps
lilswap(&hdr.version, 6);
if(hdr.version>MAPVERSION) ... "requires a newer version"
if(hdr.version <= 28)  f->read(&chdr.lightprecision, sizeof(chdr) - 7*sizeof(int));
else { int extra = 0; if(hdr.version <= 29) extra++;
       f->read(&hdr.blendmap, sizeof(hdr) - (7+extra)*sizeof(int)); }
```

| Offset | Size | Field | Notes |
| --- | --- | --- | --- |
| 0 | 4 | `magic` | `"OCTA"` |
| 4 | 4 | `version` | 11…33 read here; >33 is refused by name |
| 8 | 4 | `headersize` | 36 for every version since 12; not used for sizing |
| 12 | 4 | `worldsize` | a power of two, the edge of the whole map in cube units |
| 16 | 4 | `numents` | entities, each 24 bytes (see §6) |
| 20 | 4 | `numpvs` | PVS view cells |
| 24 | 4 | `lightmaps` | packed lightmap pages |
| 28 | * | version tail | see below |

Version tail:

* **version ≤ 28** — the rest of `compatheader`, 168 bytes: `lightprecision`, `lighterror`,
  `lightlod` (3 ints), `ambient` (u8), `watercolour` (3 u8), `blendmap` (u8), `lerpangle`,
  `lerpsubdiv`, `lerpsubdivsize` (3 u8), `bumperror` (u8), `skylight`, `lavacolour`,
  `waterfallcolour` (3×3 u8), `reserved[10]`, `maptitle[128]`. `numvars = 0` and the variables
  section is empty: the old header carried the map's settings instead.
* **version 29** — `blendmap` (int), `numvars` (int). No `numvslots`: it is 0 for this version.
* **version ≥ 30** — `blendmap`, `numvars`, `numvslots` (3 ints).

> **Correction 1.** The roadmap says `blendmap`, `numvars`, `numvslots` are header fields for every
> version. Only version 30 and later carry `numvslots`; 29 carries two ints; 28 and older carry
> the 168-byte compatibility tail instead.

## 2. Variables (`numvars` entries)

```cpp
int type = f->getchar(), ilen = f->getlil<ushort>();
f->read(name, min(ilen, MAXSTRLEN-1)); ... f->seek(ilen - (MAXSTRLEN-1)) // if longer
switch(type) { case ID_VAR: f->getlil<int>(); case ID_FVAR: f->getlil<float>();
               case ID_SVAR: slen = f->getlil<ushort>(); read(slen); }
```

`ID_VAR = 0`, `ID_FVAR = 1`, `ID_SVAR = 2`. Each entry is: `u8` type, `u16` name length, the
name, then `i32` / `f32` / (`u16` length + bytes). The name and the string value are *not*
NUL-terminated. A name the engine does not know is still consumed, so the reader must read every
entry and then decide what it recognises.

The engine's own variables that a map uses: `skybox`, `cloudlayer`, `cloudlayercolor`,
`sunlight`, `sunlightcolor`, `skylight`, `ambient`, `fog`, `fogcolour`, `fogdensity`, `maptitle`,
`mapmusic`, `watercolour`, `lavacolour`, `waterfallcolour`, `airaccel`, `gravity`, `fullbright`,
`lightprecision`. Unknown variables are kept in the import report.

## 3. Game identity and extras (version ≥ 16)

```cpp
int len = f->getchar();
f->read(gametype, len+1);                       // the name, then one more byte
eif = f->getlil<ushort>();                      // extra entry info size, per entity
extrasize = f->getlil<ushort>();
f->read(extras.pad(extrasize), extrasize);
```

So: `u8` length, the name, **one extra byte** (the engine writes the NUL terminator, and reads
`len+1` bytes), then `u16` entity-extra size, `u16` extras length, then the extras bytes. The
game name is `fps` for Sauerbraten, `sandbox` for Platinum Arts Sandbox and something else for
other forks. The reader keeps it and never rejects a map for it.

> **Correction 2.** The roadmap calls this section “`u8` length, the string, a zero byte” and puts
> the extras length at version 25. The extras block starts at **version 16**, together with the
> game name, and `eif` (the per-entity extra size) comes *before* the extras length.

## 4. Texture MRU

```cpp
if(hdr.version<14) { uchar oldtl[256]; f->read(oldtl, sizeof(oldtl)); }
else { ushort nummru = f->getlil<ushort>(); loopi(nummru) f->getlil<ushort>(); }
```

Versions below 14 store 256 single-byte texture ids; every later version stores a `u16` count and
that many `u16` ids. The list is only a hint for the editor's texture picker: **texture names do
not come from the map**. They come from the game folder's configs (§9).

## 5. Vertices, edges and the cube

```cpp
struct cube { cube *children; cubeext *ext; uchar edges[12]; ushort texture[6]; ushort material;
              uchar merged; uchar escaped; };
```

* `texture[6]` is one texture index per face, ordered **−x, +x, −y, +y, −z, +z**.
  `enum { O_LEFT, O_RIGHT, O_BACK, O_FRONT, O_BOTTOM, O_TOP }`, and `dimension(orient) =
  orient>>1`, `dimcoord(orient) = orient&1`.
* `edges[12]`: each byte holds two 4-bit spans (`edgemake(a,b) = b<<4|a`), a start and an end in
  the range 0…8. Twelve edges, four per axis. `cubeedge(c,d,x,y) = edges[(d<<2)+(y<<1)+x]`.
* Empty is `faces[0] == 0`; entirely solid is all 24 nibbles at 8 (`F_SOLID = 0x80808080`).

A face's four corners come from three edge bytes each, exactly as `genfaceverts` does it:

```
v[n].x = edgeget(edges[z*2 + y], x)      // cubeedge(c, 0, y, z)
v[n].y = edgeget(edges[4 + x*2 + z], y)  // cubeedge(c, 1, z, x)
v[n].z = edgeget(edges[8 + y*2 + x], z)  // cubeedge(c, 2, x, y)
```

with `edgeget(edge, coord) = coord ? edge>>4 : edge&0xF`, and the corner flags of each face given
by `fv[6][4]` in `octa.cpp`:

| Face | Orientation | Corner flags (x,y,z) in vertex order |
| --- | --- | --- |
| 0 | −x | (0,1,1) (0,1,0) (0,0,0) (0,0,1) |
| 1 | +x | (1,1,1) (1,0,1) (1,0,0) (1,1,0) |
| 2 | −y | (1,0,1) (0,0,1) (0,0,0) (1,0,0) |
| 3 | +y | (0,1,0) (0,1,1) (1,1,1) (1,1,0) |
| 4 | −z | (0,0,0) (0,1,0) (1,1,0) (1,0,0) |
| 5 | +z | (0,0,1) (1,0,1) (1,1,1) (0,1,1) |

The nibbles are positions in 0…8 within the cube, so the geometry is exact on a 1/8 grid; there
are no floats in the file for geometry at all.

## 6. Entities

```cpp
struct entity { vec o; short attr1, attr2, attr3, attr4, attr5; uchar type; uchar reserved; };
```

24 bytes per entity: three `f32` (12), five `i16` (10), two `u8` (2). `vec` is three floats.
After each record the engine reads `eif` extra bytes; `fpsgame`'s `extraentinfosize()` returns
**0**, so Sauerbraten maps have no extra bytes, but a fork can declare them and the reader must
skip exactly `eif` per entity.

Types (`src/shared/ents.h`): `ET_EMPTY 0`, `ET_LIGHT 1`, `ET_MAPMODEL 2`, `ET_PLAYERSTART 3`,
`ET_ENVMAP 4`, `ET_PARTICLES 5`, `ET_SOUND 6`, `ET_SPOTLIGHT 7`, `ET_GAMESPECIFIC 8` and up for
the game's own entities (`ET_TRIGGER`, `ET_PUSH_TRIGGER`, `ET_TELEPORT`, `ET_JUMPPAD`, `ET_LADDER`
in `fpsgame`). Attributes for the `fps` game: light is radius/intensity/colour, mapmodel is
angle/index/pitch/roll/scale, playerstart is angle/team, sound is the sound index and radius.

> **Correction 3.** The roadmap says an entity is `u16` length + a string, then a `u16` position
> and attribute string for version 33. That is the Cube 1 layout. Cube 2 stores **fixed 24-byte
> records** (`f->read(&e, sizeof(entity))`), for every version, followed by `eif` game bytes.

## 7. Octree

```cpp
worldroot = loadchildren(f, ivec(0,0,0), hdr.worldsize>>1, failed);

void loadc(...) {
    int octsav = f->getchar();
    switch(octsav&0x7) {
        case OCTSAV_CHILDREN: c.children = loadchildren(f, co, size>>1, failed); return;
        case OCTSAV_LODCUBE: haschildren = true; break;
        case OCTSAV_EMPTY:  emptyfaces(c); break;
        case OCTSAV_SOLID:  solidfaces(c); break;
        case OCTSAV_NORMAL: f->read(c.edges, 12); break;
        default: failed = true; return;
    }
    loopi(6) c.texture[i] = mapversion<14 ? f->getchar() : f->getlil<ushort>();
    ...
```

`enum { OCTSAV_CHILDREN = 0, OCTSAV_EMPTY, OCTSAV_SOLID, OCTSAV_NORMAL, OCTSAV_LODCUBE }`. The
low 3 bits pick the kind; the high bits are flags: **0x20 has per-face surface data, 0x40 has a
material, 0x80 has merge data**.

The tree is written depth-first, child index order 0…7, where bit 0 is x, bit 1 is y, bit 2 is z:
`ivec(i, co, size)` adds `size*(i&1)`, `size*((i>>1)&1)`, `size*((i>>2)&1)`.

Payload after the type byte:

| Version | Payload |
| --- | --- |
| < 7 | 6 `u8` textures, 3 padding bytes |
| 7…13 | 6 `u8` textures, then the ≤31 block below |
| 14…31 | 6 `u16` textures, then the ≤31 block |
| 32 | 6 `u16` textures, then the ≥32 block with an `u8` material |
| 33 | 6 `u16` textures, then the ≥32 block with a `u16` material |

### 7.1 The block for versions 7…31

```cpp
uchar mask = f->getchar();
if(mask & 0x80) { int mat = f->getchar(); c.material = convertoldmaterial(mat); }
if(mask & 0x3F) {
    int numsurfs = 6;
    loopi(numsurfs) if(i >= 6 || mask & (1 << i)) {
        f->read(&surfaces[i], 16);          // surfacecompat
        if(i < 6) { if(mask & 0x40) f->read(&normals[i], 12);
                    if(surfaces[i].layer&2) numsurfs++; }
    }
}
if(mapversion >= 20 && octsav&0x80) {
    int merged = f->getchar(); c.merged = merged&0x3F;
    if(merged&0x80) { int m = f->getchar(); loopi(6) if(m & (1<<i)) f->read(&merges[i], 8); }
}
```

`surfacecompat` is 16 bytes (`texcoords[8]`, `w`, `h`, `x` u16, `y` u16, `lmid`, `layer`),
`normalscompat` is 12 bytes (four `bvec`), `mergecompat` is 8 bytes (four `u16`). A surface with
`layer&2` appends **its own 16 bytes** to the same loop, with no normals and no further growth.

`convertoldmaterial(mat)` for version 27 and later maps the packed byte; before 27 the engine uses
`{ MAT_AIR, MAT_WATER, MAT_CLIP, MAT_GLASS|MAT_CLIP, MAT_NOCLIP, MAT_LAVA|MAT_DEATH,
MAT_GAMECLIP, MAT_DEATH }`. Versions ≤ 8 rewrite the edges (`edgespan2vectorcube`), versions ≤ 11
swap `faces[0]↔faces[2]` and `texture[0]↔texture[4]`, `texture[1]↔texture[5]`.

### 7.2 The block for versions 32 and 33

```cpp
if(octsav&0x40) c.material = mapversion<=32 ? convertoldmaterial(f->getchar()) : f->getlil<ushort>();
if(octsav&0x80) c.merged = f->getchar();
if(octsav&0x20) {
    surfmask = f->getchar(); totalverts = f->getchar();
    loopi(6) if(surfmask&(1<<i)) {
        f->read(&surf, 4);                  // surfaceinfo { uchar lmid[2]; uchar verts, numverts; }
        int vertmask = surf.verts, numverts = surf.totalverts();
        ...
    }
}
```

`totalverts()` counts `MAXFACEVERTS = 15` per surface, doubled when `LAYER_DUP (1<<7)` is set.
The vertex bytes depend on `vertmask`:

| Test | Bytes |
| --- | --- |
| `layerverts == 4 && vertmask&0x01 && vertmask&0x04` | 8 (four `u16`: x1, y1, x2, y2) |
| `layerverts == 4 && vertmask&0x02 && vertmask&0x40` | 8, or 16 with `LAYER_DUP` (four or eight `u16`) |
| `vertmask&0x08` | 2 (one `u16` normal for the whole face) |
| any of xyz/uv/norm still unread | per vertex: 4 bytes xyz, 4 bytes uv, 2 bytes norm |
| `LAYER_DUP` | per vertex: 4 bytes uv |

`0x02` means “uvs are in the face's own order”, `0x01` “the first vertex is pulled in”, `0x04`
“positions are literal”, `0x40` “uvs are present”, `0x80` “normals are present”, `0x08` “one
normal for all four”.

> **Correction 4.** The roadmap describes a single “surfaces” layout with `vdelta` entries for
> heightfields. In Cube 2 there is no `vdelta` in the map file: the heightfield corners are the
> twelve edge spans of §5, and the per-face surfaces are lightmap/vertex adjustments described
> above. The reader consumes them, keeps the counts, and does not need them for geometry.

## 8. Lightmaps, PVS, blendmap

```cpp
loopi(hdr.lightmaps) { int type = f->getchar(); if(type&0x80) { u16 unlitx, unlity; }
                       read(bpp * 512 * 512); }
if(hdr.version >= 25 && hdr.numpvs > 0) loadpvs(f, hdr.numpvs);
if(hdr.version >= 28 && hdr.blendmap)   loadblendmap(f, hdr.blendmap);
```

One lightmap is `u8` type, plus 4 bytes when bit 7 is set, plus `bpp * 512 * 512` bytes of rgb or
rgba (`LM_PACKW = LM_PACKH = 512`; `bpp = 4` when `LM_ALPHA` is set and the type is not a bump
map). PVS is `u32` total length, then `numpvs` × `u16` lengths, the data, then a view-cell octree.
The blendmap is a recursive node: `0` branch (four children), `1` solid (`u8` value), `2` image
(4096 bytes). The reader measures all three and keeps the numbers; it consumes the tail exactly so
`bytes left = 0` is proof the whole file was read.

## 9. Where names come from

A map file holds **numbers**, not names: texture indices, a mapmodel index, a sound index. The
game's configs turn numbers into paths:

* `data/default_map_settings.cfg`, then `packages/<pak>/<map>.cfg` — the map's own settings,
  CubeScript in the same language as the console.
* `texture <n> "<path>"` lines build the index → path table (`packages/*.cfg` and the game's
  `textures.cfg` files). Without that table an index cannot be resolved, and the import reports
  the index and the configs it searched instead of inventing a colour.
* `mapmodel <radius> <height> <texture> "<folder>"`, `mapsound "<path>" <loop>` and
  `mapmusic` build the model and sound tables the same way.

## 10. What this reader refuses, and why

| Input | Result |
| --- | --- |
| Not `OCTA` after gunzip | `not-ogz` with the first four bytes |
| Version 34 or higher | `newer-version` naming 33 |
| A cube type byte with low bits 5…7 | `bad-cube` with the offset |
| A section that overruns the stream | `truncated` with the offset and the section name |
| Entity count beyond the file | `truncated` at the entity table |

No input is allowed to crash the reader: every read goes through a bounds-checked reader that
throws one `OgzError` with a code, a sentence and the byte offset.
