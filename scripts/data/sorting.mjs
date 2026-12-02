/**
 * Сортировка плиток типов и списка «На карте» (1.1). Чистый код без Foundry.
 * Выбор хранится у каждого пользователя свой.
 */
import { zoneCells } from "./world.mjs";

/**
 * Порядок плиток типов внутри папки. custom — свой порядок (1.2): мастер выстраивает плитки перетаскиванием,
 * новый тип встаёт в конец. До 1.2 на этом месте был «по порядку создания».
 */
export const TYPE_SORTS = ["custom", "name", "name-desc", "count-desc", "count-asc", "recent"];

/** Порядок списка «На карте» по видам: у меток нет размера. */
export const ON_MAP_SORTS = {
  area: ["name", "name-desc", "size-desc", "newest"],
  object: ["name", "name-desc", "newest"],
  line: ["name", "name-desc", "size-desc", "newest"]
};

const byName = (a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, { numeric: true, sensitivity: "base" });

/**
 * Плитки типов по выбранному порядку. Исходный порядок list — как записаны в атласе; при равенстве он и остаётся.
 * counts — Map typeId → сколько на карте; recent — id недавних типов, первый самый свежий.
 */
export function sortTypes(list, mode = "custom", { counts = new Map(), recent = [] } = {}) {
  const rows = list.map((t, n) => ({ t, n }));
  const tie = (a, b) => a.n - b.n;
  const pos = x => (Number.isFinite(x.t.sort) ? x.t.sort : Infinity);
  const cnt = x => counts.get(x.t.id) ?? 0;
  const rank = x => { const r = recent.indexOf(x.t.id); return r < 0 ? Infinity : r; };
  const cmp = {
    custom: (a, b) => ((pos(a) - pos(b)) || 0) || tie(a, b),
    name: (a, b) => byName(a.t, b.t) || tie(a, b),
    "name-desc": (a, b) => byName(b.t, a.t) || tie(a, b),
    "count-desc": (a, b) => (cnt(b) - cnt(a)) || byName(a.t, b.t) || tie(a, b),
    "count-asc": (a, b) => (cnt(a) - cnt(b)) || byName(a.t, b.t) || tie(a, b),
    recent: (a, b) => ((rank(a) - rank(b)) || 0) || tie(a, b)
  }[mode];
  if ( !cmp ) return list.slice();
  return rows.sort(cmp).map(x => x.t);
}

/** Длина линии по её точкам. */
export function lineLength(state) {
  const pts = state.system?.geometry?.points ?? [];
  let d = 0;
  for ( let n = 1; n < pts.length; n++ ) d += Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]);
  return d;
}

/** Размер элемента для сортировки: гексы зоны или длина линии. */
export function featureSize(state) {
  const kind = state.system?.kind;
  if ( kind === "area" ) return zoneCells(state).length;
  if ( kind === "line" ) return lineLength(state);
  return 0;
}

/**
 * Элементы списка «На карте» по выбранному порядку. По умолчанию — по названию, как было до 1.1.
 * newest — сначала новые по system.created; старые элементы без времени идут в конце по названию.
 */
export function sortFeatures(list, mode = "name") {
  const out = list.slice();
  if ( mode === "name-desc" ) return out.sort((a, b) => byName(b, a));
  if ( mode === "size-desc" ) return out.sort((a, b) => (featureSize(b) - featureSize(a)) || byName(a, b));
  if ( mode === "newest" ) return out.sort((a, b) => ((b.system?.created ?? 0) - (a.system?.created ?? 0)) || byName(a, b));
  return out.sort(byName);
}
