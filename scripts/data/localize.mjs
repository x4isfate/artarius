import { STARTER_TYPES, STARTER_LAYERS } from "../constants.mjs";
import { LIBRARY_FOLDERS } from "./library.mjs";
import { NEUTRAL_TYPES } from "../gen/pieces.mjs";
import { AZGAAR_TYPES, AZGAAR_LAYERS, ARMY_TYPES, MARKER_TYPES } from "../import/azgaar.mjs";
import { TYPE_EN, LAYER_EN, FOLDER_EN, builtinNames } from "./builtin-names.mjs";

/** Списки атласа для показа: встроенные названия на языке интерфейса, свои без изменений. */
export const localTypes = builtinNames(TYPE_EN, STARTER_TYPES, NEUTRAL_TYPES, AZGAAR_TYPES, ARMY_TYPES, MARKER_TYPES);
export const localLayers = builtinNames(LAYER_EN, STARTER_LAYERS, AZGAAR_LAYERS);
export const localFolders = builtinNames(FOLDER_EN, LIBRARY_FOLDERS);
