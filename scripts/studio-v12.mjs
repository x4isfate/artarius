/**
 * Студия 1.2: окно «Применить и к ним?» вместо галочки, вложенные папки типов,
 * свой порядок папок и плиток перетаскиванием, папка целиком в слое.
 * Методы примешиваются к Studio (см. studio.mjs, внизу). Без Foundry и PIXI.
 */
import { orderedFolders, folderSubtree, canNest, folderLayerOf, parentOf } from "./data/folders.mjs";
import { sortTypes } from "./data/sorting.mjs";
import { followLayerOps } from "./data/type-edit.mjs";

const clone = x => JSON.parse(JSON.stringify(x));
const TYPE_KINDS = ["area", "object", "line"];

export const StudioV12 = {

  /* ---------------------------------------------------------------- */
  /*  Окно «Применить и к ним?»                                         */
  /* ---------------------------------------------------------------- */

  /**
   * Спросить «Да / Нет / Отмена». true — да, false — нет, null — отмена или окно закрыли.
   * Без окна (старый бэкенд) ответ «да», как галочка 1.1 по умолчанию.
   */
  async _askYesNo(text) {
    if ( !this.backend.choose ) return true;
    const a = await this.backend.choose({
      title: this.t("ART.TypeApply.title"), text,
      buttons: [
        { action: "yes", label: this.t("ART.TypeApply.yes"), icon: "check", default: true },
        { action: "no", label: this.t("ART.TypeApply.no"), icon: "xmark" },
        { action: "cancel", label: this.t("ART.TypeApply.cancel"), icon: "rotate-left" }
      ]
    });
    return a === "yes" ? true : a === "no" ? false : null;
  },

  /** Тип сохраняют, а у n элементов поля groups поменяны вручную: применить и к ним? */
  askApply(kind, n, groups) {
    const what = groups.map(g => this.t(`ART.TypeApply.f.${g}`)).join(", ");
    return this._askYesNo(this.t(`ART.TypeApply.${kind}`, { n, what }));
  },

  /* ---------------------------------------------------------------- */
  /*  Дерево папок                                                      */
  /* ---------------------------------------------------------------- */

  /** Папки вида деревом: [{ id, name, parent, depth, layerId… }] по порядку. */
  folderTree(kind) { return orderedFolders(this.folders().filter(f => f.kind === kind)); },

  /** Слой папки: свой или ближайшего предка. */
  folderLayer(id) { return folderLayerOf(this.folders(), id); },

  /** Папки, куда можно переложить папку id: не она сама и не её подпапки. */
  folderParentChoices(kind, id) {
    const list = this.folders();
    return this.folderTree(kind).filter(f => canNest(list, id, f.id));
  },

  /** Типы одной группы окна (папка, корень или группа слоя у зон) в своём порядке. */
  _groupItems(kind, groupId) {
    const g = this.folderGroups(kind).find(x => x.id === groupId);
    return g ? sortTypes(g.items, "custom") : [];
  },

  /** Группа окна, где сейчас лежит тип. */
  _groupOfType(kind, id) {
    return this.folderGroups(kind).find(g => g.items.some(t => t.id === id))?.id ?? null;
  },

  /** Записать типы и одной записью Ctrl+Z вернуть их (и папки, и зоны) как были. */
  async _saveTypesUndoable(next, { prevTypes = [], prevFolders = null, nextFolders = null, ops = [], label = "type" } = {}) {
    const write = list => this.backend.saveTypes ? this.backend.saveTypes(list.map(clone)) : Promise.all(list.map(t => this.backend.saveType(clone(t))));
    if ( nextFolders ) await this.backend.setFolders?.(clone(nextFolders));
    if ( next.length ) await write(next);
    const extra = {
      undo: async () => { if ( prevFolders ) await this.backend.setFolders?.(clone(prevFolders)); if ( prevTypes.length ) await write(prevTypes); },
      redo: async () => { if ( nextFolders ) await this.backend.setFolders?.(clone(nextFolders)); if ( next.length ) await write(next); }
    };
    // Типы уже записаны: даже если правки элементов не прошли, Ctrl+Z их вернёт.
    if ( !ops.length || !(await this._commit(ops, { label, extra })) ) this._remember({ label, ...extra });
  },

  /* ---------------------------------------------------------------- */
  /*  Плитки типов: перенос и свой порядок                              */
  /* ---------------------------------------------------------------- */

  /** Тип можно тянуть: мастер, тип атласа (личные типы игроков в атлас так не попадут). */
  canDragType(t) { return !!this.backend.isGM && !!t && !t.personal; },

  /**
   * Переложить тип. group — id группы окна: папка, "" (корень) или «@layer:слой» у зон.
   * before / after — id плитки, перед или после которой он встаёт. Без них — в конец группы.
   */
  async moveType(id, { group = null, before = null, after = null } = {}) {
    const t = this.typeById(id);
    if ( !this.canDragType(t) || id === before || id === after ) return;
    const kind = t.kind;
    const ref = before ?? after;
    let target = group ?? (ref ? this._groupOfType(kind, ref) : null);
    if ( target === null ) return;
    const from = this._groupOfType(kind, id);
    // Куда ляжет тип: папка, корень или (у зон) группа слоя.
    let folder = target;
    let layer = null;
    if ( String(target).startsWith("@layer:") ) { folder = ""; layer = target.slice(7); }
    const next = clone(t);
    delete next.personal;
    if ( folder ) next.folder = folder; else delete next.folder;
    // В папку со слоем тип переезжает вместе со слоем папки (1.2).
    if ( target !== from && folder ) {
      const fl = this.folderLayer(folder);
      if ( fl ) layer = fl;
    }
    const oldLayer = kind === "area" ? (t.layerId ?? "overlay") : (t.layerId ?? "");
    if ( layer !== null ) {
      if ( kind === "area" ) next.layerId = layer;
      else if ( String(target).startsWith("@layer:") ) next.layerId = layer;
      else delete next.layerId;
    }
    // Свой порядок группы: плитка встаёт на место, остальные получают номера по порядку.
    const sibs = this._groupItems(kind, target).filter(x => x.id !== id);
    let at = sibs.length;
    if ( before ) { const n = sibs.findIndex(x => x.id === before); if ( n >= 0 ) at = n; }
    else if ( after ) { const n = sibs.findIndex(x => x.id === after); if ( n >= 0 ) at = n + 1; }
    sibs.splice(at, 0, next);
    const changed = [];
    const prev = [];
    sibs.forEach((x, n) => {
      if ( x.id === id ) { next.sort = n; return; }
      if ( x.personal || x.sort === n ) return;
      prev.push(clone(x));
      changed.push({ ...clone(x), sort: n });
    });
    changed.push(next);
    prev.push(clone(t));
    const ops = kind === "area" && next.layerId && next.layerId !== oldLayer ? followLayerOps(this.states, id, oldLayer, next.layerId) : [];
    await this._saveTypesUndoable(changed, { prevTypes: prev, ops });
    // Плитку поставили между другими: окно показывает свой порядок, иначе перенос не видно.
    if ( ref && this.typeSort(kind) !== "custom" ) this.setTypeSort(kind, "custom");
    else this.changed("ui");
  },

  /* ---------------------------------------------------------------- */
  /*  Папки: вложенность и свой порядок                                 */
  /* ---------------------------------------------------------------- */

  /**
   * Переложить папку. parent — id папки-родителя ("" — верхний уровень);
   * before / after — соседняя папка, перед или после которой она встаёт (родитель берётся у неё).
   */
  async moveFolder(id, { parent = null, before = null, after = null } = {}) {
    if ( !this.backend.isGM || !id || id === before || id === after ) return;
    const list = this.folders();
    const f = list.find(x => x.id === id);
    if ( !f || !TYPE_KINDS.includes(f.kind) ) return;
    const ref = before ?? after;
    let p = parent;
    if ( p === null && ref ) {
      const r = list.find(x => x.id === ref);
      if ( !r || r.kind !== f.kind ) return;
      p = parentOf(r, list);
    }
    if ( p === null ) return;
    if ( p && (p === id || !canNest(list, id, p)) ) return this.backend.notify("warn", this.t("ART.Folder.noNest"));
    const prev = clone(list);
    const sibs = orderedFolders(list.filter(x => x.kind === f.kind)).filter(x => x.parent === p && x.id !== id).map(x => x.id);
    let at = sibs.length;
    if ( before ) { const n = sibs.indexOf(before); if ( n >= 0 ) at = n; }
    else if ( after ) { const n = sibs.indexOf(after); if ( n >= 0 ) at = n + 1; }
    sibs.splice(at, 0, id);
    for ( const x of list ) {
      const n = sibs.indexOf(x.id);
      if ( n >= 0 ) x.sort = n;
    }
    if ( p ) f.parent = p; else delete f.parent;
    await this._saveTypesUndoable([], { prevFolders: prev, nextFolders: list, label: "folder" });
    this.folderMenu = null;
    this.changed("ui");
  },

  /** «На верхний уровень» в меню папки. */
  folderToRoot(kind, id) { return this.moveFolder(id, { parent: "" }); },

  /* ---------------------------------------------------------------- */
  /*  Папка в слое                                                      */
  /* ---------------------------------------------------------------- */

  /**
   * Положить папку типов в слой (layerId "" — убрать из слоя). Типы папки и её подпапок
   * без своего слоя идут за папкой; про типы и элементы со своим слоем спрашивает окно.
   * Подпапка со своим слоем остаётся в нём.
   */
  async setFolderLayer(kind, id, layerId = "") {
    if ( !this.backend.isGM || !TYPE_KINDS.includes(kind) ) return;
    const g = this._group(kind, id);
    if ( !g || (g.virtual && !g.legacy) ) return;
    if ( layerId && !this.layers.some(l => l.id === layerId) ) return;
    // Папка из старых данных сначала становится настоящей.
    if ( g.legacy ) await this._patchFolder(kind, id, {});
    const folders = this.folders();
    const f = folders.find(x => x.id === id && x.kind === kind);
    if ( !f ) return;
    const oldEff = folderLayerOf(folders, id);
    const nextFolders = clone(folders);
    const nf = nextFolders.find(x => x.id === id);
    if ( layerId ) nf.layerId = layerId; else delete nf.layerId;
    const newEff = folderLayerOf(nextFolders, id);
    const area = kind === "area";
    // Подпапки со своим слоем живут по нему: их и их содержимое не трогаем.
    const own = new Set();
    for ( const x of orderedFolders(folders.filter(y => y.kind === kind)) ) {
      if ( x.id !== id && folderSubtree(folders, id).has(x.id) && x.layerId ) for ( const y of folderSubtree(folders, x.id) ) own.add(y);
    }
    const inside = new Set([...folderSubtree(folders, id)].filter(x => !own.has(x)));
    const types = this.typesOf(kind).filter(t => !t.personal && inside.has(t.folder));
    const followers = [], ownTypes = [], ownEls = [];
    if ( newEff && newEff !== oldEff ) {
      for ( const t of types ) {
        const cur = area ? (t.layerId ?? "overlay") : (t.layerId ?? "");
        const follows = area ? cur === oldEff : (!cur || cur === oldEff);
        if ( follows ) followers.push(t);
        else if ( cur !== newEff ) ownTypes.push(t);
        // Элементы этих типов со своим слоем.
        for ( const st of this.states.values() ) {
          if ( st.system.typeId !== t.id ) continue;
          const lid = st.system.layerId;
          if ( area ? (lid && lid !== cur && lid !== newEff) : (lid && lid !== newEff) ) ownEls.push(st);
        }
      }
    }
    let yes = false;
    if ( ownTypes.length || ownEls.length ) {
      const parts = [];
      if ( ownTypes.length ) parts.push(this.t("ART.FolderLayer.types", { n: ownTypes.length }));
      if ( ownEls.length ) parts.push(this.t(`ART.FolderLayer.els.${kind}`, { n: ownEls.length }));
      const name = this.layers.find(l => l.id === newEff)?.name ?? newEff;
      yes = await this._askYesNo(this.t("ART.FolderLayer.ask", { what: parts.join(", "), layer: name }));
      if ( yes === null ) return;
    }
    // Типы: зоны получают слой папки записью, метки и линии берут его у папки сами.
    const moved = [...followers, ...(yes ? ownTypes : [])];
    const prevTypes = moved.map(clone);
    const nextTypes = moved.map(t => {
      const n = clone(t);
      delete n.personal;
      if ( area ) n.layerId = newEff; else delete n.layerId;
      return n;
    });
    const ops = [];
    if ( area ) for ( const t of moved ) ops.push(...followLayerOps(this.states, t.id, t.layerId ?? "overlay", newEff));
    if ( yes ) {
      const seen = new Set(ops.map(o => o.id));
      for ( const st of ownEls ) {
        if ( seen.has(st.id) ) continue;
        const n = clone(st);
        n.system.layerId = area ? newEff : "";
        ops.push({ action: "update", id: st.id, state: n });
      }
    }
    await this._saveTypesUndoable(nextTypes, { prevTypes, prevFolders: folders, nextFolders, ops, label: "folder" });
    this.changed("ui");
  },

  /** Папки типов, которые можно положить в слой: для выбора в окне «Слои». */
  layerFolderPick() {
    return TYPE_KINDS.flatMap(kind => this.folderTree(kind).map(f => ({ ...f, kind })));
  }
};
