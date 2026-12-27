/**
 * Дымовой тест связки с Foundry: main.mjs, слой холста, backend поверх документов.
 * Каждый шаг пишет в window.__steps: [название, ok, ошибка?].
 */
import { mailbox, prepareMail } from "../../scripts/review/mailbox.mjs";
import * as F from "./stub.mjs";

const steps = window.__steps = [];
const check = async (name, fn) => {
  try {
    await fn();
    steps.push([name, true]);
  } catch(err) {
    console.error(name, err);
    steps.push([name, false, String(err?.stack ?? err)]);
  }
};
const assert = (cond, msg) => { if ( !cond ) throw new Error(msg); };

const lang = await (await fetch("../../lang/ru.json")).json();
const { gm, p1 } = await F.makeGame(lang);
const grid = F.makeGrid({ size: 100, rows: 10, cols: 14 });
const scene = new F.Scene({ _id: "sc1", name: "Мир", flags: { artarius: { world: { enabled: true } } } });
game.scenes.set(scene.id, scene);
F.makeCanvas(scene, grid);

await import("../../scripts/main.mjs");
const api = () => game.modules.get("artarius").api;
const LAYER = "artarius";

/** Нажатие мыши на холсте: настоящее DOM-событие на элементе <canvas>, координаты экрана. */
const press = (pt, { button = 0, shift = false, alt = false, type = "both" } = {}) => {
  const el = canvas.app.view;
  canvas.stage.transform.updateTransform(PIXI.Transform.IDENTITY);
  const g = canvas.stage.worldTransform.apply(new PIXI.Point(pt.x, pt.y));
  const r = el.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, button, shiftKey: shift, altKey: alt, clientX: r.left + g.x, clientY: r.top + g.y, pointerId: 1 };
  if ( type !== "up" ) el.dispatchEvent(new PointerEvent("pointerdown", init));
  if ( type !== "down" ) el.dispatchEvent(new PointerEvent("pointerup", init));
};
const hexAt = c => grid.hm.center(c);
const win = name => document.getElementById(`artarius-${name}`);
// Панели обновляются в requestAnimationFrame. Таймер может сработать до первого кадра.
const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));

await check("init: слой, модель, настройки, API", async () => {
  Hooks.callAll("init");
  await F.settle();
  assert(CONFIG.Canvas.layers[LAYER]?.layerClass, "слой не зарегистрирован");
  assert(CONFIG.JournalEntryPage.dataModels["artarius.feature"], "модель страницы не зарегистрирована");
  assert(api()?.version === 2, "нет API 2");
  for ( const k of ["hiddenLayers", "autoApplyOnSuccess", "trustedUsers", "guideSeen", "checkUpdates", "notifiedVersion"] ) game.settings.get("artarius", k);
});

await check("ready: панели собраны, круглого меню нет", async () => {
  Hooks.callAll("ready");
  await F.settle();
  const parts = Object.keys(api().layer ? {} : {});
  const ui2 = (await import("../../scripts/canvas/hex-layer.mjs")).runtime.ui;
  assert(ui2?.parts?.left && ui2.parts.right && !ui2.parts.turn, "части интерфейса не те");
  assert(!ui2.parts.wheel, "круглое меню осталось");
  assert(!document.getElementById("artarius-ui"), "слой поверх холста остался");
  void parts;
});

let layer;
await check("canvasReady: атлас создан, панели видны", async () => {
  layer = new CONFIG.Canvas.layers[LAYER].layerClass();
  canvas[LAYER] = layer;
  Hooks.callAll("canvasReady", canvas);
  await F.settle();
  const atlas = api().getAtlas(scene);
  assert(atlas, "атлас не создан");
  assert(atlas.getFlag("artarius", "version") === 4, "версия атласа не 4");
  assert(!win("left") && !win("right"), "окна открыты без инструмента");
});

await check("Сцена Артария • осмотр по умолчанию, инструменты Foundry доступны",async()=>{
  assert(api().studio.tool==="select","нет осмотра");
  const controls=document.createElement("div");
  controls.innerHTML='<ol id="scene-controls-layers"><li><button data-control="tokens"></button></li><li><button data-control="artarius"></button></li></ol>';
  const list=controls.firstElementChild;
  for(let i=0;i<2;i++)Hooks.callAll("renderSceneControls",{},controls);
  assert(list.querySelectorAll(".ax-switch").length===1,"нет переключателя или есть дубликат");
  const toggle=list.querySelector(".ax-switch button"),before=list.classList.contains("ax-fold");
  assert(toggle.querySelector("img")?.src.endsWith("/icons/vtt-512.png"),"нет штатного логотипа Foundry");
  toggle.click();
  assert(list.classList.contains("ax-fold")!==before&&list.querySelector("[data-control=tokens]"),"переключатель не работает");
});

await check("слой рисует пустой мир", async () => {
  await layer.draw();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  assert(layer.renderer, "нет renderer");
  assert(layer.children.length > 0, "слой пуст");
});

await check("группа инструментов слева", async () => {
  const c = CONFIG.Canvas.layers[LAYER].layerClass.prepareSceneControls();
  assert(c.name === LAYER && c.layer === LAYER && c.visible === true, "группа не видна на сцене Артария");
  const names = Object.keys(c.tools);
  // 0.9.9: порядок колонки — Осмотр, Зоны, Метки, Линии, Заявки, Слои, Аспекты, Настройки, Генератор, Как играть.
  const order = ["select", "zone", "mark", "line", "queue", "layers", "aspects", "settings", "generator", "guide"];
  for ( const n of order ) assert(names.includes(n), `нет ${n}`);
  const byOrder = [...names].filter(n => order.includes(n)).sort((x, y) => (c.tools[x].order ?? 0) - (c.tools[y].order ?? 0));
  assert(byOrder.join() === order.join(), `порядок кнопок: ${byOrder.join()}`);
  assert(!names.includes("turn"), "кнопка хода осталась");
  // 0.6.3: «Осмотр» не открывает окно сам; окно слоёв — по кнопке, его крестик инструмент не гасит.
  c.onToolChange(new Event("x"), c.tools.select, true);
  await tick();
  assert(api().studio.tool === "select" && !win("left"), "окно «Осмотра» всплыло само");
  const uiL = (await import("../../scripts/canvas/hex-layer.mjs")).runtime.ui;
  // 0.9.9: «Слои» снова в колонке и внизу; окно слоёв — обычное окно Foundry с двумя колонками.
  assert(c.tools.layers?.button, "кнопки «Слои» нет в колонке");
  uiL.toggleLayerPanel(true);
  await tick();
  assert(document.querySelector("#artarius-layers .art-lrow [data-id='terrain']"), "кнопка «Слои» не открыла окно слоёв");
  assert(win("layers") && uiL.host.windows.layers.options.window.resizable, "окно слоёв нельзя растянуть");
  uiL.toggleLayerPanel(false);
  await tick();
  assert(!win("layers") && api().studio.tool === "select", "окно слоёв не закрылось");
  assert(c.tools.queue.button && c.tools.generator.visible, "кнопки не кнопки или генератор скрыт от мастера");
  // 0.7.0: кнопка «Настройки» открывает и закрывает окно настроек, крестик окна тоже закрывает.
  assert(c.tools.settings?.button, "нет кнопки настроек");
  c.tools.settings.onChange(new Event("x"), true);
  await tick();
  assert(win("settings")?.querySelector('[data-action="settingsSection"][data-section="world"]') && !win("settings").querySelector('[data-section="layers"]'), "окно настроек не открылось или в нём остались слои");
  await uiL.host.windows.settings.close();
  await tick();
  assert(!api().studio.settings.open && !win("settings"), "крестик не закрыл настройки");
  c.onToolChange(new Event("x"), c.tools.mark, true);
  assert(api().studio.tool === "mark", "инструмент из панели не выбран");
  await tick();
  assert(win("left")?.textContent.includes("Метки") && win("left").querySelector(".art-ucols"), "окно инструмента не открылось с заголовком и двумя колонками");
  c.tools.queue.onChange(new Event("x"), true);
  await tick();
  assert(api().studio.rightOpen && api().studio.rightTab === "queue" && win("right"), "заявки не открылись");
  {
    // 0.9.3: правая панель прижата к боковой панели Foundry; сдвинутая — открепляется.
    const host = (await import("../../scripts/canvas/hex-layer.mjs")).runtime.ui.host;
    const w = host.windows.right;
    const sb = document.getElementById("sidebar").getBoundingClientRect();
    assert(host.isDocked("right") && w.element.classList.contains("art-docked"), "правая панель не прикреплена");
    assert(Math.abs(w.position.left + w.position.width + 6 - sb.left) <= 1 && w.position.top === 6, `правая панель не у края: ${JSON.stringify(w.position)}`);
    w.setPosition({ left: 200, top: 200 });
    await tick();
    assert(!host.isDocked("right") && !w.element.classList.contains("art-docked"), "сдвинутая панель не открепилась");
    host.dock("right", true);
    await tick();
    assert(host.isDocked("right") && Math.abs(w.position.left + w.position.width + 6 - sb.left) <= 1, "булавка не вернула панель к краю");
  }
  api().studio.closeRight();
  await tick();
  assert(!win("right"), "окно заявок не закрылось");
});

await check("мастер: зона из двух гексов пишется в атлас", async () => {
  const s = api().studio;
  s.setTool("zone", { toggle: false });
  assert(F.controlCalls.at(-1)?.control === LAYER, "слой не включён через ui.controls");
  layer.activate();
  press(hexAt([2, 3]));
  press(hexAt([2, 4]));
  await F.settle();
  assert(s.selection.size === 2, `выбрано ${s.selection.size}`);
  s.zone.typeId = "forest";
  await tick();
  win("left").querySelector('[data-action="attach"]').click();
  await F.settle();
  const pages = api().getAtlas(scene).pages.contents;
  assert(pages.length === 1, `страниц ${pages.length}`);
  assert(pages[0].system.geometry.cells.length === 2, "гексов в зоне не 2");
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
});

await check("мастер: метка и линия", async () => {
  const s = api().studio;
  s.setTool("mark", { toggle: false });
  press(hexAt([5, 5]));
  await tick();
  const action = name => win("left").querySelector(`[data-action="names${name}"]`);
  const oldName = s.mark.name;
  action("Roll").click();
  await tick();
  assert(win("left").querySelectorAll('[data-action="namesPick"]').length === 5, "нет пяти вариантов D20");
  const culture = win("left").querySelector('[data-change="namesCulture"]');
  culture.value = "north";
  culture.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  const proposed = action("Pick").dataset.name;
  assert(s.mark.name === oldName, "переброс заменил имя до выбора");
  action("Star").click();
  await tick();
  action("Saved").click();
  await tick();
  assert(action("Pick").dataset.name === proposed, "избранное потеряло имя");
  action("Pick").click();
  await tick();
  assert(s.mark.name === proposed, "имя не выбрано");
  action("Undo").click();
  await tick();
  assert(s.mark.name === oldName, "не вернулось предыдущее имя");
  action("Close").click();
  await tick();
  win("left").querySelector('[data-action="placeMarks"]').click();
  await F.settle();
  s.setTool("line", { toggle: false });
  press({ x: 50, y: 50 });
  const p1n = s.line.points.length;
  await new Promise(r => setTimeout(r, 400));
  press({ x: 400, y: 300 });
  const p2n = s.line.points.length;
  assert(p1n === 1 && p2n === 2, `точки после щелчков: ${p1n}, ${p2n}`);
  await new Promise(r => setTimeout(r, 400));
  press({ x: 600, y: 300 }, { button: 2 });
  assert(s.line.points.length === 1, `правый щелчок не убрал точку: ${JSON.stringify(s.line.points)} tool=${s.tool}`);
  press({ x: 400, y: 300 });
  press({ x: 400, y: 300 });
  await F.settle();
  const kinds = api().getAtlas(scene).pages.contents.map(p => p.system.kind).sort();
  assert(kinds.join() === "area,line,object", `элементы ${kinds}`);
});

await check("Осмотр: щелчок по гексу открывает карточку", async () => {
  const s = api().studio;
  s.setTool("select", { toggle: false });
  press(hexAt([2, 3]));
  await tick();
  assert(s.inspected?.join() === "2,3", `осмотрен ${s.inspected}`);
  const hudEl = document.getElementById("artarius-hud");
  assert(hudEl && !hudEl.hidden, "панель на гексе не появилась");
  assert(!win("right"), "большое окно открылось без кнопки «Подробно»");
  // Панель стоит на гексе: центр панели совпадает с центром гекса на экране.
  const c = canvas.stage.worldTransform.apply(new PIXI.Point(hexAt([2, 3]).x, hexAt([2, 3]).y));
  const r = canvas.app.view.getBoundingClientRect();
  assert(Math.abs(parseFloat(hudEl.style.left) - (r.left + c.x)) < 2 && Math.abs(parseFloat(hudEl.style.top) - (r.top + c.y)) < 2,
    `панель не на гексе: ${hudEl.style.left},${hudEl.style.top} против ${r.left + c.x},${r.top + c.y}`);
  // Карту сдвинули: панель едет следом.
  canvas.stage.position.set(130, 70);
  canvas.stage.transform.updateTransform(PIXI.Transform.IDENTITY);
  await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
  const c2 = canvas.stage.worldTransform.apply(new PIXI.Point(hexAt([2, 3]).x, hexAt([2, 3]).y));
  assert(Math.abs(parseFloat(hudEl.style.left) - (r.left + c2.x)) < 2, "панель не поехала за картой");
  canvas.stage.position.set(30, 20);
  canvas.stage.transform.updateTransform(PIXI.Transform.IDENTITY);
  hudEl.querySelector('[data-action="hudDetails"]').click();
  await tick();
  assert(win("right")?.textContent.includes("Лес"), "в карточке нет зоны");
  s.closeRight();
  s.closeHud();
});

await check("метку тащат зажатой кнопкой на другой гекс", async () => {
  const s = api().studio;
  s.setTool("select", { toggle: false });
  const mark = api().getAtlas(scene).pages.contents.find(p => p.system.kind === "object");
  const from = { x: mark.system.geometry.x, y: mark.system.geometry.y };
  const el = canvas.app.view;
  const rect = el.getBoundingClientRect();
  const scr = pt => { const g = canvas.stage.worldTransform.apply(new PIXI.Point(pt.x, pt.y)); return { clientX: rect.left + g.x, clientY: rect.top + g.y }; };
  const base = { bubbles: true, cancelable: true, button: 0, pointerId: 1 };
  let foundrySaw = false;
  const spy = () => { foundrySaw = true; };
  el.addEventListener("pointerdown", spy);
  el.dispatchEvent(new PointerEvent("pointerdown", { ...base, ...scr(from) }));
  el.removeEventListener("pointerdown", spy);
  assert(!foundrySaw, "нажатие на метку дошло до Foundry");
  const to = hexAt([7, 2]);
  for ( let k = 1; k <= 6; k++ ) {
    const pt = { x: from.x + ((to.x - from.x) * k / 6), y: from.y + ((to.y - from.y) * k / 6) };
    el.dispatchEvent(new PointerEvent("pointermove", { ...base, ...scr(pt) }));
  }
  el.dispatchEvent(new PointerEvent("pointerup", { ...base, ...scr(to) }));
  await F.settle();
  const moved = api().getAtlas(scene).pages.get(mark.id).system.geometry;
  assert(moved.cell?.join() === "7,2", `метка в ${moved.cell} (${moved.x},${moved.y})`);
  assert(!s.markDrag, "перетаскивание не закончилось");
});

await check("щелчок при чужой группе слева уходит Foundry", async () => {
  const s = api().studio;
  s.setTool("select", { toggle: false });
  s.inspected = null;
  const prev = { control: ui.controls.control, active: layer.active };
  ui.controls.control = { name: "tokens" };
  layer.active = false;
  press(hexAt([4, 4]));
  ui.controls.control = prev.control;
  layer.active = prev.active;
  assert(!s.inspected, `осмотрен ${s.inspected}`);
  assert(api().debugInput(false) === false, "нет api.debugInput");
  press(hexAt([4, 4]));
  assert(s.inspected?.join() === "4,4", "после возврата группы щелчок не дошёл");
  s.closeHud();
});

await check("линия по гексам и от руки на холсте", async () => {
  const s = api().studio;
  s.setTool("line", { toggle: false });
  s.setLineMode("hex");
  press(hexAt([1, 1]));
  press(hexAt([1, 4]));
  assert(s.line.points.length === 4, `точек ${s.line.points.length}`);
  s.clearLine();
  s.setLineMode("draw");
  const before = api().getAtlas(scene).pages.size;
  press({ x: 300, y: 300 }, { type: "down" });
  const el = canvas.app.view;
  const r = el.getBoundingClientRect();
  for ( let x = 310; x <= 600; x += 15 ) {
    const g = canvas.stage.worldTransform.apply(new PIXI.Point(x, 300 + (x % 30)));
    el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: r.left + g.x, clientY: r.top + g.y, pointerId: 1 }));
  }
  press({ x: 600, y: 300 }, { type: "up" });
  await F.settle();
  const atlas = api().getAtlas(scene);
  assert(atlas.pages.size === before + 1, "линия от руки не записана");
  // Убрать линию, чтобы счёт страниц дальше не сбился.
  const ids = atlas.pages.contents.filter(p => p.system.kind === "line").map(p => p.id);
  await atlas.deleteEmbeddedDocuments("JournalEntryPage", [ids.at(-1)]);
  await F.settle();
  s.setLineMode("free");
});

await check("выбор значка: разделы, поиск, своя картинка", async () => {
  const s = api().studio;
  s.setTool("mark", { toggle: false });
  // 0.9.9: тип правится в правой колонке окна «Метки».
  s.openTypeForm("object");
  await tick();
  const left = win("left");
  assert(left.querySelectorAll('[data-action="pickIcon"]').length >= 10, "нет значков библиотеки");
  left.querySelector('[data-action="iconCat"][data-cat="resources"]').click();
  await tick();
  const ore = win("left").querySelector('[data-icon$="/ore.svg"]');
  assert(ore, "нет руды в разделе ресурсов");
  ore.click();
  await tick();
  assert(s.typeForm.icon.endsWith("/ore.svg") && s.typeForm.tint, "значок не выбран");
  const search = win("left").querySelector('[data-model="typeForm.iconQuery"]');
  search.value = "храм";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  assert(win("left").querySelector('[data-icon$="/greek-temple.svg"]'), "поиск не нашёл храм");
  assert(win("left").querySelector('[data-action="browseIcon"]'), "нет кнопки своей картинки");
  win("left").querySelector('[data-action="cancelType"]').click();
  await tick();
  assert(!s.typeForm && !win("settings"), "правка типа не закрылась или открылись настройки");
});

await check("0.5.0: крестик закрывает окно, но инструмент и слой остаются; повторный выбор открывает окно", async () => {
  const ui2 = (await import("../../scripts/canvas/hex-layer.mjs")).runtime.ui;
  api().studio.setTool("zone", { toggle: false });
  await tick();
  await ui2.host.windows.left.close();
  assert(api().studio.tool === "zone", "инструмент выключился, Foundry ушёл бы к токенам");
  await tick();
  assert(!win("left"), "окно снова открылось само");
  api().studio.setTool("zone", { toggle: false });
  await tick();
  assert(win("left"), "повторный выбор инструмента не открыл окно");
  api().studio.setTool(null, { toggle: false });
  await tick();
});

await check("0.6.1: инструмент погас при активной группе — щелчок по соседнему гексу всё равно осматривает", async () => {
  const s = api().studio;
  layer.activate();
  ui.controls.control = { name: LAYER };
  ui.controls.tool = { name: "select" };
  s.setTool("select", { toggle: false });
  press(hexAt([5, 5]));
  assert(s.inspected?.join() === "5,5", "первый гекс не осмотрен");
  // Так выглядело зависание: инструмент студии null, а в колонке Foundry выбран «Осмотр».
  s.layerDeactivated();
  assert(!s.inspected && !s.hudOpen, "рамка осмотра осталась висеть без инструмента");
  press(hexAt([6, 5]));
  assert(s.tool === "select", `инструмент не вернулся: ${s.tool}`);
  assert(s.inspected?.join() === "6,5", `соседний гекс не осмотрен: ${s.inspected}`);
  press(hexAt([5, 6]));
  assert(s.inspected?.join() === "5,6", "следующий гекс не осмотрен");
  s.closeHud();
});

await check("showFeature открывает гекс", async () => {
  const zone = api().getAtlas(scene).pages.contents.find(p => p.system.kind === "area");
  api().showFeature(zone.id);
  const s = api().studio;
  assert(s.rightOpen && s.inspected, "карточка не открыта");
  assert(canvas.panned, "камера не сдвинута");
  await tick();
  assert(win("right"), "окно гекса не открылось");
});

await check("скрытый слой сохраняется в настройке клиента", async () => {
  await api().backend.toggleLayer("terrain");
  assert(game.settings.get("artarius", "hiddenLayers").includes("terrain"), "слой не скрыт");
  await api().backend.toggleLayer("terrain");
});

await check("игрок: правка и заявка в закрытом журнале", async () => {
  await prepareMail();
  game.user = p1;
  const s = api().studio;
  s.setTool("zone", { toggle: false });
  s.clearSelection();
  press(hexAt([7, 7]));
  s.zone.target = "new";
  s.zone.typeId = "realm";
  await s.attach();
  await F.settle();
  assert(api().getAtlas(scene).pages.size === 3, "игрок записал прямо в атлас");
  const drafts = mailbox(p1).getFlag("artarius", `drafts.${scene.id}`);
  assert(drafts?.length === 1, `черновик ${JSON.stringify(drafts)}`);
  s.claimForm.title = "Огонь берёт долину";
  await s.submit();
  await F.settle();
  const claims = mailbox(p1).getFlag("artarius", "claims");
  assert(claims?.length === 1 && claims[0].status === "pending", "заявка не подана");
  const notice = F.created.messages.at(-1);
  assert(notice?.flags?.artarius?.claimNotice, "нет сообщения о заявке");
  assert(JSON.stringify(notice.whisper) === JSON.stringify([gm.id]), `заявка ушла не мастеру: ${JSON.stringify(notice.whisper)}`);
  assert(notice.content.includes("Огонь берёт долину"), "в сообщении нет названия заявки");
  game.user = gm;
});

await check("Заявки • личная очередь, изменение после открытия и повторная проверка",async()=>{
  const { getClaims }=await import("../../scripts/data/store.mjs");
  const { reviseClaim, applyClaims }=await import("../../scripts/review/claims.mjs");
  const {studio:s,backend:b}=api();
  const entry=b.claims().find(e=>e.user.id===p1.id);
  const c=entry.claim;
  s.openQueue();await F.settle();await tick();
  assert(document.querySelector('[data-claim-row="'+c.id+'"]'),"нет открытой заявки");
  try{
    game.user=game.users.get("p2");b.emit();await F.settle();await tick();
    assert(!mailbox(p1)&&!getClaims(p1).length&&!b.claims().length,"утечка в очередь второго игрока");
    assert(!document.body.textContent.includes(c.title),"виден чужой черновик");
    game.user=p1;b.emit();await F.settle();
    await reviseClaim(c,c.title,"Оставить переправу");await F.settle();
  }finally{game.user=gm;b.emit();await F.settle();await tick()}
  let blocked=false;
  try{await applyClaims([entry])}catch(e){blocked=e.message.includes("изменились")}
  assert(blocked&&api().getAtlas(scene).pages.size===3,"принята устаревшая заявка");
  const ack=document.querySelector('[data-action="reviewRevision"][data-id="'+c.id+'"]');
  assert(ack&&document.querySelector('[data-action="apply"][data-id="'+c.id+'"]').disabled,"нет защиты на кнопке");
  ack.click();await F.settle();await tick();
  assert(!document.querySelector('[data-action="reviewRevision"]'),"не снята блокировка");
});

await check("мастер принимает заявку", async () => {
  const s = api().studio;
  // С 0.9.1 изменения карты в чате выключены по умолчанию.
  assert(game.settings.get("artarius", "chatChanges") === false, "сообщения об изменениях включены по умолчанию");
  await game.settings.set("artarius", "chatChanges", true);
  const id = mailbox(p1).getFlag("artarius", "claims")[0].id;
  await s.applyClaims([id]);
  await F.settle();
  assert(api().getAtlas(scene).pages.size === 4, "заявка не применена");
  assert(mailbox(p1).getFlag("artarius", "claims")[0].status === "applied", "статус не applied");
  const msg = F.created.messages.at(-1);
  assert(msg && !msg.whisper?.length && msg.getFlag("artarius", "mapChange")?.id, "утверждённый объект не попал в чат");
  assert(!JSON.stringify(msg._source).includes("Огонь берёт долину"), "в публичной истории оказалось название заявки");
  // Прямые правки мастера уходят одним сообщением.
  const chat = await import("../../scripts/review/chat.mjs");
  const n = F.created.messages.length;
  s.setTool("mark", { toggle: false });
  s.mark.paint = true;
  press(hexAt([3, 8]));
  await F.settle();
  await chat.flushDirect();
  assert(F.created.messages.length === n + 1, `сообщений о правках ${F.created.messages.length - n}`);
  s.mark.paint = false;
  s.setTool("select", { toggle: false });
});

await check("настройки сцены: галочка режима", async () => {
  const root = document.createElement("form");
  root.innerHTML = '<div class="tab" data-tab="grid"></div>';
  Hooks.callAll("renderSceneConfig", { document: scene, setPosition() {} }, root);
  assert(root.querySelector('input[name="flags.artarius.world.enabled"]')?.checked, "нет галочки или не отмечена");
});

await check("кнопка «Мир Артария» и создание сцены", async () => {
  const root = document.createElement("section");
  root.innerHTML = '<header class="directory-header"><div class="header-actions"></div></header>';
  Hooks.callAll("renderSceneDirectory", {}, root);
  assert(root.querySelector(".artarius-new-world"), "нет кнопки");
  const sc = await api().createWorldScene({ name: "Т", cols: 20, rows: 12, size: 100 });
  assert(sc?._source.grid.type === CONST.GRID_TYPES.HEXODDR, "не та сетка");
  assert(sc.getFlag("artarius", "world").enabled === true, "режим не включён");
  assert(sc.getFlag("artarius", "world").rough === true, "у нового мира ровные границы");
  assert(sc.viewed, "сцена не открыта");
});

await check("смена режима сцены перерисовывает холст", async () => {
  await scene.update({ "flags.artarius.world.baseColor": "#112233" });
  assert(canvas.redrawn >= 1, "canvas.draw не вызван");
});

await check("обычная сцена: панели спрятаны, группа скрыта", async () => {
  const plain = new F.Scene({ _id: "sc2", name: "Таверна" });
  canvas.scene = plain;
  Hooks.callAll("canvasReady", canvas);
  await F.settle();
  await tick();
  assert(!document.querySelector(".artarius-part"), "окна открыты на обычной сцене");
  const c = CONFIG.Canvas.layers[LAYER].layerClass.prepareSceneControls();
  assert(c.visible === false, "группа видна на обычной сцене");
  const l2 = new CONFIG.Canvas.layers[LAYER].layerClass();
  await l2.draw();
  assert(!l2.renderer, "renderer создан на обычной сцене");
  canvas.scene = scene;
});

await check("старые области 0.2 переходят на гексы", async () => {
  const old = new F.Journal({ _id: "old", name: "Атлас старый", flags: { artarius: { sceneId: "sc3", version: 2, types: [], layers: [] } },
    pages: [{ _id: "a1", name: "Край", type: "artarius.feature", system: { kind: "area", typeId: "region", geometry: {
      cells: [], shapes: [[[0, 0], [400, 0], [400, 300], [0, 300]]], grid: { type: 1, size: 100 } } } }] });
  game.journal.set(old.id, old);
  const sc3 = new F.Scene({ _id: "sc3", name: "Старая", flags: { artarius: { atlas: "old", world: { enabled: true } } } });
  canvas.scene = sc3;
  Hooks.callAll("canvasReady", canvas);
  await F.settle();
  const cells = old.pages.get("a1").system.geometry.cells;
  assert(cells.length > 0, "гексы не появились");
  assert(old.getFlag("artarius", "version") === 4, "атлас не обновлён");
  assert(old.getFlag("artarius", "layers").some(l => l.id === "phenomena"), "нет слоя явлений");
  canvas.scene = scene;
});

await check("импорт Azgaar ложится на гексы", async () => {
  Hooks.callAll("canvasReady", canvas);
  await F.settle();
  const cells = [];
  for ( let y = 0; y < 4; y++ ) for ( let x = 0; x < 6; x++ ) cells.push({ i: (y * 6) + x, v: [], p: [(x * 10) + 5, (y * 10) + 5], h: x ? 30 : 10, biome: x ? 6 : 0, state: x < 3 ? 1 : 2 });
  const data = { info: { width: 60, height: 40, mapId: 1 }, pack: { cells, vertices: [], states: [{ i: 0 }, { i: 1, name: "А" }, { i: 2, name: "Б" }], burgs: [], rivers: [], routes: [] } };
  const r = await api().importAzgaar(data, scene, {});
  assert(r.stats.terrain === 2 && r.stats.states === 2, JSON.stringify(r.stats));
});

await check("генератор: местность, ресурсы, державы игроков", async () => {
  Hooks.callAll("canvasReady", canvas);
  await F.settle();
  const r = await api().generateTestWorld({ seed: "smoke", realmCount: 2, clear: true, water: 0.3, resources: 0.2, rough: true });
  const pages = api().getAtlas(scene).pages.contents;
  assert(r.stats.terrain >= 3 && r.stats.realms === 2 && r.stats.resources > 0, JSON.stringify(r.stats));
  assert(pages.length === r.features.length, "старые элементы не удалены");
  const types = api().getAtlas(scene).getFlag("artarius", "types").map(t => t.id);
  assert(types.includes("res-iron") && types.includes("forest"), "типы ресурсов не добавлены");
  const realm = pages.find(p => p.system.typeId === "realm");
  assert(realm.name.includes("Огонь"), `держава ${realm.name}`);
});

await check("0.9.0: вид «Атлас» по умолчанию, переключатель возвращает простой вид", async () => {
  const rd = layer.renderer;
  assert(rd.atlas === true, "атлас не включён по умолчанию");
  // 0.9.9: зоны лежат в контейнерах своих слоёв (прозрачность и размытие слоя).
  const drawn = r => r.zones.children.reduce((n, box) => n + (box.children?.length ?? 0), 0);
  const zonesAtlas = drawn(rd);
  await scene.update({ "flags.artarius.world": { ...scene.getFlag("artarius", "world"), style: "flat" } });
  await F.settle();
  layer.refresh?.(true);
  await F.settle();
  assert(layer.renderer.atlas === false, "простой вид не включился");
  assert(drawn(layer.renderer) !== zonesAtlas, "зоны нарисованы так же");
  await scene.update({ "flags.artarius.world": { ...scene.getFlag("artarius", "world"), style: "atlas" } });
  await F.settle();
  layer.refresh?.(true);
  await F.settle();
  assert(layer.renderer.atlas === true, "атлас не вернулся");
});

await check("1.3.0: вид «Бумага и стекло» грузит листы и меняет детали по масштабу", async () => {
  const world = scene.getFlag("artarius", "world");
  await scene.update({ "flags.artarius.world": { ...world, style: "glass", rough: true } });
  await F.settle();
  layer.refresh?.(true);
  await F.settle();
  const rd = layer.renderer;
  assert(rd.glass === true, "стекло не включилось");
  assert(rd.rough, "стекло отключило неровные границы");
  assert(!rd.sheets.pages.has("joins"), "загружены лишние рисунки стыков");
  for ( let i = 0; i < 50 && !Array.isArray(rd.sheets.pages.get("terrain")); i++ ) await new Promise(r => setTimeout(r, 100));
  assert(Array.isArray(rd.sheets.pages.get("terrain")), "лист местности не загрузился");
  for (let i = 0; i < 50 && !rd.sheets.pages.get("hearts"); i++) await new Promise(r => setTimeout(r, 50));
  assert(rd.sheets.pages.get("hearts")?.length === 12, "нет особых рисунков для центров биомов");
  await F.settle();
  rd.setScale(0.05);
  assert(rd.detail === 0, `дальний план: detail ${rd.detail}`);
  assert(rd._glassTerrain.art.visible, "на дальнем плане пропали биомы");
  const chunks = [...rd._glassTerrain.chunks.values()];
  for (const [level, scale] of [0.05, 0.18, 0.31, 0.51, 0.8, 1.4].entries()) {
    rd.setScale(scale);
    assert(rd.detail === level, `масштаб ${scale}: detail ${rd.detail}`);
    assert(rd._glassTerrain.art.visible && rd._glassTerrain.art.alpha > 0, "уровень биомов");
    assert(rd._glassTerrain.ridges.visible && rd._glassTerrain.ridges.alpha > 0, "уровень гор");
    assert(rd._glassTerrain.waves.visible === (level >= 3), "уровень волн");
    assert(rd.zoneLabels.children.every(l => l.layerId !== "politics" || l.visible), "скрыта держава");
    assert(rd.marks.children.every(m => m.visible === (level >= (m.minDetail ?? 4))), "уровень меток");
    assert([...rd._glassTerrain.chunks.values()].every((c, i) => c === chunks[i]), "зум пересобрал карту");
  }
  rd.setScale(4);
  assert(rd.detail === 5, `ближний план: detail ${rd.detail}`);
  assert(rd._glassTerrain.art.visible, "рисунки исчезли при приближении");
  await scene.update({ "flags.artarius.world": { ...world, style: "atlas" } });
  await F.settle();
  layer.refresh?.(true);
  await F.settle();
  await tick();
  assert(layer.renderer.glass === false && layer.renderer.atlas === true, "атлас не вернулся после стекла");
});

await check("0.5.0: превью сцены — снимок слоя, а не чёрный квадрат", async () => {
  canvas.app.renderer ??= new PIXI.Renderer({ width: 16, height: 16, backgroundAlpha: 0 });
  await F.settle();
  const ok = await api().backend.updateThumb();
  assert(ok, "снимок не сделан");
  assert(String(scene.thumb ?? "").startsWith("data:image/"), `превью: ${String(scene.thumb).slice(0, 30)}`);
  assert(String(scene.thumb).length > 2000, "превью почти пустое");
  window.__thumb = scene.thumb;
});

await check("1.4.0: полосы внизу видны при растянутом body, активный режим сохраняет рубиновый акцент", async () => {
  const ui = (await import("../../scripts/canvas/hex-layer.mjs")).runtime.ui;
  const s = api().studio;
  // Тема как у Carolingian UI: тёмные кнопки, активная светлая.
  const nav = document.getElementById("scene-controls");
  nav.insertAdjacentHTML("beforeend", `<button type="button" class="control" style="background:rgb(34, 34, 34);color:rgb(230, 230, 230);border:1px solid rgb(80, 80, 80)">a</button>
    <button type="button" class="control active" style="background:rgb(240, 240, 240);color:rgb(20, 20, 20)">b</button>`);
  document.getElementById("sidebar").style.background = "rgb(30, 30, 30)";
  // Тема растягивает body выше окна и делает его блоком для fixed-элементов.
  const was = document.body.style.cssText;
  document.body.style.cssText = "transform: translateZ(0); min-height: 180vh; margin: 0";
  try {
    s.setMode("zones");
    ui.render();
    await new Promise(r => setTimeout(r, 300)); // у кнопок режимов плавная смена цвета
    const vh = window.innerHeight;
    for ( const id of ["artarius-layerbar", "artarius-brushbar"] ) {
      const r = document.getElementById(id).getBoundingClientRect();
      assert(r.height > 0 && r.top >= 0 && r.bottom <= vh, `${id} за краем экрана: ${r.top}..${r.bottom} при высоте ${vh}`);
    }
    const lb = document.querySelector("#artarius-layerbar .art-modes").getBoundingClientRect();
    const bb = document.getElementById("artarius-brushbar").getBoundingClientRect();
    assert(lb.bottom <= bb.top && bb.top - lb.bottom < 20, "режимы не над кистью");
    const bar = document.getElementById("artarius-layerbar");
    assert(bar.classList.contains("art-themed"), "полоса не взяла тему");
    const active = getComputedStyle(bar.querySelector(".art-mode.active"));
    assert(active.backgroundColor === "rgb(146, 42, 55)" && active.color === "rgb(255, 241, 200)", `активный режим: ${active.backgroundColor} / ${active.color}`);
    assert(getComputedStyle(bar.querySelector(".art-modes")).backgroundColor === "rgb(30, 30, 30)", "фон полосы не как у боковой панели");
    assert(getComputedStyle(document.getElementById("artarius-brushbar")).backgroundColor === "rgb(30, 30, 30)", "фон кисти не как у боковой панели");
  } finally {
    document.body.style.cssText = was;
    s.setTool("select", { toggle: false });
  }
});

await check("0.9.6: окна открываются, когда в сохранённом месте есть sized и docked (0.9.3–0.9.5 падали)", async () => {
  const { default: FoundryHost } = await import("../../scripts/ui/windows.mjs");
  await game.settings.set("artarius", "windows", {
    right: { left: 900, top: 6, width: 340, height: 700, sized: true, docked: true },
    left: { left: 100, top: 80, sized: false }
  });
  const host = new FoundryHost({});
  for ( const name of ["left", "right"] ) host.attach(name, document.createElement("div"));
  assert(host.windows.right.options.position.left === 900 && host.windows.right.options.position.width === 340, "место окна не взято из сохранённого");
  assert(host.isDocked("right") && host.sized.right, "прикрепление и размер пользователя потерялись");
  window.removeEventListener("resize", host._onResize);
});

await check("0.9.9: аспекты — предметы Foundry, их бросают на карту; «Что нового» для мастера", async () => {
  const s = api().studio;
  const { runtime } = await import("../../scripts/canvas/hex-layer.mjs");
  runtime.buttons.aspects();
  await tick();
  assert(win("aspects"), "окно «Статусы и аспекты» не открылось");
  await s.seedAspects("port");
  await F.settle();
  const port = s.aspects().find(i => i.system.key === "port");
  const seed = win("aspects").querySelector('[data-action="seedAspects"]');
  assert(port && seed, "нельзя дополнить непустой список");
  seed.click();
  await F.settle();
  assert(!s.missingAspects().length && !win("aspects").querySelector('[data-action="seedAspects"]'), "загрузка не завершена");
  assert(s.aspects().filter(i => i.system.parentId === port.id).length === 2, "потеряны статусы гавани");
  const items = game.items.filter(i => i.type === "artarius.aspect");
  assert(items.length >= 4 && game.folders.contents.some(f => f.type === "Item"), `аспекты не легли предметами в папку: ${items.length}`);
  await tick();
  assert(win("aspects").querySelector("[data-drag-aspect]"), `плитки аспектов нельзя тащить: ${win("aspects").textContent.replace(/\s+/g, " ").slice(0, 300)}`);
  // Бросок предмета на гекс с зоной: аспект ложится на зону.
  const zone = s.zones().find(z => z.system.geometry.cells?.length);
  const pt = s.grid.center(zone.system.geometry.cells[0]);
  const item = items.find(i => i.system.kind === "aspect") ?? items[0];
  Hooks.callAll("dropCanvasData", canvas, { type: "Item", uuid: `Item.${item.id}`, x: pt.x, y: pt.y });
  await F.settle();
  const hosts = s.aspectHosts(item.id);
  assert(hosts.length >= 1, "аспект не лёг на карту");
  runtime.buttons.aspects();
  await tick();
  assert(!win("aspects"), "окно «Статусы и аспекты» не закрылось второй кнопкой");
  // 1.0: аспект со статусами ложится на зону вместе с ними, ступени X/X и эмодзи доходят до записи.
  const b = s.backend;
  const famine = await b.saveAspect({ name: "Голод", folder: "", system: { kind: "status", icon: "", emoji: "🌾", tint: true, color: "#c9a45c", description: "", steps: 10, start: 3, statusIds: [], parentId: "", key: "" } });
  const crop = await b.saveAspect({ name: "Неурожай", folder: "", system: { kind: "aspect", icon: "star", emoji: "", tint: true, color: "#8f7bb5", description: "", steps: 0, start: null, statusIds: [famine], parentId: "", key: "" } });
  await F.settle();
  await s.attachAspect(zone.id, crop);
  await s.flush();
  await F.settle();
  const entry = s.stateOf(zone.id).system.aspects.find(a => a.itemId === crop);
  assert(entry?.statuses?.[0]?.itemId === famine && entry.statuses[0].value === 3 && entry.statuses[0].max === 10 && entry.statuses[0].emoji === "🌾",
    `аспект лёг без своего статуса: ${JSON.stringify(entry)}`);
  // «Что нового»: мастеру при новой версии, галочка прячет до следующей.
  const { default: NewsApp } = await import("../../scripts/apps/news-app.mjs");
  await game.settings.set("artarius", "newsSeen", "");
  assert(NewsApp.shouldShow(), "окно «Что нового» не показалось бы мастеру");
  await NewsApp.open();
  await F.settle();
  const news = document.getElementById("artarius-news");
  assert(news?.querySelector(".art-news-ver[open]") && news.querySelector("input[name=newsHide]")?.checked, "в «Что нового» нет раскрытой версии или галочка снята");
  news.querySelector('[data-action="newsOk"]').click();
  await F.settle();
  assert(!NewsApp.shouldShow(), "после «Понятно» окно покажется снова");
});

await check("1.4.0: в мастерской работают переходы, вкладки, история и откат метки", async () => {
  const s = api().studio;
  const click = async selector => {
    const el = win("left")?.querySelector(selector);
    assert(el && !el.disabled, "недоступная кнопка " + selector);
    el.click();
    await F.settle();
  };
  s.setTool("mark", { toggle: false });
  s.pickType("object", "city");
  await F.settle();
  const head = win("left").querySelector(".window-header");
  assert(getComputedStyle(head, "::before").backgroundImage.includes("sun.svg"), "нет витража");
  assert(getComputedStyle(win("left").querySelector(".art-d20")).backgroundImage.includes("garnet.svg"), "нет граната");
  await click('[data-action="pickType"][data-id="village"]');
  await click('[data-action="typeVisit"][data-dir="-1"]');
  assert(s.mark.typeId === "city", "назад не вернул предыдущий тип");
  await click('[data-action="typeVisit"][data-dir="1"]');
  assert(s.mark.typeId === "village", "вперёд не вернул деревню");
  const before = s.featuresOfType("village").length;
  s.selection.set("4,4", [4, 4]);
  s.mark.name = "Вязовка";
  s.changed("ui");
  await F.settle();
  await click('[data-action="placeMarks"]');
  await click('[data-action="toolTab"][data-view="list"]');
  assert(win("left").querySelector(".art-irows")?.textContent.includes("Вязовка"), "метка не видна в списке");
  await click('[data-action="toolTab"][data-view="form"]');
  await click('[data-action="mapHistory"]');
  assert(win("left").querySelector(".art-work-history")?.textContent.includes("Вязовка"), "нет шага в истории");
  await click('.art-work-footer [data-action="undo"]');
  assert(s.featuresOfType("village").length === before, "отмена не убрала метку");
  await click('.art-work-footer [data-action="redo"]');
  assert(s.featuresOfType("village").length === before + 1, "повтор не вернул метку");
  await click('[data-action="mapHistory"]');
  await click('[data-fold="aspects-mark"] summary');
  assert(win("left").querySelector('[data-fold="aspects-mark"]').open, "не открылись статусы");
  await click('[data-fold="aspects-mark"] summary');
});

await check("1.4.0: мастер пополняет неполный атлас кнопками меток и линий", async () => {
  const { studio: s, backend: b } = api();
  const { getAtlas, getAtlasTypes } = await import("../../scripts/data/store.mjs");
  const atlas = getAtlas();
  for (const [kind, tool, id] of [["object", "mark", "capital"], ["line", "line", "caravan-way"]]) {
    await b.deleteType(id);
    await F.settle();
    s.setTool(tool, { toggle: false });
    await F.settle();await tick();
    const fill = win("left")?.querySelector('[data-action="fillLibrary"][data-kind="' + kind + '"]');
    assert(fill && !fill.disabled, "нет кнопки пополнения " + kind);
    fill.click();
    await F.settle();await tick();
    assert(getAtlasTypes(atlas).filter(t => t.id === id).length === 1, "тип не попал в журнал " + id);
    assert(!win("left").querySelector('[data-action="fillLibrary"]'), "кнопка не исчезла " + kind);
    const pick = win("left").querySelector('[data-action="pickType"][data-id="' + id + '"]');
    assert(pick, "не видна плитка " + id);
    pick.click();
    await F.settle();
    assert(s[tool].typeId === id, "не сработал выбор " + id);
  }
});

await check("1.4.1: осмотр меняет центр биома, значок сохраняет форму и цвета при зуме", async () => {
  const { studio: s } = api();
  const world = scene.getFlag("artarius", "world");
  await scene.update({ "flags.artarius.world": { ...world, style: "glass", glassMarks: "auto" } });
  await F.settle();
  s.setTool("select", { toggle: false });
  s.selection.clear();
  const ground = [...s.states.values()].find(z => z.system.layerId === "terrain" &&
    z.system.geometry.cells?.length && z.system.typeId !== "water");
  assert(ground, "нет суши");
  s.inspect(ground.system.geometry.cells[0]);
  await F.settle();await tick();
  const hud = win("hud");
  const pin = () => hud.querySelector('[data-action="biomeCenter"]');
  assert(pin(), "нет кнопки центра");
  pin().click();
  await F.settle();await tick();
  assert(pin().classList.contains("on") && s.summary().terrain.system.geometry.centers.length === 1, "центр не записан");
  pin().click();
  await F.settle();
  assert(!s.summary().terrain.system.geometry.centers.length, "центр не снят");
  hud.querySelector('[data-action="hudZone"]').click();
  await F.settle();
  const swatch = hud.querySelector(".art-qi-list .art-work-terrain");
  assert(swatch && swatch.offsetWidth < swatch.offsetHeight, "образец гекса растянут");
  s.hudMenu = null;
  s.closeHud();
  const rd = layer.renderer;
  for (const name of ["icon","model"]) {
    rd.sheets.get(name);
    for (let i = 0; i < 50 && !rd.sheets.pages.get(name); i++) await new Promise(r => setTimeout(r, 50));
  }
  s.setTool("mark", { toggle: false });
  s.pickType("object", "city");
  await F.settle();
  s.openTypeForm("object", "city");
  await F.settle();
  const left = win("left");
  assert(left, `не открыто окно меток, инструмент ${s.tool}`);
  left.querySelector('[data-action="pickShape"][data-shape="shield"]').click();
  await F.settle();
  for (const [field, value] of Object.entries({ color: "#bbaacc", bgColor: "#331133", iconColor: "#aaccdd" })) {
    const input = left.querySelector(`[data-model="typeForm.${field}"][data-hex]`);
    input.value = value;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await F.settle();
  }
  left.querySelector('[data-action="saveType"]').click();
  await F.settle();
  const style = s.typeById("city").style;
  assert(style.shape === "shield" && style.bgColor === "#331133" && style.iconColor === "#aaccdd", "не сохранён вид типа");
  s.openTypeForm("object", "city");
  await F.settle();
  assert(left.querySelector('[data-model="typeForm.iconColor"]').value === "#aaccdd", "цвет не восстановился в форме");
  s.typeForm = null;
  const state = { system: { typeId: "city", kind: "object" } };
  for (const level of [2,5]) {
    rd.detail = level;
    const [[mark]] = rd._buildMark(state, style, { x: 0, y: 0, d: 60 }, false);
    const [model, plate, glyph] = mark.children;
    const g = plate.geometry.graphicsData[0];
    assert(model.visible === (level === 5) && plate.visible && glyph.visible, "слои значка не видны");
    assert(g.shape.points.length === 14 && g.fillStyle.color === 0x331133 && g.lineStyle.color === 0xbbaacc, "потерян цвет или щит");
    assert(glyph.tint === 0xaaccdd, "потерян цвет рисунка");
    mark.destroy({ children: true });
  }
  await scene.update({ "flags.artarius.world": world });
  await F.settle();
});

// ?shot: показать холст слоя, чтобы снять картинку сгенерированного мира.
if ( location.search.includes("shot") ) {
  const app = new PIXI.Application({ width: 1400, height: 900, background: "#111111", antialias: true });
  document.body.appendChild(app.view);
  app.view.style.cssText = "position:fixed;left:0;top:0;z-index:0";
  const k = Math.min(1400 / grid.rect.width, 900 / grid.rect.height);
  layer.scale.set(k);
  const realm = api().studio.types.find(t => t.id === "realm");
  if ( realm ) await api().backend.saveType({ ...realm, style: { ...realm.style, pattern: "hatch" } });
  await F.settle();
  app.stage.addChild(layer);
  // ?shot=civ-glass: тот же снимок в виде «Бумага и стекло» (1.3.0).
  if ( location.search.includes("glass") ) {
    await scene.update({ "flags.artarius.world": { ...scene.getFlag("artarius", "world"), style: "glass" } });
    await F.settle();
    layer.refresh(true);
    for ( let i = 0; i < 50 && !["terrain", "model", "icon"].every(n => Array.isArray(layer.renderer.sheets.pages.get(n))); i++ ) {
      layer.renderer.sheets.get("model"); layer.renderer.sheets.get("icon");
      await new Promise(r => setTimeout(r, 100));
    }
  }
  // ?shot=layers-<id>,<id>: показать слои климата и украшения (0.6).
  const m = location.search.match(/shot=layers-([^&]+)/);
  if ( m ) {
    for ( const id of m[1].split(",") ) await api().backend.toggleLayer(`@${id}`);
    await F.settle();
  }
  layer.refresh(true);
  if ( location.search.includes("shot=civ") ) {
    // Метки как в Civ 5 и панель на гексе: настоящие значки, камера совпадает с холстом.
    foundry.canvas.loadTexture = src => PIXI.Assets.load(src);
    canvas.stage.scale.set(k);
    canvas.stage.position.set(0, 0);
    canvas.stage.transform.updateTransform(PIXI.Transform.IDENTITY);
    const s = api().studio;
    const put = async (cell, typeIds) => {
      for ( const typeId of typeIds ) {
        s.mark.typeId = typeId;
        s.inspected = cell;
        await s.markHere();
      }
    };
    const objTypes = s.typesOf("object").map(t => t.id);
    await put([4, 4], objTypes.slice(0, 2));
    await put([6, 3], objTypes.slice(0, 3));
    await put([8, 5], objTypes.slice(0, 4));
    await put([10, 4], objTypes.slice(0, 6));
    await F.settle();
    layer.refresh(true);
    s.setTool("select", { toggle: false });
    s.inspect([6, 3]);
    if ( location.search.includes("shot=civ-multi") ) {
      // Несколько гексов в осмотре: заливка, общая граница, короткая плашка.
      for ( const c of [[7, 3], [6, 4], [7, 4]] ) s.inspectToggle(c);
    }
    if ( location.search.includes("shot=civ-drag") ) {
      // Метку тащат: под курсором она сама, со значком, а не пустой кружок.
      const slot = s.markSlots().slots.find(x => x.cell[0] === 8 && x.cell[1] === 5);
      const to = s.grid.center([9, 6]);
      s.markDrag = { id: slot.id, from: slot.cell, at: { x: to.x + 10, y: to.y - 6 }, start: slot, moved: true };
      s.changed("overlay");
    }
    await new Promise(r => setTimeout(r, 1500));
    if(location.search.includes("glass-card")){
      const crest=layer.renderer.signals.entries.find(e=>e.kind==="crest");
      if(crest)(await import("../../scripts/canvas/hex-layer.mjs")).runtime.ui.life.activateSignal(crest);await tick();
    }
  } else {
    // Окно метки с открытым выбором значка поверх карты.
    api().studio.setTool("mark", { toggle: false });
    api().studio.openTypeForm("object");
    api().studio.typeForm.color = "#f0c96a";
    api().studio.changed("ui");
    await new Promise(r => setTimeout(r, 1500));
  }
}

if (!location.search.includes("shot")) await check("Готовые слои, зоны и десять гербов на гексе", async () => {
  const { studio: s, backend: b } = api();
  const { ZONE_TYPES, ZONE_LAYERS } = await import("../../scripts/data/zone-library.mjs");
  const atlas = api().getAtlas(scene);
  const old = s.types.filter(t => !ZONE_TYPES.some(z => z.id === t.id));
  const layers = s.layers.filter(l => !ZONE_LAYERS.some(z => z.id === l.id));
  await atlas.update({ "flags.artarius.types": old, "flags.artarius.layers": layers });
  await F.settle(); await tick();
  s.toggleLayers(true);
  await F.settle(); await tick();
  const fill = (panel, kind) => win(panel)?.querySelector('[data-action="fillLibrary"][data-kind="' + kind + '"]');
  assert(fill("layers", "layer"), "нет пополнения слоёв");
  fill("layers", "layer").click();
  await F.settle(); await tick();
  assert(s.layers.some(l => l.id === "art-war") && !s.typeById("area-ley"), "слои должны добавляться отдельно");
  s.toggleLayers(false);
  s.setTool("zone", { toggle: false });
  await F.settle(); await tick();
  assert(fill("left", "area"), "нет пополнения зон");
  fill("left", "area").click();
  await F.settle(); await tick();
  assert(ZONE_TYPES.every(t => s.typeById(t.id)) && !fill("left", "area"), "зоны не установлены");
  await s.applyPreset("all");
  const cell = [4, 6];
  s.selection.clear();
  s.inspect(cell);
  const original = s.summary().zones.filter(z => z.system.layerId !== "terrain");
  const names = ["realm", "region", "culture", "religion", "area-tradition", "area-warm", "area-ley",
    "area-market", "area-sphere", "area-vow", "area-front", "area-ore"];
  for (const id of names) {
    if (s.summary().zones.filter(z => z.system.layerId !== "terrain").length >= 10) break;
    if (original.some(z => z.system.layerId === s.typeById(id).layerId)) continue;
    s.pickType("area", id);
    await s.attach([cell]);
    await F.settle(); await tick();
  }
  s.setTool("select", { toggle: false });
  s.hudMenu = null;
  s.inspect(cell);
  await F.settle(); await tick();
  const hud = win("hud");
  const seals = () => [...hud.querySelectorAll(".art-seal-btn")];
  assert(seals().length === 10 && hud.querySelector(".art-seal-count").textContent === "10", "нет десяти гербов");
  const positions = seals().map(el => el.getBoundingClientRect());
  assert(positions.every((p,i) => p.width > 0 && positions.every((q,j) =>
    i === j || Math.hypot(p.x-q.x,p.y-q.y) > 34)), "гербы наложились");
  const last = seals().at(-1), id = last.dataset.id;
  last.dispatchEvent(new PointerEvent("pointerover", { bubbles:true }));
  await F.settle(); await tick();
  assert(s.sealPreview === id && layer.renderer._targetEdges?.id === id, "нет контура при наведении");
  last.click();
  await F.settle(); await tick();
  assert(s.openId === id && s.rightOpen && !s.sealPreview, "герб не открыл свою зону");
  await b.toggleLayer(s.states.get(id).system.layerId);
  await F.settle(); await tick();
  assert(seals().length === 10 && seals().find(el => el.dataset.id === id)?.dataset.layerOn === "false", "выключенный слой пропал из кольца");
  assert(win("right").querySelector(`[data-drop-feature="${id}"] .art-layer-eye[data-layer-on=false]`), "нет отметки выключенного слоя");
  s.inspectToggle([4, 7]);
  await F.settle(); await tick();
  assert(!seals().length, "кольцо мешает групповому выделению");
});

if (!location.search.includes("shot")) {
  const { editors } = await import("./editors.mjs");
  await editors({ api, F, check, assert, scene, gm, p1, win, tick, layer });
}
await check("Витрувий: оба листа, смена темы, подсказки, повторная отрисовка и старое окно", async () => {
  const system = game.system, config = CONFIG.VITRUVIUM;
  const root = document.createElement("form");
  const actor = { type: "character" };
  const nativeTheme = document.createElement("style");
  nativeTheme.textContent = 'body.vitruvium-theme-artarius .vitruvium.application > .window-header::before { content:""; background:url("../../assets/ruby/sun.svg") center/auto 128% no-repeat }';
  document.head.append(nativeTheme);
  const render = () => Hooks.callAll("renderApplicationV2", { actor, element: root }, root);
  const hints = lang.VMAP.CharacterHint;
  const keys = ["physique", "movement", "attention", "thinking", "influence", "will"];
  const card = key => `<div class="v-char" data-characteristic="${key}"><button type="button" class="v-char-roll"></button></div>
    <button class="v-brief-card" data-characteristic="${key}" disabled></button>`;
  root.className = "application vitruvium vitruvium-sheet actor";
  root.innerHTML = keys.map(card).join("") + '<span class="v-radar-axis" data-tooltip="VITRUVIUM.Char.thinking"></span>';
  root.insertAdjacentHTML("afterbegin", '<header class="window-header"></header><header class="v-header"></header>');
  document.body.append(root);
  try {
    CONFIG.VITRUVIUM = { themes: { artarius: {} } };
    game.system = { id: "other" };
    render();
    assert(!root.classList.contains("artarius-actor"), "чужая система");
    game.system.id = "vitruvium";
    actor.type = "unrelated";
    render();
    assert(!root.classList.contains("artarius-actor"), "неизвестный вид листа");
    actor.type = "npc";
    const part=root.querySelector(".v-char");
    for (const [hook,element,html] of [
      ["renderVitruviumActorSheet",root,root],
      ["renderActorSheetV2",[root],part],
      ["renderApplicationV2",part,[part]]
    ]) {
      root.classList.remove("artarius-actor");
      part.querySelector("button").dataset.tooltip="Владение телом";
      Hooks.callAll(hook,{document:actor,element},html);
      assert(root.classList.contains("artarius-actor")&&part.querySelector("button").dataset.tooltip===hints.physique,hook);
    }
    assert([...root.querySelectorAll(".v-brief-card")].every((el,i)=>el.dataset.tooltip===hints[keys[i]]),"краткий лист персонажа мастера");
    actor.type = "character";
    const button = root.querySelector("button");
    let clicks = 0;
    button.onclick = () => clicks++;
    render();
    render();
    button.click();
    assert(clicks === 1 && button === root.querySelector("button"), "заменён обработчик");
    for (const key of keys) {
      const pair = root.querySelectorAll(`[data-characteristic="${key}"] button, button[data-characteristic="${key}"]`);
      assert(pair.length === 2 && [...pair].every(b => b.dataset.tooltip === hints[key]), key);
      assert(pair[1].disabled, "изменены права на бросок");
    }
    const hint = "Память, интеллект, логика и воображение";
    assert(root.querySelector(".v-radar-axis").dataset.tooltip === "VITRUVIUM.Char.thinking — " + hint, "ось");
    const styled = () => getComputedStyle(root.querySelector(".v-char")).backgroundImage !== "none";
    assert(!styled(), "оформление при стандартной теме");
    document.body.classList.add("vitruvium-theme-artarius");
    assert(styled(), "тема Артария");
    const header = root.querySelector(".window-header");
    assert(getComputedStyle(header).backgroundImage.includes("/sun.svg"), "витраж шапки");
    const sun = await (await fetch("../../assets/ruby/sun.svg")).text();
    assert(sun.includes("prefers-reduced-motion:no-preference") && sun.includes("animation:orbit"), "вращение");
    assert(!getComputedStyle(header,"::before").backgroundImage.includes("url("),"второе солнце");
    assert(!getComputedStyle(root.querySelector(".v-header")).backgroundImage.includes("url("), "второй витраж у портрета");
    document.body.classList.remove("vitruvium-theme-artarius");
    assert(!styled(), "тема не сброшена");
    assert(!getComputedStyle(header).backgroundImage.includes("/sun.svg"), "витраж остался в обычной теме");
    CONFIG.VITRUVIUM = {};
    root.className = "application vitruvium vitruvium-stats";
    root.innerHTML = '<button class="v-brief-card" data-characteristic="thinking"></button>';
    render();
    assert(root.classList.contains("artarius-legacy") && root.firstChild.dataset.tooltip === hint, "краткий 0.2.5");
  } finally {
    nativeTheme.remove();
    root.remove();
    document.body.classList.remove("vitruvium-theme-artarius");
    game.system = system;
    CONFIG.VITRUVIUM = config;
  }
});

/* 1.6.3: исправления по аудиту -------------------------------------------- */

/** Ответить на вопросы «Да / Нет» заранее. Возвращает заданные вопросы. */
const answering = async (answer, fn) => {
  const D = foundry.applications.api.DialogV2;
  const real = D.confirm, asked = [];
  D.confirm = async o => { asked.push(o.content); return answer; };
  try { await fn(); } finally { D.confirm = real; }
  return asked;
};
const wait = ms => new Promise(r => setTimeout(r, ms));

await check("1.6.3: страница скрытого элемента закрыта от игроков, у открытого доступ прежний", async () => {
  const s = api().studio, atlas = api().getAtlas(scene);
  await s._commit([{ action: "create", id: "secretsecret0001", state: { id: "secretsecret0001", name: "Тайник", text: "секрет",
    system: { kind: "object", typeId: "city", geometry: { cell: [1, 1], ...hexAt([1, 1]) }, visibility: { mode: "gm", users: [] } } } }]);
  const page = atlas.pages.get("secretsecret0001");
  assert(page.ownership?.default === 0 && page.ownership.p1 === 0, `права ${JSON.stringify(page.ownership)}`);
  s.edit(page.id, st => { st.system.visibility = { mode: "some", users: ["p1"] }; });
  await s.flush();
  assert(page.ownership.default === 0 && page.ownership.p1 === -1 && page.ownership.p2 === 0, `выбранный игрок ${JSON.stringify(page.ownership)}`);
  s.edit(page.id, st => { st.system.visibility = { mode: "all", users: [] }; });
  await s.flush();
  assert(page.ownership.default === -1 && page.ownership.p2 === -1, `открытый ${JSON.stringify(page.ownership)}`);
  const plain = atlas.pages.find(p => p.id !== page.id && !p.getFlag("artarius", "guard"));
  const types = atlas.getFlag("artarius", "types");
  await atlas.update({ "flags.artarius.types": types.map(t => t.id === plain.system.typeId ? { ...t, visibility: { mode: "gm", users: [] } } : t) });
  await wait(400);
  assert(plain.ownership?.default === 0, "скрытый тип не закрыл страницы своих элементов");
  await atlas.update({ "flags.artarius.types": types });
  await wait(400);
  assert(plain.ownership?.default === -1, "открытый тип не вернул доступ");
});

await check("1.6.3: новый мир и меньшее поле спрашивают, отказ ничего не меняет", async () => {
  const b = api().backend, atlas = api().getAtlas(scene);
  const ids = atlas.pages.map(p => p.id).join();
  const asked = await answering(false, async () => {
    assert(await b.generateWorld({ seed: "no", clear: true, ask: true }) === null, "мир создан после отказа");
    assert(await b.applyWorldSettings({ dims: { cols: 6, rows: 5, size: scene.grid?.size ?? 100 }, world: { baseColor: "#010203" } }, { ask: true }) === false, "поле перестроено после отказа");
  });
  assert(asked.length === 2 && asked.every(q => /\d/.test(q)), `вопросы: ${asked.join(" / ")}`);
  assert(atlas.pages.map(p => p.id).join() === ids, "элементы пропали");
  assert(scene.getFlag("artarius", "world").baseColor !== "#010203", "настройки записаны после отказа");
});

await check("1.6.3: после нового мира Ctrl+Z не трогает старые шаги", async () => {
  const s = api().studio;
  s._remember({ label: "update", undo: async () => { throw new Error("старый шаг"); }, redo: async () => {} });
  await api().generateTestWorld({ seed: "again", realmCount: 1, clear: true });
  await F.settle();
  assert(s._history.length === 0, "история осталась");
});

await check("1.6.3: копия сцены получает свой атлас, правки копии оригинал не меняют", async () => {
  const atlas = api().getAtlas(scene);
  const twin = new F.Scene({ ...scene.toObject(), _id: "sc1copy", name: "Мир (копия)" });
  game.scenes.set(twin.id, twin);
  assert(api().getAtlas(twin) === null, "копия смотрит в чужой атлас");
  const [own, again] = await Promise.all([api().ensureAtlas(twin), api().ensureAtlas(twin)]);
  assert(own === again && own !== atlas, "атлас копии не создан или создан дважды");
  assert(own.pages.size === atlas.pages.size, "элементы не скопированы");
  const first = own.pages.contents[0];
  await own.updateEmbeddedDocuments("JournalEntryPage", [{ _id: first.id, name: "Только копия" }]);
  assert(atlas.pages.get(first.id)?.name !== "Только копия", "правка копии попала в оригинал");
  assert(api().getAtlas(twin) === own && api().getAtlas(scene) === atlas, "атласы перепутались");
  game.scenes.delete(twin.id);
  await own.delete();
});

await check("1.6.3: удалённый журнал заявок игрока создаётся заново", async () => {
  await prepareMail();
  const old = mailbox(p1);
  assert(old, "журнала не было");
  await old.delete();
  await prepareMail();
  const now = mailbox(p1);
  assert(now && now.id !== old.id, "новый журнал не создан");
  assert(F.notes.some(([, t]) => t.includes("был удалён")), "мастеру не сказали");
});

window.__done = true;
