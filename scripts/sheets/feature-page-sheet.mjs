import { canSee, demiurgesOf } from "../data/access.mjs";
import { MODULE_ID } from "../constants.mjs";
import { getTypes, getLayers, ownedActorIds, pageToState } from "../data/store.mjs";
import { localTypes, localLayers } from "../data/localize.mjs";
import { formatStatus } from "../review/ops.mjs";

const { JournalEntryPageHandlebarsSheet } = foundry.applications.sheets.journal;

/**
 * Страница элемента в журнале-атласе. Показывает карточку элемента; править его
 * удобнее на карте, поэтому и в режиме правки здесь только карточка и кнопка «На карте».
 */
export default class FeaturePageSheet extends JournalEntryPageHandlebarsSheet {
  static DEFAULT_OPTIONS = {
    classes: ["vitruvium", "vmap-page"],
    actions: { showOnMap: FeaturePageSheet.#onShowOnMap }
  };

  static VIEW_PARTS = {
    content: { template: `modules/${MODULE_ID}/templates/feature-page.hbs` }
  };

  static EDIT_PARTS = Object.fromEntries(Object.entries({
    header: super.EDIT_PARTS?.header,
    content: { template: `modules/${MODULE_ID}/templates/feature-page.hbs` },
    footer: super.EDIT_PARTS?.footer
  }).filter(([, v]) => v));

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const page = this.document;
    const sys = page.system;
    const atlas = page.parent;
    const types = localTypes(getTypes(atlas));
    const mine = ownedActorIds(game.user);
    const visible = p => !!p && canSee(pageToState(p), game.user.id, game.user.isGM, mine, types);
    // Скрытый элемент не показывается и тем, у кого права на журнал шире обычных.
    if ( !visible(page) ) {
      context.feature = { name: game.i18n.localize("ART.Obj.hiddenPage"), kindLabel: "", statuses: [], aspects: [], links: [] };
      return context;
    }
    const type = types.find(t => t.id === sys.typeId);
    const layer = localLayers(getLayers(atlas)).find(l => l.id === sys.layerId);
    const demiurges = [];
    for ( const id of demiurgesOf(page) ) demiurges.push(game.actors.get(id) ?? await fromUuid(id).catch(() => null));
    const pages = atlas?.pages;
    const enriched = await foundry.applications.ux.TextEditor.implementation.enrichHTML(page.text?.content ?? "", {
      relativeTo: page, secrets: page.isOwner
    });
    context.feature = {
      name: page.name,
      kindLabel: game.i18n.localize(`ART.Kind.${{ area: "zone", object: "mark", line: "line" }[sys.kind] ?? "mark"}`),
      typeName: type?.name ?? "",
      layerName: sys.kind === "area" ? (layer?.name ?? "") : "",
      demiurge: demiurges.filter(Boolean).map(a => a.name).join(", "),
      description: enriched,
      statuses: (sys.statuses ?? []).map(formatStatus).filter(Boolean),
      aspects: (sys.aspects ?? []).map(a => ({
        label: formatStatus(a), description: a.description,
        statuses: (a.statuses ?? []).map(formatStatus).filter(Boolean)
      })),
      links: (sys.links ?? []).filter(l => visible(pages?.get(l.target))).map(l => ({ name: pages.get(l.target).name, role: l.role })),
      onScene: !!game.scenes.get(atlas?.getFlag(MODULE_ID, "sceneId"))
    };
    return context;
  }

  static async #onShowOnMap() {
    const atlas = this.document.parent;
    const scene = game.scenes.get(atlas?.getFlag(MODULE_ID, "sceneId"));
    if ( !scene ) return;
    const id = this.document.id;
    if ( canvas.scene?.id !== scene.id ) {
      await scene.view();
      await new Promise(resolve => Hooks.once("canvasReady", resolve));
    }
    game.modules.get(MODULE_ID).api.showFeature(id);
  }
}
