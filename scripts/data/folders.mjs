/**
 * Папки типов и слоёв (0.9.9): у зон, меток, линий и слоёв одинаковые. Чистый код без Foundry.
 *
 * Папка атласа: { id, kind, name, color, parent?, sort?, layerId? }. kind — area, object, line или layer.
 * С 1.2 папки типов вкладываются друг в друга (parent), стоят в своём порядке (sort)
 * и могут лежать в слое (layerId): типы папки и её подпапок включаются и выключаются вместе со слоем.
 * У типа (и у слоя зон) поле folder — id папки. Старые типы меток хранили там название папки:
 * такая папка показывается как есть и становится настоящей, когда её переименуют или перекрасят.
 * Без папки элемент попадает в запасную группу: зоны — по своему слою, слои зон — в «Мир», метки и линии — в корень.
 */
import { FOLDER_COLORS } from "../constants.mjs";
import { folderLabel } from "./builtin-names.mjs";

/**
 * Разложить элементы по папкам. fallback(item) → { id, name, color, sort } или null (корень без заголовка).
 * Возвращает [{ id, name, color, virtual, legacy, items }]: корень первым, потом запасные группы, потом папки атласа.
 */
export function groupByFolders(kind, items, folders = [], fallback = () => null) {
  const real = orderedFolders(folders.filter(f => f.kind === kind));
  const byId = new Map(real.map((f, n) => [f.id, { ...f, virtual: false, legacy: false, items: [], sort: 1000 + n }]));
  const extra = new Map();
  const root = { id: "", name: "", color: "", virtual: true, legacy: false, items: [], sort: -1 };
  for ( const it of items ) {
    const fid = String(it.folder ?? "");
    let f = fid ? byId.get(fid) : null;
    if ( !f && fid ) {
      // Папка из старых данных: в folder лежит её название.
      f = extra.get(`legacy:${fid}`);
      if ( !f ) extra.set(`legacy:${fid}`, f = { id: fid, name: folderLabel(fid), color: "", virtual: true, legacy: true, items: [], sort: 500 + extra.size });
    }
    if ( !f ) {
      const fb = fallback(it);
      if ( fb ) {
        f = extra.get(`fb:${fb.id}`);
        if ( !f ) extra.set(`fb:${fb.id}`, f = { id: fb.id, name: fb.name, color: fb.color ?? "", virtual: true, legacy: false, items: [], sort: fb.sort ?? 0 });
      } else f = root;
    }
    f.items.push(it);
  }
  return [root, ...extra.values(), ...byId.values()]
    .filter(f => f.items.length || !f.virtual)
    .sort((a, b) => a.sort - b.sort)
    .map(({ sort, ...f }) => ({ ...f, ...(f.virtual ? {} : { sort: folders.find(x => x.id === f.id)?.sort }) }));
}

/* ------------------------------------------------------------------ */
/*  Вложенные папки (1.2)                                              */
/* ------------------------------------------------------------------ */

/** Родитель папки, если он есть среди папок того же вида; иначе папка на верхнем уровне. */
export function parentOf(folder, folders) {
  const p = folder?.parent;
  return p && p !== folder.id && folders.some(f => f.id === p && f.kind === folder.kind) ? p : "";
}

/** Папки одного уровня по порядку: свой порядок (sort), при равенстве — как записаны. */
function bySort(list, all) {
  const idx = new Map(all.map((f, n) => [f.id, n]));
  return list.slice().sort((a, b) => ((a.sort ?? Infinity) - (b.sort ?? Infinity)) || (idx.get(a.id) - idx.get(b.id)));
}

/**
 * Папки вида деревом, обходом в глубину: родитель, потом его подпапки.
 * Папка с зацикленным родителем встаёт на верхний уровень. У каждой проставлены depth и parent.
 */
export function orderedFolders(folders) {
  const out = [];
  const seen = new Set();
  const kids = new Map();
  // Родитель, ведущий по кругу (A в B, B в A), не считается: папка уходит наверх.
  const loops = new Set();
  for ( const f of folders ) {
    const path = new Set([f.id]);
    let p = parentOf(f, folders);
    while ( p ) {
      if ( path.has(p) ) { loops.add(f.id); break; }
      path.add(p);
      p = parentOf(folders.find(x => x.id === p), folders);
    }
  }
  for ( const f of folders ) {
    const p = loops.has(f.id) ? "" : parentOf(f, folders);
    if ( !kids.has(p) ) kids.set(p, []);
    kids.get(p).push(f);
  }
  const walk = (pid, depth) => {
    for ( const f of bySort(kids.get(pid) ?? [], folders) ) {
      if ( seen.has(f.id) ) continue;
      seen.add(f.id);
      out.push({ ...f, parent: pid, depth });
      walk(f.id, depth + 1);
    }
  };
  walk("", 0);
  // Что не попало в обход (родитель из другого вида и т. п.), идёт наверх.
  for ( const f of folders ) if ( !seen.has(f.id) ) out.push({ ...f, parent: "", depth: 0 });
  return out;
}

/** id папки и всех её подпапок. */
export function folderSubtree(folders, id) {
  const tree = orderedFolders(folders);
  const out = new Set([id]);
  for ( const f of tree ) if ( out.has(f.parent) ) out.add(f.id);
  return out;
}

/** Можно ли положить папку id в папку parent: не в саму себя и не в свою подпапку. */
export function canNest(folders, id, parent) {
  if ( !parent ) return true;
  return !folderSubtree(folders, id).has(parent);
}

/** Слой папки: свой или ближайшего предка со слоем. "" — папка ни в каком слое. */
export function folderLayerOf(folders, id) {
  const seen = new Set();
  let f = folders.find(x => x.id === id);
  while ( f && !seen.has(f.id) ) {
    seen.add(f.id);
    if ( f.layerId ) return f.layerId;
    const p = parentOf(f, folders);
    f = p ? folders.find(x => x.id === p) : null;
  }
  return "";
}

/**
 * Типы с учётом слоя папки (1.2): метка или линия без своего слоя берёт слой папки.
 * Тип зоны слой хранит всегда, ему папка слой записывает сама (см. studio-v12).
 * Возвращает новый массив; типы без изменений остаются теми же объектами.
 */
export function withFolderLayers(types, folders = []) {
  if ( !folders.some(f => f.layerId) ) return types;
  return types.map(t => {
    if ( t.kind === "area" || t.layerId || !t.folder ) return t;
    const lid = folderLayerOf(folders, t.folder);
    return lid ? { ...t, layerId: lid, layerFromFolder: true } : t;
  });
}

/** Цвет новой папки: первый из набора, которого ещё нет у папок этого вида. */
export function nextFolderColor(kind, folders = []) {
  const used = new Set(folders.filter(f => f.kind === kind).map(f => String(f.color ?? "").toLowerCase()));
  return FOLDER_COLORS.find(c => !used.has(c)) ?? FOLDER_COLORS[used.size % FOLDER_COLORS.length];
}

/**
 * Сделать запасную или старую папку настоящей: название и цвет теперь хранятся в атласе.
 * Возвращает { folder, moved }: moved — элементы, которым надо записать новый folder.
 */
export function materialize(kind, group, newId, patch = {}) {
  const id = group.legacy ? group.id : newId();
  const folder = { id, kind, name: group.name, color: group.color || FOLDER_COLORS[0], ...patch };
  const moved = group.items.filter(it => (it.folder ?? "") !== id);
  return { folder, moved };
}
