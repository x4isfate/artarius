/**
 * Студия 1.1: сортировка типов и списка «На карте», видимость целого типа в форме,
 * порядок меток перетаскиванием на карте, слои в любых папках окна «Слои».
 * Методы примешиваются к Studio (см. studio.mjs, внизу). Без Foundry и PIXI.
 */
import { TYPE_SORTS, ON_MAP_SORTS, sortTypes } from "./data/sorting.mjs";
import { countByType } from "./data/type-edit.mjs";
import { cellKey, markCell } from "./data/world.mjs";
import { groupOrder } from "./data/mark-layout.mjs";
import { VIEW_GROUPS } from "./data/view.mjs";

/** Где у пользователя лежит выбранный порядок: в браузере, у каждого свой. */
const SORT_KEY = "artarius.sort";

function loadSorts() {
  try {
    if ( typeof localStorage === "undefined" ) return {};
    const raw = JSON.parse(localStorage.getItem(SORT_KEY) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch { return {}; }
}

function saveSorts(data) {
  try {
    if ( typeof localStorage !== "undefined" ) localStorage.setItem(SORT_KEY, JSON.stringify(data));
  } catch { /* приватное окно или запрет хранилища: порядок живёт до перезагрузки */ }
}

/** Папка окна «Слои» для встроенной группы видов: «Метки и подписи», «Реки и линии», «Карта», «Данные». */
export const viewFolderId = gid => `@view:${gid}`;
export const isViewFolder = id => String(id ?? "").startsWith("@view:");

export const StudioV11 = {

  /* ---------------------------------------------------------------- */
  /*  Сортировка                                                        */
  /* ---------------------------------------------------------------- */

  _sorts() {
    if ( !this._sortState ) {
      const raw = loadSorts();
      this._sortState = { types: { ...(raw.types ?? {}) }, onMap: { ...(raw.onMap ?? {}) }, recent: { ...(raw.recent ?? {}) } };
    }
    return this._sortState;
  },

  /** Порядок плиток вида: created, name, name-desc, count-desc, count-asc, recent. */
  typeSort(kind) {
    const m = this._sorts().types[kind];
    return TYPE_SORTS.includes(m) ? m : "created";
  },

  setTypeSort(kind, mode) {
    if ( !TYPE_SORTS.includes(mode) ) return;
    this._sorts().types[kind] = mode;
    saveSorts(this._sorts());
    this.sortMenu = null;
    this.changed("ui");
  },

  /** Порядок списка «На карте»: по умолчанию по названию. */
  onMapSort(kind) {
    const m = this._sorts().onMap[kind];
    return (ON_MAP_SORTS[kind] ?? []).includes(m) ? m : "name";
  },

  setOnMapSort(kind, mode) {
    if ( !(ON_MAP_SORTS[kind] ?? []).includes(mode) ) return;
    this._sorts().onMap[kind] = mode;
    saveSorts(this._sorts());
    this.changed("ui");
  },

  /** Недавно выбранные типы вида, первый самый свежий. */
  recentTypes(kind) { return this._sorts().recent[kind] ?? []; },

  noteRecentType(kind, id) {
    if ( !id ) return;
    const r = this._sorts().recent;
    r[kind] = [id, ...(r[kind] ?? []).filter(x => x !== id)].slice(0, 20);
    saveSorts(this._sorts());
  },

  /** Сколько элементов каждого типа на карте; пересчёт, только когда поменялись данные. */
  typeCounts() {
    const states = this.states;
    if ( this._countCache?.states !== states ) this._countCache = { states, map: countByType(states) };
    return this._countCache.map;
  },

  /** Типы одной папки в выбранном порядке. */
  sortedTypes(kind, list) {
    const mode = this.typeSort(kind);
    if ( mode === "created" ) return list;
    return sortTypes(list, mode, { counts: this.typeCounts(), recent: this.recentTypes(kind) });
  },

  toggleSortMenu(kind) {
    this.sortMenu = this.sortMenu === kind ? null : kind;
    this.changed("ui");
  },

  /* ---------------------------------------------------------------- */
  /*  Форма типа: кто видит весь тип                                    */
  /* ---------------------------------------------------------------- */

  setTypeVisMode(mode) {
    if ( !this.typeForm || !["all", "gm", "some"].includes(mode) ) return;
    this.typeForm.visMode = mode;
    this.changed("ui");
  },

  toggleTypeVisUser(userId) {
    const f = this.typeForm;
    if ( !f || !userId ) return;
    const set = new Set(f.visUsers ?? []);
    if ( set.has(userId) ) set.delete(userId); else set.add(userId);
    f.visUsers = [...set];
    this.changed("ui");
  },

  /* ---------------------------------------------------------------- */
  /*  Порядок меток на гексе перетаскиванием по карте                   */
  /* ---------------------------------------------------------------- */

  /** Метка своего гекса под курсором, на которую сейчас тянут метку: слот или null. */
  markDropTarget(drag = this.markDrag) {
    if ( !drag?.moved || drag.free ) return null;
    const slot = this.markSlots().slots.filter(sl => sl.id && sl.id !== drag.id)
      .find(sl => Math.hypot(drag.at.x - sl.x, drag.at.y - sl.y) <= sl.d / 2);
    if ( !slot || cellKey(slot.cell) !== cellKey(drag.from) ) return null;
    return slot;
  },

  /**
   * Метку бросили в своём же гексе на другую метку: она встаёт на её место.
   * Тянули вперёд по порядку — встаёт перед ней, назад — после неё (как в списке карточки).
   * Возвращает true, если порядок поменялся.
   */
  async dropMarkOnMark(id, targetId) {
    if ( !id || !targetId || id === targetId ) return false;
    const a = this.stateOf(id), b = this.stateOf(targetId);
    if ( a?.system.kind !== "object" || b?.system.kind !== "object" ) return false;
    const key = cellKey(markCell(a, this.grid.cellAt));
    if ( cellKey(markCell(b, this.grid.cellAt)) !== key ) return false;
    const ids = [...this.states.values()].map(s => this.stateOf(s.id))
      .filter(s => s.system.kind === "object" && cellKey(markCell(s, this.grid.cellAt)) === key)
      .sort(groupOrder).map(s => s.id);
    const from = ids.indexOf(id), to = ids.indexOf(targetId);
    if ( from < 0 || to < 0 ) return false;
    const before = from < to ? (ids[to + 1] ?? null) : targetId;
    await this.reorderMark(id, before);
    return true;
  },

  /* ---------------------------------------------------------------- */
  /*  Слои в папках                                                     */
  /* ---------------------------------------------------------------- */

  /** Слои, которые мастер положил во встроенную группу окна «Слои» (1.1). */
  layersInView(gid) {
    const fid = viewFolderId(gid);
    return this.layers.filter(l => l.folder === fid);
  },

  /** Все папки, куда можно положить слой: «Мир», папки атласа и встроенные группы. */
  layerFolderChoices() {
    const real = this.folderGroups("layer").filter(g => g.id && !g.virtual).map(g => ({ id: g.id, name: g.name }));
    const views = VIEW_GROUPS.map(gid => ({ id: viewFolderId(gid), name: this.t(`ART.LayerLook.group.${gid}`) }));
    return [{ id: "", name: this.t("ART.Folder.world") }, ...real, ...views];
  },

  /**
   * Переложить слой в другую папку перетаскиванием. folder — id папки ("" — «Мир»);
   * before — id слоя, перед которым он встаёт (порядок слоёв — порядок рисования зон).
   */
  async dropLayer(id, { folder = null, before = null } = {}) {
    if ( !this.backend.isGM || !id || id === before ) return;
    const layers = this.layers.map(({ visible, ...l }) => ({ ...l }));
    const n = layers.findIndex(l => l.id === id);
    if ( n < 0 ) return;
    const [layer] = layers.splice(n, 1);
    if ( folder !== null ) {
      const fid = folder === "@world" ? "" : folder;
      if ( fid ) layer.folder = fid; else delete layer.folder;
    }
    const at = before ? layers.findIndex(l => l.id === before) : -1;
    layers.splice(at < 0 ? n : at, 0, layer);
    await this.backend.setLayers(layers);
    if ( this.layerForm?.id === id ) this.layerForm.folder = layer.folder ?? "";
    this.changed("ui");
  }
};
