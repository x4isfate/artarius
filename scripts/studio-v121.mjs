/**
 * Студия 1.2.1: свой значок у отдельной метки поверх значка типа.
 * Значок и галочка «красить» пишутся в system.style метки, как цвет и форма.
 * Если в правке метка из выбранных, значок получают все выбранные метки.
 * Методы примешиваются к Studio (см. studio.mjs, внизу). Без Foundry и PIXI.
 */
import { isLibraryIcon } from "./data/icons.mjs";

const clone = x => JSON.parse(JSON.stringify(x));

export const StudioV121 = {

  /** Метки, которые меняет правка значка метки id: все выбранные, если она среди них, иначе одна она. */
  markIconTargets(id) {
    const sel = this.markSel?.has(id) ? this.selectedMarks() : [];
    if ( sel.length > 1 ) return sel;
    const st = this.stateOf(id);
    return st?.system.kind === "object" ? [st] : [];
  },

  /** Раскрыть или свернуть выбор значка в правке метки. */
  toggleMarkIcon(id) {
    if ( this.markIconPick?.id === id ) this.markIconPick = null;
    else this.markIconPick = { id, iconQuery: "", iconCat: "" };
    this.changed("ui");
  },

  /** Поменять вид меток одной записью: fn правит копию style. Одна отмена Ctrl+Z на всё. */
  async _editMarkStyles(id, fn) {
    const ops = [];
    for ( const st of this.markIconTargets(id) ) {
      const next = clone(st);
      const style = { ...(next.system.style ?? {}) };
      fn(style, this.typeById(st.system.typeId)?.style ?? {});
      next.system.style = style;
      ops.push({ action: "update", id: st.id, state: next });
      this._pending?.delete(st.id);
    }
    await this._commit(ops);
    this.changed("ui");
    this.changed("overlay");
  },

  /** Свой значок метки. Значок библиотеки красится, своя картинка по умолчанию нет, как в типе. */
  async setMarkIcon(id, path) {
    path = String(path ?? "").trim();
    if ( !path ) return this.resetMarkIcon(id);
    await this._editMarkStyles(id, (style, base) => {
      style.icon = path;
      style.tint = isLibraryIcon(path);
      // Эмодзи типа рисуется поверх значка: свой значок его гасит.
      if ( base.emoji ) style.emoji = "";
    });
  },

  /** Красить ли свой значок метки цветом метки. */
  async setMarkTint(id, on) {
    await this._editMarkStyles(id, style => { style.tint = !!on; });
  },

  /** «Как у типа»: снять свой значок, метка снова берёт значок типа. */
  async resetMarkIcon(id) {
    await this._editMarkStyles(id, style => {
      delete style.icon;
      delete style.tint;
      if ( style.emoji === "" ) delete style.emoji;
    });
  }
};
