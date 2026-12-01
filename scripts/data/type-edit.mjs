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
export function typeOverrides(states, typeId, { keys = [], vis = false, layer = null } = {}) {
  const out = [];
  if ( !keys.length && !vis && !layer ) return out;
  for ( const st of states.values() ) {
    if ( st.system?.typeId !== typeId ) continue;
    const own = st.system.style ?? {};
    const k = keys.filter(key => own[key] !== undefined && own[key] !== null && own[key] !== "");
    const v = vis && hasOwnVisibility(st);
    const l = !!layer && !!st.system.layerId && st.system.layerId !== layer;
    if ( k.length || v || l ) out.push({ state: st, keys: k, vis: v, layer: l });
  }
  return out;
}

/** Поля, которые встречаются у элементов со своими значениями: для подписи у галочки. */
export function overrideKeys(list) {
  return [...new Set(list.flatMap(x => x.keys))];
}

/** Операции: снять у элементов свои значения полей (и свою видимость), чтобы они брали их у типа. */
export function resetOverrideOps(list) {
  return list.map(({ state, keys, vis, layer }) => {
    const next = clone(state);
    const style = { ...(next.system.style ?? {}) };
    for ( const k of keys ) delete style[k];
    next.system.style = style;
    if ( vis ) next.system.visibility = { mode: "all", users: [] };
    // Зона без своего слоя берёт слой типа.
    if ( layer ) next.system.layerId = "";
    return { action: "update", id: state.id, state: next };
  });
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
