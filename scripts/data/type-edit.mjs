/**
 * Правка целого типа (1.1). Чистый код без Foundry.
 *
 * Вид элемента складывается из типа и своих правок элемента (system.style), свои правки сильнее.
 * Когда мастер меняет тип, элементы со своими значениями тех же полей изменения не видят.
 * Здесь считается, у кого такие правки есть, и строятся операции, которые их снимают,
 * чтобы элемент снова брал поле у типа. То же с видимостью: своя видимость элемента сильнее типа.
 */
import { hasOwnVisibility, typeVisibility } from "./access.mjs";

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const clone = x => JSON.parse(JSON.stringify(x));

/** Поля вида, которые поменялись между двумя стилями типа. */
export function changedStyleKeys(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter(k => !same(before?.[k], after?.[k]));
}

/** Поменялась ли видимость типа. */
export function visibilityChanged(before, after) {
  return !same(typeVisibility(before), typeVisibility(after));
}

/**
 * Элементы типа, которые не увидят правку типа из-за своих значений.
 * keys — поменявшиеся поля вида; vis — поменялась ли видимость типа;
 * layer — новый слой типа зон, если он поменялся (у зоны слой записан в ней самой).
 * Возвращает [{ state, keys, vis, layer }]: keys — свои поля элемента из числа поменявшихся,
 * vis — своя видимость, layer — зона в другом слое.
 */
export function typeOverrides(states, typeId, { keys = [], vis = false, layer = null, oldLayer = null } = {}) {
  const out = [];
  if ( !keys.length && !vis && !layer ) return out;
  for ( const st of states.values() ) {
    if ( st.system?.typeId !== typeId ) continue;
    const own = st.system.style ?? {};
    const k = keys.filter(key => own[key] !== undefined && own[key] !== null && own[key] !== "");
    const v = vis && hasOwnVisibility(st);
    // Зона в прежнем слое типа идёт за типом сама (1.2); своим считается только другой слой.
    const lid = st.system.layerId;
    const l = !!layer && !!lid && lid !== layer && lid !== oldLayer;
    if ( k.length || v || l ) out.push({ state: st, keys: k, vis: v, layer: l });
  }
  return out;
}

/** Поля, которые встречаются у элементов со своими значениями: для подписи у галочки. */
export function overrideKeys(list) {
  return [...new Set(list.flatMap(x => x.keys))];
}

/** Операции: снять у элементов свои значения полей (и свою видимость), чтобы они брали их у типа. */
export function resetOverrideOps(list, { layerTo = null } = {}) {
  return list.map(({ state, keys, vis, layer }) => {
    const next = clone(state);
    const style = { ...(next.system.style ?? {}) };
    for ( const k of keys ) delete style[k];
    if (keys.includes("color")) delete style.terrainFill;
    if (keys.includes("pattern") && next.system.kind === "line") {
      delete style.dash;
      delete style.gap;
    }
    next.system.style = style;
    if ( vis ) next.system.visibility = { mode: "all", users: [] };
    // Зона без своего слоя берёт слой типа; layerTo — куда её перевести сразу (1.2).
    if ( layer ) next.system.layerId = layerTo ?? "";
    return { action: "update", id: state.id, state: next };
  });
}

/**
 * Зоны типа, что лежали в прежнем слое типа, переезжают за ним в новый (1.2).
 * Зона хранит слой сама, поэтому без этих операций смена слоя типа её бы не тронула.
 */
export function followLayerOps(states, typeId, from, to) {
  if ( !to || from === to ) return [];
  const out = [];
  for ( const st of states.values() ) {
    if ( st.system?.kind !== "area" || st.system.typeId !== typeId ) continue;
    const lid = st.system.layerId || from;
    if ( lid !== from ) continue;
    const next = clone(st);
    next.system.layerId = to;
    out.push({ action: "update", id: st.id, state: next });
  }
  return out;
}

/** Поля вида по группам для текста «что меняли вручную». */
export const FIELD_GROUP = {
  color: "color", bgColor: "color", icon: "icon", emoji: "icon", tint: "icon", iconColor: "icon", shape: "shape", bend: "shape",
  size: "size", cells: "cells", labelMode: "label", labelScale: "label", labelFont: "label", labelSize: "label", labelColor: "label",
  pattern: "pattern", patternColor: "pattern", widthStart: "width", widthEnd: "width", alpha: "color", borderWidth: "border"
};

/** Группы полей, которые у элементов поменяны вручную: ["size", "cells", "vis", …]. */
export function overrideGroups({ keys = [], vis = false, layer = false } = {}) {
  return [...new Set([...keys.map(k => FIELD_GROUP[k] ?? "other"), ...(vis ? ["vis"] : []), ...(layer ? ["layer"] : [])])];
}

/**
 * Сколько элементов какого типа на карте: Map typeId → число.
 * Нужен сортировке «больше всего на карте».
 */
export function countByType(states) {
  const out = new Map();
  for ( const st of states.values() ) {
    const id = st.system?.typeId;
    if ( id ) out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}
