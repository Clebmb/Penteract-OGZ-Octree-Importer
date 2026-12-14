/**
 * OGZ Octree Importer — the public surface.
 *
 * `importOgz()` is the one call a host needs: it reads gzip or a bare `.oct`, builds the mesh at true size, resolves
 * the game folder's textures, models and sounds, collects the map's CubeScript, and returns one report that names
 * everything it could not find. The rest of the modules are exported so a panel can show one part at a time.
 */
export { OgzError, ogzSentence, type OgzErrorCode } from "./errors";
export { ByteReader } from "./bytes";
export { inflateMap, OGZ_LIMITS, type InflatedMap } from "./gzip";
export { readOgzMap, type OgzMap, type OgzSectionBytes, type ReadOgzOptions } from "./reader";
export { readHeader, type OgzHeader, type OgzCompatibilityHeader } from "./header";
export { readVars, varNumber, varText, varValue, type OgzVar, type OgzVarType } from "./vars";
export { readOctree, nodeAt, isSolidAt, type OgzNode, type OgzOctree, type OctreeStats } from "./octree";
export { readEntities, isLight, lightOf, type OgzEntity, type OgzLight } from "./entities";
export { readVarSlots, slotFor, type OgzVSlot } from "./vslots";
export { buildMapMesh, faceCorners, faceVertexCount, type MapMesh, type MeshChunk, type MeshStats, type MeshOptions } from "./mesh";
export { decodeMaterial, surfaceMaterial, summariseMaterials, surfaceOrder, type DecodedMaterial } from "./materials";
export {
  memoryFileSource,
  parseConfig,
  readGameConfigs,
  splitConfigLine,
  type ConfigCommand,
  type GameConfigs,
  type OgzFileSource,
} from "./configs";
export { resolveTextures, textureTableFrom, textureName, BUILTIN_TEXTURES, type TextureResolution } from "./textures";
export { readEnvironment, resolveSkybox, type OgzEnvironment } from "./environment";
export { entitiesToObjects, type OgzObject, type ObjectSet } from "./objects";
export { detectModelFormat, readModel, resolveModel, MODEL_FILES, MODEL_SKINS, type ParsedModel, type ResolvedModel } from "./models";
export { resolveSounds, soundTableFrom, type SoundResolution } from "./sounds";
export { collectScripts, describeTrigger, mapConfigPath, TRIGGER_BITS, type OgzScript } from "./script";
export { scaleReport, SOURCE_PLAYER_HEIGHT, SOURCE_PLAYER_RADIUS, type ScaleReport } from "./scale";
export {
  importOgz,
  modelTableFrom,
  entitiesOf,
  type ImportOptions,
  type ImportStage,
  type MissingItem,
  type OgzImport,
  type OgzReport,
} from "./import";
export { openOgzArchive, recordFromReport, archiveIdFor, memoryArchiveStorage, OGZ_ARCHIVE_KEY, type ArchivedMap, type OgzArchive } from "./archive";
export { renderPreview, type PreviewResult } from "./preview";
export { encodePng, pngSize } from "./png";
