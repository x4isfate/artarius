import { MODULE_ID, FEATURE_TYPE, ASPECT_TYPE, CLAIM_STATUS, WORLD_DEFAULTS } from "./constants.mjs";
import { publicFeature, recordEvents } from "./data/chronicle.mjs";
import { prepareMail } from "./review/mailbox.mjs";
import { mountLife, addTrace } from "./ui/life.mjs";
import { closeFrame, renderModuleFrame } from "./ui/gaze-frame.mjs";
import { registerGaze } from "./gaze-settings.mjs";
import { decorateCharacterSheet } from "./ui/actor-sheet.mjs";
import FeatureModel from "./data/feature-model.mjs";
import AspectModel from "./data/aspect-model.mjs";
import NewsApp from "./apps/news-app.mjs";
import * as store from "./data/store.mjs";
import { getAtlas, ensureAtlas, upgradeAtlas, syncOwnership, getClaims, getTypes, pageToState } from "./data/store.mjs";
import HexLayer, { LAYER_NAME, runtime, inputDebug, boardElement } from "./canvas/hex-layer.mjs";
import FoundryBackend, { isWorldScene, worldOf } from "./foundry-backend.mjs";
import Studio from "./studio.mjs";
import ArtariusUI, { EXTRA_ACTIONS } from "./ui/panels.mjs";
import FoundryHost from "./ui/windows.mjs";
import { openGenerator, generateTestWorld } from "./apps/generator.mjs";
import { resizeWorld, sceneDims } from "./apps/world-size.mjs";
import { normalizeDims, sceneSizeFor } from "./hex/dims.mjs";
import FeaturePageSheet from "./sheets/feature-page-sheet.mjs";
import GuideApp from "./apps/guide-app.mjs";
import AzgaarApp, { AzgaarGenerator, importAzgaar, importAzgaarText } from "./apps/azgaar-app.mjs";
import { checkForUpdate } from "./update-check.mjs";
import { onDirectCommit, bindChange } from "./review/chat.mjs";
import { receivePrivate } from "./review/private.mjs";
import { changeNote, refreshRecipients } from "./review/notes.mjs";
import { answerReview } from "./review/claims.mjs";
import { SOCKET, onSocket, onCheckMessage, onCheckUpdated, autoApplyTrusted, rollForClaim } from "./review/claims.mjs";
import { markCell, cellsInShapes, cellKey } from "./data/world.mjs";
import { esc } from "./ui/dom.mjs";

const L = k => game.i18n.localize(k);

/* ------------------------------------------------------------------ */
/*  Подключение                                                        */
/* ------------------------------------------------------------------ */

Hooks.once("init", () => {
  CONFIG.JournalEntryPage.dataModels[FEATURE_TYPE] = FeatureModel;
  CONFIG.Item.dataModels[ASPECT_TYPE] = AspectModel;
  CONFIG.Canvas.layers[LAYER_NAME] = { layerClass: HexLayer, group: "interface" };

  try {
    foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntryPage, MODULE_ID, FeaturePageSheet, {
      types: [FEATURE_TYPE], makeDefault: true, label: "VMAP.Sheet.page"
    });
  } catch(err) {
    console.warn(`${MODULE_ID} | page sheet`, err);
  }

  const S = (key, data) => game.settings.register(MODULE_ID, key, data);
  registerGaze(S);
  S("autoApplyOnSuccess", {
    name: "VMAP.Settings.autoApplyOnSuccess.name", hint: "VMAP.Settings.autoApplyOnSuccess.hint",
    scope: "world", config: true, type: Boolean, default: true, onChange: () => runtime.backend?.emit()
  });
  S("mailboxes", {scope:"world",config:false,type:Object,default:{},onChange:()=>runtime.backend?.emit()});
  S("decisionVault", {scope:"world",config:false,type:String,default:""});
  S("trustedUsers", { scope: "world", config: false, type: Array, default: [] });
  S("guideSeen", { scope: "client", config: false, type: Boolean, default: false });
  // «Что нового»: версия, до которой окно не показывать (галочка «Не показывать до следующей версии»).
  S("newsSeen", { scope: "client", config: false, type: String, default: "" });
  S("checkUpdates", {
    name: "VMAP.Settings.checkUpdates.name", hint: "VMAP.Settings.checkUpdates.hint",
    scope: "world", config: true, type: Boolean, default: true
  });
  S("notifiedVersion", { scope: "world", config: false, type: String, default: "" });
  S("hiddenLayers", { scope: "client", config: false, type: Array, default: [], onChange: () => runtime.backend?.emitView() });
  S("layerPresets", { scope: "client", config: false, type: Array, default: [], onChange: () => runtime.backend?.emit() });
  S("windows", { scope: "client", config: false, type: Object, default: {} });
  S("permissions", { scope: "world", config: false, type: Object, default: {}, onChange: () => runtime.backend?.emit() });
  // Сообщения об изменениях карты выключены по умолчанию: их рисует у себя каждый игрок.
  S("chatChanges", {
    name: "ART.Chat.setting", hint: "ART.Chat.settingHint",
    scope: "world", config: true, type: Boolean, default: false
  });

  // 1.0.1: размер значков меток в окнах, меню и быстром осмотре (на карте метки не меняются).
  const applyIconScale = v => document.documentElement.style.setProperty("--art-ik", String((Number(v) || 100) / 100));
  S("iconScale", {
    name: "ART.Settings.iconScale.name", hint: "ART.Settings.iconScale.hint",
    scope: "world", config: true, type: Number, range: { min: 75, max: 200, step: 5 }, default: 100,
    onChange: applyIconScale
  });
  applyIconScale(game.settings.get(MODULE_ID, "iconScale"));

  const backend = new FoundryBackend();
  const studio = new Studio(backend);
  runtime.backend = backend;
  runtime.studio = studio;
  runtime.isWorld = () => isWorldScene();
  // Кнопки в колонке инструментов (группа Артария слева).
  runtime.buttons = {
    queue: () => studio.setMode("players"),
    layers: () => studio.toggleLayers(),
    aspects: () => studio.toggleAspects(),
    settings: () => (studio.settings.open ? studio.closeSettings() : studio.openSettings()),
    generator: () => openGenerator(),
    guide: () => GuideApp.open()
  };
  runtime.extraButtons = () => [...EXTRA_ACTIONS.values()];

  game.modules.get(MODULE_ID).api = {
    /** Версия API. Растёт при несовместимых изменениях. 2 — гекс-мир (0.3). */
    version: 2,
    backend, studio, store,
    isWorldScene, worldOf,
    openGuide: () => GuideApp.open(),
    /** Окно «Что нового»: весь список изменений, новая версия раскрыта. */
    openNews: () => NewsApp.open(),
    openAzgaar: () => AzgaarApp.open(),
    openAzgaarGenerator: () => AzgaarGenerator.open(),
    /** Окно генератора тестового мира. generateTestWorld(options) — то же без окна. */
    openGenerator: () => openGenerator(),
    /** Отладка мыши: api.debugInput(true) пишет каждое нажатие на холсте в консоль. */
    debugInput: (on = true) => { inputDebug.on = !!on; inputDebug.warned = false; return inputDebug.on; },
    generateTestWorld: options => generateTestWorld(options),
    openWorldSettings: () => openWorldSettings(),
    applyWorldSettings: (values, options) => applyWorldSettings(values, options),
    worldInfo: () => worldInfo(),
    importAzgaarText: (text, fileName, options) => importAzgaarText(text, fileName, options),
    /** Перестроить поле: resizeWorld({ cols, rows, size }). Элементы переносятся на новое поле. */
    resizeWorld: (dims, scene = canvas.scene, options = {}) => resizeWorld(scene, dims, options),
    /** Размер поля текущей сцены: { cols, rows, size }. */
    sceneDims: (scene = canvas.scene) => sceneDims(scene),
    createWorldScene: options => createWorldScene(options),
    importAzgaar,
    getAtlas, ensureAtlas,
    /** Выбрать инструмент: "select" | "zone" | "mark" | "line" | null. */
    setTool: tool => studio.setTool(tool, { toggle: false }),
    /** Открыть гекс [i, j] в карточке. */
    inspect: cell => studio.inspect(cell),
    /** Найти элемент по id: открыть его гекс, раскрыть карточку и навести камеру. */
    showFeature: id => showFeature(id),
    /**
     * Своя кнопка в группе Артария слева: { id, label, icon, onClick, gmOnly?, visible? }.
     * icon — имя Font Awesome ("cloud-sun") или классы ("fa-solid fa-cloud-sun"). Можно и (id, { … }).
     */
    registerQuickAction: (idOrDef, action = {}) => {
      const def = typeof idOrDef === "object" ? idOrDef : { ...action, id: idOrDef };
      if ( !def?.id ) throw new Error("artarius | registerQuickAction: id is required");
      if ( typeof def.label === "string" && game.i18n?.has?.(def.label) ) def.label = game.i18n.localize(def.label);
      EXTRA_ACTIONS.set(def.id, def);
      studio.changed("ui");
      try { ui.controls?.render({ reset: true }); } catch { /* панель ещё не готова */ }
    },
    unregisterQuickAction: id => { EXTRA_ACTIONS.delete(id); studio.changed("ui"); },
    refresh: () => backend.emit(),
    layer: () => canvas[LAYER_NAME]
  };
  Hooks.callAll("artarius.init", game.modules.get(MODULE_ID).api);
});

/**
 * Ошибки модуля видны на экране, а не только в консоли: при поломке у игрока сразу есть текст, который можно прислать.
 * Каждая ошибка показывается один раз за сессию.
 */
const shownErrors = new Set();
function showModuleError(err) {
  const stack = String(err?.stack ?? "");
  if ( !stack.includes(`modules/${MODULE_ID}/`) ) return;
  const at = /modules\/artarius\/([^\s)]+)/.exec(stack)?.[1] ?? "";
  const message = `${err?.message ?? err}${at ? ` (${at})` : ""}`;
  if ( shownErrors.has(message) ) return;
  shownErrors.add(message);
  console.error(`${MODULE_ID} |`, err);
  ui.notifications?.error(game.i18n?.format("VMAP.Notify.error", { message }) ?? message, { permanent: true });
}
window.addEventListener("error", ev => showModuleError(ev.error));
window.addEventListener("unhandledrejection", ev => showModuleError(ev.reason));
// Ошибки внутри хуков Foundry ловит сам и пишет в консоль; хук "error" отдаёт их сюда.
Hooks.on("error", (location, err) => showModuleError(err));
Hooks.on("closeApplicationV2", closeFrame);
Hooks.on("closeVitruviumActorSheet", closeFrame);
Hooks.on("closeStatsWindow", closeFrame);
Hooks.on("renderActorSheet", decorateCharacterSheet);
Hooks.on("renderApplicationV2", decorateCharacterSheet);
Hooks.on("renderApplicationV2", renderModuleFrame);
Hooks.on("renderActorSheetV2", decorateCharacterSheet);
Hooks.on("renderVitruviumActorSheet", decorateCharacterSheet);
Hooks.on("renderStatsWindow", decorateCharacterSheet);

Hooks.once("ready", () => {
  const { backend, studio } = runtime;
  game.socket.on(SOCKET, onSocket);
  prepareMail();
  guardPages(allAtlases());
  rememberClaimStatuses();
  const host = new FoundryHost({ onClose: name => runtime.ui?.windowClosed(name) });
  runtime.ui = new ArtariusUI(studio, backend, { host, project: screenPoint });
  runtime.ui.life=mountLife(runtime.ui);
  Hooks.on("renderActorSheetV2",(sheet,html)=>addTrace(runtime.ui,sheet,html));
  Hooks.on("renderActorSheet",(sheet,html)=>addTrace(runtime.ui,sheet,html));
  Hooks.on("renderApplicationV2",(sheet,html)=>{if(sheet.document?.documentName==="Actor")addTrace(runtime.ui,sheet,html)});
  host.onDockChange = () => runtime.ui?.render();
  // Прикреплённое окно открылось, закрылось или подвинулось: нижним панелям нужно новое место.
  host.onLayout = () => runtime.ui?.placeBars();
  // Свёрнутая или развёрнутая боковая панель Foundry меняет край, к которому прижата правая панель.
  Hooks.on("renderSidebar", () => runtime.ui.life.fitSidebar());
  Hooks.on("collapseSidebar", () => {
    runtime.ui.life.fitSidebar();
    setTimeout(() => host._onResize(), 250);
  });
  syncUI();
  if ( !game.settings.get(MODULE_ID, "guideSeen") && isWorldScene() ) {
    GuideApp.open();
    game.settings.set(MODULE_ID, "guideSeen", true);
    // Тот, кто впервые открыл «Как играть», про эту версию уже прочитал.
    game.settings.set(MODULE_ID, "newsSeen", game.modules.get(MODULE_ID)?.version ?? "");
  } else if ( game.user.isGM && NewsApp.shouldShow() ) NewsApp.open();
  if ( game.modules.get(MODULE_ID)?.manifest ) checkForUpdate();
  Hooks.callAll("artarius.ready", game.modules.get(MODULE_ID).api);
});

/** Точка сцены → пиксели окна браузера (для панели на гексе). */
function screenPoint(pt) {
  const el = boardElement();
  const r = el.getBoundingClientRect();
  const p = canvas.stage.worldTransform.apply(new PIXI.Point(pt.x, pt.y));
  return { x: r.left + p.x, y: r.top + p.y };
}

/** Показать или спрятать окна: они живут только на сцене Артария. */
function syncUI() {
  const ui2 = runtime.ui;
  if ( !ui2 ) return;
  ui2.hidden = !(canvas?.ready && isWorldScene());
  ui2.life?.refresh();
}

Hooks.on("canvasPan", (board, position) => {
  board?.[LAYER_NAME]?.renderer?.setScale(position?.scale ?? board.stage?.scale?.x ?? 1);
});

Hooks.on("canvasTearDown", () => {
  for ( const d of document.querySelectorAll("dialog.art-life") ) d.close();
  // Недописанная правка карточки принадлежит этой сцене: записываем, пока её не сменили.
  runtime.studio?.flush();
});
Hooks.on("canvasReady", async () => {
  const { backend, studio } = runtime;
  if ( !backend ) return;
  backend.grid.reset();
  const scene=canvas.scene;
  studio.tool = null;
  studio.selection.clear();
  studio.inspected = null;
  studio.openId = null;
  studio.rightOpen = false;
  studio.hudOpen = false;
  studio.markDrag = null;
  studio.line.points = [];
  studio.markSel?.clear();
  studio.box = null;
  studio.hudMenu = null;
  studio.clearHistory?.();
  studio.flush();
  syncUI();
  if ( isWorldScene() && game.user.isGM ) {
    const atlas = await ensureAtlas(canvas.scene);
    if ( await upgradeAtlas(atlas) ) await migrateAreas(atlas);
    // Превью в списке сцен: снимаем один раз, если его ещё нет. Дальше его обновляют импорт, генератор и кнопка.
    if ( !canvas.scene.thumb ) scheduleThumb(1500);
  }
  if(canvas.scene!==scene)return;
  try { ui.controls?.render({ reset: true }); } catch { /* панель ещё не готова */ }
  if(isWorldScene()&&studio.tool==null)studio.setTool("select",{toggle:false});
  backend.emit();
});

// Retain native Foundry controls, handlers and access checks. Only collapse
// the list while our layer is active. On ordinary scenes offer accessible maps.
function sceneSwitcher(root) {
  const list=root?.querySelector("#scene-controls-layers");
  if(!list)return;
  list.querySelectorAll(".ax-switch").forEach(n=>n.remove());
  list.classList.remove("ax-fold");
  const world=isWorldScene();
  const maps=world?[]:[...game.scenes].filter(s=>isWorldScene(s)&&s.visible&&s.view);
  if(!world&&!maps.length)return;
  const on=world&&ui.controls?.control?.name===LAYER_NAME;
  const item=document.createElement("li"),toggle=document.createElement("button");
  item.className="ax-switch";toggle.type="button";item.append(toggle);
  toggle.className="control ui-control"+(world?"":" fa-solid fa-map");
  if(world){
    const logo=document.createElement("img");
    const asset="icons/vtt-512.png";
    logo.src=foundry.utils.getRoute?.(asset)??asset;
    logo.alt="";logo.className="ax-foundry-logo";
    logo.addEventListener("error",()=>{
      logo.remove();
      toggle.classList.add("fa-solid","fa-hammer");
    },{once:true});
    toggle.append(logo);
  }
  toggle.title=L(world?"ART.Controls.foundry":"ART.Controls.maps");
  toggle.setAttribute("aria-label",toggle.title);
  if(world){
    list.prepend(item);
    list.classList.toggle("ax-fold",on);
    const our=list.querySelector(`[data-control="${LAYER_NAME}"]`)?.closest("li");
    if(our)list.insertBefore(our,item);
  }else{
    list.append(item);
    for(const map of maps){
      const btn=document.createElement("button");
      btn.type="button";btn.textContent=map.name;btn.hidden=true;
      btn.onclick=()=>map.view();item.append(btn);
    }
  }
  toggle.setAttribute("aria-expanded",String(world&&!on));
  toggle.onclick=()=>{
    const open=toggle.getAttribute("aria-expanded")!=="true";
    toggle.setAttribute("aria-expanded",String(open));
    if(world)list.classList.toggle("ax-fold",!open);
    else for(const btn of item.querySelectorAll("button:not(:first-child)"))btn.hidden=!open;
  };
}

// Окно инструмента закрыли крестиком, а потом снова нажали тот же инструмент в колонке Foundry.
// Foundry повторный щелчок по активному инструменту не сообщает, поэтому слушаем кнопку сами.
Hooks.on("renderSceneControls", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  sceneSwitcher(root);
  root?.querySelector("#scene-controls-tools")?.classList.toggle("art-ruby-tools", ui.controls?.control?.name === LAYER_NAME);
  if ( !root || root.dataset.artBound ) return;
  root.dataset.artBound = "1";
  root.addEventListener("click", ev => {
    const btn = ev.target.closest?.("[data-tool]");
    if ( !btn || ui.controls?.control?.name !== LAYER_NAME || !runtime.ui?.leftClosed ) return;
    if ( btn.dataset.tool !== runtime.ui.leftClosed.tool ) return;
    runtime.ui.leftClosed = null;
    runtime.studio?.changed("ui");
  });
});

let thumbTimer = null;
/** Снять превью сцены чуть позже: холст должен успеть перерисоваться. */
function scheduleThumb(delay = 1200) {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(() => runtime.backend?.updateThumb(), delay);
}
Hooks.on("artarius.commit", onDirectCommit);

// Новый мир и импорт заменяют элементы пачкой, мимо истории: старые шаги Ctrl+Z к новой карте не относятся.
for ( const hook of ["artarius.importAzgaar", "artarius.generate"] ) Hooks.on(hook, () => {
  runtime.studio?.clearHistory();
  scheduleThumb();
});

/**
 * Области 0.2 → зоны на гексах. Свободный контур переходит в гексы под ним.
 * Клетки, нарисованные на другой сетке, пересчитываются по их центрам.
 */
async function migrateAreas(atlas) {
  const grid = runtime.backend.grid;
  const all = grid.allCells();
  const T = CONST.GRID_TYPES;
  const updates = [];
  for ( const page of atlas.pages ) {
    if ( page.type !== FEATURE_TYPE || page.system.kind !== "area" ) continue;
    try {
      const g = page._source.system?.geometry ?? {};
      const old = g.grid;
      let cells = (g.cells ?? []).map(c => [Number(c[0]), Number(c[1])]);
      const sameGrid = !old || (old.type === canvas.grid.type && old.size === canvas.grid.size);
      if ( !sameGrid && cells.length ) {
        const cfg = { size: old.size, columns: [T.HEXODDQ, T.HEXEVENQ].includes(old.type), even: [T.HEXEVENR, T.HEXEVENQ].includes(old.type) };
        const G = old.type === T.SQUARE ? foundry.grid.SquareGrid : foundry.grid.HexagonalGrid;
        const was = new G(cfg);
        cells = cells.map(([i, j]) => grid.cellAt(was.getCenterPoint({ i, j })));
      }
      cells.push(...cellsInShapes(g.shapes, all, grid.center));
      const seen = new Set();
      cells = cells.filter(c => grid.inBounds(c) && !seen.has(cellKey(c)) && seen.add(cellKey(c)));
      if ( sameGrid && !(g.shapes?.length) ) continue;
      updates.push({ _id: page.id, "system.geometry": { cells, shapes: [], grid: { type: canvas.grid.type, size: canvas.grid.size } } });
    } catch(err) {
      console.warn(`${MODULE_ID} | migrate area ${page.id}`, err);
    }
  }
  if ( updates.length ) await atlas.updateEmbeddedDocuments("JournalEntryPage", updates);
}

/* ------------------------------------------------------------------ */
/*  Данные поменялись: перерисовать                                    */
/* ------------------------------------------------------------------ */

const emit = () => runtime.backend?.emit();
const isCurrentAtlas = journal => !!journal && journal === getAtlas(canvas?.scene);

/**
 * Права на страницы скрытых элементов: игрок не должен открыть их через журнал атласа.
 * Сверяются, когда меняются видимость типов, игроки или владельцы персонажей. Пишет один мастер.
 */
const unguarded = new Set();
let guardTimer = null;
function guardPages(atlases) {
  refreshRecipients();
  if ( !game.user.isGM || game.users.activeGM?.isSelf === false ) return;
  for ( const atlas of atlases ) if ( atlas ) unguarded.add(atlas);
  clearTimeout(guardTimer);
  guardTimer = setTimeout(async () => {
    const list = [...unguarded];
    unguarded.clear();
    for ( const atlas of list ) if ( game.journal.get(atlas.id) ) await syncOwnership(atlas).catch(err => console.error(`${MODULE_ID} | page ownership`, err));
  }, 300);
}
const allAtlases = () => game.journal.filter(j => j.getFlag(MODULE_ID, "sceneId"));

for ( const hook of ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage"] ) {
  Hooks.on(hook, (page,change) => {
    if ( page.type !== FEATURE_TYPE ) return;
    emit();
    const sys=change?.system;
    if(hook==="deleteJournalEntryPage"||change?.ownership||sys&&["typeId","visibility","author","demiurge","demiurges"].some(k=>k in sys))
      refreshRecipients();
  });
}
// An article update should refresh the open card, not invalidate the map.
for (const hook of ["createJournalEntryPage","updateJournalEntryPage","deleteJournalEntryPage","updateJournalEntry","deleteJournalEntry"]) {
  Hooks.on(hook, doc => {
    if ((doc.parent ?? doc).getFlag?.(MODULE_ID, "articlesFor")) runtime.ui?.readPage?.refreshArticle?.();
  });
}
// Changes in public journal text, including edits in Foundry's native editor.
// The journal body and private page titles never enter the map history.
Hooks.on("updateJournalEntryPage",(page,change,options,userId)=>{
  if(!game.user.isGM||game.users.activeGM?.isSelf===false||change.text?.content===undefined)return;
  const atlasId=page.parent?.getFlag(MODULE_ID,"articlesFor");
  const id=page.getFlag(MODULE_ID,"feature");
  if(!atlasId||!id||page.ownership?.default<2||!page.ownership?.default||
    Object.values(page.ownership).some(v=>v<2))return;
  const atlas=game.journal.get(atlasId),row=atlas?.pages.get(id);
  if(!row)return;
  const st=pageToState(row);
  if(publicFeature(st,getTypes(atlas)))recordEvents(atlas,[{id,kind:st.system.kind,what:L("ART.Log.article"),by:userId??game.user.id}]).catch(console.warn);
});
Hooks.on("updateJournalEntry", (journal, change) => {
  if ( isCurrentAtlas(journal) ) emit();
  if ( change.flags?.[MODULE_ID]?.types && journal.getFlag(MODULE_ID, "sceneId") ) guardPages([journal]);
});
// Личный журнал игрока удалили: мастер заводит новый, иначе игроку некуда отправлять заявки.
Hooks.on("deleteJournalEntry", journal => {
  if ( journal.getFlag(MODULE_ID, "privateFor") ) prepareMail();
  emit();
});
Hooks.on("createJournalEntry", () => emit());
// Карте от персонажа нужны имя, портрет и владельцы. Хиты и ходы в бою её не касаются.
Hooks.on("updateActor", (actor, change) => {
  if ( ["name", "img", "ownership"].some(k => k in change) ) emit();
  if ( "ownership" in change ) guardPages(allAtlases());
});
// Аспекты — предметы Foundry: их правка и папки перерисовывают окна.
for ( const hook of ["createItem", "updateItem", "deleteItem"] ) {
  Hooks.on(hook, item => { if ( item.type === ASPECT_TYPE ) emit(); });
}
for ( const hook of ["createFolder", "updateFolder", "deleteFolder"] ) {
  Hooks.on(hook, folder => { if ( folder.type === "Item" ) emit(); });
}

/**
 * Аспект бросили на карту (из окна «Аспекты» или из списка предметов Foundry):
 * он ложится на метку, линию или верхнюю зону под курсором.
 */
Hooks.on("dropCanvasData", (cnv, data) => {
  if ( data?.type !== "Item" || !isWorldScene() || !runtime.studio ) return;
  const id = data.artariusAspect ?? (String(data.uuid ?? "").startsWith("Item.") ? data.uuid.slice(5) : null);
  const item = id ? game.items.get(id) : null;
  if ( item?.type !== ASPECT_TYPE ) return;
  runtime.studio.dropAspect(item.id, { x: data.x, y: data.y });
  return false;
});
Hooks.on("createActor", () => emit());
Hooks.on("deleteActor", () => emit());

Hooks.on("updateScene", (scene, changes) => {
  if ( scene !== canvas?.scene ) return;
  // Стиль берега перерисовывает только карту, без перестройки холста.
  const flat = Object.keys(foundry.utils.flattenObject(changes));
  const coastOnly = flat.length && flat.every(k => k.startsWith(`flags.${MODULE_ID}.world.coast`) || k.startsWith(`flags.${MODULE_ID}.world.-=coast`) || k === "_id");
  const worldChanged = foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.world`) && !coastOnly;
  const gridChanged = "grid" in changes || "width" in changes || "height" in changes || "padding" in changes;
  if ( worldChanged || gridChanged ) {
    // Режим сцены или сетка поменялись: холст перерисует Foundry, если поменялась сетка; иначе сами.
    if ( !gridChanged ) canvas.draw();
  } else if ( foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`) ) emit();
});

Hooks.on("createUser", () => { prepareMail(); guardPages(allAtlases()); });
Hooks.on("updateJournalEntry", (doc, change, options, sender) => {
  if(change.flags?.artarius?.request) void receivePrivate(doc,change,sender,{answer:answerReview,note:changeNote});
  if(change.flags?.artarius?.records||change.flags?.artarius?.archive) runtime.ui?.readPage?.refreshNotes?.();
  const id = doc.getFlag(MODULE_ID, "privateFor");
  if (!id || (!game.user.isGM && game.user.id !== id) || game.settings.get(MODULE_ID,"mailboxes")?.[id] !== doc.id) return;
  const user = game.users.get(id);
  if (!user || !Object.keys(change.flags?.artarius ?? {}).some(k=>!["busy","request","-=request","reply"].includes(k))) return;
  emit();
  if (change.flags.artarius.types) guardPages(allAtlases());
  if (user.id === game.user.id) announceDecisions(user);
  if (game.user.isGM && change.flags.artarius.claims) autoApplyTrusted(user).catch(console.error);
});
Hooks.on("updateUser", (user, changes) => {
  runtime.ui?.life?.refresh();
  // Закреплённый персонаж решает, демиург ли игрок, и кто видит скрытое.
  if ( "character" in changes ) emit();
  if ( "character" in changes || "role" in changes ) guardPages(allAtlases());
  if ( !foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`) ) return;
  emit();
  if ( user.isSelf ) announceDecisions(user);
  if ( game.user.isGM ) autoApplyTrusted(user);
});

/* ------------------------------------------------------------------ */
/*  Решения по заявкам: сообщить игроку                                */
/* ------------------------------------------------------------------ */

let knownStatuses = new Map();

function rememberClaimStatuses() {
  knownStatuses = new Map(getClaims(game.user).map(c => [c.id, c.status]));
}

function announceDecisions(user) {
  if ( user.isGM ) return rememberClaimStatuses();
  for ( const claim of getClaims(user) ) {
    const before = knownStatuses.get(claim.id);
    if ( !before || before === claim.status ) continue;
    const key = {
      [CLAIM_STATUS.applied]: "VMAP.Claims.youApplied",
      [CLAIM_STATUS.rejected]: "VMAP.Claims.youRejected",
      [CLAIM_STATUS.check]: "VMAP.Claims.youCheck"
    }[claim.status];
    if ( key ) ui.notifications.info(game.i18n.format(key, { title: claim.title }));
  }
  rememberClaimStatuses();
}

/* ------------------------------------------------------------------ */
/*  Чат: карточка проверки по заявке                                   */
/* ------------------------------------------------------------------ */

Hooks.on("renderChatMessageHTML", (message, html) => {
  bindChange(message, html, runtime.studio);
  const flag = message.getFlag(MODULE_ID, "claimCheck");
  if ( !flag ) return;
  const btn = html.querySelector("[data-vmap-claim-roll]");
  if ( !btn ) return;
  const claim = getClaims(game.users.get(flag.userId)).find(c => c.id === flag.claimId);
  const canRoll = (flag.userId === game.user.id || game.user.isGM) && claim?.status === CLAIM_STATUS.check
    && claim?.messageId === message.id;
  if ( !canRoll ) {
    btn.disabled = true;
    if ( claim && claim.status !== CLAIM_STATUS.check ) btn.textContent = L(`VMAP.ClaimStatus.${claim.status}`);
    return;
  }
  btn.addEventListener("click", ev => {
    ev.preventDefault();
    rollForClaim(message);
  });
});

Hooks.on("createChatMessage", message => onCheckMessage(message));
Hooks.on("updateChatMessage", (message, changes) => onCheckUpdated(message, changes));

/* ------------------------------------------------------------------ */
/*  Сцена Артария: переключатель в настройках сцены                    */
/* ------------------------------------------------------------------ */

Hooks.on("renderSceneConfig", (app, html) => {
  try {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if ( !root || root.querySelector(".artarius-scene-toggle") ) return;
    const scene = app.document;
    const world = worldOf(scene);
    const tab = root.querySelector('.tab[data-tab="grid"]') ?? root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector("form, .window-content");
    if ( !tab ) return;
    const box = document.createElement("fieldset");
    box.className = "artarius-scene-toggle";
    box.innerHTML = `<legend>Artarius</legend>
      <div class="form-group">
        <label>${esc(L("ART.Scene.enabled"))}</label>
        <div class="form-fields"><input type="checkbox" name="flags.${MODULE_ID}.world.enabled" ${world.enabled ? "checked" : ""}></div>
        <p class="hint">${esc(L("ART.Scene.enabledHint"))}</p>
      </div>
      <div class="form-group">
        <label>${esc(L("ART.Scene.baseColor"))}</label>
        <div class="form-fields"><input type="color" name="flags.${MODULE_ID}.world.baseColor" value="${esc(world.baseColor)}"></div>
      </div>`;
    tab.appendChild(box);
    app.setPosition?.({ height: "auto" });
  } catch(err) {
    console.warn(`${MODULE_ID} | scene config`, err);
  }
});

/* Кнопка «Мир Артарии» в списке сцен ------------------------------- */

Hooks.on("renderSceneDirectory", (app, html) => {
  if ( !game.user.isGM ) return;
  try {
    const root = html instanceof HTMLElement ? html : html?.[0];
    if ( !root || root.querySelector(".artarius-new-world") ) return;
    const bar = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
    if ( !bar ) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "artarius-new-world";
    btn.innerHTML = `<i class="fa-solid fa-dice-d6"></i> ${esc(L("ART.Scene.create"))}`;
    btn.addEventListener("click", ev => {
      ev.preventDefault();
      createWorldScene();
    });
    bar.appendChild(btn);
  } catch(err) {
    console.warn(`${MODULE_ID} | scene directory`, err);
  }
});

/** Новая сцена Артария: гекс-сетка нужного размера и включённый режим. */
async function createWorldScene(options = null) {
  if ( !game.user.isGM ) return;
  let o = options;
  if ( !o ) {
    o = await foundry.applications.api.DialogV2.prompt({
      classes: ["artarius-dialog"],
      window: { title: L("ART.Scene.create") },
      content: `<div class="form-group"><label>${esc(L("ART.Scene.name"))}</label><input type="text" name="name" value="${esc(L("ART.Scene.defaultName"))}"></div>
        <div class="form-group"><label>${esc(L("ART.Scene.cols"))}</label><input type="number" name="cols" value="40" min="5" max="300"></div>
        <div class="form-group"><label>${esc(L("ART.Scene.rows"))}</label><input type="number" name="rows" value="28" min="5" max="300"></div>
        <div class="form-group"><label>${esc(L("ART.Scene.size"))}</label><input type="number" name="size" value="100" min="30" max="400"></div>
        <p class="hint">${esc(L("ART.Scene.createHint"))}</p>`,
      ok: {
        label: L("ART.Scene.createOk"),
        callback: (ev, button) => {
          const f = button.form.elements;
          return { name: f.name.value, cols: Number(f.cols.value), rows: Number(f.rows.value), size: Number(f.size.value) };
        }
      },
      rejectClose: false
    });
    if ( !o ) return;
  }
  const dims = normalizeDims(o);
  const scene = await Scene.implementation.create({
    name: o.name || L("ART.Scene.defaultName"),
    ...sceneSizeFor(dims),
    padding: 0.05,
    grid: { type: CONST.GRID_TYPES.HEXODDR, size: dims.size, color: "#000000", alpha: 0.15 },
    tokenVision: false,
    fog: { exploration: false },
    flags: { [MODULE_ID]: { world: { ...WORLD_DEFAULTS, enabled: true, style: "glass", rough: true } } }
  });
  await scene?.view();
  return scene;
}

/**
 * Настройки мира текущей сцены: размер поля в гексах, размер гекса,
 * цвета пустых гексов и сетки, неровные границы местности.
 */
async function openWorldSettings() {
  const scene = canvas.scene;
  if ( !scene || !game.user.isGM ) return;
  const w = worldOf(scene);
  const d = sceneDims(scene);
  const num = (name, value, min, max, step = 1) => `<input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="${step}">`;
  const row = (label, input, hint = "") => `<div class="form-group"><label>${esc(L(label))}</label><div class="form-fields">${input}</div>${hint ? `<p class="hint">${esc(L(hint))}</p>` : ""}</div>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    classes: ["artarius-dialog"],
    window: { title: L("ART.World.settings") },
    position: { width: 460 },
    content: `<fieldset><legend>${esc(L("ART.World.size"))}</legend>
        ${row("ART.Scene.cols", num("cols", d.cols, 5, 300))}
        ${row("ART.Scene.rows", num("rows", d.rows, 5, 300))}
        ${row("ART.Scene.size", num("size", d.size, 30, 400, 5), "ART.World.sizeHint")}
      </fieldset>
      ${row("ART.Scene.baseColor", `<input type="color" name="baseColor" value="${esc(w.baseColor)}">`)}
      ${row("ART.Scene.gridColor", `<input type="color" name="gridColor" value="${esc(w.gridColor)}">`)}
      ${row("ART.Scene.gridAlpha", num("gridAlpha", w.gridAlpha, 0, 1, 0.05))}
      ${row("ART.World.style", `<select name="style">${["glass", "atlas", "flat"].map(v => `<option value="${v}" ${(w.style ?? "atlas") === v ? "selected" : ""}>${esc(L(`ART.World.style_${v}`))}</option>`).join("")}</select>`, "ART.World.styleHint")}
      <div class="art-glass-only">${row("ART.World.glass", num("glass", w.glass ?? 74, 0, 100))}
      ${row("ART.World.edgeMotifs", `<input type="checkbox" name="edgeMotifs" ${w.edgeMotifs ? "checked" : ""}>`)}
      ${row("ART.World.glassMarks", `<select name="glassMarks">${["auto", "marker", "badge", "model", "icon", "classic"].map(v => `<option value="${v}" ${(w.glassMarks ?? "auto") === v ? "selected" : ""}>${esc(L(`ART.World.glassMarks_${v}`))}</option>`).join("")}</select>`)}</div>
      ${row("ART.World.rough", `<input type="checkbox" name="rough" ${w.rough ? "checked" : ""}>`, "ART.World.roughHint")}
      <p class="hint">${esc(L("ART.Scene.settingsHint"))}</p>`,
    ok: {
      label: L("ART.Save"),
      callback: (ev, button) => {
        const f = button.form.elements;
        return {
          dims: { cols: Number(f.cols.value), rows: Number(f.rows.value), size: Number(f.size.value) },
          world: {
            baseColor: f.baseColor.value, gridColor: f.gridColor.value,
            gridAlpha: Math.max(0, Math.min(1, Number(f.gridAlpha.value) || 0)),
            rough: f.rough.checked, style: f.style.value, edgeMotifs: f.edgeMotifs.checked,
            glass: Math.min(100, Math.max(0, Number(f.glass.value))), glassMarks: f.glassMarks.value
          }
        };
      }
    },
    rejectClose: false
  });
  if ( !result ) return;
  await applyWorldSettings(result, { ask: true });
}

/**
 * Записать настройки мира: { dims: { cols, rows, size }, world: { baseColor, gridColor, gridAlpha, rough } }.
 * ask — спросить, если на меньшем поле что-то пропадёт. Отказ возвращает false, тогда не меняется ничего.
 */
async function applyWorldSettings({ dims, world }, { ask = false } = {}) {
  const scene = canvas.scene;
  if ( !scene || !game.user.isGM ) return;
  // Сначала поле: правка флагов тоже перерисовывает холст и сбила бы ожидание перерисовки после смены сетки.
  const resized = dims ? await resizeWorld(scene, dims, { ask }) : false;
  if ( resized === null ) return false;
  if ( resized ) ui.notifications.info(game.i18n.format("ART.World.resized", normalizeDims(dims)));
  if ( world ) {
    const settings = { ...worldOf(scene), ...world };
    if ( typeof world.rough === "boolean" ) settings.roughSet = true;
    await scene.update({ [`flags.${MODULE_ID}.world`]: settings });
  }
}

/** Что показать во вкладке «Мир»: размер поля, цвета, число игроков. */
function worldInfo(scene = canvas.scene) {
  if ( !scene ) return null;
  return {
    dims: sceneDims(scene),
    world: worldOf(scene),
    roughDefault: worldOf(scene).rough || !scene.getFlag(MODULE_ID, "world")?.roughSet,
    players: game.users.filter(u => !u.isGM).length
  };
}

/** Найти элемент: открыть его гекс, раскрыть строку и навести камеру. */
function showFeature(id) {
  const { studio, backend } = runtime;
  const s = studio.stateOf(id);
  if ( !s ) return ui.notifications.warn(L("VMAP.Notify.featureMissing"));
  let cell;
  if ( s.system.kind === "object" ) cell = markCell(s, backend.grid.cellAt);
  else if ( s.system.kind === "area" ) cell = (s.system.geometry?.cells ?? [])[0];
  else {
    const p = (s.system.geometry?.points ?? [])[0];
    if ( p ) cell = backend.grid.cellAt({ x: p[0], y: p[1] });
  }
  if ( cell ) studio.inspect(cell, { details: true });
  studio.openId = id;
  studio.panTo(id);
  studio.changed("ui");
}
